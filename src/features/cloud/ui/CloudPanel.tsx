// The account section of Settings → You.
//
// Everything here needs a server: an identity that follows you between devices,
// a sync of the local store, share links and an account file. Without an account
// the panel is a sign-in card and the rest of Cloudy keeps working locally.
import { useEffect, useRef, useState } from 'react';
import { LogOut, RefreshCw, Share2, Upload, UserRound } from 'lucide-react';
import { bridge } from '@/shared/api/bridge';
import { cloudApi } from '@/shared/cloud/client';
import {
  exportAccountFile,
  importAccountFile,
  onSyncState,
  sharePlaylist,
  signIn,
  signOut,
  signUp,
  syncNow,
  syncState,
  updateProfile,
} from '@/shared/cloud/sync';
import { Button } from '@/shared/ui/Button';
import type { LibraryPlaylist } from '@/shared/api/contracts';

/** Shrink a picked image to something a JSON profile can carry. */
async function avatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot resize images');
  const scale = Math.max(size / bitmap.width, size / bitmap.height);
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  context.drawImage(bitmap, (size - width) / 2, (size - height) / 2, width, height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

function ago(timestamp: number | null) {
  if (!timestamp) return 'never';
  const seconds = Math.round((Date.now() - timestamp) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return new Date(timestamp).toLocaleTimeString();
}

export function CloudPanel() {
  const [state, setState] = useState(syncState());
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [invite, setInvite] = useState('');
  const [inviteRequired, setInviteRequired] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<LibraryPlaylist[]>([]);
  const [shared, setShared] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);

  useEffect(() => onSyncState(setState), []);

  useEffect(() => {
    cloudApi
      .config()
      .then((config) => setInviteRequired(Boolean(config.invites)))
      .catch(() => setInviteRequired(false));
  }, []);

  useEffect(() => {
    if (!state.signedIn) return;
    bridge()
      .playlists.all()
      .then(setPlaylists)
      .catch(() => setPlaylists([]));
  }, [state.signedIn]);

  async function run(action: () => Promise<unknown>, message?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      if (typeof result === 'string') setNotice(result);
      else if (message) setNotice(message);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  if (!state.signedIn) {
    return (
      <div className="mt-3 rounded-2xl border border-line bg-surface/50 p-4">
        <div className="mb-1 flex items-center gap-2">
          <UserRound size={15} className="text-accent" />
          <p className="text-[13.5px] font-medium">{creating ? 'Create an account' : 'Sign in'}</p>
        </div>
        <p className="mb-3 text-[11.5px] leading-relaxed text-muted">
          An account keeps your library, playlists and settings on every device, and lets you share a playlist with a
          link. Cloudy works without one: everything stays in this browser.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={handle}
            onChange={(event) => setHandle(event.target.value)}
            placeholder="handle"
            aria-label="Handle"
            autoCapitalize="none"
            className="h-8 w-32 rounded-lg bg-surface/70 px-2.5 text-[12.5px] text-text outline-none placeholder:text-faint focus:ring-1 focus:ring-accent/40"
          />
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="password"
            aria-label="Password"
            type="password"
            className="h-8 w-36 rounded-lg bg-surface/70 px-2.5 text-[12.5px] text-text outline-none placeholder:text-faint focus:ring-1 focus:ring-accent/40"
          />
          {creating ? (
            <>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="display name"
                aria-label="Display name"
                className="h-8 w-32 rounded-lg bg-surface/70 px-2.5 text-[12.5px] text-text outline-none placeholder:text-faint focus:ring-1 focus:ring-accent/40"
              />
              {inviteRequired ? (
                <input
                  value={invite}
                  onChange={(event) => setInvite(event.target.value)}
                  placeholder="invite code"
                  aria-label="Invite code"
                  className="h-8 w-28 rounded-lg bg-surface/70 px-2.5 text-[12.5px] text-text outline-none placeholder:text-faint focus:ring-1 focus:ring-accent/40"
                />
              ) : null}
            </>
          ) : null}

          <Button
            onClick={() =>
              run(
                () =>
                  creating
                    ? signUp({ handle, name, password, invite: invite || undefined })
                    : signIn(handle, password),
                creating ? 'Account created' : 'Signed in',
              )
            }
            disabled={busy || !handle.trim() || password.length < (creating ? 8 : 1)}
            className="h-8"
          >
            {busy ? 'Working…' : creating ? 'Create' : 'Sign in'}
          </Button>
          <button
            onClick={() => {
              setCreating(!creating);
              setError(null);
            }}
            className="text-[11.5px] text-muted underline-offset-2 hover:text-text hover:underline"
          >
            {creating ? 'I already have an account' : 'Create one'}
          </button>
        </div>

        {error ? <p className="mt-2 text-[11.5px] text-red-400">{error}</p> : null}
        {notice ? <p className="mt-2 text-[11.5px] text-accent">{notice}</p> : null}
      </div>
    );
  }

  const user = state.user;

  return (
    <div className="mt-3 rounded-2xl border border-line bg-surface/50 p-4">
      <div className="flex items-center gap-3">
        {user?.avatar ? (
          <img src={user.avatar} alt="" className="h-11 w-11 rounded-full object-cover" />
        ) : (
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/15 text-[15px] font-semibold uppercase text-accent">
            {(user?.name?.[0] ?? 'C').toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <input
            value={user?.name ?? ''}
            onChange={(event) => {
              const next = event.target.value;
              setState({ ...state, user: user ? { ...user, name: next } : null });
            }}
            onBlur={(event) => run(() => updateProfile({ name: event.target.value }))}
            aria-label="Display name"
            maxLength={40}
            className="h-7 w-full max-w-[220px] rounded-lg bg-transparent px-1 text-[14px] font-medium outline-none hover:bg-surface/60 focus:bg-surface/70"
          />
          <p className="px-1 text-[11.5px] text-muted">
            @{user?.handle} · synced {ago(state.lastSync)}
            {state.phase === 'syncing' ? ' · syncing…' : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => avatarRef.current?.click()}
            className="rounded-lg border border-line px-2 py-1 text-[11.5px] text-muted transition-colors hover:text-text"
          >
            Avatar
          </button>
          <button
            onClick={() => run(async () => {
              await syncNow();
              return 'Synced';
            })}
            disabled={busy}
            aria-label="Sync now"
            className="rounded-lg border border-line p-1.5 text-muted transition-colors hover:text-text disabled:opacity-40"
          >
            <RefreshCw size={13} className={state.phase === 'syncing' ? 'animate-spin' : ''} />
          </button>
          <button
            onClick={() => run(async () => {
              await signOut();
              return null;
            })}
            aria-label="Sign out"
            className="rounded-lg border border-line p-1.5 text-muted transition-colors hover:text-text"
          >
            <LogOut size={13} />
          </button>
        </div>
      </div>

      <input
        ref={avatarRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          void run(async () => {
            const avatar = await avatarDataUrl(file);
            await updateProfile({ avatar });
            return 'Avatar updated';
          });
        }}
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          onClick={() => run(async () => exportAccountFile(user), 'Account file downloaded')}
          className="h-7 text-[11.5px]"
        >
          Export account
        </Button>
        <Button onClick={() => fileRef.current?.click()} className="h-7 text-[11.5px]">
          <Upload size={12} className="mr-1" /> Import
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json,.rfacc"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            void run(async () => {
              await importAccountFile(file);
              return null;
            });
          }}
        />
      </div>

      {playlists.length ? (
        <div className="mt-4">
          <p className="mb-1.5 text-[11.5px] font-medium text-muted">Share a playlist</p>
          <div className="flex flex-col gap-1">
            {playlists.slice(0, 6).map((playlist) => (
              <div key={playlist.id} className="flex items-center justify-between gap-3 text-[12px]">
                <span className="truncate">{playlist.name}</span>
                {shared[playlist.id] ? (
                  <button
                    onClick={() => void navigator.clipboard?.writeText(shared[playlist.id])}
                    className="shrink-0 text-[11px] text-accent underline-offset-2 hover:underline"
                    title={shared[playlist.id]}
                  >
                    copy link
                  </button>
                ) : (
                  <button
                    onClick={() =>
                      void run(async () => {
                        const tracks = await bridge().playlists.tracks(playlist.id);
                        const result = await sharePlaylist(playlist.name, tracks);
                        const url = `${window.location.origin}/s/${result.share.id}`;
                        setShared((current) => ({ ...current, [playlist.id]: url }));
                        await navigator.clipboard?.writeText(url);
                        return 'Link copied';
                      })
                    }
                    className="flex shrink-0 items-center gap-1 text-[11px] text-muted hover:text-text"
                  >
                    <Share2 size={11} /> share
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {error ? <p className="mt-2 text-[11.5px] text-red-400">{error}</p> : null}
      {notice ? <p className="mt-2 text-[11.5px] text-accent">{notice}</p> : null}
    </div>
  );
}
