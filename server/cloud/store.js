// Cloud accounts, the per-user sync store and shared playlists.
//
// This is deliberately a file-backed store rather than SQLite: the hosted
// server has to run on plain Node in a container with nothing compiled, and a
// personal instance holds one small JSON document per user. Writes are atomic
// (write a temp file, then rename) so a crash cannot leave a half-written
// document behind.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const MAX_AVATAR_BYTES = 200_000;
const MAX_SHARE_BYTES = 1_500_000;
const SESSION_DAYS = 90;

let baseDir = path.join(os.homedir(), '.cloudy', 'cloud');

export function initCloudStore(dir) {
  baseDir = dir;
  for (const sub of ['', 'sync', 'shares']) fs.mkdirSync(path.join(baseDir, sub), { recursive: true });
}

export function cloudDirectory() {
  return baseDir;
}

const file = (name) => path.join(baseDir, name);
const cache = new Map();

async function readJson(target, fallback) {
  const key = path.resolve(target);
  if (cache.has(key)) return cache.get(key);
  try {
    const raw = await fsp.readFile(target, 'utf8');
    const value = JSON.parse(raw);
    cache.set(key, value);
    return value;
  } catch {
    cache.set(key, fallback);
    return fallback;
  }
}

async function writeJson(target, value) {
  const key = path.resolve(target);
  cache.set(key, value);
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(value));
  await fsp.rename(temp, target);
}

/* ------------------------------------------------------------- accounts ---- */

const usersFile = () => file('users.json');
const sessionsFile = () => file('sessions.json');

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function passwordMatches(password, stored) {
  const [salt, hash] = String(stored ?? '').split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{2,23}$/;

export function publicUser(user) {
  return {
    id: user.id,
    handle: user.handle,
    name: user.name,
    avatar: user.avatar ?? null,
    createdAt: user.createdAt,
  };
}

export async function createUser({ handle, name, password }) {
  const users = await readJson(usersFile(), {});
  const key = handle.toLowerCase();
  if (users[key]) return { error: 'That handle is taken' };
  if (!HANDLE_RE.test(key)) return { error: 'Handles are 3-24 letters, numbers, - or _' };
  if (String(password ?? '').length < 8) return { error: 'Use at least 8 characters for the password' };

  const user = {
    id: randomBytes(9).toString('hex'),
    handle: key,
    name: String(name ?? '').trim().slice(0, 40) || key,
    avatar: null,
    password: hashPassword(String(password)),
    createdAt: Date.now(),
  };
  users[key] = user;
  await writeJson(usersFile(), users);
  return { user: publicUser(user) };
}

export async function login({ handle, password }) {
  const users = await readJson(usersFile(), {});
  const user = users[String(handle ?? '').toLowerCase().trim()];
  if (!user || !passwordMatches(String(password ?? ''), user.password)) {
    return { error: 'Wrong handle or password' };
  }
  return { user: publicUser(user) };
}

export async function updateUser(userId, patch) {
  const users = await readJson(usersFile(), {});
  const entry = Object.values(users).find((candidate) => candidate.id === userId);
  if (!entry) return { error: 'No such account' };

  if (typeof patch.name === 'string') entry.name = patch.name.trim().slice(0, 40) || entry.handle;
  if (patch.avatar === null || typeof patch.avatar === 'string') {
    const avatar = patch.avatar;
    if (avatar && !/^data:image\/(png|jpeg|webp);base64,/.test(avatar)) {
      return { error: 'Avatars must be a png, jpeg or webp data URL' };
    }
    if (avatar && avatar.length > MAX_AVATAR_BYTES) return { error: 'That image is too large (max ~150 KB)' };
    entry.avatar = avatar || null;
  }
  await writeJson(usersFile(), users);
  return { user: publicUser(entry) };
}

export async function createSession(userId) {
  const sessions = await readJson(sessionsFile(), {});
  const token = randomBytes(24).toString('hex');
  sessions[token] = { userId, createdAt: Date.now() };
  await writeJson(sessionsFile(), sessions);
  return token;
}

export async function userForToken(token) {
  if (!token) return null;
  const sessions = await readJson(sessionsFile(), {});
  const session = sessions[token];
  if (!session) return null;
  if (Date.now() - session.createdAt > SESSION_DAYS * 86_400_000) {
    delete sessions[token];
    await writeJson(sessionsFile(), sessions);
    return null;
  }
  const users = await readJson(usersFile(), {});
  const user = Object.values(users).find((candidate) => candidate.id === session.userId);
  return user ?? null;
}

export async function dropSession(token) {
  const sessions = await readJson(sessionsFile(), {});
  if (!token || !sessions[token]) return false;
  delete sessions[token];
  await writeJson(sessionsFile(), sessions);
  return true;
}

export async function accountCount() {
  const users = await readJson(usersFile(), {});
  return Object.keys(users).length;
}

/* ----------------------------------------------------------------- sync ---- */

const syncFile = (userId) => path.join(baseDir, 'sync', `${userId}.json`);

/**
 * Every device keeps the same flat key/value shape the browser build already
 * uses in localStorage (library, favorites, playlists, settings, queue), so a
 * sync is a merge of documents rather than a schema migration.
 */
export async function readSync(userId) {
  const doc = await readJson(syncFile(userId), { items: {}, updatedAt: 0 });
  return doc;
}

export async function writeSync(userId, items) {
  const doc = await readSync(userId);
  let saved = 0;
  for (const entry of items) {
    const key = String(entry?.key ?? '').slice(0, 200);
    if (!key) continue;
    const incoming = Number(entry.updated) || Date.now();
    const existing = doc.items[key];
    if (existing && existing.updated > incoming) continue; // last write wins
    const value = JSON.stringify(entry.value ?? null);
    if (value.length > 4_000_000) continue;
    doc.items[key] = { value: JSON.parse(value), updated: incoming };
    saved += 1;
  }
  doc.updatedAt = Date.now();
  await writeJson(syncFile(userId), doc);
  return { saved, updatedAt: doc.updatedAt };
}

export async function clearSyncKey(userId, key) {
  const doc = await readSync(userId);
  delete doc.items[key];
  doc.updatedAt = Date.now();
  await writeJson(syncFile(userId), doc);
  return { updatedAt: doc.updatedAt };
}

/* ---------------------------------------------------------------- shares --- */

const shareFile = (id) => path.join(baseDir, 'shares', `${id}.json`);

export async function createShare(userId, { name, tracks }) {
  if (!Array.isArray(tracks) || !tracks.length) return { error: 'Nothing to share' };
  const payload = { name: String(name ?? 'Shared playlist').slice(0, 80), tracks: tracks.slice(0, 500) };
  if (JSON.stringify(payload).length > MAX_SHARE_BYTES) return { error: 'That playlist is too large to share' };
  const id = randomBytes(6).toString('hex');
  await writeJson(shareFile(id), { id, userId, ...payload, createdAt: Date.now() });
  return { share: { id, name: payload.name, count: payload.tracks.length } };
}

export async function readShare(id) {
  if (!/^[a-f0-9]{12}$/.test(String(id ?? ''))) return null;
  try {
    const raw = await fsp.readFile(shareFile(id), 'utf8');
    const share = JSON.parse(raw);
    return { id: share.id, name: share.name, tracks: share.tracks, createdAt: share.createdAt };
  } catch {
    return null;
  }
}
