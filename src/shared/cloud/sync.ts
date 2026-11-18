// Keeps the local store and the signed-in account in step.
//
// The browser build already writes everything to localStorage behind the same
// keys the desktop app uses (library, favorites, playlists, settings, queue).
// Sync therefore does not need a second data model: a key that changes is
// pushed, and on sign-in the server's newer keys are written back. Last write
// wins, by the timestamp kept in the local meta map.
import { cloudApi, cloudToken, cachedUser, setCachedUser, type CloudUser, type SyncItem } from './client';

const PREFIX = 'cloudy:';
const META_KEY = 'cloudy:cloud:meta';
const LOCAL_ONLY = new Set(['cloud:meta', 'cloud:token', 'cloud:user', 'cloud:hydrated']);

export type SyncState = {
  signedIn: boolean;
  user: CloudUser | null;
  phase: 'off' | 'idle' | 'syncing' | 'synced' | 'error';
  lastSync: number | null;
  error: string | null;
};

let state: SyncState = {
  signedIn: Boolean(cloudToken()),
  user: cachedUser(),
  phase: cloudToken() ? 'idle' : 'off',
  lastSync: null,
  error: null,
};

const listeners = new Set<(next: SyncState) => void>();

function emit(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener(state);
}

export function syncState() {
  return state;
}

export function onSyncState(listener: (next: SyncState) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function storageKey(key: string) {
  return PREFIX + key;
}

function readMeta(): Record<string, number> {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeMeta(meta: Record<string, number>) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    /* storage blocked */
  }
}

function localValue(key: string): unknown {
  try {
    const raw = localStorage.getItem(storageKey(key));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Write a remote value straight into the local store, without pushing it back. */
function applyRemote(key: string, value: unknown) {
  try {
    localStorage.setItem(storageKey(key), JSON.stringify(value));
  } catch {
    /* storage blocked */
  }
}

const dirty = new Map<string, number>();
let timer: number | null = null;

/** Called by the store shim after every local write, so the change reaches the account. */
export function queueCloudPush(key: string) {
  if (!state.signedIn || LOCAL_ONLY.has(key)) return;
  const updated = Date.now();
  dirty.set(key, updated);
  const meta = readMeta();
  meta[key] = updated;
  writeMeta(meta);
  if (timer !== null) return;
  timer = window.setTimeout(() => {
    timer = null;
    void flush();
  }, 1200);
}

async function flush() {
  if (!state.signedIn || !dirty.size) return;
  const batch = [...dirty.entries()].map(([key, updated]) => ({ key, value: localValue(key), updated }));
  dirty.clear();
  emit({ phase: 'syncing', error: null });
  try {
    const result = await cloudApi.push(batch);
    emit({ phase: 'synced', lastSync: result.updatedAt });
  } catch (error) {
    // Put the batch back so the next change (or "Sync now") retries it.
    for (const item of batch) dirty.set(item.key, item.updated);
    emit({ phase: 'error', error: error instanceof Error ? error.message : 'Sync failed' });
  }
}

/** Force a sync right now, pushing local changes and pulling newer remote ones. */
export async function syncNow() {
  if (!state.signedIn) return;
  await flush();
  await pullRemote();
}

let hydrating = false;

export async function pullRemote(): Promise<boolean> {
  if (!state.signedIn || hydrating) return false;
  hydrating = true;
  emit({ phase: 'syncing', error: null });
  try {
    const { items, updatedAt } = await cloudApi.pull();
    const meta = readMeta();
    let changed = false;
    for (const [key, entry] of Object.entries(items) as [string, SyncItem][]) {
      if (LOCAL_ONLY.has(key)) continue;
      if ((meta[key] ?? 0) >= entry.updated) continue;
      applyRemote(key, entry.value);
      meta[key] = entry.updated;
      changed = true;
    }
    writeMeta(meta);
    emit({ phase: 'synced', lastSync: updatedAt });
    return changed;
  } catch (error) {
    emit({ phase: 'error', error: error instanceof Error ? error.message : 'Could not reach the account' });
    return false;
  } finally {
    hydrating = false;
  }
}

/**
 * Runs once at startup. A fresh sign-in on a second device usually has data to
 * pull, and the stores already read localStorage by then, so a single guarded
 * reload shows it instead of leaving stale UI behind.
 */
export async function hydrateOnBoot() {
  if (!state.signedIn) return;
  try {
    const user = await cloudApi.me();
    emit({ signedIn: true, user });
  } catch {
    emit({ signedIn: false, user: null, phase: 'off' });
    setCachedUser(null);
    return;
  }
  const changed = await pullRemote();
  if (!changed) return;
  let reloaded = false;
  try {
    reloaded = sessionStorage.getItem('cloudy:cloud:reloaded') === '1';
    sessionStorage.setItem('cloudy:cloud:reloaded', '1');
  } catch {
    /* no session storage */
  }
  if (!reloaded) window.location.reload();
}

export async function signIn(handle: string, password: string) {
  const user = await cloudApi.login({ handle, password });
  emit({ signedIn: true, user, phase: 'idle', error: null });
  const changed = await pullRemote();
  if (changed) window.location.reload();
  return user;
}

export async function signUp(input: { handle: string; name?: string; password: string; invite?: string }) {
  const user = await cloudApi.register(input);
  emit({ signedIn: true, user, phase: 'idle', error: null });
  // The account is empty, so this device's library becomes the account's.
  const meta = readMeta();
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(PREFIX) || LOCAL_ONLY.has(key.slice(PREFIX.length))) continue;
    const plain = key.slice(PREFIX.length);
    meta[plain] = Date.now();
    dirty.set(plain, Date.now());
  }
  writeMeta(meta);
  await flush();
  return user;
}

