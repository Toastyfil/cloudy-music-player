// The account and sync API.
import { apiOrigin } from '@/shared/api/client';
//
// The desktop app talks to its bundled service on loopback; a hosted instance
// serves the same routes on its own origin, so a browser build uses `/api/cloud`
// and never needs a proxy.

export type CloudUser = {
  id: string;
  handle: string;
  name: string;
  avatar: string | null;
  createdAt: number;
};

export type SyncItem = { value: unknown; updated: number };

const TOKEN_KEY = 'cloudy:cloud:token';
const USER_KEY = 'cloudy:cloud:user';

function base(): string {
  if (typeof window === 'undefined') return 'http://127.0.0.1:3456/cloud';
  // Same origin the catalog client resolved at boot, so a port change needs no
  // second location.
  return window.cloudy ? `${apiOrigin()}/cloud` : '/api/cloud';
}

export class CloudError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function cloudToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setCloudToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked */
  }
}

export function cachedUser(): CloudUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as CloudUser) : null;
  } catch {
    return null;
  }
}

export function setCachedUser(user: CloudUser | null) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    /* storage blocked */
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = cloudToken();
  const res = await fetch(`${base()}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* keep the status message */
    }
    throw new CloudError(message, res.status);
  }
  return (await res.json()) as T;
}

export const cloudApi = {
  config: () => call<{ ok: boolean; accounts: number; invites: string | null }>('/config'),

  async register(input: { handle: string; name?: string; password: string; invite?: string }) {
    const result = await call<{ token: string; user: CloudUser }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setCloudToken(result.token);
    setCachedUser(result.user);
    return result.user;
  },

  async login(input: { handle: string; password: string }) {
    const result = await call<{ token: string; user: CloudUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setCloudToken(result.token);
    setCachedUser(result.user);
    return result.user;
  },

  async logout() {
    try {
      await call<{ ok: boolean }>('/auth/logout', { method: 'POST' });
    } catch {
      /* a dead session is as good as a signed-out one */
    }
    setCloudToken(null);
    setCachedUser(null);
  },

  async me() {
    const result = await call<{ user: CloudUser }>('/me');
    setCachedUser(result.user);
    return result.user;
  },

  async updateMe(patch: { name?: string; avatar?: string | null }) {
    const result = await call<{ user: CloudUser }>('/me', { method: 'PATCH', body: JSON.stringify(patch) });
    setCachedUser(result.user);
    return result.user;
  },

  pull: (since = 0) => call<{ items: Record<string, SyncItem>; updatedAt: number }>(`/sync?since=${since}`),

  push: (items: { key: string; value: unknown; updated: number }[]) =>
    call<{ ok: boolean; saved: number; updatedAt: number }>('/sync', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  clearKey: (key: string) => call<{ ok: boolean }>(`/sync/${encodeURIComponent(key)}`, { method: 'DELETE' }),

  share: (name: string, tracks: unknown[]) =>
    call<{ share: { id: string; name: string; count: number }; url: string }>('/shares', {
      method: 'POST',
      body: JSON.stringify({ name, tracks }),
    }),

  shareInfo: (id: string) =>
    call<{ id: string; name: string; tracks: unknown[]; createdAt: number }>(`/shares/${encodeURIComponent(id)}`),
};
