import { CONTAINER_CONFIG, DIFFICULTY_CONFIGS } from '../gameConfig.js';
import type {
  CloudWorldMeta,
  DifficultyId,
  PlayerState,
  PlayerWorldSave,
  SaveFilePayload,
} from '../types.js';

export function validateSavePayload(raw: unknown): raw is SaveFilePayload {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<SaveFilePayload>;
  return (
    s.version === 2 &&
    typeof s.roomCode === 'string' &&
    typeof s.seed === 'number' &&
    Array.isArray(s.tiles) &&
    s.tiles.length > 0 &&
    Boolean(s.nav) &&
    Boolean(s.clock) &&
    Boolean(s.story)
  );
}

export function validatePlayerWorldSave(raw: unknown): raw is PlayerWorldSave {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Partial<PlayerWorldSave>;
  return (
    p.version === 1 &&
    typeof p.worldId === 'string' &&
    p.worldId.length > 0 &&
    typeof p.playerToken === 'string' &&
    p.playerToken.length > 0 &&
    Array.isArray(p.inventory) &&
    Boolean(p.equipment) &&
    typeof p.hp === 'number' &&
    typeof p.hunger === 'number' &&
    typeof p.thirst === 'number'
  );
}

export function validateCloudWorldMeta(raw: unknown): raw is CloudWorldMeta {
  if (!raw || typeof raw !== 'object') return false;
  const m = raw as Partial<CloudWorldMeta>;
  return (
    m.version === 1 &&
    typeof m.worldId === 'string' &&
    m.worldId.length > 0 &&
    typeof m.name === 'string' &&
    m.name.length > 0 &&
    typeof m.ownerToken === 'string' &&
    typeof m.day === 'number' &&
    typeof m.tileCount === 'number' &&
    typeof m.createdAt === 'number' &&
    typeof m.lastPlayedAt === 'number'
  );
}

/**
 * Official 5-difficulty death / give-up penalty resolver:
 * - creative / peaceful / easy: retain all inventory on respawn
 * - normal: teammates can carry to bed for zero-loss revive; giving up alone clears non-equipped backpack
 * - hard: cannot self-respawn; teammates must carry to bed (all downed = gameover)
 */
export function resolveGiveUpRespawn(
  p: PlayerState,
  difficulty: DifficultyId
): { ok: true; keptInventory: boolean } | { ok: false; reason: string } {
  const cfg = DIFFICULTY_CONFIGS[difficulty];
  if (!cfg.allowSelfRespawn) {
    return { ok: false, reason: '困难模式下无法自行放弃，请等待队友将你搬到床上救援！' };
  }

  let keptInventory = true;
  if (!cfg.keepInvOnGiveUp) {
    keptInventory = false;
    // Keep hotbar slot 0? Official Normal clears inventory on surrender respawn
    for (let i = 0; i < p.inventory.length; i++) {
      p.inventory[i] = null;
    }
    // Ensure inventory length stays valid
    if (p.inventory.length < CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS) {
      p.inventory.length = CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS;
    }
  }

  p.downed = false;
  p.reviveProgress = 0;
  p.hp = 60;
  p.hunger = Math.max(45, p.hunger);
  p.thirst = Math.max(45, p.thirst);
  p.oxygen = p.maxOxygen;
  p.diving = false;
  p.floor = 0;
  p.x = 0;
  p.z = 0;
  return { ok: true, keptInventory };
}
