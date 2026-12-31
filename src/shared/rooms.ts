import { DIFFICULTY_ORDER } from './gameConfig.js';
import type {
  CreateRoomRequest,
  DifficultyId,
  GamePhase,
  RoomErrorCode,
  RoomStatus,
} from './types.js';

export const ROOM_CODE_MIN_LEN = 3;
export const ROOM_CODE_MAX_LEN = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const ROOM_TITLE_MAX_LEN = 32;
export const WORLD_NAME_MAX_LEN = 32;
export const ROOM_DESC_MAX_LEN = 120;
export const ROOM_PASSWORD_MAX_LEN = 32;
export const ROOM_MIN_PLAYERS = 2;
export const ROOM_MAX_PLAYERS = 4;
export const ROOM_DEFAULT_MAX_PLAYERS = 4;
export const ROOM_IDLE_TIMEOUT_MS = 60_000;

export function sanitizeRoomCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, ROOM_CODE_MAX_LEN);
}

export function sanitizeWorldId(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
}

export function sanitizePlayerToken(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleaned.length < 12 || cleaned.length > 64) return '';
  return cleaned;
}

export function validateWorldName(
  raw: unknown
): { ok: true; name: string } | { ok: false; error: string } {
  const cleaned = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (!cleaned) {
    return { ok: false, error: '世界名称不能为空' };
  }
  if (cleaned.length > WORLD_NAME_MAX_LEN) {
    return { ok: false, error: `世界名称不能超过 ${WORLD_NAME_MAX_LEN} 个字符` };
  }
  return { ok: true, name: cleaned };
}

export function defaultWorldName(hostName?: string, fallbackCode?: string): string {
  const cleanedHost = String(hostName || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 10);
  if (cleanedHost) {
    return `${cleanedHost}的海域世界`.slice(0, WORLD_NAME_MAX_LEN);
  }
  if (fallbackCode) {
    return `漂流世界 #${fallbackCode}`.slice(0, WORLD_NAME_MAX_LEN);
  }
  return '新漂流世界';
}

export function generateRoomCode(existing?: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    }
    if (!existing || !existing.has(code)) return code;
  }
  let fallback = '';
  for (let i = 0; i < 6; i++) {
    fallback += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return fallback;
}

export function phaseToRoomStatus(phase: GamePhase): RoomStatus {
  if (phase === 'lobby') return 'waiting';
  if (phase === 'playing') return 'sailing';
  if (phase === 'gameover') return 'gameover';
  return 'victory';
}

export function getRoomStatusLabel(status: RoomStatus): string {
  switch (status) {
    case 'waiting':
      return '等待中';
    case 'sailing':
      return '航行中';
    case 'gameover':
      return '已失事';
    case 'victory':
      return '已通关';
  }
}

export function defaultRoomTitle(roomId: string, hostName?: string): string {
  const cleanedHost = String(hostName || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 10);
  if (cleanedHost) {
    return `${cleanedHost}的木筏`.slice(0, ROOM_TITLE_MAX_LEN);
  }
  return `漂流木筏 #${roomId}`.slice(0, ROOM_TITLE_MAX_LEN);
}

export interface ValidatedCreateRoomInput {
  roomId?: string;
  worldId?: string;
  worldName: string;
  playerToken?: string;
  title: string;
  description: string;
  password: string;
  maxPlayers: number;
  difficulty: DifficultyId;
  hostName: string;
  startImmediately: boolean;
}

export type CreateRoomValidationResult =
  | { ok: true; data: ValidatedCreateRoomInput }
  | { ok: false; code: RoomErrorCode; error: string };

