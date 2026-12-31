import type { Db } from './db/database.js';
import { withTransaction } from './db/database.js';
import { maskEmail } from '../src/shared/account.js';
import {
  DIRECT_MESSAGE_PAGE_LIMIT,
  FRIEND_MESSAGE_MAX_LEN,
  FRIEND_REQUEST_NOTE_MAX_LEN,
  FRIEND_SEARCH_LIMIT,
  ROOM_INVITE_TTL_MS,
  sanitizeFriendText,
  type BlockedUserEntry,
  type DirectMessageEntry,
  type FriendRelationState,
  type FriendRequestEntry,
  type FriendSearchResult,
  type RoomInviteEntry,
} from '../src/shared/friends.js';

function pairOrder(a: number, b: number): [number, number] {
  return a < b ? [a, b] : [b, a];
}

export interface RawFriendRow {
  userId: string;
  displayName: string;
  charIndex: number;
  level: number;
  since: number;
  unreadCount: number;
  lastMessageAt: number | null;
  lastMessagePreview: string | null;
}

export class FriendStore {
  readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  userExists(userId: number): boolean {
    const row = this.db
      .prepare('SELECT id FROM users WHERE id = ? AND email_verified = 1')
      .get(userId) as { id: number } | undefined;
    return Boolean(row);
  }

  areFriends(a: number, b: number): boolean {
    const [ua, ub] = pairOrder(a, b);
    const row = this.db
      .prepare('SELECT 1 AS ok FROM friendships WHERE user_a = ? AND user_b = ?')
      .get(ua, ub) as { ok: number } | undefined;
    return Boolean(row);
  }

  isBlocked(blockerId: number, blockedId: number): boolean {
    const row = this.db
      .prepare('SELECT 1 AS ok FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?')
      .get(blockerId, blockedId) as { ok: number } | undefined;
    return Boolean(row);
  }

  isBlockedEitherWay(a: number, b: number): boolean {
    const row = this.db
      .prepare(
        'SELECT 1 AS ok FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1'
      )
      .get(a, b, b, a) as { ok: number } | undefined;
    return Boolean(row);
  }

  getRelation(viewerId: number, targetId: number): FriendRelationState {
    if (this.isBlocked(viewerId, targetId)) return 'blocked';
    if (this.isBlocked(targetId, viewerId)) return 'blocked_by';
    if (this.areFriends(viewerId, targetId)) return 'friend';
    const incoming = this.db
      .prepare(
        "SELECT 1 AS ok FROM friend_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending' LIMIT 1"
      )
      .get(targetId, viewerId) as { ok: number } | undefined;
    if (incoming) return 'incoming';
    const outgoing = this.db
      .prepare(
        "SELECT 1 AS ok FROM friend_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending' LIMIT 1"
      )
      .get(viewerId, targetId) as { ok: number } | undefined;
    if (outgoing) return 'outgoing';
    return 'none';
  }

  listFriendIds(userId: number): number[] {
    const rows = this.db
      .prepare(
        `SELECT CASE WHEN user_a = ? THEN user_b ELSE user_a END AS fid
           FROM friendships
          WHERE user_a = ? OR user_b = ?`
      )
      .all(userId, userId, userId) as Array<{ fid: number }>;
    return rows.map((r) => Number(r.fid));
  }

