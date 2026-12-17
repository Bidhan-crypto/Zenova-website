// Centralized anime poster resolution.
//
// Resolve only confidently matched anime artwork; episode thumbnails stay on
// episode records and are never promoted to the anime poster field.
const Anime = require('../models/animeModel');
const { search: jikanSearch } = require('./jikanClient');
const { search: anilistSearch } = require('./anilistClient');

const MATCH_THRESHOLD = 90;
const LOOKUP_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BACKGROUND_LOOKUPS = 12;
const inFlight = new Map();
let lookupQueue = Promise.resolve();

function isYouTubeThumb(url) {
  return /(?:i|img)\.ytimg\.com/i.test(String(url || ''));
}

function isEpisodeThumbnail(url, anime) {
  const candidate = String(url || '').trim();
  if (!candidate) return false;
  if (isYouTubeThumb(candidate)) return true;
  const episodeThumbnails = [
    ...(anime?.episodes || []),
    ...(anime?.seasons || []).flatMap((season) => season.episodes || []),
  ].map((episode) => String(episode.thumbnailUrl || '').trim()).filter(Boolean);
  return episodeThumbnails.includes(candidate);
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
  const title = entry.title && typeof entry.title === 'object' ? entry.title : {};
  return [
    typeof entry.title === 'string' ? entry.title : '',
    title.english,
    title.native,
    title.romaji,
    entry.title_english,
    entry.title_japanese,
    entry.title_romaji,
    ...(Array.isArray(entry.titles) ? entry.titles.map((item) => item?.title) : []),
    ...(Array.isArray(entry.synonyms) ? entry.synonyms : []),
    ...(Array.isArray(entry.title_synonyms) ? entry.title_synonyms : []),
    ...(Array.isArray(entry.alternative_titles) ? entry.alternative_titles : []),
  ].filter(Boolean);
}

function pickPoster(images) {
  return images?.webp?.large_image_url
    || images?.jpg?.large_image_url
    || images?.webp?.image_url
    || images?.jpg?.image_url
    || '';
}

