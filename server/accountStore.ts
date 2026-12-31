import type { Db } from './db/database.js';
import {
  OptimisticLockError,
  retryOnOptimisticLock,
  withTransaction,
} from './db/database.js';
import type { AccountProfile, MatchSettlement } from '../src/shared/account.js';
import { levelForXp, xpRewardForMatch } from '../src/shared/account.js';

export interface RoomRecordInput {
  code: string;
  worldId: string;
  worldName: string;
  title: string;
  description: string;
  passwordHash: string | null;
  maxPlayers: number;
  difficulty: string;
  hostUserId: number;
  status: string;
  day: number;
  createdAt: number;
  updatedAt: number;
}

export interface RoomMemberInput {
  roomCode: string;
  userId: number;
  seatIndex: number;
  charIndex: number;
  displayName: string;
  isHost: boolean;
  connected: boolean;
  now: number;
}

export interface StoredRoom {
  code: string;
  worldId: string;
  worldName: string;
  title: string;
  description: string;
  passwordHash: string | null;
  maxPlayers: number;
  difficulty: string;
  hostUserId: number;
  status: string;
  day: number;
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
  version: number;
}

export interface StoredRoomMember {
  roomCode: string;
  userId: number;
  seatIndex: number;
  charIndex: number;
  displayName: string;
  isHost: boolean;
  connected: boolean;
  joinedAt: number;
  lastSeenAt: number;
  leftAt: number | null;
}

export interface StoredMatchRecord {
  id: number;
  roomCode: string;
  worldId: string;
  worldName: string;
  difficulty: string;
  outcome: string;
  dayReached: number;
  durationSec: number;
  endedAt: number;
  summary: Record<string, unknown>;
}

interface ProfileRow {
  user_id: number;
  display_name: string;
  char_index: number;
  level: number;
  xp: number;
  games_played: number;
  wins: number;
  best_day: number;
  total_play_sec: number;
  version: number;
  created_at: number;
  updated_at: number;
}

export type ProfileUpdateResult =
  | { ok: true; profile: AccountProfile }
  | { ok: false; code: 'PROFILE_VERSION_CONFLICT'; profile: AccountProfile | null };

