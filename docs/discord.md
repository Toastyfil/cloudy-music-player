# Discord Rich Presence

Cloudy shows the current track on your Discord profile as **Listening to Cloudy**,
with cover art and a live progress bar.

Discord refuses a presence handshake from an unregistered application, so one
application id has to exist for the whole build. It is compiled in
(`DEFAULT_CLIENT_ID` in `src-tauri/src/presence.rs`), which is why turning presence on
in Settings → Integrations needs nothing else. The activity sets `name: "Cloudy"`,
so the profile card reads **Listening to Cloudy** whatever that application is
registered as.

A build with no compiled id can still use one supplied from outside, in either
of these ways:

- Set `CLOUDY_DISCORD_CLIENT_ID=<application id>` in the environment Cloudy runs in.
- Write `<userData>/discord.json` with `{ "clientId": "<application id>" }`.
  The folder is Cloudy's data folder: Settings → Advanced → *Open data folder*.

Settings → Integrations also accepts an id (`Use my own`) when someone wants
presence to appear under their own Discord application instead.

Settings → Integrations shows **Discord presence → Connected** once Discord
accepts the handshake, and *Discord is not running* when the desktop client is
closed. Creating an application for a build is a one-off, at
<https://discord.com/developers/applications> (New Application → General
Information → Application ID); it needs no bot, secret or sign-in from players.

## Optional extras

- **Asset keys.** Cover art comes straight from the track as an external image.
  If a track has no artwork, Cloudy falls back to the asset key `cloudy`. Upload
  an image under Rich Presence → Art Assets with that name, otherwise the large
  slot stays empty for those tracks.
- **"Open Cloudy" button.** Set `CLOUDY_APP_URL=https://your-instance` and the
  profile card gains a button that opens your hosted instance.

## How it works

`src-tauri/src/presence.rs` speaks Discord's local IPC protocol directly: a handshake
(`{"v":1,"client_id":"…"}`) on `discord-ipc-0`…`9`, then `SET_ACTIVITY` frames.
The activity is sent with `type: 2` (Listening), millisecond timestamps, and is
throttled to one update per 15 seconds. Position changes are folded into the
timestamps, so the progress bar advances without extra traffic. A missing Discord
client, a rejected handshake, or a dropped socket never affects playback.