  searchUsers(viewerId: number, rawQuery: string, limit = FRIEND_SEARCH_LIMIT): Omit<FriendSearchResult, 'online' | 'presence'>[] {
    const q = rawQuery.trim();
    if (!q) return [];
    const safeLimit = Math.max(1, Math.min(30, Math.floor(limit)));
    const likePattern = `%${q.replace(/[%_]/g, '')}%`;
    const numericId = /^\d+$/.test(q) ? Number(q) : -1;

    const rows = this.db
      .prepare(
        `SELECT u.id AS user_id, u.email, p.display_name, p.char_index, p.level
           FROM users u
           JOIN player_profiles p ON p.user_id = u.id
          WHERE u.email_verified = 1
            AND u.id != ?
            AND (u.id = ? OR LOWER(u.email) = LOWER(?) OR p.display_name LIKE ?)
          ORDER BY (CASE WHEN u.id = ? OR LOWER(u.email) = LOWER(?) THEN 0 ELSE 1 END), p.level DESC, u.id ASC
          LIMIT ?`
      )
      .all(viewerId, numericId, q, likePattern, numericId, q, safeLimit) as Array<{
      user_id: number;
      email: string;
      display_name: string;
      char_index: number;
      level: number;
    }>;

    return rows.map((r) => ({
      userId: String(r.user_id),
      displayName: r.display_name,
      charIndex: Number(r.char_index),
      level: Number(r.level),
      emailMasked: maskEmail(r.email),
      relation: this.getRelation(viewerId, Number(r.user_id)),
    }));
  }

  sendFriendRequest(
    fromId: number,
    toId: number,
    rawMessage = '',
    now = Date.now()
  ):
    | { ok: true; autoAccepted: boolean; requestId: number }
    | { ok: false; code: string; error: string } {
    if (fromId === toId) {
      return { ok: false, code: 'SELF_REQUEST', error: '不能添加自己为好友' };
    }
    if (!this.userExists(toId)) {
      return { ok: false, code: 'USER_NOT_FOUND', error: '目标玩家不存在或尚未验证账号' };
    }
    if (this.isBlocked(fromId, toId)) {
      return { ok: false, code: 'BLOCKED', error: '你已拉黑该玩家，请先解除拉黑' };
    }
    if (this.isBlocked(toId, fromId)) {
      return { ok: false, code: 'BLOCKED_BY', error: '无法向该玩家发送好友申请' };
    }
    if (this.areFriends(fromId, toId)) {
      return { ok: false, code: 'ALREADY_FRIENDS', error: '你们已经是好友了' };
    }

    const message = sanitizeFriendText(rawMessage, FRIEND_REQUEST_NOTE_MAX_LEN);

    return withTransaction(this.db, () => {
      // If the other player already sent us a pending request, accept it immediately!
      const reciprocal = this.db
        .prepare(
          "SELECT id FROM friend_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending' LIMIT 1"
        )
        .get(toId, fromId) as { id: number } | undefined;
      if (reciprocal) {
        const [ua, ub] = pairOrder(fromId, toId);
        this.db
          .prepare('INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?)')
          .run(ua, ub, now);
        this.db
          .prepare("UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE id = ?")
          .run(now, Number(reciprocal.id));
        return { ok: true as const, autoAccepted: true, requestId: Number(reciprocal.id) };
      }

      const existing = this.db
        .prepare(
          "SELECT id FROM friend_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending' LIMIT 1"
        )
        .get(fromId, toId) as { id: number } | undefined;
      if (existing) {
        return { ok: false as const, code: 'ALREADY_REQUESTED', error: '已发送过好友申请，请等待对方处理' };
      }

      const info = this.db
        .prepare(
          `INSERT INTO friend_requests (from_user_id, to_user_id, message, status, created_at, updated_at)
           VALUES (?, ?, ?, 'pending', ?, ?)`
        )
        .run(fromId, toId, message, now, now);
      return { ok: true as const, autoAccepted: false, requestId: Number(info.lastInsertRowid) };
    });
  }