function pickAniListPoster(media) {
  return media?.coverImage?.extraLarge
    || media?.coverImage?.large
    || media?.coverImage?.medium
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
    .map((entry) => ({
      entry,
      score: scoreEntry(entry, wanted),
      posterUrl: pickPoster(entry.images) || pickAniListPoster(entry),
    }))
    .filter((item) => item.posterUrl && item.score >= MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  // Refuse ambiguous ties rather than choosing a similarly named series.
  if (scored.length > 1 && scored[0].score === scored[1].score && scored[0].score < 100
    && String(scored[0].entry.mal_id || scored[0].entry.id) !== String(scored[1].entry.mal_id || scored[1].entry.id)) {
    return null;
  }
  return scored[0];
}

function needsPoster(anime) {
  if (!anime) return false;
  if (anime.posterSource === 'manual') return false;
  if (!anime.posterUrl) return true;
  return anime.posterSource === 'youtube-thumb' || isEpisodeThumbnail(anime.posterUrl, anime);
}

async function savePosterMatch(anime, { posterUrl, source, malId, anilistId, titles }) {
  const mergedTitles = [...new Set([
    ...(Array.isArray(anime.alternativeTitles) ? anime.alternativeTitles : []),
    ...(Array.isArray(titles) ? titles : []).map((title) => String(title).trim()).filter(Boolean),
  ])].slice(0, 20);
  const update = {
    posterUrl,
    posterSource: source,
    posterLastUpdated: new Date(),
    posterLookupAttemptedAt: new Date(),
    alternativeTitles: mergedTitles,
  };
  if (malId) update.malId = malId;
  if (anilistId) update.anilistId = anilistId;
  if (isEpisodeThumbnail(anime.bannerUrl, anime)) update.bannerUrl = '';
  await Anime.updateOne({ _id: anime._id }, { $set: update });
  Object.assign(anime, update);
  return posterUrl;
}

async function resolvePoster(anime) {
  const wanted = [
    anime.name,
    anime.englishTitle,
    anime.romajiTitle,
    anime.japaneseTitle,
    ...(Array.isArray(anime.alternativeTitles) ? anime.alternativeTitles : []),
  ].filter(Boolean);
  const queries = [...new Set(wanted)].slice(0, 3);

  // Primary: AniList.
  for (const query of queries) {
    try {
      const media = await anilistSearch(query);
      const match = findBestMatch(media ? [media] : [], wanted);
      const posterUrl = pickAniListPoster(media);
      if (match && posterUrl) {
        return savePosterMatch(anime, {
          posterUrl,
          source: 'anilist',
          anilistId: Number(media.id) || undefined,
          titles: candidateTitles(media),
        });
      }
    } catch (error) {
      console.warn(`AniList poster lookup failed for ${anime.name}: ${error.message}`);
      break;
    }
  }

  // Fallback: Jikan.
  for (const query of queries) {
    let entries;
    try {
      entries = await searchJikan(query);
    } catch (error) {
      if (/429|rate/i.test(String(error.message || ''))) {
        await sleep(1200);
        try {
          entries = await searchJikan(query);
        } catch (retryError) {
          console.warn(`Jikan poster lookup failed for ${anime.name}: ${retryError.message}`);
          break;
        }
      } else {
        console.warn(`Jikan poster lookup failed for ${anime.name}: ${error.message}`);
        break;
      }
    }

    const best = findBestMatch(entries, wanted);
    if (best) {
      return savePosterMatch(anime, {
        posterUrl: best.posterUrl,
        source: 'jikan',
        malId: Number(best.entry.mal_id) || undefined,
        titles: candidateTitles(best.entry),
      });
    }
  }

  return null;
}

async function markLookupAttempted(anime) {
  const attemptedAt = new Date();
  anime.posterLookupAttemptedAt = attemptedAt;
  await Anime.updateOne(
    { _id: anime._id },
    { $set: { posterLookupAttemptedAt: attemptedAt } },
  );
}

function isLookupCoolingDown(anime) {
  const attemptedAt = new Date(anime?.posterLookupAttemptedAt || 0).getTime();
  return Number.isFinite(attemptedAt) && Date.now() - attemptedAt < LOOKUP_COOLDOWN_MS;
}

function resolvePosterInQueue(anime) {
  const task = lookupQueue.then(() => resolvePoster(anime));
  lookupQueue = task.catch(() => {});
  return task;
}

/**
 * Return the stored poster when safe; otherwise look it up and persist only a
 * confident AniList/Jikan match.
 */
async function getAnimePoster(anime, { force = false } = {}) {
  if (!anime) return '';
  if (anime.posterSource === 'manual') return anime.posterUrl || '';
  if (!force && !needsPoster(anime)) return anime.posterUrl || '';
  if (!force && isLookupCoolingDown(anime)) return anime.posterUrl || '';
  const key = String(anime._id || anime.animeId || anime.name);
  if (inFlight.has(key)) return inFlight.get(key);
  const task = (async () => {
    try {
      const resolved = await resolvePosterInQueue(anime);
      if (!resolved) await markLookupAttempted(anime);
      return resolved || anime.posterUrl || '';
    } catch (error) {
      console.error(`Poster lookup failed for ${anime.name}: ${error.message}`);
      try {
        await markLookupAttempted(anime);
      } catch (saveError) {
        console.error(`Could not record poster lookup for ${anime.name}: ${saveError.message}`);
      }
      return anime.posterUrl || '';
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, task);
  return task;
}

async function fillMissingPosters(animeDocs = []) {
  const missing = animeDocs.filter(needsPoster).slice(0, MAX_BACKGROUND_LOOKUPS);
  for (const anime of missing) {
    await getAnimePoster(anime);
  }
}

module.exports = {
  getAnimePoster,
  fillMissingPosters,
  needsPoster,
  isYouTubeThumb,
  _internals: { normalizeTitle, scorePair, pickPoster, findBestMatch, isEpisodeThumbnail },
};
