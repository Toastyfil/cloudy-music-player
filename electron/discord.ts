// Discord Rich Presence over Discord's local IPC socket.
//
// This talks the protocol directly instead of going through discord-rpc: that
// library never sends an activity `type`, so Discord shows "Playing Cloudy"
// rather than "Listening to Cloudy", and it passes timestamps through as
// whatever it was handed, while Discord expects unix milliseconds. Both are
// fixed here, along with the external cover art and reconnect handling.
//
// Failures are never fatal: without a Discord client running, a configured
// presence is simply unavailable and the player behaves exactly as before.
import { randomUUID } from 'node:crypto';
import { createConnection, type Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';

type PresencePayload = {
  title: string;
  artist: string;
  album?: string | null;
  thumbnail?: string | null;
  position: number;
  duration: number;
  playing: boolean;
};

type PresenceStatus = {
  configured: boolean;
  connected: boolean;
  enabled: boolean;
  reason: string;
};

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;

let socket: Socket | null = null;
let incoming: Buffer = Buffer.alloc(0);
let connecting: Promise<boolean> | null = null;
let ready = false;
let enabled = true;
let lastKey = '';
let current: PresencePayload | null = null;
let lastError = '';
let rejected = false;
let nextAttemptAt = 0;

/**
 * The Discord application id. Presence needs an application registered at
 * https://discord.com/developers/applications — without one Discord rejects the
 * handshake, so Cloudy reports "not configured" instead of pretending.
 */
function clientId() {
  return (process.env.CLOUDY_DISCORD_CLIENT_ID ?? '').trim();
}

/** Where Discord's IPC socket lives, in the order Discord itself resolves it. */
function ipcPaths() {
  // An explicit socket first, for launchers that move Discord's IPC endpoint.
  const explicit = (process.env.CLOUDY_DISCORD_IPC ?? '').trim();
  const names = Array.from({ length: 10 }, (_, index) => `discord-ipc-${index}`);
  const discovered = (() => {
    if (process.platform === 'win32') return names.map((name) => `\\\\?\\pipe\\${name}`);
    const runtime = process.env.XDG_RUNTIME_DIR;
    const dirs = [
      runtime,
      runtime ? path.join(runtime, 'app', 'com.discordapp.Discord') : null,
      runtime ? path.join(runtime, 'snap.discord') : null,
      process.env.TMPDIR,
      process.env.TMP,
      process.env.TEMP,
      '/tmp',
      os.tmpdir(),
    ].filter((dir): dir is string => Boolean(dir));
    return dirs.flatMap((dir) => names.map((name) => path.join(dir, name)));
  })();
  return explicit ? [explicit, ...discovered] : discovered;
}

function encode(op: number, payload: unknown) {
  const json = Buffer.from(JSON.stringify(payload), 'utf8');
  const frame = Buffer.alloc(8 + json.length);
  frame.writeUInt32LE(op, 0);
  frame.writeUInt32LE(json.length, 4);
  json.copy(frame, 8);
  return frame;
}

function clip(value: string | null | undefined, fallback = '') {
  const text = String(value ?? '').trim() || fallback;
  return text.slice(0, 128);
}

function appUrl() {
  const url = (process.env.CLOUDY_APP_URL ?? '').trim();
  return /^https?:\/\//.test(url) ? url : '';
}

function handleMessage(message: unknown) {
  const payload = message as {
    evt?: string;
    data?: { message?: string; code?: number };
    code?: number;
    message?: string;
  };
  if (payload?.evt === 'READY') {
    ready = true;
    rejected = false;
    lastError = '';
    if (current && enabled) void push(current, true);
    return;
  }
  if (payload?.evt === 'ERROR') {
    ready = false;
    rejected = true;
    lastError = payload.data?.message ?? `discord error ${payload.data?.code ?? ''}`.trim();
    return;
  }
  // A refused handshake comes back as a bare {code, message} frame rather than
  // an event, e.g. {code: 4000, message: 'Invalid Client ID'}.
  if (!payload?.evt && typeof payload?.code === 'number' && typeof payload?.message === 'string') {
    ready = false;
    rejected = true;
    lastError = payload.message;
  }
}

function onData(chunk: Buffer) {
  incoming = Buffer.concat([incoming, chunk]);
  while (incoming.length >= 8) {
    const length = incoming.readUInt32LE(4);
    if (incoming.length < 8 + length) break;
    const body = incoming.subarray(8, 8 + length).toString('utf8');
    incoming = incoming.subarray(8 + length);
    if (!body) continue;
    try {
      handleMessage(JSON.parse(body));
    } catch {
      /* a malformed frame is never worth crashing playback over */
    }
  }
}

function onClose() {
  ready = false;
  socket = null;
  incoming = Buffer.alloc(0);
  if (!lastError) lastError = 'discord-disconnected';
}

function openPipe(pipe: string, id: string) {
  return new Promise<boolean>((resolve) => {
    const candidate = createConnection(pipe);
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      candidate.destroy();
      resolve(false);
    };
    candidate.setTimeout(1200, fail);
    candidate.once('error', fail);
    candidate.once('connect', () => {
      settled = true;
      candidate.setTimeout(0);
      candidate.on('data', onData);
      candidate.on('error', onClose);
      candidate.on('close', onClose);
      socket = candidate;
      incoming = Buffer.alloc(0);
      candidate.write(encode(OP_HANDSHAKE, { v: 1, client_id: id }));
      resolve(true);
    });
  });
}