  respondFriendRequest(
    userId: number,
    requestId: number,
    action: 'accept' | 'reject' | 'cancel',
    now = Date.now()
  ):
    | { ok: true; fromUserId: number; toUserId: number; status: 'accepted' | 'rejected' | 'cancelled' }
    | { ok: false; code: string; error: string } {
    return withTransaction(this.db, () => {
      const row = this.db
        .prepare('SELECT id, from_user_id, to_user_id, status FROM friend_requests WHERE id = ?')
        .get(requestId) as
        | { id: number; from_user_id: number; to_user_id: number; status: string }
        | undefined;
      if (!row || row.status !== 'pending') {
        return { ok: false as const, code: 'REQUEST_NOT_FOUND', error: '好友申请不存在或已处理' };
      }
      const fromId = Number(row.from_user_id);
      const toId = Number(row.to_user_id);

      if (action === 'cancel') {
        if (fromId !== userId) {
          return { ok: false as const, code: 'FORBIDDEN', error: '只能撤回自己发出的申请' };
        }
        this.db
          .prepare("UPDATE friend_requests SET status = 'cancelled', updated_at = ? WHERE id = ?")
          .run(now, requestId);
        return { ok: true as const, fromUserId: fromId, toUserId: toId, status: 'cancelled' as const };
      }

      if (toId !== userId) {
        return { ok: false as const, code: 'FORBIDDEN', error: '无权处理该好友申请' };
      }
      if (action === 'reject') {
        this.db
          .prepare("UPDATE friend_requests SET status = 'rejected', updated_at = ? WHERE id = ?")
          .run(now, requestId);
        return { ok: true as const, fromUserId: fromId, toUserId: toId, status: 'rejected' as const };
      }

      // Accept
      if (this.isBlockedEitherWay(fromId, toId)) {
        this.db
          .prepare("UPDATE friend_requests SET status = 'rejected', updated_at = ? WHERE id = ?")
          .run(now, requestId);
        return { ok: false as const, code: 'BLOCKED', error: '存在拉黑关系，无法成为好友' };
      }
      const [ua, ub] = pairOrder(fromId, toId);
      this.db
        .prepare('INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?)')
        .run(ua, ub, now);
      this.db
        .prepare("UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE id = ?")
        .run(now, requestId);
      // Close any opposite pending request cleanly
      this.db
        .prepare(
          "UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'"
        )
        .run(now, toId, fromId);
      return { ok: true as const, fromUserId: fromId, toUserId: toId, status: 'accepted' as const };
    });
  }

  removeFriend(userId: number, friendId: number): boolean {
    const [ua, ub] = pairOrder(userId, friendId);
    const info = this.db
      .prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?')
      .run(ua, ub);
    return Number(info.changes) > 0;
  }

