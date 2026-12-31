import type {
  DirectMessageEntry,
  FriendSearchResult,
  FriendsSnapshot,
} from '../../shared/friends.js';

export interface FriendsApiFailure {
  ok: false;
  code?: string;
  error: string;
}

async function authFetch(
  path: string,
  token: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const resp = await fetch(path, { ...init, headers });
  let data: Record<string, unknown> = {};
  try {
    const parsed = (await resp.json()) as unknown;
    if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
  } catch {
    data = {};
  }
  return { ok: resp.ok && Boolean(data.ok), status: resp.status, data };
}

export async function fetchFriendsSnapshot(
  token: string
): Promise<({ ok: true } & FriendsSnapshot) | FriendsApiFailure> {
  try {
    const r = await authFetch('/api/friends', token, { method: 'GET' });
    if (!r.ok) {
      return { ok: false, code: String(r.data.code ?? ''), error: String(r.data.error ?? '获取好友列表失败') };
    }
    return {
      ok: true,
      friends: (r.data.friends as FriendsSnapshot['friends']) ?? [],
      incomingRequests: (r.data.incomingRequests as FriendsSnapshot['incomingRequests']) ?? [],
      outgoingRequests: (r.data.outgoingRequests as FriendsSnapshot['outgoingRequests']) ?? [],
      blocked: (r.data.blocked as FriendsSnapshot['blocked']) ?? [],
      pendingInvites: (r.data.pendingInvites as FriendsSnapshot['pendingInvites']) ?? [],
      totalUnread: Number(r.data.totalUnread ?? 0),
    };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function searchFriendsApi(
  token: string,
  query: string
): Promise<{ ok: true; results: FriendSearchResult[] } | FriendsApiFailure> {
  try {
    const r = await authFetch(`/api/friends/search?q=${encodeURIComponent(query.trim())}`, token, {
      method: 'GET',
    });
    if (!r.ok) {
      return { ok: false, error: String(r.data.error ?? '搜索玩家失败') };
    }
    return { ok: true, results: (r.data.results as FriendSearchResult[]) ?? [] };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function sendFriendRequestApi(
  token: string,
  targetUserId: string,
  message = ''
): Promise<{ ok: true; autoAccepted: boolean; requestId: number } | FriendsApiFailure> {
  try {
    const r = await authFetch('/api/friends/requests', token, {
      method: 'POST',
      body: JSON.stringify({ targetUserId, message }),
    });
    if (!r.ok) {
      return { ok: false, code: String(r.data.code ?? ''), error: String(r.data.error ?? '发送申请失败') };
    }
    return {
      ok: true,
      autoAccepted: Boolean(r.data.autoAccepted),
      requestId: Number(r.data.requestId ?? 0),
    };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function respondFriendRequestApi(
  token: string,
  requestId: number,
  action: 'accept' | 'reject' | 'cancel'
): Promise<{ ok: true; status: string } | FriendsApiFailure> {
  try {
    const r = await authFetch(`/api/friends/requests/${requestId}/respond`, token, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    if (!r.ok) {
      return { ok: false, error: String(r.data.error ?? '处理好友申请失败') };
    }
    return { ok: true, status: String(r.data.status ?? '') };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function removeFriendApi(
  token: string,
  userId: string
): Promise<{ ok: true } | FriendsApiFailure> {
  try {
    const r = await authFetch(`/api/friends/${encodeURIComponent(userId)}`, token, {
      method: 'DELETE',
    });
    if (!r.ok) return { ok: false, error: String(r.data.error ?? '删除好友失败') };
    return { ok: true };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function blockUserApi(
  token: string,
  userId: string
): Promise<{ ok: true } | FriendsApiFailure> {
  try {
    const r = await authFetch(`/api/friends/${encodeURIComponent(userId)}/block`, token, {
      method: 'POST',
    });
    if (!r.ok) return { ok: false, error: String(r.data.error ?? '拉黑失败') };
    return { ok: true };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function unblockUserApi(
  token: string,
  userId: string
): Promise<{ ok: true } | FriendsApiFailure> {
  try {
    const r = await authFetch(`/api/friends/${encodeURIComponent(userId)}/block`, token, {
      method: 'DELETE',
    });
    if (!r.ok) return { ok: false, error: String(r.data.error ?? '解除拉黑失败') };
    return { ok: true };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function fetchDirectMessagesApi(
  token: string,
  peerUserId: string,
  limit = 60
): Promise<{ ok: true; messages: DirectMessageEntry[] } | FriendsApiFailure> {
  try {
    const r = await authFetch(
      `/api/friends/${encodeURIComponent(peerUserId)}/messages?limit=${limit}`,
      token,
      { method: 'GET' }
    );
    if (!r.ok) return { ok: false, error: String(r.data.error ?? '加载私聊记录失败') };
    return { ok: true, messages: (r.data.messages as DirectMessageEntry[]) ?? [] };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function sendDirectMessageApi(
  token: string,
  peerUserId: string,
  content: string
): Promise<{ ok: true; message: DirectMessageEntry } | FriendsApiFailure> {
  try {
    const r = await authFetch(`/api/friends/${encodeURIComponent(peerUserId)}/messages`, token, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
    if (!r.ok) return { ok: false, error: String(r.data.error ?? '发送消息失败') };
    return { ok: true, message: r.data.message as DirectMessageEntry };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function sendRoomInviteApi(
  token: string,
  targetUserId: string,
  roomCode: string
): Promise<{ ok: true; inviteId: number; roomCode: string } | FriendsApiFailure> {
  try {
    const r = await authFetch(`/api/friends/${encodeURIComponent(targetUserId)}/invite`, token, {
      method: 'POST',
      body: JSON.stringify({ roomCode }),
    });
    if (!r.ok) return { ok: false, code: String(r.data.code ?? ''), error: String(r.data.error ?? '发送邀请失败') };
    return {
      ok: true,
      inviteId: Number(r.data.inviteId ?? 0),
      roomCode: String(r.data.roomCode ?? roomCode),
    };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}

export async function respondRoomInviteApi(
  token: string,
  inviteId: number,
  action: 'accept' | 'decline'
): Promise<
  | { ok: true; status: 'accepted'; roomCode: string; roomTitle: string; hasPassword: boolean }
  | { ok: true; status: 'declined' }
  | FriendsApiFailure
> {
  try {
    const r = await authFetch(`/api/friends/invites/${inviteId}/respond`, token, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    if (!r.ok) return { ok: false, code: String(r.data.code ?? ''), error: String(r.data.error ?? '处理邀请失败') };
    if (action === 'decline') return { ok: true, status: 'declined' };
    return {
      ok: true,
      status: 'accepted',
      roomCode: String(r.data.roomCode ?? ''),
      roomTitle: String(r.data.roomTitle ?? ''),
      hasPassword: Boolean(r.data.hasPassword),
    };
  } catch {
    return { ok: false, error: '无法连接服务器' };
  }
}