function waitReady(ms: number) {
  return new Promise<void>((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (ready || rejected || Date.now() - started > ms) {
        resolve();
        return;
      }
      setTimeout(tick, 40);
    };
    tick();
  });
}

async function connect(): Promise<boolean> {
  if (socket && ready) return true;
  if (connecting) return connecting;
  const id = clientId();
  if (!id) {
    lastError = 'not-configured';
    return false;
  }
  if (Date.now() < nextAttemptAt) return false;

  connecting = (async () => {
    rejected = false;
    for (const pipe of ipcPaths()) {
      if (await openPipe(pipe, id)) {
        await waitReady(2000);
        if (ready) {
          lastError = '';
          nextAttemptAt = 0;
          return true;
        }
        onClose();
        // Discord answered and refused the session (bad application id, or the
        // client is signed out); trying further pipes cannot change that.
        if (rejected) break;
      }
    }
    if (!rejected) lastError = 'discord-not-running';
    nextAttemptAt = Date.now() + 30_000;
    return false;
  })();

  try {
    return await connecting;
  } finally {
    connecting = null;
  }
}

/**
 * Discord expects unix *milliseconds* here. A paused track gets no timestamps at
 * all, otherwise the elapsed timer keeps running while the music does not.
 */
function activityFor(payload: PresencePayload) {
  const now = Date.now();
  const duration = Math.max(0, Math.round(payload.duration || 0));
  const position = Math.max(0, Math.min(Math.round(payload.position || 0), duration || 0));
  const timestamps =
    payload.playing && duration > 0
      ? { start: now - position * 1000, end: now + Math.max(0, duration - position) * 1000 }
      : undefined;

  const art =
    typeof payload.thumbnail === 'string' && /^https:\/\//.test(payload.thumbnail)
      ? payload.thumbnail
      : 'cloudy';

  return {
    type: 2, // Listening — what makes Discord render "Listening to Cloudy"
    details: clip(payload.title, 'Unknown track'),
    state: clip(payload.artist, 'Cloudy'),
    timestamps,
    assets: {
      large_image: art,
      large_text: clip(payload.album, 'Cloudy'),
    },
    instance: false,
    ...(appUrl() ? { buttons: [{ label: 'Open Cloudy', url: appUrl() }] } : {}),
  };
}

function send(command: string, args: unknown) {
  if (!socket) return false;
  socket.write(encode(OP_FRAME, { cmd: command, nonce: randomUUID(), args }));
  return true;
}

async function push(payload: PresencePayload, force = false) {
  if (!enabled) return { ok: false, reason: 'disabled' };
  if (!clientId()) return { ok: false, reason: 'not-configured' };

  current = payload;
  // Positions move every second but Discord only needs fresh timestamps now and
  // then, so the throttle bucket is 15 seconds — the renderer's own cadence.
  const key = `${payload.title}|${payload.artist}|${payload.playing ? 1 : 0}|${Math.floor((payload.position || 0) / 15)}`;
  if (!force && key === lastKey) return { ok: true, throttled: true };

  if (!(await connect())) return { ok: false, reason: lastError || 'no-client' };
  if (!ready) return { ok: false, reason: 'handshake-failed' };
  // The handshake itself replays the latest payload, so a track that arrived
  // while connecting is already on the profile.
  if (lastKey === key) return { ok: true, throttled: true };

  const sent = send('SET_ACTIVITY', { pid: process.pid, activity: activityFor(payload) });
  if (!sent) return { ok: false, reason: 'disconnected' };
  lastKey = key;
  return { ok: true };
}

export const presence = {
  update(payload: PresencePayload) {
    return push(payload);
  },
  async clear() {
    current = null;
    lastKey = '';
    if (socket && ready) send('SET_ACTIVITY', { pid: process.pid, activity: null });
    return { ok: true };
  },
  setEnabled(value: boolean) {
    enabled = value;
    if (!value) void presence.clear();
    return { ok: true, enabled };
  },
  status(): PresenceStatus {
    return {
      configured: Boolean(clientId()),
      connected: ready,
      enabled,
      reason: ready ? 'ok' : lastError || (clientId() ? 'idle' : 'not-configured'),
    };
  },
  destroy() {
    try {
      socket?.destroy();
    } catch {
      /* ignore */
    }
    socket = null;
    ready = false;
  },
};