  blockUser(userId: number, targetId: number, now = Date.now()): { ok: true } | { ok: false; error: string } {
    if (userId === targetId) {
      return { ok: false, error: '不能拉黑自己' };
    }
    if (!this.userExists(targetId)) {
      return { ok: false, error: '目标玩家不存在' };
    }
    withTransaction(this.db, () => {
      this.db
        .prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)')
        .run(userId, targetId, now);
      const [ua, ub] = pairOrder(userId, targetId);
      this.db.prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?').run(ua, ub);
      this.db
        .prepare(
          `UPDATE friend_requests
              SET status = 'cancelled', updated_at = ?
            WHERE status = 'pending'
              AND ((from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?))`
        )
        .run(now, userId, targetId, targetId, userId);
      this.db
        .prepare(
          `UPDATE room_invites
              SET status = 'declined'
            WHERE status = 'pending'
              AND ((from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?))`
        )
        .run(userId, targetId, targetId, userId);
    });
    return { ok: true };
  }

  unblockUser(userId: number, targetId: number): boolean {
    const info = this.db
      .prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?')
      .run(userId, targetId);
    return Number(info.changes) > 0;
  }

  listFriends(userId: number): RawFriendRow[] {
    const rows = this.db
      .prepare(
        `SELECT p.user_id, p.display_name, p.char_index, p.level, f.created_at AS since
           FROM friendships f
           JOIN player_profiles p
             ON p.user_id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
          WHERE f.user_a = ? OR f.user_b = ?
          ORDER BY p.display_name COLLATE NOCASE ASC`
      )
      .all(userId, userId, userId) as Array<{
      user_id: number;
      display_name: string;
      char_index: number;
      level: number;
      since: number;
    }>;

    const unreadRows = this.db
      .prepare(
        `SELECT from_user_id, COUNT(*) AS cnt
           FROM direct_messages
          WHERE to_user_id = ? AND read_at IS NULL
          GROUP BY from_user_id`
      )
      .all(userId) as Array<{ from_user_id: number; cnt: number }>;
    const unreadMap = new Map<number, number>();
    for (const r of unreadRows) {
      unreadMap.set(Number(r.from_user_id), Number(r.cnt));
    }

    const lastStmt = this.db.prepare(
      `SELECT content, created_at
         FROM direct_messages
        WHERE (from_user_id = ? AND to_user_id = ?)
           OR (from_user_id = ? AND to_user_id = ?)
        ORDER BY id DESC
        LIMIT 1`
    );

    return rows.map((r) => {
      const fid = Number(r.user_id);
      const last = lastStmt.get(userId, fid, fid, userId) as
        | { content: string; created_at: number }
        | undefined;
      return {
        userId: String(fid),
        displayName: r.display_name,
        charIndex: Number(r.char_index),
        level: Number(r.level),
        since: Number(r.since),
        unreadCount: unreadMap.get(fid) ?? 0,
        lastMessageAt: last ? Number(last.created_at) : null,
        lastMessagePreview: last ? last.content.slice(0, 48) : null,
      };
    });
  }

  listRequests(userId: number): {
    incoming: FriendRequestEntry[];
    outgoing: FriendRequestEntry[];
  } {
    const incomingRows = this.db
      .prepare(
        `SELECT r.id, r.from_user_id AS uid, r.message, r.created_at,
                p.display_name, p.char_index, p.level
           FROM friend_requests r
           JOIN player_profiles p ON p.user_id = r.from_user_id
          WHERE r.to_user_id = ? AND r.status = 'pending'
          ORDER BY r.created_at DESC`
      )
      .all(userId) as Array<{
      id: number;
      uid: number;
      message: string;
      created_at: number;
      display_name: string;
      char_index: number;
      level: number;
    }>;

    const outgoingRows = this.db
      .prepare(
        `SELECT r.id, r.to_user_id AS uid, r.message, r.created_at,
                p.display_name, p.char_index, p.level
           FROM friend_requests r
           JOIN player_profiles p ON p.user_id = r.to_user_id
          WHERE r.from_user_id = ? AND r.status = 'pending'
          ORDER BY r.created_at DESC`
      )
      .all(userId) as Array<{
      id: number;
      uid: number;
      message: string;
      created_at: number;
      display_name: string;
      char_index: number;
      level: number;
    }>;

    return {
      incoming: incomingRows.map((r) => ({
        id: Number(r.id),
        direction: 'incoming',
        userId: String(r.uid),
        displayName: r.display_name,
        charIndex: Number(r.char_index),
        level: Number(r.level),
        message: r.message,
        createdAt: Number(r.created_at),
      })),
      outgoing: outgoingRows.map((r) => ({
        id: Number(r.id),
        direction: 'outgoing',
        userId: String(r.uid),
        displayName: r.display_name,
        charIndex: Number(r.char_index),
        level: Number(r.level),
        message: r.message,
        createdAt: Number(r.created_at),
      })),
    };
  }

  listBlocked(userId: number): BlockedUserEntry[] {
    const rows = this.db
      .prepare(
        `SELECT b.blocked_id AS uid, b.created_at, p.display_name, p.char_index
           FROM user_blocks b
           JOIN player_profiles p ON p.user_id = b.blocked_id
          WHERE b.blocker_id = ?
          ORDER BY b.created_at DESC`
      )
      .all(userId) as Array<{
      uid: number;
      created_at: number;
      display_name: string;
      char_index: number;
    }>;
    return rows.map((r) => ({
      userId: String(r.uid),
      displayName: r.display_name,
      charIndex: Number(r.char_index),
      blockedAt: Number(r.created_at),
    }));
  }

  sendDirectMessage(
    fromId: number,
    toId: number,
    rawContent: unknown,
    now = Date.now()
  ): { ok: true; message: DirectMessageEntry } | { ok: false; code: string; error: string } {
    if (!this.areFriends(fromId, toId)) {
      return { ok: false, code: 'NOT_FRIENDS', error: '只能向好友发送私聊消息' };
    }
    if (this.isBlockedEitherWay(fromId, toId)) {
      return { ok: false, code: 'BLOCKED', error: '无法发送消息，存在拉黑关系' };
    }
    const content = sanitizeFriendText(rawContent, FRIEND_MESSAGE_MAX_LEN);
    if (!content) {
      return { ok: false, code: 'EMPTY_MESSAGE', error: '消息内容不能为空' };
    }
    const info = this.db
      .prepare(
        `INSERT INTO direct_messages (from_user_id, to_user_id, content, created_at, read_at)
         VALUES (?, ?, ?, ?, NULL)`
      )
      .run(fromId, toId, content, now);
    return {
      ok: true,
      message: {
        id: Number(info.lastInsertRowid),
        fromUserId: String(fromId),
        toUserId: String(toId),
        content,
        createdAt: now,
        readAt: null,
      },
    };
  }

  listDirectMessages(
    userId: number,
    peerId: number,
    limit = DIRECT_MESSAGE_PAGE_LIMIT,
    beforeId?: number
  ): DirectMessageEntry[] {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = (
      beforeId && Number.isFinite(beforeId)
        ? this.db
            .prepare(
              `SELECT id, from_user_id, to_user_id, content, created_at, read_at
                 FROM direct_messages
                WHERE ((from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?))
                  AND id < ?
                ORDER BY id DESC
                LIMIT ?`
            )
            .all(userId, peerId, peerId, userId, Math.floor(beforeId), safeLimit)
        : this.db
            .prepare(
              `SELECT id, from_user_id, to_user_id, content, created_at, read_at
                 FROM direct_messages
                WHERE (from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?)
                ORDER BY id DESC
                LIMIT ?`
            )
            .all(userId, peerId, peerId, userId, safeLimit)
    ) as Array<{
      id: number;
      from_user_id: number;
      to_user_id: number;
      content: string;
      created_at: number;
      read_at: number | null;
    }>;

    return rows.reverse().map((r) => ({
      id: Number(r.id),
      fromUserId: String(r.from_user_id),
      toUserId: String(r.to_user_id),
      content: r.content,
      createdAt: Number(r.created_at),
      readAt: r.read_at === null ? null : Number(r.read_at),
    }));
  }

  markDirectMessagesRead(userId: number, peerId: number, now = Date.now()): number {
    const info = this.db
      .prepare(
        `UPDATE direct_messages
            SET read_at = ?
          WHERE to_user_id = ? AND from_user_id = ? AND read_at IS NULL`
      )
      .run(now, userId, peerId);
    return Number(info.changes);
  }

  createRoomInvite(
    fromId: number,
    toId: number,
    roomCode: string,
    roomTitle: string,
    now = Date.now(),
    ttlMs = ROOM_INVITE_TTL_MS
  ): { ok: true; inviteId: number; expiresAt: number } | { ok: false; code: string; error: string } {
    if (!this.areFriends(fromId, toId)) {
      return { ok: false, code: 'NOT_FRIENDS', error: '只能邀请好友加入房间' };
    }
    if (this.isBlockedEitherWay(fromId, toId)) {
      return { ok: false, code: 'BLOCKED', error: '存在拉黑关系，无法发送房间邀请' };
    }
    const expiresAt = now + ttlMs;
    const id = withTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE room_invites
              SET status = 'expired'
            WHERE from_user_id = ? AND to_user_id = ? AND room_code = ? AND status = 'pending'`
        )
        .run(fromId, toId, roomCode);
      const info = this.db
        .prepare(
          `INSERT INTO room_invites (from_user_id, to_user_id, room_code, room_title, status, created_at, expires_at)
           VALUES (?, ?, ?, ?, 'pending', ?, ?)`
        )
        .run(fromId, toId, roomCode, roomTitle.slice(0, 60), now, expiresAt);
      return Number(info.lastInsertRowid);
    });
    return { ok: true, inviteId: id, expiresAt };
  }

  getRoomInvite(inviteId: number): {
    id: number;
    fromUserId: number;
    toUserId: number;
    roomCode: string;
    roomTitle: string;
    status: 'pending' | 'accepted' | 'declined' | 'expired';
    createdAt: number;
    expiresAt: number;
  } | null {
    const r = this.db
      .prepare(
        `SELECT id, from_user_id, to_user_id, room_code, room_title, status, created_at, expires_at
           FROM room_invites
          WHERE id = ?`
      )
      .get(inviteId) as
      | {
          id: number;
          from_user_id: number;
          to_user_id: number;
          room_code: string;
          room_title: string;
          status: string;
          created_at: number;
          expires_at: number;
        }
      | undefined;
    if (!r) return null;
    return {
      id: Number(r.id),
      fromUserId: Number(r.from_user_id),
      toUserId: Number(r.to_user_id),
      roomCode: r.room_code,
      roomTitle: r.room_title,
      status: r.status as 'pending' | 'accepted' | 'declined' | 'expired',
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
    };
  }

  updateRoomInviteStatus(
    inviteId: number,
    status: 'accepted' | 'declined' | 'expired'
  ): void {
    this.db.prepare('UPDATE room_invites SET status = ? WHERE id = ?').run(status, inviteId);
  }

  listPendingInvites(
    userId: number,
    now = Date.now(),
    enrich?: (roomCode: string) => Pick<RoomInviteEntry, 'roomStatus' | 'playerCount' | 'maxPlayers' | 'hasPassword' | 'roomTitle'>
  ): RoomInviteEntry[] {
    // Expire outdated invites lazily
    this.db
      .prepare("UPDATE room_invites SET status = 'expired' WHERE to_user_id = ? AND status = 'pending' AND expires_at <= ?")
      .run(userId, now);

    const rows = this.db
      .prepare(
        `SELECT i.id, i.from_user_id, i.to_user_id, i.room_code, i.room_title,
                i.status, i.created_at, i.expires_at,
                p.display_name, p.char_index
           FROM room_invites i
           JOIN player_profiles p ON p.user_id = i.from_user_id
          WHERE i.to_user_id = ? AND i.status = 'pending' AND i.expires_at > ?
          ORDER BY i.created_at DESC`
      )
      .all(userId, now) as Array<{
      id: number;
      from_user_id: number;
      to_user_id: number;
      room_code: string;
      room_title: string;
      status: string;
      created_at: number;
      expires_at: number;
      display_name: string;
      char_index: number;
    }>;

    return rows.map((r) => {
      const meta = enrich
        ? enrich(r.room_code)
        : {
            roomStatus: 'missing' as const,
            playerCount: 0,
            maxPlayers: 4,
            hasPassword: false,
            roomTitle: r.room_title,
          };
      return {
        id: Number(r.id),
        fromUserId: String(r.from_user_id),
        fromDisplayName: r.display_name,
        fromCharIndex: Number(r.char_index),
        toUserId: String(r.to_user_id),
        roomCode: r.room_code,
        roomTitle: meta.roomTitle || r.room_title,
        status: r.status as RoomInviteEntry['status'],
        roomStatus: meta.roomStatus,
        playerCount: meta.playerCount,
        maxPlayers: meta.maxPlayers,
        hasPassword: meta.hasPassword,
        createdAt: Number(r.created_at),
        expiresAt: Number(r.expires_at),
      };
    });
  }
}
