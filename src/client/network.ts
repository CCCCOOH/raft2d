import { tileKey } from '../shared/constants';
import type {
  BuildMode,
  ChatMessage,
  ClientActionMessage,
  ClientActionType,
  ClientInput,
  ClientMessage,
  ContainerRef,
  CraftRecipeId,
  DebugCommand,
  DifficultyId,
  GameSnapshot,
  PlayerState,
  ResearchMaterial,
  ServerMessage,
  SmelterRecipeId,
  StateDelta,
  TileState,
} from '../shared/types';

export interface NetworkCallbacks {
  onWelcome: (info: {
    playerId: string;
    roomCode: string;
    isHost: boolean;
    debugAllowed: boolean;
    chatHistory: ChatMessage[];
  }) => void;
  onState: (state: GameSnapshot) => void;
  onChat?: (msg: ChatMessage) => void;
  onPing?: (pingMs: number) => void;
  onError: (message: string) => void;
  onStatusChange: (connected: boolean) => void;
}

export class GameNetwork {
  private ws: WebSocket | null = null;
  private cb: NetworkCallbacks;
  private reconnectTimer: number | null = null;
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

  connected = false;
  playerId: string | null = null;
  roomCode = '';
  isHost = false;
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
    return `${proto}//${window.location.host}/ws`;
  }

  connectAndJoin(
    roomCode: string,
    name: string,
    charIndex: number,
    startIfLobby = false,
    difficulty?: DifficultyId
  ): void {
    this.lastJoinPayload = { type: 'join', roomCode, name, charIndex, startIfLobby, difficulty };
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

    // Apply full tiles replacement OR incremental per-tile patches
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
      this.cb.onStatusChange(true);
      this.startPingLoop();
      if (this.lastJoinPayload) {
        this.send(this.lastJoinPayload);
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
          this.roomCode = msg.roomCode;
          this.isHost = Boolean(msg.isHost);
          this.debugAllowed = Boolean(msg.debugAllowed);
          this.cb.onWelcome({
            playerId: msg.playerId,
            roomCode: msg.roomCode,
            isHost: this.isHost,
            debugAllowed: this.debugAllowed,
            chatHistory: msg.chatHistory ?? [],
          });
        } else if (msg.type === 'state') {
          this.cachedState = msg.state;
          this.cb.onState(msg.state);
        } else if (msg.type === 'delta') {
          const merged = this.mergeDelta(msg.delta);
          if (merged) this.cb.onState(merged);
        } else if (msg.type === 'chat') {
          this.cb.onChat?.(msg.message);
        } else if (msg.type === 'error') {
          this.cb.onError(msg.message);
        }
      };

      const delayMs = this.sampleSimDelayMs();
      if (delayMs > 0) {
        window.setTimeout(handleRaw, delayMs);
      } else {
        handleRaw();
      }
    });

    ws.addEventListener('close', () => {
      this.connected = false;
      this.pingMs = null;
      this.stopPingLoop();
      this.cb.onStatusChange(false);
      if (!this.manualClose) {
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 1500);
      }
    });

    ws.addEventListener('error', () => {
      // Close event handles reconnect
    });
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      // Optional simulated packet loss applies only to volatile input frames during jitter testing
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

  /**
   * Deduplicates unchanged idle inputs to save uplink bandwidth & server message parsing.
   * Always transmits movement transitions + 1 redundant stop confirmation frame so a dropped
   * keyup packet can never leave the server moving.
   * Returns the assigned monotonic `seq` (or null if skipped due to idle dedup).
   */
  sendInput(input: ClientInput, force = false): number | null {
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
