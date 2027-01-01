import { tileKey } from '../shared/constants';
import type { ServerMeta } from '../shared/buildInfo';
import { CLIENT_BUILD_ID } from './buildId';
import type { AccountProfile } from '../shared/account';
import { SESSION_STORAGE_KEY } from './auth/accountClient';
import type {
  BuildMode,
  ChatMessage,
  ClientActionMessage,
  ClientActionType,
  ClientInput,
  ClientMessage,
  CloudSaveStatus,
  CloudWorldSummary,
  ContainerRef,
  CraftRecipeId,
  CreateRoomRequest,
  DebugCommand,
  DifficultyId,
  GameSnapshot,
  PlayerState,
  ResearchMaterial,
  RoomErrorCode,
  RoomPublicSummary,
  ServerMessage,
  SmelterRecipeId,
  StateDelta,
  TileState,
} from '../shared/types';

export interface NetworkCallbacks {
  onWelcome: (info: {
    playerId: string;
    playerToken?: string;
    roomCode: string;
    worldId?: string;
    worldName?: string;
    lastSavedAt?: number;
    maxPlayers: number;
    isHost: boolean;
    isOp: boolean;
    debugAllowed: boolean;
    chatHistory: ChatMessage[];
    roomInfo?: RoomPublicSummary;
  }) => void;
  onRoomInfo?: (room: RoomPublicSummary) => void;
  onSaveStatus?: (status: Exclude<CloudSaveStatus, 'idle'>, savedAt?: number, message?: string) => void;
  onLeftRoom?: (savedAt?: number) => void;
  onState: (state: GameSnapshot) => void;
  onChat?: (msg: ChatMessage) => void;
  onPing?: (pingMs: number) => void;
  onError: (message: string, code?: RoomErrorCode, roomId?: string, activeRoomId?: string) => void;
  onStatusChange: (connected: boolean) => void;
  onReconnecting?: (info: { attempt: number; maxAttempts: number; roomCode: string }) => void;
  onReconnectExhausted?: (roomCode: string) => void;
  onProfileSync?: (profile: AccountProfile) => void;
  onFriendEvent?: (event: string, data?: Record<string, unknown>) => void;
  onAuthRequired?: (code: string, message: string) => void;
  onServerBuild?: (buildId: string) => void;
  onBuildMismatch?: (info: { reason: 'meta' | 'http426' | 'ws'; serverBuildId?: string; message?: string }) => void;
}

export interface JoinOptions {
  password?: string;
  createIfMissing?: boolean;
}

const MAX_RECONNECT_ATTEMPTS = 5;

const JOIN_REJECT_CODES = new Set<RoomErrorCode>([
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'PASSWORD_REQUIRED',
  'INVALID_PASSWORD',
  'REPLACED_BY_NEW_SESSION',
]);

function readStoredSessionToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { token?: unknown };
    return typeof parsed.token === 'string' && parsed.token.startsWith('st_') ? parsed.token : '';
  } catch {
    return '';
  }
}

export class GameNetwork {
  private ws: WebSocket | null = null;
  private cb: NetworkCallbacks;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private pingTimer: number | null = null;
  private lastJoinPayload: Extract<ClientMessage, { type: 'join' }> | null = null;
  private manualClose = false;
  private cachedState: GameSnapshot | null = null;
  private lastSentInputKey = '';
  private lastSentInputAt = 0;
  private lastSentWasMoving = false;
  private stopConfirmPending = false;
  private nextInputSeq = 1;
  private simHalfRttMs = 0;
  private simJitterMs = 0;
  private simLossRate = 0;
  private pendingLeaveResolvers: Array<(res: { savedAt?: number }) => void> = [];
  private updateFrozen = false;
  private mismatchNotified = false;
  private pendingFriendAuthToken = '';

  connected = false;
  playerId: string | null = null;
  /** Account session token used for HTTP + WebSocket authentication. */
  playerToken: string = readStoredSessionToken();
  /** Stable server-side account storage key echoed by welcome. */
  accountKey = '';
  roomCode = '';
  worldId: string | null = null;
  worldName: string | null = null;
  lastSavedAt: number | null = null;
  maxPlayers = 4;
  roomInfo: RoomPublicSummary | null = null;
  isHost = false;
  isOp = false;
  serverBuildId = '';
  debugAllowed = false;
  pingMs: number | null = null;
  lastPacketBytes = 0;