export function validateCreateRoomInput(
  raw: CreateRoomRequest | null | undefined
): CreateRoomValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, code: 'INVALID_ROOM_CONFIG', error: '房间配置格式无效' };
  }

  let roomId: string | undefined;
  if (raw.roomId !== undefined && String(raw.roomId).trim() !== '') {
    const cleaned = sanitizeRoomCode(String(raw.roomId));
    if (cleaned.length < ROOM_CODE_MIN_LEN) {
      return {
        ok: false,
        code: 'INVALID_ROOM_CONFIG',
        error: `房间号需为 ${ROOM_CODE_MIN_LEN}-${ROOM_CODE_MAX_LEN} 位字母或数字`,
      };
    }
    roomId = cleaned;
  }

  let worldId: string | undefined;
  if (raw.worldId !== undefined && String(raw.worldId).trim() !== '') {
    const cleaned = sanitizeWorldId(String(raw.worldId));
    if (!cleaned) {
      return {
        ok: false,
        code: 'WORLD_NOT_FOUND',
        error: '世界存档 ID 格式无效',
      };
    }
    worldId = cleaned;
  }

  const rawWorldName =
    raw.worldName === undefined
      ? ''
      : String(raw.worldName).replace(/[\r\n\t]+/g, ' ').trim();
  if (rawWorldName.length > WORLD_NAME_MAX_LEN) {
    return {
      ok: false,
      code: 'INVALID_WORLD_NAME',
      error: `世界名称不能超过 ${WORLD_NAME_MAX_LEN} 个字符`,
    };
  }

  let playerToken: string | undefined;
  if (raw.playerToken !== undefined && String(raw.playerToken).trim() !== '') {
    const cleaned = sanitizePlayerToken(String(raw.playerToken));
    if (cleaned) playerToken = cleaned;
  }

  const rawTitle = raw.title === undefined ? '' : String(raw.title).replace(/[\r\n\t]+/g, ' ').trim();
  if (rawTitle.length > ROOM_TITLE_MAX_LEN) {
    return {
      ok: false,
      code: 'INVALID_ROOM_CONFIG',
      error: `房间标题不能超过 ${ROOM_TITLE_MAX_LEN} 个字符`,
    };
  }

  const rawDesc =
    raw.description === undefined ? '' : String(raw.description).replace(/[\r\n\t]+/g, ' ').trim();
  if (rawDesc.length > ROOM_DESC_MAX_LEN) {
    return {
      ok: false,
      code: 'INVALID_ROOM_CONFIG',
      error: `房间描述不能超过 ${ROOM_DESC_MAX_LEN} 个字符`,
    };
  }

  const rawPassword = raw.password === undefined || raw.password === null ? '' : String(raw.password);
  if (rawPassword.length > ROOM_PASSWORD_MAX_LEN) {
    return {
      ok: false,
      code: 'INVALID_ROOM_CONFIG',
      error: `房间密码不能超过 ${ROOM_PASSWORD_MAX_LEN} 个字符`,
    };
  }

  const maxPlayersRaw = raw.maxPlayers === undefined ? ROOM_DEFAULT_MAX_PLAYERS : Number(raw.maxPlayers);
  if (
    !Number.isInteger(maxPlayersRaw) ||
    maxPlayersRaw < ROOM_MIN_PLAYERS ||
    maxPlayersRaw > ROOM_MAX_PLAYERS
  ) {
    return {
      ok: false,
      code: 'INVALID_ROOM_CONFIG',
      error: `人数上限必须为 ${ROOM_MIN_PLAYERS} 到 ${ROOM_MAX_PLAYERS} 之间的整数`,
    };
  }

  const difficulty: DifficultyId =
    raw.difficulty === undefined ? 'normal' : (raw.difficulty as DifficultyId);
  if (!DIFFICULTY_ORDER.includes(difficulty)) {
    return {
      ok: false,
      code: 'INVALID_ROOM_CONFIG',
      error: '无效的游戏难度设置',
    };
  }

  const hostName = String(raw.hostName || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 12);

  return {
    ok: true,
    data: {
      roomId,
      worldId,
      worldName: rawWorldName,
      playerToken,
      title: rawTitle,
      description: rawDesc,
      password: rawPassword,
      maxPlayers: maxPlayersRaw,
      difficulty,
      hostName,
      startImmediately: Boolean(raw.startImmediately),
    },
  };
}
