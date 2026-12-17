// Unified external anime metadata service.
// AniList is the primary provider; Jikan is the fallback. Results are
// cached in MongoDB (ExternalAnime collection) so providers are not
// queried on every request.

const ExternalAnime = require('../models/externalAnimeModel');
const { search: anilistSearch, getById: anilistGetById } = require('./anilistClient');
const { search: jikanSearch, getById: jikanGetById } = require('./jikanClient');
const { ProviderError } = require('./providerHttp');

const DEFAULT_TTL_HOURS = Number.parseInt(process.env.EXTERNAL_METADATA_TTL_HOURS, 10) || 168;

function uniqueStrings(values) {
  const seen = new Set();
  return (Array.isArray(values) ? values : [])
    .map((value) => String(value || '').trim())
    .filter((value) => value && !seen.has(value) && (seen.add(value), true));
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function pickImage(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return '';
}

function normalizeAiringStatus(value) {
  if (!value) return 'FINISHED';
  return String(value).toUpperCase();
}

function normalizeAniListMedia(media) {
  if (!media) return null;
  const title = media.title || {};
  const english = firstNonEmpty(title.english);
  const native = firstNonEmpty(title.native);
  const romaji = firstNonEmpty(title.romaji);
  const alternative = uniqueStrings([
    title.romaji,
    title.native,
    ...(media.synonyms || []),
  ]);
  return {
    provider: 'anilist',
    externalId: String(media.id),
    title: firstNonEmpty(english, native, romaji) || `AniList #${media.id}`,
    englishTitle: english,
    japaneseTitle: native,
    romajiTitle: romaji,
    alternativeTitles: alternative,
    description: firstNonEmpty(media.description),
    genres: uniqueStrings(media.genres || []),
    coverUrl: pickImage(
      media.coverImage?.extraLarge,
      media.coverImage?.large,
      media.coverImage?.medium,
    ),
    bannerUrl: pickImage(media.bannerImage),
    rating: typeof media.averageScore === 'number' ? media.averageScore : null,
    weightedScore: typeof media.meanScore === 'number' ? media.meanScore : null,
    popularity: typeof media.popularity === 'number' ? media.popularity : null,
    totalEpisodes: typeof media.episodes === 'number' ? media.episodes : null,
    season: typeof media.season === 'number' ? media.season : null,
    seasonInfo: media.seasonYear ? `Year ${media.seasonYear}` : '',
    releaseYear: typeof media.seasonYear === 'number' ? media.seasonYear : null,
    airingStatus: normalizeAiringStatus(media.status),
    status: normalizeAiringStatus(media.status),
    url: firstNonEmpty(media.url),
  };
}

function normalizeJikanAnime(anime) {
  if (!anime) return null;
  const alternative = uniqueStrings([
    ...(anime.title_synonyms || []),
    ...(anime.alternative_titles || []),
    anime.title_romaji,
  ]);
  const cover = anime.images?.jpg?.large_image_url
    || anime.images?.jpg?.image_url
    || anime.images?.webp?.large_image_url
    || '';
  const banner = anime.trailer?.images?.maximum_image_url || cover;
  return {
    provider: 'jikan',
    externalId: String(anime.mal_id || anime.id),
    title: firstNonEmpty(anime.title, anime.title_english) || `Jikan #${anime.mal_id}`,
    englishTitle: firstNonEmpty(anime.title_english),
    japaneseTitle: firstNonEmpty(anime.title_japanese),
    romajiTitle: firstNonEmpty(anime.title_romaji),
    alternativeTitles: alternative,
    description: firstNonEmpty(anime.synopsis, anime.description),
    genres: uniqueStrings((anime.genres || []).map((genre) => genre?.name)),
    coverUrl: cover,
    bannerUrl: banner,
    rating: typeof anime.score === 'number' ? anime.score : null,
    weightedScore: null,
    popularity: typeof anime.popularity === 'number' ? anime.popularity : null,
    totalEpisodes: typeof anime.episodes === 'number' ? anime.episodes : null,
    season: typeof anime.season === 'number' ? anime.season : null,
    seasonInfo: anime.year ? `Year ${anime.year}` : '',
    releaseYear: typeof anime.year === 'number' ? anime.year : null,
    airingStatus: normalizeAiringStatus(anime.status),
    status: normalizeAiringStatus(anime.status),
    url: firstNonEmpty(anime.url),
  };
}

function toExternalRecord(normalized) {
  if (!normalized) return null;
  return {
    provider: normalized.provider,
    externalId: normalized.externalId,
    title: normalized.title,
    englishTitle: normalized.englishTitle || '',
    japaneseTitle: normalized.japaneseTitle || '',
    romajiTitle: normalized.romajiTitle || '',
    alternativeTitles: Array.isArray(normalized.alternativeTitles) ? normalized.alternativeTitles : [],
    description: normalized.description || '',
    genres: Array.isArray(normalized.genres) ? normalized.genres : [],
    coverUrl: normalized.coverUrl || '',
    bannerUrl: normalized.bannerUrl || '',
    rating: normalized.rating ?? null,
    weightedScore: normalized.weightedScore ?? null,
    popularity: normalized.popularity ?? null,
    totalEpisodes: normalized.totalEpisodes ?? null,
    season: normalized.season ?? null,
    seasonInfo: normalized.seasonInfo || '',
    releaseYear: normalized.releaseYear ?? null,
    airingStatus: normalized.airingStatus || 'FINISHED',
    status: normalized.status || 'FINISHED',
    url: normalized.url || '',
    imported: false,
    fetchedAt: new Date(),
    fetchedFrom: normalized.provider,
  };
}

// ===== Search =====

async function searchExternal(query, { limit = 12 } = {}) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  // Primary: AniList.
  try {
    const media = await anilistSearch(trimmed);
    const normalized = normalizeAniListMedia(media);
    if (normalized) {
      // Cache the discovered record so later detail lookups are instant.
      try {
        await upsertExternal(toExternalRecord(normalized));
      } catch (cacheError) {
        // Cache failures must not break search.
      }
      return [normalized];
    }
  } catch (error) {
    // AniList failed; fall back to Jikan below.
  }

  // Fallback: Jikan search.
  try {
    const results = await jikanSearch(trimmed, { limit });
    const normalized = results.map(normalizeJikanAnime).filter(Boolean);
    for (const entry of normalized) {
      try {
        await upsertExternal(toExternalRecord(entry));
      } catch (cacheError) {
        // Ignore cache write failures.
      }
    }
    return normalized.slice(0, limit);
  } catch (error) {
    return [];
  }
}

