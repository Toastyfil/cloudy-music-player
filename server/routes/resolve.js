import { Router } from 'express';
import { findAlternatives, forgetResolved, resolveToPlayable } from '../lib/sources.js';

const router = Router();

/**
 * POST /resolve { id, source, title, artist, duration }
 * Maps a SoundCloud / Deezer / Apple Music result onto a playable audio id.
 * The renderer calls this right before playback, and again in the background
 * for the top of every result list so the click itself is already warm.
 */
router.post('/', async (req, res, next) => {
  const body = req.body ?? {};
  const title = String(body.title ?? '').trim();
  const artist = String(body.artist ?? '').trim();
  if (!title) return res.status(400).json({ error: 'Missing title' });

  try {
    const resolved = await resolveToPlayable({
      id: body.id ?? `${body.source ?? 'external'}:${title}`,
      source: body.source ?? null,
      title,
      artist,
      duration: Number(body.duration) || null,
    });
    if (!resolved?.videoId) {
      return res.status(404).json({ error: 'Not available in the catalog Cloudy plays from' });
    }
    res.json(resolved);
  } catch (err) {
    // An unreachable catalog is not the same answer as a song that is not in
    // it: the first one is worth a retry, the second one is final.
    if (err?.code === 'CATALOG_UNAVAILABLE') {
      return res.status(503).json({ error: err.message });
    }
    next(err);
  }
});

/**
 * POST /resolve/fallback { title, artist, exclude }
 * A second recording to try when the first one refuses to deliver audio.
 */
router.post('/fallback', async (req, res, next) => {
  const body = req.body ?? {};
  const title = String(body.title ?? '').trim();
  if (!title) return res.status(400).json({ error: 'Missing title' });

  try {
    const alternatives = await findAlternatives(
      { title, artist: String(body.artist ?? '').trim(), duration: Number(body.duration) || null },
      { exclude: body.exclude ?? null, limit: 3 },
    );
    if (!alternatives.length) return res.status(404).json({ error: 'No alternative source' });
    res.json(alternatives[0]);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /resolve/forget { id, source }
 * The retry button asks the service to forget a match it remembered, so the
 * same wrong recording is not served from cache for the full month.
 */
router.post('/forget', (req, res) => {
  const body = req.body ?? {};
  forgetResolved({ id: body.id ?? null, source: body.source ?? null });
  res.json({ ok: true });
});

export default router;