export async function signOut() {
  await cloudApi.logout();
  emit({ signedIn: false, user: null, phase: 'off', lastSync: null, error: null });
}

export async function updateProfile(patch: { name?: string; avatar?: string | null }) {
  const user = await cloudApi.updateMe(patch);
  emit({ user });
  return user;
}

/* ------------------------------------------------------- account file ------ */

const BACKUP_KEYS = ['library', 'plays', 'favorites', 'favoriteArtists', 'favoriteAlbums', 'playlists', 'queue'];

/** Everything a player needs to be the same player somewhere else. */
export function exportAccountFile(user: CloudUser | null) {
  const data: Record<string, unknown> = {};
  for (const key of BACKUP_KEYS) {
    const value = localValue(key);
    if (value !== null) data[key] = value;
  }
  const settings = localValue('settings');
  if (settings) data.settings = settings;
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(`${PREFIX}playlist:`)) {
        const plain = key.slice(PREFIX.length);
        data[plain] = localValue(plain);
      }
    }
  } catch {
    /* storage blocked */
  }
  const payload = {
    format: 'cloudy-account',
    version: 1,
    exportedAt: new Date().toISOString(),
    account: user ? { handle: user.handle, name: user.name } : null,
    data,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `cloudy-account-${new Date().toISOString().slice(0, 10)}.rfacc.json`;
  link.click();
  URL.revokeObjectURL(url);
  return Object.keys(data).length;
}

/** Merge an exported account file into this device and, if signed in, the account. */
export async function importAccountFile(file: File) {
  const text = await file.text();
  const parsed = JSON.parse(text) as { format?: string; data?: Record<string, unknown> };
  if (parsed?.format !== 'cloudy-account' || !parsed.data) throw new Error('That is not a Cloudy account file');

  const meta = readMeta();
  const now = Date.now();
  let applied = 0;
  for (const [key, value] of Object.entries(parsed.data)) {
    if (LOCAL_ONLY.has(key) || value == null) continue;
    applyRemote(key, value);
    meta[key] = now;
    dirty.set(key, now);
    applied += 1;
  }
  writeMeta(meta);
  await flush();
  window.location.reload();
  return applied;
}

export async function sharePlaylist(name: string, tracks: unknown[]) {
  return cloudApi.share(name, tracks);
}