// ===== Cache =====

async function findExternalByProviderId(provider, externalId) {
  return ExternalAnime.findOne({ provider, externalId: String(externalId) }).lean();
}

async function upsertExternal(record) {
  const existing = await findExternalByProviderId(record.provider, record.externalId);
  if (existing) {
    return ExternalAnime.findByIdAndUpdate(
      existing._id,
      { $set: { ...record, updatedAt: new Date() } },
      { returnDocument: 'after', runValidators: true },
    ).lean();
  }
  return ExternalAnime.findOneAndUpdate(
    { provider: record.provider, externalId: record.externalId },
    { $set: { ...record, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
    { returnDocument: 'after', upsert: true, runValidators: true },
  ).lean();
}

async function getExternalRecord(provider, externalId) {
  const existing = await findExternalByProviderId(provider, externalId);
  if (existing) {
    const ageMs = Date.now() - new Date(existing.fetchedAt || 0).getTime();
    if (ageMs < DEFAULT_TTL_HOURS * 60 * 60 * 1000) return existing;
    // Cache entry is stale; refresh it from the provider.
    if (provider === 'anilist') {
      const media = await anilistGetById(externalId).catch(() => null);
      if (!media) return existing;
      return upsertExternal(toExternalRecord(normalizeAniListMedia(media)));
    }
    if (provider === 'jikan') {
      const anime = await jikanGetById(externalId).catch(() => null);
      if (!anime) return existing;
      return upsertExternal(toExternalRecord(normalizeJikanAnime(anime)));
    }
    return existing;
  }
  if (provider === 'anilist') {
    const media = await anilistGetById(externalId).catch(() => null);
    if (!media) return null;
    return upsertExternal(toExternalRecord(normalizeAniListMedia(media)));
  }
  if (provider === 'jikan') {
    const anime = await jikanGetById(externalId).catch(() => null);
    if (!anime) return null;
    return upsertExternal(toExternalRecord(normalizeJikanAnime(anime)));
  }
  return null;
}

// Refresh one external record from its provider (used by background sync
// and the admin refresh action). Never creates playable episodes.
async function refreshExternal(provider, externalId) {
  const record = await getExternalRecord(provider, externalId);
  if (!record) return null;
  return record;
}

// Parse identifiers like "anilist-123", "jikan-456", "mal-789" or a raw id.
function parseExternalIdentifier(identifier) {
  if (typeof identifier !== 'string' || !identifier.trim()) return null;
  const value = identifier.trim();
  let match = /^anilist-(\d+)$/i.exec(value);
  if (match) return { provider: 'anilist', externalId: match[1] };
  match = /^jikan-(\d+)$/i.exec(value);
  if (match) return { provider: 'jikan', externalId: match[1] };
  match = /^mal-(\d+)$/i.exec(value);
  if (match) return { provider: 'jikan', externalId: match[1] };
  if (/^\d+$/.test(value)) return { provider: 'jikan', externalId: value };
  return null;
}

async function getExternalByIdentifier(identifier) {
  const parsed = parseExternalIdentifier(identifier);
  if (!parsed) return null;
  return getExternalRecord(parsed.provider, parsed.externalId);
}

// ===== Matching for search =====

function scoreExternalTitle(query, entry) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return 0;
  const titles = [entry?.title, entry?.englishTitle, entry?.japaneseTitle, ...(entry?.alternativeTitles || [])]
    .filter(Boolean)
    .map((title) => String(title).toLowerCase());
  return titles.some((title) => title.includes(q) || q.includes(title)) ? 1 : 0;
}

module.exports = {
  normalizeAniListMedia,
  normalizeJikanAnime,
  searchExternal,
  getExternalByIdentifier,
  getExternalRecord,
  refreshExternal,
  findExternalByProviderId,
  upsertExternal,
  parseExternalIdentifier,
  scoreExternalTitle,
  DEFAULT_TTL_HOURS,
};
