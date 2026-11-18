// The page a share link opens.
//
// Rendered on the server so a link works for someone who has never installed
// Cloudy: no bundle, no JavaScript, just the playlist and a way in.
import { readShare } from './store.js';

function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function duration(seconds) {
  const total = Number(seconds) || 0;
  if (!total) return '';
  const minutes = Math.floor(total / 60);
  const rest = Math.round(total % 60);
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/**
 * Unfurlers need absolute URLs. APP_ORIGIN is what the deployment tells the
 * server its public address is; behind a proxy it is the only reliable source,
 * because the forwarded Host is whatever the client sent.
 */
function publicOrigin(req) {
  const configured = (process.env.APP_ORIGIN ?? '').trim();
  if (configured) return configured.replace(/\/+$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

/**
 * Link previews open in chat apps that never run the page's JavaScript (and
 * usually ignore robots rules), so the card is built from the playlist itself:
 * the first track's artwork as the image, top artists as the description.
 */
function previewMeta(share, origin, id) {
  const tracks = Array.isArray(share.tracks) ? share.tracks : [];
  const art = tracks.map((track) => track?.thumbnail).find((url) => typeof url === 'string' && /^https:\/\//.test(url)) ?? '';
  const artists = [...new Set(tracks.map((track) => String(track?.artist ?? '').trim()).filter(Boolean))]
    .slice(0, 3)
    .join(', ');
  const count = tracks.length;
  const url = `${origin}/s/${encodeURIComponent(id)}`;
  const title = `${share.name} — a Cloudy playlist`;
  const description = `${count} track${count === 1 ? '' : 's'}${artists ? ` · ${artists}` : ''} — shared from Cloudy.`;

  const tags = [
    '<meta property="og:type" content="music.playlist" />',
    '<meta property="og:site_name" content="Cloudy" />',
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:url" content="${escape(url)}" />`,
    `<meta name="twitter:card" content="${art ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${escape(title)}" />`,
    `<meta name="twitter:description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${escape(url)}" />`,
    '<meta name="theme-color" content="#0b0c0e" />',
  ];

  if (art) {
    const alt = `${share.name} — ${count} track${count === 1 ? '' : 's'} on Cloudy`;
    tags.push(
      `<meta property="og:image" content="${escape(art)}" />`,
      `<meta property="og:image:alt" content="${escape(alt)}" />`,
      `<meta name="twitter:image" content="${escape(art)}" />`,
    );
  }

  return tags.join('\n');
}

export async function sharePage(req, res) {
  const share = await readShare(req.params.id);
  if (!share) {
    res.status(404).type('html').send(
      `<!doctype html><title>Link not found</title><body style="font:15px system-ui;background:#0b0c0e;color:#e8e8ea;padding:48px">
       <h1 style="font-size:20px">That link has expired</h1>
       <p style="color:#9a9aa2">Shared playlists live on this server only until the instance is wiped.</p></body>`,
    );
    return;
  }

  const rows = share.tracks
    .map(
      (track, index) => `
      <li>
        <span class="n">${index + 1}</span>
        ${track?.thumbnail ? `<img src="${escape(track.thumbnail)}" alt="" loading="lazy" />` : '<span class="ph"></span>'}
        <span class="meta">
          <span class="t">${escape(track?.title ?? 'Unknown track')}</span>
          <span class="a">${escape(track?.artist ?? '')}</span>
        </span>
        <span class="d">${duration(track?.duration)}</span>
      </li>`,
    )
    .join('');

  const origin = publicOrigin(req);

  res.type('html').send(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${escape(share.name)} — Cloudy</title>
${previewMeta(share, origin, req.params.id)}
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b0c0e; color: #e8e8ea; font: 15px/1.5 system-ui, -apple-system, Segoe UI, sans-serif; }
  main { max-width: 720px; margin: 0 auto; padding: 48px 20px 64px; }
  .badge { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #9a9aa2; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: #7cc4ff; }
  h1 { font-size: 30px; margin: 10px 0 6px; letter-spacing: -.02em; }
  .sub { color: #9a9aa2; font-size: 13.5px; margin-bottom: 26px; }
  ol { list-style: none; margin: 0; padding: 0; border-top: 1px solid #1d1f24; }
  li { display: flex; align-items: center; gap: 12px; padding: 10px 2px; border-bottom: 1px solid #1d1f24; }
  .n { width: 22px; text-align: right; color: #6c6c75; font-variant-numeric: tabular-nums; font-size: 12px; }
  img, .ph { width: 40px; height: 40px; border-radius: 6px; object-fit: cover; background: #17181d; flex: none; }
  .meta { display: flex; flex-direction: column; min-width: 0; flex: 1; }
  .t { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .a { font-size: 12px; color: #9a9aa2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .d { color: #6c6c75; font-size: 12px; font-variant-numeric: tabular-nums; }
  .cta { margin-top: 28px; display: inline-block; background: #e8e8ea; color: #0b0c0e; text-decoration: none; padding: 9px 16px; border-radius: 999px; font-weight: 600; font-size: 13.5px; }
  footer { margin-top: 34px; color: #6c6c75; font-size: 12px; }
</style></head>
<body><main>
  <span class="badge"><span class="dot"></span> Shared from Cloudy</span>
  <h1>${escape(share.name)}</h1>
  <p class="sub">${share.tracks.length} track${share.tracks.length === 1 ? '' : 's'} · shared ${new Date(share.createdAt).toLocaleDateString()}</p>
  <ol>${rows}</ol>
  <a class="cta" href="/">Open Cloudy</a>
  <footer>Playback needs the Cloudy instance this link came from.</footer>
</main></body></html>`);
}
