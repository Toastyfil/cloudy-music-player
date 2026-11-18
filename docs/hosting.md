# Hosting Cloudy

The desktop app keeps everything on your machine. A hosted instance runs the
same Express service and the same interface, plus an account layer so your
library follows you between devices. It needs a machine that can run `yt-dlp`
and `ffmpeg`, which rules out serverless hosts.

## What a hosted instance adds

| Feature | Where it lives |
| --- | --- |
| Accounts (handle + password) | `server/cloud/store.js`, scrypt hashes, 90-day sessions |
| Sync of library, favorites, playlists, settings, queue | `server/cloud/routes.js`, per-account documents |
| Profile name and avatar | the same account record |
| Share links (`/s/:id`) | server-rendered page, no install needed |
| Account file export/import (`.rfacc.json`) | client-side, works with or without an account |

Sync is last-write-wins per key, keyed on the same `localStorage` names the
browser build already uses, so there is no second data model to keep in step.

## Docker (recommended)

```sh
git clone https://github.com/Toastyfil/cloudy-music-player
cd cloudy-music-player
CLOUDY_DOMAIN=music.example.com CLOUDY_INVITE_CODE=pick-something docker compose up -d --build
```

- `CLOUDY_DOMAIN` is the hostname pointing at the machine; Caddy gets the
  certificate and proxies to Cloudy. Without it, Caddy serves `localhost`.
- `CLOUDY_INVITE_CODE` makes sign-up invite-only. **Set it on anything public:**
  an open instance is an open `yt-dlp` proxy.
- The audio cache, lyrics cache, accounts and shares live in the `cloudy-data`
  volume. Back up that volume and you have backed up the instance.

Without Docker, on any machine with Node 22+:

```sh
npm ci && npm run build           # the interface
cd server && npm ci && cd ..      # the API
HOST=0.0.0.0 PORT=3456 CLOUDY_HOSTED=1 node server/index.js
```

and put Caddy, nginx or a Cloudflare tunnel in front of it for HTTPS.
`yt-dlp` and `ffmpeg` must be on `PATH` (or set `CLOUDY_YTDLP`).

## Where to run it

- **Oracle Cloud Always Free** ARM VM: 2 OCPU, 12 GB RAM, 200 GB disk, 10 TB
  egress a month, free for the life of the account. Needs a card for identity and
  capacity is sometimes unavailable. This is the best free fit, because Cloudy
  wants a long-running process, native binaries and disk.
- **A machine you already own** plus `cloudflared tunnel --url http://127.0.0.1:3456`:
  free, no account, real HTTPS, works on a phone. Not always-on, and the URL
  changes each run.
- **Render free web service**: $0 but 512 MB, sleeps after 15 minutes idle, has no
  persistent disk, so the audio cache is wiped on every spin-down. Fine for a
  demo, not for a library.

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | `0.0.0.0` in a container |
| `PORT` | `3456` | the HTTP port |
| `CLOUDY_DATA_DIR` | `~/.cloudy/cloud` | accounts, sync documents, shares |
| `CLOUDY_AUDIO_DIR` | `~/.cloudy/audio` | cached audio |
| `CLOUDY_LYRICS_DIR` | `~/.cloudy/lyrics` | cached lyrics |
| `CLOUDY_INVITE_CODE` | unset | when set, registration needs this code |
| `CLOUDY_YTDLP` | bundled / `PATH` | path to `yt-dlp` |

## Legal note

Downloading audio from YouTube for yourself is one thing; running a public
service that does it for strangers is another, and it is what gets accounts
banned and takedowns filed. Keep the instance private (invite code, or behind
Cloudflare Access) and it is just you listening to music.
