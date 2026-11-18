// Cloud endpoints: accounts, per-user sync and public share links.
//
// Everything here is mounted twice by server/index.js — at `/cloud` for the
// desktop renderer and at `/api/cloud` for the browser build — so the client
// never has to know which one it is talking to.
import { Router } from 'express';
import {
  accountCount,
  cloudDirectory,
  createSession,
  createShare,
  createUser,
  dropSession,
  login,
  publicUser,
  readShare,
  readSync,
  clearSyncKey,
  updateUser,
  userForToken,
  writeSync,
} from './store.js';

const router = Router();

/* --------------------------------------------------------------- helpers --- */

function bearer(req) {
  const header = String(req.get('authorization') ?? '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

async function requireUser(req, res, next) {
  const user = await userForToken(bearer(req));
  if (!user) {
    res.status(401).json({ error: 'Sign in first' });
    return;
  }
  req.user = user;
  next();
}

// Sign-in attempts are cheap to spam, so the two unauthenticated account
// endpoints get a small per-IP budget.
const attempts = new Map();
function limitAuth(req, res, next) {
  const ip = req.ip ?? 'unknown';
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || now > entry.reset) {
    attempts.set(ip, { count: 1, reset: now + 60_000 });
    next();
    return;
  }
  entry.count += 1;
  if (entry.count > 10) {
    res.status(429).json({ error: 'Too many attempts, try again in a minute' });
    return;
  }
  next();
}

/* ---------------------------------------------------------------- config --- */

router.get('/config', async (_req, res) => {
  res.json({ ok: true, accounts: await accountCount(), invites: process.env.CLOUDY_INVITE_CODE ?? null });
});

/* -------------------------------------------------------------- accounts --- */

function inviteOk(body) {
  const expected = process.env.CLOUDY_INVITE_CODE;
  if (!expected) return true;
  return String(body?.invite ?? '') === expected;
}

router.post('/auth/register', limitAuth, async (req, res) => {
  if (!inviteOk(req.body)) {
    res.status(403).json({ error: 'This server needs an invite code' });
    return;
  }
  const result = await createUser({
    handle: String(req.body?.handle ?? '').toLowerCase().trim(),
    name: req.body?.name,
    password: req.body?.password,
  });
  if (result.error) {
    res.status(400).json({ error: result.error });
    return;
  }
  const token = await createSession(result.user.id);
  res.json({ token, user: result.user });
});

router.post('/auth/login', limitAuth, async (req, res) => {
  const result = await login(req.body ?? {});
  if (result.error) {
    res.status(401).json({ error: result.error });
    return;
  }
  const token = await createSession(result.user.id);
  res.json({ token, user: result.user });
});

router.post('/auth/logout', requireUser, async (req, res) => {
  await dropSession(bearer(req));
  res.json({ ok: true });
});

router.get('/me', requireUser, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.patch('/me', requireUser, async (req, res) => {
  const result = await updateUser(req.user.id, req.body ?? {});
  if (result.error) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ user: result.user });
});

/* ------------------------------------------------------------------ sync --- */

router.get('/sync', requireUser, async (req, res) => {
  const doc = await readSync(req.user.id);
  const since = Number(req.query.since) || 0;
  const items = {};
  for (const [key, entry] of Object.entries(doc.items)) {
    if (!since || entry.updated > since) items[key] = entry;
  }
  res.json({ items, updatedAt: doc.updatedAt });
});

router.put('/sync', requireUser, async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const result = await writeSync(req.user.id, items);
  res.json({ ok: true, ...result });
});

router.delete('/sync/:key', requireUser, async (req, res) => {
  const result = await clearSyncKey(req.user.id, req.params.key);
  res.json({ ok: true, ...result });
});

/* ---------------------------------------------------------------- shares --- */

router.post('/shares', requireUser, async (req, res) => {
  const result = await createShare(req.user.id, req.body ?? {});
  if (result.error) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ...result, url: `/s/${result.share.id}` });
});

router.get('/shares/:id', async (req, res) => {
  const share = await readShare(req.params.id);
  if (!share) {
    res.status(404).json({ error: 'That link has expired or never existed' });
    return;
  }
  res.json(share);
});

router.get('/storage', (_req, res) => {
  res.json({ directory: cloudDirectory() });
});

export default router;
