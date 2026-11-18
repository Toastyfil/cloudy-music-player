# Discord Rich Presence

Cloudy shows the current track on your Discord profile as **Listening to Cloudy**,
with cover art and a live progress bar.

Presence needs a Discord application id, because Discord rejects a handshake from
an unregistered application. It takes a minute:

1. Open <https://discord.com/developers/applications> → **New Application**, name it `Cloudy`.
2. Copy the **Application ID** from the General Information page.
3. Give it to Cloudy in one of two ways:
   - Set `CLOUDY_DISCORD_CLIENT_ID=<application id>` in the environment Cloudy runs in.
   - Or write `<userData>/discord.json` with `{ "clientId": "<application id>" }`.
     The folder is Cloudy's data folder: Settings → Advanced → *Open data folder*.

Restart Cloudy. Settings → Playback shows **Discord presence → Connected** once
Discord accepts the handshake; it says *Discord is not running* when the desktop
client is closed, and *Add CLOUDY_DISCORD_CLIENT_ID* while no application id is
configured.

## Optional extras

- **Asset keys.** Cover art comes straight from the track as an external image.
  If a track has no artwork, Cloudy falls back to the asset key `cloudy`. Upload
  an image under Rich Presence → Art Assets with that name, otherwise the large
  slot stays empty for those tracks.
- **"Open Cloudy" button.** Set `CLOUDY_APP_URL=https://your-instance` and the
  profile card gains a button that opens your hosted instance.

## How it works

`electron/discord.ts` speaks Discord's local IPC protocol directly: a handshake
(`{"v":1,"client_id":"…"}`) on `discord-ipc-0`…`9`, then `SET_ACTIVITY` frames.
The activity is sent with `type: 2` (Listening), millisecond timestamps, and is
throttled to one update per 15 seconds. Position changes are folded into the
timestamps, so the progress bar advances without extra traffic. A missing Discord
client, a rejected handshake, or a dropped socket never affects playback.