function mapProfileRow(
  row: ProfileRow & { email: string; email_verified: number },
): AccountProfile {
  return {
    userId: String(row.user_id),
    email: row.email,
    emailVerified: Number(row.email_verified) === 1,
    displayName: row.display_name,
    charIndex: Number(row.char_index),
    level: Number(row.level),
    xp: Number(row.xp),
    gamesPlayed: Number(row.games_played),
    wins: Number(row.wins),
    bestDay: Number(row.best_day),
    totalPlaySec: Number(row.total_play_sec),
    version: Number(row.version),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export class AccountStore {
  readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  private loadProfileRow(userId: number): (ProfileRow & { email: string; email_verified: number }) | undefined {
    return this.db
      .prepare(
        `SELECT p.user_id, u.email, u.email_verified,
                p.display_name, p.char_index, p.level, p.xp, p.games_played, p.wins,
                p.best_day, p.total_play_sec, p.version, p.created_at, p.updated_at
           FROM player_profiles p
           JOIN users u ON u.id = p.user_id
          WHERE p.user_id = ?`
      )
      .get(userId) as (ProfileRow & { email: string; email_verified: number }) | undefined;
  }

  getProfile(userId: number | string): AccountProfile | null {
    const row = this.loadProfileRow(Number(userId));
    return row ? mapProfileRow(row) : null;
  }

  updateProfile(
    userId: number | string,
    patch: { displayName?: string; charIndex?: number },
    expectedVersion?: number,
    now = Date.now()
  ): ProfileUpdateResult {
    const uid = Number(userId);
    return retryOnOptimisticLock(() =>
      withTransaction(this.db, () => {
        const current = this.loadProfileRow(uid);
        if (!current) return { ok: false as const, code: 'PROFILE_VERSION_CONFLICT' as const, profile: null };
        if (expectedVersion !== undefined && Number(current.version) !== expectedVersion) {
          return {
            ok: false as const,
            code: 'PROFILE_VERSION_CONFLICT' as const,
            profile: mapProfileRow(current),
          };
        }
        const nextName = patch.displayName ?? current.display_name;
        const nextChar = patch.charIndex ?? Number(current.char_index);
        const nextVersion = Number(current.version) + 1;
        const info = this.db
          .prepare(
            `UPDATE player_profiles
                SET display_name = ?, char_index = ?, version = ?, updated_at = ?
              WHERE user_id = ? AND version = ?`
          )
          .run(nextName, nextChar, nextVersion, now, uid, Number(current.version));
        if (Number(info.changes) !== 1) {
          throw new OptimisticLockError('PROFILE_UPDATE_VERSION_RACE');
        }
        const updated = this.loadProfileRow(uid);
        if (!updated) throw new Error('PROFILE_MISSING_AFTER_UPDATE');
        return { ok: true as const, profile: mapProfileRow(updated) };
      })
    );
  }

  settleMatch(
    settlement: MatchSettlement,
    now = Date.now()
  ): { ok: true; matchId: number; profiles: AccountProfile[] } {
    const uniqueParticipants = new Map<string, MatchSettlement['participants'][number]>();
    for (const p of settlement.participants) {
      if (!p.userId) continue;
      if (!uniqueParticipants.has(p.userId)) uniqueParticipants.set(p.userId, p);
    }

    const matchId = retryOnOptimisticLock(() =>
      withTransaction(this.db, () => {
        const record = this.db
          .prepare(
            `INSERT INTO match_records
               (room_code, world_id, world_name, difficulty, outcome, day_reached, duration_sec,
                started_at, ended_at, summary_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            settlement.roomCode,
            settlement.worldId,
            settlement.worldName,
            settlement.difficulty,
            settlement.outcome,
            Math.max(1, Math.floor(settlement.dayReached)),
            Math.max(0, Math.floor(settlement.durationSec)),
            settlement.startedAt,
            settlement.endedAt,
            JSON.stringify({ participants: uniqueParticipants.size }),
            now
          );
        const newMatchId = Number(record.lastInsertRowid);

        for (const p of uniqueParticipants.values()) {
          const uid = Number(p.userId);
          const current = this.loadProfileRow(uid);
          if (!current) continue;
          const won = p.won || settlement.outcome === 'victory';
          const xpGained = xpRewardForMatch(p.dayReached, won);
          const nextXp = Number(current.xp) + xpGained;
          const nextLevel = levelForXp(nextXp);
          const nextVersion = Number(current.version) + 1;
          const info = this.db
            .prepare(
              `UPDATE player_profiles
                  SET xp = ?, level = ?, games_played = games_played + 1,
                      wins = wins + ?, best_day = MAX(best_day, ?),
                      total_play_sec = total_play_sec + ?, version = ?, updated_at = ?
                WHERE user_id = ? AND version = ?`
            )
            .run(
              nextXp,
              nextLevel,
              won ? 1 : 0,
              Math.max(1, Math.floor(p.dayReached)),
              Math.max(0, Math.floor(p.survivedSec)),
              nextVersion,
              now,
              uid,
              Number(current.version)
            );
          if (Number(info.changes) !== 1) {
            throw new OptimisticLockError('PROFILE_SETTLE_VERSION_RACE');
          }
          this.db
            .prepare(
              `INSERT INTO match_participants
                 (match_id, user_id, display_name, char_index, result, day_reached, survived_sec, xp_gained)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(match_id, user_id) DO UPDATE SET
                 display_name = excluded.display_name,
                 char_index = excluded.char_index,
                 result = excluded.result,
                 day_reached = excluded.day_reached,
                 survived_sec = excluded.survived_sec,
                 xp_gained = excluded.xp_gained`
            )
            .run(
              newMatchId,
              uid,
              p.displayName,
              p.charIndex,
              won ? 'win' : 'loss',
              Math.max(1, Math.floor(p.dayReached)),
              Math.max(0, Math.floor(p.survivedSec)),
              xpGained
            );
        }
        return newMatchId;
      })
    );

    const profiles: AccountProfile[] = [];
    for (const p of uniqueParticipants.values()) {
      const profile = this.getProfile(p.userId);
      if (profile) profiles.push(profile);
    }
    return { ok: true, matchId, profiles };
  }

  listMatchHistory(userId: number | string, limit = 20): StoredMatchRecord[] {
    const rows = this.db
      .prepare(
        `SELECT m.id, m.room_code, m.world_id, m.world_name, m.difficulty, m.outcome,
                m.day_reached, m.duration_sec, m.ended_at, m.summary_json
           FROM match_records m
           JOIN match_participants mp ON mp.match_id = m.id
          WHERE mp.user_id = ?
          ORDER BY m.id DESC
          LIMIT ?`
      )
      .all(Number(userId), Math.max(1, Math.min(100, limit))) as Array<{
      id: number;
      room_code: string;
      world_id: string;
      world_name: string;
      difficulty: string;
      outcome: string;
      day_reached: number;
      duration_sec: number;
      ended_at: number;
      summary_json: string;
    }>;
    return rows.map((r) => ({
      id: Number(r.id),
      roomCode: r.room_code,
      worldId: r.world_id,
      worldName: r.world_name,
      difficulty: r.difficulty,
      outcome: r.outcome,
      dayReached: Number(r.day_reached),
      durationSec: Number(r.duration_sec),
      endedAt: Number(r.ended_at),
      summary: safeParseSummary(r.summary_json),
    }));
  }

  saveRoom(record: RoomRecordInput): void {
    withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO rooms
             (code, world_id, world_name, title, description, password_hash, max_players,
              difficulty, host_user_id, status, day, created_at, updated_at, closed_at, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1)
           ON CONFLICT(code) DO UPDATE SET
             world_id = excluded.world_id,
             world_name = excluded.world_name,
             title = excluded.title,
             description = excluded.description,
             password_hash = excluded.password_hash,
             max_players = excluded.max_players,
             difficulty = excluded.difficulty,
             host_user_id = excluded.host_user_id,
             status = excluded.status,
             day = excluded.day,
             updated_at = excluded.updated_at,
             closed_at = NULL,
             version = rooms.version + 1`
        )
        .run(
          record.code,
          record.worldId,
          record.worldName,
          record.title,
          record.description,
          record.passwordHash,
          record.maxPlayers,
          record.difficulty,
          record.hostUserId,
          record.status,
          record.day,
          record.createdAt,
          record.updatedAt
        );
    });
  }

  getRoom(code: string): StoredRoom | null {
    const row = this.db
      .prepare('SELECT * FROM rooms WHERE code = ?')
      .get(code) as
      | {
          code: string;
          world_id: string;
          world_name: string;
          title: string;
          description: string;
          password_hash: string | null;
          max_players: number;
          difficulty: string;
          host_user_id: number;
          status: string;
          day: number;
          created_at: number;
          updated_at: number;
          closed_at: number | null;
          version: number;
        }
      | undefined;
    if (!row) return null;
    return {
      code: row.code,
      worldId: row.world_id,
      worldName: row.world_name,
      title: row.title,
      description: row.description,
      passwordHash: row.password_hash,
      maxPlayers: Number(row.max_players),
      difficulty: row.difficulty,
      hostUserId: Number(row.host_user_id),
      status: row.status,
      day: Number(row.day),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      closedAt: row.closed_at === null ? null : Number(row.closed_at),
      version: Number(row.version),
    };
  }

  updateRoomState(
    code: string,
    patch: { status?: string; day?: number; worldName?: string; title?: string; updatedAt: number }
  ): void {
    this.db
      .prepare(
        `UPDATE rooms
            SET status = COALESCE(?, status),
                day = COALESCE(?, day),
                world_name = COALESCE(?, world_name),
                title = COALESCE(?, title),
                updated_at = ?,
                version = version + 1
          WHERE code = ?`
      )
      .run(
        patch.status ?? null,
        patch.day ?? null,
        patch.worldName ?? null,
        patch.title ?? null,
        patch.updatedAt,
        code
      );
  }

  closeRoom(code: string, now = Date.now()): void {
    withTransaction(this.db, () => {
      this.db
        .prepare(
          'UPDATE rooms SET closed_at = COALESCE(closed_at, ?), updated_at = ?, version = version + 1 WHERE code = ?'
        )
        .run(now, now, code);
      this.db
        .prepare(
          'UPDATE room_members SET connected = 0, left_at = COALESCE(left_at, ?), last_seen_at = ? WHERE room_code = ?'
        )
        .run(now, now, code);
    });
  }

  upsertRoomMember(input: RoomMemberInput): void {
    this.db
      .prepare(
        `INSERT INTO room_members
           (room_code, user_id, seat_index, char_index, display_name, is_host, connected, joined_at, last_seen_at, left_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT(room_code, user_id) DO UPDATE SET
           seat_index = excluded.seat_index,
           char_index = excluded.char_index,
           display_name = excluded.display_name,
           is_host = excluded.is_host,
           connected = excluded.connected,
           last_seen_at = excluded.last_seen_at,
           left_at = NULL`
      )
      .run(
        input.roomCode,
        input.userId,
        input.seatIndex,
        input.charIndex,
        input.displayName,
        input.isHost ? 1 : 0,
        input.connected ? 1 : 0,
        input.now,
        input.now
      );
  }

  setMemberConnected(roomCode: string, userId: number, connected: boolean, now = Date.now()): void {
    this.db
      .prepare(
        'UPDATE room_members SET connected = ?, last_seen_at = ? WHERE room_code = ? AND user_id = ?'
      )
      .run(connected ? 1 : 0, now, roomCode, userId);
  }

  findRoomMember(roomCode: string, userId: number): StoredRoomMember | null {
    const row = this.db
      .prepare('SELECT * FROM room_members WHERE room_code = ? AND user_id = ?')
      .get(roomCode, userId) as
      | {
          room_code: string;
          user_id: number;
          seat_index: number;
          char_index: number;
          display_name: string;
          is_host: number;
          connected: number;
          joined_at: number;
          last_seen_at: number;
          left_at: number | null;
        }
      | undefined;
    if (!row) return null;
    return {
      roomCode: row.room_code,
      userId: Number(row.user_id),
      seatIndex: Number(row.seat_index),
      charIndex: Number(row.char_index),
      displayName: row.display_name,
      isHost: Number(row.is_host) === 1,
      connected: Number(row.connected) === 1,
      joinedAt: Number(row.joined_at),
      lastSeenAt: Number(row.last_seen_at),
      leftAt: row.left_at === null ? null : Number(row.left_at),
    };
  }

  listRoomMembers(roomCode: string): StoredRoomMember[] {
    const rows = this.db
      .prepare('SELECT * FROM room_members WHERE room_code = ? ORDER BY seat_index ASC')
      .all(roomCode) as Array<{
      room_code: string;
      user_id: number;
      seat_index: number;
      char_index: number;
      display_name: string;
      is_host: number;
      connected: number;
      joined_at: number;
      last_seen_at: number;
      left_at: number | null;
    }>;
    return rows.map((row) => ({
      roomCode: row.room_code,
      userId: Number(row.user_id),
      seatIndex: Number(row.seat_index),
      charIndex: Number(row.char_index),
      displayName: row.display_name,
      isHost: Number(row.is_host) === 1,
      connected: Number(row.connected) === 1,
      joinedAt: Number(row.joined_at),
      lastSeenAt: Number(row.last_seen_at),
      leftAt: row.left_at === null ? null : Number(row.left_at),
    }));
  }

  listOpenRoomsHostedBy(userId: number | string): Array<{ code: string; worldId: string }> {
    const rows = this.db
      .prepare('SELECT code, world_id FROM rooms WHERE host_user_id = ? AND closed_at IS NULL')
      .all(Number(userId)) as Array<{ code: string; world_id: string }>;
    return rows.map((r) => ({ code: r.code, worldId: r.world_id }));
  }
}

function safeParseSummary(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