  constructor(cb: NetworkCallbacks) {
    this.cb = cb;
    const params = new URLSearchParams(window.location.search);
    const simRtt = Number(params.get('simRtt') || 0);
    if (Number.isFinite(simRtt) && simRtt > 0) {
      this.simHalfRttMs = Math.min(500, Math.round(simRtt / 2));
    }
    const simJitter = Number(params.get('simJitter') || 0);
    if (Number.isFinite(simJitter) && simJitter > 0) {
      this.simJitterMs = Math.min(150, Math.round(simJitter));
    }
    const simLoss = Number(params.get('simLoss') || 0);
    if (Number.isFinite(simLoss) && simLoss > 0) {
      this.simLossRate = Math.min(0.4, simLoss);
    }
  }

  private sampleSimDelayMs(): number {
    if (this.simHalfRttMs <= 0 && this.simJitterMs <= 0) return 0;
    const jitter = this.simJitterMs > 0 ? (Math.random() * 2 - 1) * this.simJitterMs : 0;
    return Math.max(1, Math.round(this.simHalfRttMs + jitter));
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = encodeURIComponent(this.playerToken || '');
    return `${proto}//${window.location.host}/ws${token ? `?token=${token}` : ''}`;
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.playerToken) {
      headers['Authorization'] = `Bearer ${this.playerToken}`;
    }
    return headers;
  }

  setSessionToken(token: string): void {
    this.playerToken = token;
  }

  clearSessionToken(): void {
    this.playerToken = '';
    this.manualClose = true;
    this.lastJoinPayload = null;
    this.reconnectAttempts = 0;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.connected = false;
    this.clearRoomStateLocal();
  }

  /** Freeze socket reconnect + outbound sends during a blocking server-update state. */
  freezeForUpdate(): void {
    this.updateFrozen = true;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }

  isUpdateFrozen(): boolean {
    return this.updateFrozen;
  }

  notifyBuildMismatch(
    reason: 'meta' | 'http426' | 'ws',
    message?: string,
    serverBuildId?: string
  ): void {
    if (this.mismatchNotified) return;
    this.mismatchNotified = true;
    this.freezeForUpdate();
    this.cb.onBuildMismatch?.({ reason, message, serverBuildId });
  }

  private isBuildMismatchResponse(resp: Response, data?: unknown): boolean {
    if (resp.status === 426) return true;
    const code = (data as { code?: unknown } | null)?.code;
    return code === 'BUILD_MISMATCH';
  }

  private noteBuildHeader(resp: Response): void {
    const headerBuild = resp.headers.get('X-Server-Build') || '';
    if (!headerBuild) return;
    if (!this.serverBuildId) {
      this.serverBuildId = headerBuild;
      return;
    }
    if (headerBuild !== this.serverBuildId) {
      this.notifyBuildMismatch('meta', `服务端构建号已变更为 ${headerBuild}`, headerBuild);
    }
  }

  private handleOfflineMismatch(resp: Response, data?: unknown): boolean {
    if (!this.isBuildMismatchResponse(resp, data)) return false;
    const errText = String((data as { error?: unknown } | null)?.error ?? '服务已更新，请刷新页面');
    this.notifyBuildMismatch('http426', errText);
    return true;
  }

  async fetchMeta(): Promise<
    { ok: true; meta: ServerMeta } | { ok: false; error: string }
  > {
    try {
      const resp = await fetch('/api/meta', {
        cache: 'no-store',
        headers: this.authHeaders(),
      });
      let data: unknown = null;
      try {
        data = await resp.json();
      } catch {
        data = null;
      }
      if (this.isBuildMismatchResponse(resp, data)) {
        const errText = String((data as { error?: unknown } | null)?.error ?? '服务已更新，请刷新页面');
        this.notifyBuildMismatch('http426', errText);
        return { ok: false, error: errText };
      }
      if (!resp.ok || !data || typeof data !== 'object') {
        return { ok: false, error: '无法获取服务端版本信息' };
      }
      const payload = data as Partial<ServerMeta>;
      const headerBuild = resp.headers.get('X-Server-Build') || '';
      const meta: ServerMeta = {
        serverBuildId: String(payload.serverBuildId || headerBuild || ''),
        protocolVersion: Number(payload.protocolVersion ?? 0),
        minClientBuildId: String(payload.minClientBuildId ?? '0'),
        announcements: Array.isArray(payload.announcements) ? payload.announcements : [],
        startedAt: typeof payload.startedAt === 'string' ? payload.startedAt : undefined,
      };
      if (meta.serverBuildId) this.serverBuildId = meta.serverBuildId;
      return { ok: true, meta };
    } catch {
      return { ok: false, error: '获取服务端版本信息失败' };
    }
  }

  private notifyAuthFailure(code = 'SESSION_INVALID', message = '登录状态已失效，请重新登录'): void {
    this.manualClose = true;
    this.lastJoinPayload = null;
    this.reconnectAttempts = 0;
    this.clearSessionToken();
    this.cb.onAuthRequired?.(code, message);
  }

  private async probeSessionAlive(): Promise<{ ok: boolean; code?: string }> {
    if (!this.playerToken) return { ok: false, code: 'AUTH_REQUIRED' };
    try {
      const resp = await fetch('/api/auth/session', {
        headers: this.authHeaders(),
        cache: 'no-store',
      });
      if (resp.ok) return { ok: true };
      if (resp.status === 401) return { ok: false, code: 'SESSION_INVALID' };
      if (resp.status === 403) return { ok: false, code: 'EMAIL_NOT_VERIFIED' };
      return { ok: true };
    } catch {
      // Network failure is not an auth failure; allow normal reconnect retry.
      return { ok: true };
    }
  }

  async fetchWorlds(): Promise<
    { ok: true; worlds: CloudWorldSummary[] } | { ok: false; error: string; code?: string }
  > {
    if (!this.playerToken) {
      return { ok: false, error: '请先登录并完成邮箱验证', code: 'AUTH_REQUIRED' };
    }
    try {
      const resp = await fetch('/api/worlds', {
        cache: 'no-store',
        headers: this.authHeaders(),
      });
      this.noteBuildHeader(resp);
      const data = (await resp.json()) as {
        ok?: boolean;
        worlds?: CloudWorldSummary[];
        error?: string;
      };
      if (!resp.ok || !data.ok || !Array.isArray(data.worlds)) {
        if (this.handleOfflineMismatch(resp, data)) {
          return { ok: false, error: '服务已更新，请刷新页面' };
        }
        if ((resp.status === 401 || resp.status === 403) && typeof (data as { code?: string }).code === 'string') {
          this.notifyAuthFailure((data as { code?: string }).code);
        }
        return { ok: false, error: data.error || '无法获取云存档世界列表', code: (data as { code?: string }).code };
      }
      return { ok: true, worlds: data.worlds };
    } catch {
      return { ok: false, error: '获取云存档列表失败，请检查网络连接' };
    }
  }

  async renameWorld(
    worldId: string,
    name: string
  ): Promise<{ ok: true; world?: CloudWorldSummary } | { ok: false; error: string }> {
    try {
      const resp = await fetch(`/api/worlds/${encodeURIComponent(worldId)}`, {
        method: 'PATCH',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name }),
      });
      this.noteBuildHeader(resp);
      const data = (await resp.json()) as {
        ok?: boolean;
        world?: CloudWorldSummary;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        if (this.handleOfflineMismatch(resp, data)) {
          return { ok: false, error: '服务已更新，请刷新页面' };
        }
        if (resp.status === 401 || resp.status === 403) {
          this.notifyAuthFailure((data as { code?: string }).code, data.error);
        }
        return { ok: false, error: data.error || '重命名世界失败' };
      }
      return { ok: true, world: data.world };
    } catch {
      return { ok: false, error: '无法连接服务器重命名世界' };
    }
  }

  async deleteWorld(
    worldId: string
  ): Promise<{ ok: true; worldId: string } | { ok: false; code?: RoomErrorCode; error: string }> {
    try {
      const resp = await fetch(`/api/worlds/${encodeURIComponent(worldId)}`, {
        method: 'DELETE',
        headers: this.authHeaders(),
      });
      this.noteBuildHeader(resp);
      const data = (await resp.json()) as {
        ok?: boolean;
        worldId?: string;
        code?: RoomErrorCode;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        if (this.handleOfflineMismatch(resp, data)) {
          return { ok: false, error: '服务已更新，请刷新页面' };
        }
        if (resp.status === 401 || resp.status === 403) {
          this.notifyAuthFailure(data.code, data.error);
        }
        return { ok: false, code: data.code, error: data.error || '删除世界失败' };
      }
      return { ok: true, worldId: data.worldId || worldId };
    } catch {
      return { ok: false, error: '无法连接服务器删除世界' };
    }
  }

  ensureConnected(): void {
    this.manualClose = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.openSocket();
  }

  connectAndJoin(
    roomCode: string,
    name: string,
    charIndex: number,
    startIfLobby = false,
    difficulty?: DifficultyId,
    options?: JoinOptions
  ): void {
    this.reconnectAttempts = 0;
    this.lastJoinPayload = {
      type: 'join',
      roomCode,
      name,
      charIndex,
      startIfLobby,
      difficulty,
      password: options?.password,
      createIfMissing: options?.createIfMissing ?? false,
      clientBuildId: CLIENT_BUILD_ID,
    };
    this.manualClose = false;

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send(this.lastJoinPayload);
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }

    this.openSocket();
  }

  cancelReconnect(): void {
    this.lastJoinPayload = null;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearRoomStateLocal();
  }

  sendFriendAuth(token: string): void {
    if (!token) return;
    this.pendingFriendAuthToken = token;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      if (!this.ws || this.ws.readyState !== WebSocket.CONNECTING) {
        this.openSocket();
      }
      return;
    }
    this.sendRaw({ type: 'friendAuth', token });
  }

  private sendRaw(msg: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  retryNow(): void {
    if (!this.lastJoinPayload) return;
    this.reconnectAttempts = 0;
    this.manualClose = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send(this.lastJoinPayload);
    } else {
      this.openSocket();
    }
  }

  private clearRoomStateLocal(): void {
    this.cachedState = null;
    this.roomCode = '';
    this.worldId = null;
    this.worldName = null;
    this.lastSavedAt = null;
    this.roomInfo = null;
    this.isHost = false;
    this.isOp = false;
    this.debugAllowed = false;
    this.maxPlayers = 4;
  }

  saveNow(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.send({ type: 'saveNow' });
    }
  }

  sendSetPaused(paused: boolean): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.send({ type: 'setPaused', paused });
    }
  }

  saveAndLeave(timeoutMs = 2800): Promise<{ savedAt?: number }> {
    this.lastJoinPayload = null;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.roomCode) {
      this.clearRoomStateLocal();
      return Promise.resolve({});
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (res: { savedAt?: number }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.clearRoomStateLocal();
        resolve(res);
      };
      const timer = window.setTimeout(() => {
        const idx = this.pendingLeaveResolvers.indexOf(finish);
        if (idx >= 0) this.pendingLeaveResolvers.splice(idx, 1);
        finish({});
      }, timeoutMs);

      this.pendingLeaveResolvers.push(finish);
      this.send({ type: 'saveAndLeave' });
    });
  }

  leaveRoom(): void {
    this.lastJoinPayload = null;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearRoomStateLocal();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'leaveRoom' });
    }
  }

  async fetchRooms(filter?: {
    q?: string;
    hideFull?: boolean;
    publicOnly?: boolean;
  }): Promise<{ ok: true; rooms: RoomPublicSummary[]; latencyMs: number } | { ok: false; error: string }> {
    const params = new URLSearchParams();
    if (filter?.q) params.set('q', filter.q);
    if (filter?.hideFull) params.set('hideFull', '1');
    if (filter?.publicOnly) params.set('publicOnly', '1');
    const qs = params.toString();
    const url = qs ? `/api/rooms?${qs}` : '/api/rooms';
    const t0 = performance.now();
    try {
      const resp = await fetch(url, { cache: 'no-store', headers: this.authHeaders() });
      this.noteBuildHeader(resp);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      const data = (await resp.json()) as {
        ok?: boolean;
        rooms?: RoomPublicSummary[];
        error?: string;
        code?: string;
      };
      if (!resp.ok || !data.ok || !Array.isArray(data.rooms)) {
        if (this.handleOfflineMismatch(resp, data)) {
          return { ok: false, error: '服务已更新，请刷新页面' };
        }
        if (resp.status === 401 || resp.status === 403) {
          this.notifyAuthFailure(data.code || 'SESSION_INVALID', data.error || '请先登录并完成邮箱验证');
        }
        return { ok: false, error: data.error || '无法获取房间列表' };
      }
      return { ok: true, rooms: data.rooms, latencyMs };
    } catch {
      return { ok: false, error: '连接服务器失败，请检查网络或重试' };
    }
  }

  async fetchRoom(
    roomId: string
  ): Promise<
    | { ok: true; room: RoomPublicSummary; latencyMs: number }
    | { ok: false; code?: RoomErrorCode; error: string }
  > {
    const code = roomId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (!code) {
      return { ok: false, code: 'ROOM_NOT_FOUND', error: '请输入有效的房间号' };
    }
    const t0 = performance.now();
    try {
      // Use the single-room endpoint so the server can lazily restore a room that
      // was active before a redeploy (same room code + persisted cloud world).
      const resp = await fetch(`/api/rooms/${encodeURIComponent(code)}`, {
        cache: 'no-store',
        headers: this.authHeaders(),
      });
      this.noteBuildHeader(resp);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      const data = (await resp.json()) as {
        ok?: boolean;
        room?: RoomPublicSummary;
        error?: string;
        code?: RoomErrorCode;
      };
      if (!resp.ok || !data.ok || !data.room) {
        if (this.handleOfflineMismatch(resp, data)) {
          return { ok: false, code: 'BUILD_MISMATCH', error: '服务已更新，请刷新页面' };
        }
        if (resp.status === 401 || resp.status === 403) {
          this.notifyAuthFailure(data.code || 'SESSION_INVALID', data.error || '请先登录并完成邮箱验证');
        }
        return {
          ok: false,
          code: data.code ?? (resp.status === 404 ? 'ROOM_NOT_FOUND' : undefined),
          error: data.error || `房间 ${code} 不存在或已关闭`,
        };
      }
      return { ok: true, room: data.room, latencyMs };
    } catch {
      return { ok: false, error: '连接服务器失败，请检查网络或重试' };
    }
  }

  async createRoom(
    req: CreateRoomRequest
  ): Promise<
    | { ok: true; room: RoomPublicSummary; recoveredFromBackup?: boolean }
    | { ok: false; code?: RoomErrorCode; error: string; activeRoomId?: string }
  > {
    if (!this.playerToken) {
      return { ok: false, code: 'AUTH_REQUIRED', error: '请先登录并完成邮箱验证' };
    }
    try {
      const resp = await fetch('/api/rooms', {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ...req }),
      });
      this.noteBuildHeader(resp);
      const data = (await resp.json()) as {
        ok?: boolean;
        room?: RoomPublicSummary;
        recoveredFromBackup?: boolean;
        code?: RoomErrorCode;
        error?: string;
        activeRoomId?: string;
      };
      if (!resp.ok || !data.ok || !data.room) {
        if (this.handleOfflineMismatch(resp, data)) {
          return {
            ok: false,
            code: 'BUILD_MISMATCH',
            error: '服务已更新，请刷新页面',
          };
        }
        if (resp.status === 401 || resp.status === 403) {
          this.notifyAuthFailure(data.code, data.error);
        }
        return {
          ok: false,
          code: data.code,
          error: data.error || '创建房间失败',
          activeRoomId: data.activeRoomId,
        };
      }
      return {
        ok: true,
        room: data.room,
        recoveredFromBackup: data.recoveredFromBackup,
      };
    } catch {
      return { ok: false, error: '无法连接服务器创建房间，请重试' };
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const firePing = () => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', ts: performance.now() });
      }
    };
    firePing();
    this.pingTimer = window.setInterval(firePing, 2000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private mergeDelta(delta: StateDelta): GameSnapshot | null {
    const prev = this.cachedState;
    if (!prev) return null;

    const prevPlayersById = new Map<string, PlayerState>();
    for (let i = 0; i < prev.players.length; i++) {
      prevPlayersById.set(prev.players[i].id, prev.players[i]);
    }

    const mergedPlayers: PlayerState[] = delta.players.map((pd) => {
      const old = prevPlayersById.get(pd.id);
      return {
        ...pd,
        hook: pd.hook ?? old?.hook ?? {
          phase: 'idle',
          charge: 0,
          x: pd.x,
          y: 0.9,
          z: pd.z,
          startX: pd.x,
          startZ: pd.z,
          targetX: pd.x,
          targetZ: pd.z,
          flightT: 0,
          flightDuration: 0.35,
          snaggedIds: [],
        },
        fishing: pd.fishing ?? old?.fishing ?? {
          active: false,
          phase: 'none',
          bobberX: pd.x,
          bobberZ: pd.z,
          timer: 0,
          biteWindow: 0,
          baitId: null,
        },
        inventory: pd.inventory ?? old?.inventory ?? [],
        equipment: pd.equipment ?? old?.equipment ?? {
          head: null,
          body: null,
          legs: null,
          back: null,
          feet: null,
          accessory: null,
        },
      };
    });

    let mergedTiles: TileState[] = prev.tiles;
    if (delta.tiles) {
      mergedTiles = delta.tiles;
    } else if (
      (delta.tilePatches && delta.tilePatches.length > 0) ||
      (delta.removedTileKeys && delta.removedTileKeys.length > 0)
    ) {
      const tileMap = new Map<string, TileState>();
      for (let i = 0; i < prev.tiles.length; i++) {
        const t = prev.tiles[i];
        tileMap.set(tileKey(t.gx, t.gz, t.floor), t);
      }
      if (delta.removedTileKeys) {
        for (let i = 0; i < delta.removedTileKeys.length; i++) {
          tileMap.delete(delta.removedTileKeys[i]);
        }
      }
      if (delta.tilePatches) {
        for (let i = 0; i < delta.tilePatches.length; i++) {
          const pt = delta.tilePatches[i];
          tileMap.set(tileKey(pt.gx, pt.gz, pt.floor), pt);
        }
      }
      mergedTiles = Array.from(tileMap.values());
    }

    const next: GameSnapshot = {
      roomCode: prev.roomCode,
      seed: prev.seed,
      difficulty: delta.difficulty,
      phase: delta.phase,
      paused: delta.paused ?? prev.paused,
      time: delta.time,
      elapsed: delta.elapsed,
      tick: delta.tick,
      researched: delta.researched ?? prev.researched,
      unlockedBlueprints: delta.unlockedBlueprints ?? prev.unlockedBlueprints,
      tiles: mergedTiles,
      blueprints: delta.blueprints ?? prev.blueprints ?? [],
      debris: delta.debris ?? prev.debris,
      players: mergedPlayers,
      shark: delta.shark,
      extraSharks: delta.extraSharks ?? prev.extraSharks,
      sharkBaits: delta.sharkBaits ?? prev.sharkBaits,
      projectiles: delta.projectiles ?? prev.projectiles,
      islands: delta.islands ?? prev.islands,
      animals: delta.animals ?? prev.animals,
      enemies: delta.enemies ?? prev.enemies,
      nav: delta.nav,
      clock: delta.clock,
      trading: delta.trading ?? prev.trading,
      story: delta.story ?? prev.story,
      radarBlips: delta.radarBlips ?? prev.radarBlips,
      events: delta.events,
      stats: delta.stats ?? prev.stats,
      gameoverReason: delta.gameoverReason,
      wipeRespawnTimer: delta.wipeRespawnTimer ?? prev.wipeRespawnTimer,
      perf: delta.perf ?? prev.perf,
      debug: delta.debug ?? prev.debug,
    };
    this.cachedState = next;
    return next;
  }

  private openSocket(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const ws = new WebSocket(this.getWsUrl());
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.connected = true;
      this.reconnectAttempts = 0;
      this.cb.onStatusChange(true);
      this.startPingLoop();
      if (this.lastJoinPayload) {
        this.send(this.lastJoinPayload);
      }
      if (this.pendingFriendAuthToken) {
        this.sendRaw({ type: 'friendAuth', token: this.pendingFriendAuthToken });
      }
    });

    ws.addEventListener('message', (ev) => {
      const raw = String(ev.data);
      const handleRaw = () => {
        this.lastPacketBytes = raw.length;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(raw) as ServerMessage;
        } catch {
          return;
        }
        if (msg.type === 'pong') {
          const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
          this.pingMs = this.pingMs === null ? rtt : Math.round(this.pingMs * 0.6 + rtt * 0.4);
          this.cb.onPing?.(this.pingMs);
          return;
        }
        if (msg.type === 'welcome') {
          this.playerId = msg.playerId;
          if (msg.playerToken) {
            this.accountKey = msg.playerToken;
          }
          if (msg.profile) {
            this.cb.onProfileSync?.(msg.profile);
          }
          this.roomCode = msg.roomCode;
          this.worldId = msg.worldId ?? msg.roomInfo?.worldId ?? null;
          this.worldName = msg.worldName ?? msg.roomInfo?.worldName ?? null;
          this.lastSavedAt = msg.lastSavedAt ?? msg.roomInfo?.lastSavedAt ?? null;
          this.maxPlayers = msg.maxPlayers || 4;
          this.roomInfo = msg.roomInfo ?? null;
          this.isHost = Boolean(msg.isHost);
          this.isOp = Boolean(msg.isOp ?? msg.debugAllowed);
          this.debugAllowed = Boolean(msg.debugAllowed ?? msg.isOp);
          if (msg.serverBuildId) {
            this.serverBuildId = msg.serverBuildId;
            this.cb.onServerBuild?.(msg.serverBuildId);
          }
          this.cb.onWelcome({
            playerId: msg.playerId,
            playerToken: msg.playerToken,
            roomCode: msg.roomCode,
            worldId: this.worldId ?? undefined,
            worldName: this.worldName ?? undefined,
            lastSavedAt: this.lastSavedAt ?? undefined,
            maxPlayers: this.maxPlayers,
            isHost: this.isHost,
            isOp: this.isOp,
            debugAllowed: this.debugAllowed,
            chatHistory: msg.chatHistory ?? [],
            roomInfo: msg.roomInfo,
          });
        } else if (msg.type === 'roomInfo') {
          this.roomInfo = msg.room;
          this.maxPlayers = msg.room.maxPlayers;
          if (msg.room.worldId) this.worldId = msg.room.worldId;
          if (msg.room.worldName) this.worldName = msg.room.worldName;
          if (msg.room.lastSavedAt) this.lastSavedAt = msg.room.lastSavedAt;
          this.cb.onRoomInfo?.(msg.room);
        } else if (msg.type === 'saveStatus') {
          if (msg.savedAt) this.lastSavedAt = msg.savedAt;
          this.cb.onSaveStatus?.(msg.status, msg.savedAt, msg.message);
        } else if (msg.type === 'leftRoom') {
          const resolvers = this.pendingLeaveResolvers.splice(0);
          this.clearRoomStateLocal();
          for (const resolve of resolvers) {
            resolve({ savedAt: msg.savedAt });
          }
          this.cb.onLeftRoom?.(msg.savedAt);
        } else if (msg.type === 'state') {
          this.cachedState = msg.state;
          this.cb.onState(msg.state);
        } else if (msg.type === 'delta') {
          const merged = this.mergeDelta(msg.delta);
          if (merged) this.cb.onState(merged);
        } else if (msg.type === 'chat') {
          this.cb.onChat?.(msg.message);
        } else if (msg.type === 'profileSync') {
          this.cb.onProfileSync?.(msg.profile);
        } else if (msg.type === 'friendEvent') {
          this.cb.onFriendEvent?.(msg.event, msg.data);
        } else if (msg.type === 'error') {
          if (msg.code === 'BUILD_MISMATCH') {
            this.notifyBuildMismatch('ws', msg.message || '服务已更新，请刷新页面');
            return;
          }
          if (msg.code && JOIN_REJECT_CODES.has(msg.code)) {
            this.lastJoinPayload = null;
            this.reconnectAttempts = 0;
          }
          if (msg.code === 'AUTH_REQUIRED' || msg.code === 'SESSION_INVALID' || msg.code === 'EMAIL_NOT_VERIFIED') {
            this.notifyAuthFailure(msg.code, msg.message);
            return;
          }
          this.cb.onError(msg.message, msg.code, msg.roomId, msg.activeRoomId);
        }
      };

      const delayMs = this.sampleSimDelayMs();
      if (delayMs > 0) {
        window.setTimeout(handleRaw, delayMs);
      } else {
        handleRaw();
      }
    });

    ws.addEventListener('close', (ev) => {
      if (this.ws !== ws) return;
      this.connected = false;
      this.pingMs = null;
      this.stopPingLoop();
      this.cb.onStatusChange(false);

      // Settle any pending saveAndLeave promises so exit never hangs
      const resolvers = this.pendingLeaveResolvers.splice(0);
      for (const resolve of resolvers) {
        resolve({});
      }

      if (this.manualClose || this.updateFrozen) return;

      const scheduleReconnect = () => {
        if (this.manualClose || this.updateFrozen) return;
        // Only auto-reconnect when actively in or joining a room, with bounded attempts (no infinite loop!)
        if (!this.lastJoinPayload) return;
        this.reconnectAttempts += 1;
        if (this.reconnectAttempts <= MAX_RECONNECT_ATTEMPTS) {
          const targetRoom = this.lastJoinPayload.roomCode;
          this.cb.onReconnecting?.({
            attempt: this.reconnectAttempts,
            maxAttempts: MAX_RECONNECT_ATTEMPTS,
            roomCode: targetRoom,
          });
          const backoffMs = Math.min(4000, 1000 + this.reconnectAttempts * 500);
          this.reconnectTimer = window.setTimeout(() => this.openSocket(), backoffMs);
        } else {
          const targetRoom = this.lastJoinPayload.roomCode;
          this.lastJoinPayload = null;
          this.cb.onReconnectExhausted?.(targetRoom);
        }
      };

      if (ev.code === 4426) {
        this.notifyBuildMismatch('ws', '服务端已更新，请刷新页面');
        return;
      }
      if (ev.code === 4401) {
        this.notifyAuthFailure('AUTH_REQUIRED', '请先登录并完成邮箱验证');
        return;
      }
      if (ev.code === 4403) {
        this.notifyAuthFailure('EMAIL_NOT_VERIFIED', '邮箱尚未验证，请先完成邮箱验证码校验');
        return;
      }
      if (!this.lastJoinPayload && !this.roomCode) {
        void this.probeSessionAlive().then((alive) => {
          if (!alive.ok) {
            this.notifyAuthFailure(alive.code, '登录状态已失效，请重新登录');
          }
        });
        return;
      }
      void this.probeSessionAlive().then((alive) => {
        if (!alive.ok) {
          this.notifyAuthFailure(alive.code, '登录状态已失效，请重新登录');
          return;
        }
        scheduleReconnect();
      });
    });

    ws.addEventListener('error', () => {
      // Close event handles reconnect
    });
  }

  send(msg: ClientMessage): void {
    if (this.updateFrozen) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (this.simLossRate > 0 && msg.type === 'input' && Math.random() < this.simLossRate) {
        return;
      }
      const raw = JSON.stringify(msg);
      const delayMs = this.sampleSimDelayMs();
      if (delayMs > 0) {
        const wsRef = this.ws;
        window.setTimeout(() => {
          if (wsRef.readyState === WebSocket.OPEN) wsRef.send(raw);
        }, delayMs);
      } else {
        this.ws.send(raw);
      }
    }
  }

  sendInput(input: ClientInput, force = false): number | null {
    if (this.updateFrozen) return null;
    const qx = Math.round(input.aimX * 10);
    const qz = Math.round(input.aimZ * 10);
    const isMoving = Math.abs(input.mx) > 0.01 || Math.abs(input.mz) > 0.01;
    const justStopped = this.lastSentWasMoving && !isMoving;
    const key = `${input.mx}|${input.mz}|${qx}|${qz}|${input.selectedHotbar}|${input.buildMode}|${input.hookHeld ? 1 : 0}|${input.interactHeld ? 1 : 0}|${input.diveHeld ? 1 : 0}`;
    const now = performance.now();

    if (justStopped) {
      this.stopConfirmPending = true;
    }

    const mustSend = force || isMoving || input.hookHeld || justStopped || this.stopConfirmPending;
    if (!mustSend && key === this.lastSentInputKey && now - this.lastSentInputAt < 250) {
      return null;
    }
    if (!isMoving && !justStopped && this.stopConfirmPending) {
      this.stopConfirmPending = false;
    }
    this.lastSentWasMoving = isMoving;
    this.lastSentInputKey = key;
    this.lastSentInputAt = now;
    const seq = this.nextInputSeq++;
    this.send({ type: 'input', input: { ...input, seq } });
    return seq;
  }

  sendChat(text: string): void {
    const cleaned = text.trim();
    if (!cleaned) return;
    this.send({ type: 'chat', text: cleaned });
  }

  sendDebug(command: DebugCommand): void {
    this.send({ type: 'debug', command });
  }

  sendAction(
    action: ClientActionType,
    extra?: Partial<Omit<ClientActionMessage, 'type' | 'action'>>
  ): void {
    this.send({ type: 'action', action, ...extra });
  }

  sendSelectHotbar(slotIndex: number): void {
    this.send({ type: 'action', action: 'selectHotbar', slotIndex });
  }

  sendSetBuildMode(buildMode: BuildMode): void {
    this.send({ type: 'action', action: 'setBuildMode', buildMode });
  }

  sendBuild(
    gx: number,
    gz: number,
    buildMode: BuildMode,
    aimX?: number,
    aimZ?: number,
    rotation?: number,
    floor?: 0 | 1
  ): void {
    this.send({ type: 'action', action: 'build', gx, gz, buildMode, aimX, aimZ, rotation, floor });
  }

  sendCraft(recipeId: CraftRecipeId): void {
    this.send({ type: 'action', action: 'craft', recipeId });
  }

  sendResearch(researchItem: ResearchMaterial): void {
    this.send({ type: 'action', action: 'research', researchItem });
  }

  sendSelectSmelterRecipe(gx: number, gz: number, recipeId: SmelterRecipeId): void {
    this.send({ type: 'action', action: 'selectSmelterRecipe', gx, gz, recipeId });
  }

  sendInvMove(from: ContainerRef, fromIndex: number, to: ContainerRef, toIndex: number): void {
    this.send({ type: 'action', action: 'invMove', from, fromIndex, to, toIndex });
  }

  sendInvSplit(from: ContainerRef, fromIndex: number): void {
    this.send({ type: 'action', action: 'invSplit', from, fromIndex });
  }

  sendInvQuickTransfer(from: ContainerRef, fromIndex: number): void {
    this.send({ type: 'action', action: 'invQuickTransfer', from, fromIndex });
  }

  sendDropItem(slotIndex: number, qty?: number): void {
    this.send({ type: 'action', action: 'dropItem', slotIndex, qty });
  }

  sendCloseChest(): void {
    this.send({ type: 'action', action: 'closeChest' });
  }

  updateProfile(name: string, charIndex: number): void {
    if (this.lastJoinPayload) {
      this.lastJoinPayload.name = name;
      this.lastJoinPayload.charIndex = charIndex;
    }
    this.send({ type: 'updateProfile', name, charIndex });
  }

  startGame(): void {
    this.send({ type: 'startGame' });
  }

  restartGame(): void {
    this.send({ type: 'restartGame' });
  }

  close(): void {
    this.manualClose = true;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.ws?.close();
  }
}
