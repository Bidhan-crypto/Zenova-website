// Centralized anime poster resolution.
//
// Anime cards must show official key art, not YouTube episode thumbnails.
// Resolution order: stored official poster (posterSource jikan/anilist/manual)
// -> Jikan search with scored title matching -> keep existing image as fallback.
// Results are persisted on the Anime document, so Jikan is only queried once
// per anime (plus manual forced refreshes). The existing Jikan client already
// throttles requests (~400ms); we additionally dedupe in-flight lookups and
// retry a 429 once with backoff.
const Anime = require('../models/animeModel');
const { search: jikanSearch } = require('./jikanClient');
const { search: anilistSearch } = require('./anilistClient');

const MATCH_THRESHOLD = 70;
const inFlight = new Map();

function isYouTubeThumb(url) {
  return /i\.ytimg\.com|img\.youtube\.com/.test(String(url || ''));
}

function normalizeTitle(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(?:the|a|an)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(normalized) {
  return new Set(normalized.split(' ').filter(Boolean));
}

function scorePair(wantedNormalized, candidateNormalized) {
  if (!wantedNormalized || !candidateNormalized) return 0;
  if (wantedNormalized === candidateNormalized) return 100;
  const shorter = wantedNormalized.length <= candidateNormalized.length ? wantedNormalized : candidateNormalized;
  const longer = shorter === wantedNormalized ? candidateNormalized : wantedNormalized;
  if (shorter.length >= 5 && longer.includes(shorter)) return 85;
  const a = tokenSet(wantedNormalized);
  const b = tokenSet(candidateNormalized);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap += 1;
  const jaccard = overlap / (a.size + b.size - overlap);
  return jaccard >= 0.8 ? 75 : jaccard >= 0.66 ? 60 : 0;
}

function candidateTitles(entry) {
  return [
    entry.title,
    entry.title_english,
    entry.title_japanese,
    entry.title_romaji,
    ...(entry.title_synonyms || []),
    ...(entry.alternative_titles || []),
    entry.title_english,
  ].filter(Boolean);
}

function pickPoster(images) {
  return images?.webp?.large_image_url
    || images?.jpg?.large_image_url
    || images?.webp?.image_url
    || images?.jpg?.image_url
    || '';
}

function scoreEntry(entry, wanted) {
  const normalizedCandidates = candidateTitles(entry).map(normalizeTitle);
  let best = 0;
  for (const title of wanted) {
    const normalizedWanted = normalizeTitle(title);
    for (const candidate of normalizedCandidates) {
      best = Math.max(best, scorePair(normalizedWanted, candidate));
    }
  }
  return best;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function searchJikan(query) {
  try {
    const data = await jikanSearch(query, { limit: 5 });
    return Array.isArray(data) ? data : (data?.data || []);
  } catch (error) {
    if (/429|rate/i.test(String(error.message || ''))) {
      await sleep(1200);
      const data = await jikanSearch(query, { limit: 5 });
      return Array.isArray(data) ? data : (data?.data || []);
    }
    throw error;
  }
}

function findBestMatch(entries, wanted) {
  const scored = (entries || [])
    .map((entry) => ({ entry, score: scoreEntry(entry, wanted), posterUrl: pickPoster(entry.images) }))
    .filter((item) => item.posterUrl && item.score >= MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  // Ambiguous tie below an exact match: refuse to guess.
  if (scored.length > 1 && scored[0].score === scored[1].score && scored[0].score < 100
    && String(scored[0].entry.mal_id) !== String(scored[1].entry.mal_id)) {
    return null;
  }
  return scored[0];
}

function needsPoster(anime) {
  if (!anime) return false;
  if (!anime.posterUrl) return true;
  if (isYouTubeThumb(anime.posterUrl)) return true;
  return !['jikan', 'anilist', 'manual'].includes(anime.posterSource || '');
}

async function savePosterMatch(anime, { posterUrl, source, malId, anilistId, titles }) {
  const mergedTitles = [...new Set([
    ...(anime.alternativeTitles || []),
    ...titles.map((title) => String(title).trim()).filter(Boolean),
  ])].slice(0, 20);
  const update = {
    posterUrl,
    posterSource: source,
    posterLastUpdated: new Date(),
    alternativeTitles: mergedTitles,
  };
  if (malId) update.malId = malId;
  if (anilistId) update.anilistId = anilistId;
  if (isYouTubeThumb(anime.bannerUrl)) update.bannerUrl = posterUrl;
  await Anime.updateOne({ _id: anime._id }, { $set: update });
  return posterUrl;
}

async function resolvePoster(anime) {
  const wanted = [anime.name, ...(anime.alternativeTitles || [])].filter(Boolean);
  const queries = [...new Set(wanted)].slice(0, 3);

  // Primary: Jikan.
  let jikanFailed = false;
  for (const query of queries) {
    let entries;
    try {
      entries = await searchJikan(query);
    } catch {
      jikanFailed = true;
      break;
    }
    const best = findBestMatch(entries, wanted);
    if (best) {
      return savePosterMatch(anime, {
        posterUrl: best.posterUrl,
        source: 'jikan',
        malId: Number(best.entry.mal_id) || undefined,
        titles: [
          best.entry.title_english,
          best.entry.title_japanese,
          best.entry.title_romaji,
          ...(best.entry.title_synonyms || []),
        ],
      });
    }
  }

  // Fallback: AniList (also covers networks where Jikan is unreachable).
  try {
    const media = await anilistSearch(queries[0]);
    if (media) {
      const titles = [
        media.title?.english,
        media.title?.native,
        media.title?.romaji,
        ...(media.synonyms || []),
      ].filter(Boolean);
      const score = Math.max(...wanted.map((title) => Math.max(
        0,
        ...titles.map((candidate) => scorePair(normalizeTitle(title), normalizeTitle(candidate)))
      )));
      const posterUrl = media.coverImage?.extraLarge || media.coverImage?.large || media.coverImage?.medium || '';
      if (posterUrl && score >= MATCH_THRESHOLD) {
        return savePosterMatch(anime, {
          posterUrl,
          source: 'anilist',
          anilistId: Number(media.id) || undefined,
          titles,
        });
      }
    }
  } catch {
    // Fall through to existing image.
  }
  void jikanFailed;
  return null;
}

/**
 * Return the stored official poster when available; otherwise look it up on
 * Jikan, persist the match, and return it. Falls back to the current image.
 */
async function getAnimePoster(anime, { force = false } = {}) {
  if (!anime) return '';
  if (!force && anime.posterUrl && !needsPoster(anime)) return anime.posterUrl;
  const key = String(anime._id || anime.animeId || anime.name);
  if (inFlight.has(key)) return inFlight.get(key);
  const task = (async () => {
    try {
      const resolved = await resolvePoster(anime);
      return resolved || anime.posterUrl || '';
    } catch (error) {
      console.error(`Poster lookup failed for ${anime.name}: ${error.message}`);
      return anime.posterUrl || '';
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, task);
  return task;
}

async function fillMissingPosters(animeDocs = []) {
  for (const anime of animeDocs) {
    if (needsPoster(anime)) {
      await getAnimePoster(anime).catch(() => {});
    }
  }
}

module.exports = {
  getAnimePoster,
  fillMissingPosters,
  needsPoster,
  isYouTubeThumb,
  _internals: { normalizeTitle, scorePair, pickPoster, findBestMatch },
};
