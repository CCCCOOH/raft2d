import type {
  BuildMode,
  ClientActionMessage,
  ClientActionType,
  ClientInput,
  ClientMessage,
  ContainerRef,
  CraftRecipeId,
  GameSnapshot,
  ResearchMaterial,
  ServerMessage,
  SmelterRecipeId,
} from '../shared/types';

export interface NetworkCallbacks {
  onWelcome: (playerId: string, roomCode: string) => void;
  onState: (state: GameSnapshot) => void;
  onError: (message: string) => void;
  onStatusChange: (connected: boolean) => void;
}

export class GameNetwork {
  private ws: WebSocket | null = null;
  private cb: NetworkCallbacks;
  private reconnectTimer: number | null = null;
  private lastJoinPayload: Extract<ClientMessage, { type: 'join' }> | null = null;
  private manualClose = false;

  connected = false;
  playerId: string | null = null;
  roomCode = '';

  constructor(cb: NetworkCallbacks) {
    this.cb = cb;
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  connectAndJoin(roomCode: string, name: string, charIndex: number, startIfLobby = false): void {
    this.lastJoinPayload = { type: 'join', roomCode, name, charIndex, startIfLobby };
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
      if (this.lastJoinPayload) {
        this.send(this.lastJoinPayload);
      }
    });

    ws.addEventListener('message', (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.playerId = msg.playerId;
        this.roomCode = msg.roomCode;
        this.cb.onWelcome(msg.playerId, msg.roomCode);
      } else if (msg.type === 'state') {
        this.cb.onState(msg.state);
      } else if (msg.type === 'error') {
        this.cb.onError(msg.message);
      }
    });

    ws.addEventListener('close', () => {
      this.connected = false;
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
      this.ws.send(JSON.stringify(msg));
    }
  }

  sendInput(input: ClientInput): void {
    this.send({ type: 'input', input });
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

  sendBuild(gx: number, gz: number, buildMode: BuildMode, aimX?: number, aimZ?: number): void {
    this.send({ type: 'action', action: 'build', gx, gz, buildMode, aimX, aimZ });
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
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.ws?.close();
  }
}
