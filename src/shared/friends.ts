/**
 * Shared contracts for the account-bound friend system, direct messages,
 * presence sync, and room invites.
 */

export const FRIEND_MESSAGE_MAX_LEN = 240;
export const FRIEND_REQUEST_NOTE_MAX_LEN = 80;
export const ROOM_INVITE_TTL_MS = 5 * 60 * 1000;
export const FRIEND_SEARCH_LIMIT = 20;
export const DIRECT_MESSAGE_PAGE_LIMIT = 60;

export type FriendPresenceState = 'offline' | 'lobby' | 'playing';

export type FriendRelationState =
  | 'none'
  | 'friend'
  | 'incoming'
  | 'outgoing'
  | 'blocked'
  | 'blocked_by';

export interface FriendEntry {
  userId: string;
  displayName: string;
  charIndex: number;
  level: number;
  online: boolean;
  presence: FriendPresenceState;
  roomCode: string | null;
  roomTitle: string | null;
  unreadCount: number;
  lastMessageAt: number | null;
  lastMessagePreview: string | null;
  since: number;
}

export interface FriendRequestEntry {
  id: number;
  direction: 'incoming' | 'outgoing';
  userId: string;
  displayName: string;
  charIndex: number;
  level: number;
  message: string;
  createdAt: number;
}

export interface BlockedUserEntry {
  userId: string;
  displayName: string;
  charIndex: number;
  blockedAt: number;
}

export interface FriendSearchResult {
  userId: string;
  displayName: string;
  charIndex: number;
  level: number;
  emailMasked: string;
  relation: FriendRelationState;
  online: boolean;
  presence: FriendPresenceState;
}

export interface DirectMessageEntry {
  id: number;
  fromUserId: string;
  toUserId: string;
  content: string;
  createdAt: number;
  readAt: number | null;
}

export interface RoomInviteEntry {
  id: number;
  fromUserId: string;
  fromDisplayName: string;
  fromCharIndex: number;
  toUserId: string;
  roomCode: string;
  roomTitle: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  roomStatus: 'lobby' | 'playing' | 'closed' | 'missing';
  playerCount: number;
  maxPlayers: number;
  hasPassword: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface FriendsSnapshot {
  friends: FriendEntry[];
  incomingRequests: FriendRequestEntry[];
  outgoingRequests: FriendRequestEntry[];
  blocked: BlockedUserEntry[];
  pendingInvites: RoomInviteEntry[];
  totalUnread: number;
}

export function sanitizeFriendText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}
