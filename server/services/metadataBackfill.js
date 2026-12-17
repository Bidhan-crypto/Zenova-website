// Backfill metadata for existing local anime records from the external
// metadata providers (AniList primary, Jikan fallback). Existing records
// are matched by provider id links or by title, then enriched with titles,
// images, description, genres, rating and release information. Only missing
// fields are filled; explicit admin values are preserved unless the current
// image is a YouTube thumbnail (which must be replaced by the provider art).

const Anime = require('../models/animeModel');
const {
  searchExternal,
  getExternalByIdentifier,
  scoreExternalTitle,
} = require('./externalAnimeService');

function isYouTubeThumbnail(url) {
  return typeof url === 'string' && url.includes('i.ytimg.com');
}

function normalizeForMatch(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function findMatchingExternal(anime) {
  // 1. Direct provider id links.
  if (anime.anilistId) {
    const record = await getExternalByIdentifier(`anilist-${anime.anilistId}`).catch(() => null);
    if (record) return record;
  }
  if (anime.malId) {
    const record = await getExternalByIdentifier(`jikan-${anime.malId}`).catch(() => null);
    if (record) return record;
  }
  if (anime.jikanId) {
    const record = await getExternalByIdentifier(`jikan-${anime.jikanId}`).catch(() => null);
    if (record) return record;
  }

  // 2. Title match against search results.
  try {
    const results = await searchExternal(anime.name, { limit: 5 });
    let best = null;
    let bestScore = 0;
    for (const entry of results) {
      const score = scoreExternalTitle(anime.name, entry);
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
    return best;
  } catch (error) {
    return null;
  }
}

async function applyExternalMetadata(anime, external) {
  const update = {};

  if (external.coverUrl && (isYouTubeThumbnail(anime.posterUrl) || !anime.posterUrl)) {
    update.posterUrl = external.coverUrl;
  }
  if ((external.bannerUrl || external.coverUrl) && (!anime.bannerUrl || isYouTubeThumbnail(anime.bannerUrl))) {
    update.bannerUrl = external.bannerUrl || external.coverUrl;
  }
  if (!update.description && external.description) {
    update.description = external.description;
  }
  if ((!anime.genres || anime.genres.length === 0) && Array.isArray(external.genres) && external.genres.length) {
    update.genres = external.genres;
  }
  if (!update.englishTitle && external.englishTitle) update.englishTitle = external.englishTitle;
  if (!update.romajiTitle && external.romajiTitle) update.romajiTitle = external.romajiTitle;
  if (!update.japaneseTitle && external.japaneseTitle) update.japaneseTitle = external.japaneseTitle;
  if ((!anime.alternativeTitles || anime.alternativeTitles.length === 0) && Array.isArray(external.alternativeTitles) && external.alternativeTitles.length) {
    update.alternativeTitles = external.alternativeTitles;
  }
  if (typeof external.rating === 'number' && (update.rating === undefined || update.rating === null)) {
    update.rating = external.rating;
  }
  if (typeof external.popularity === 'number' && (update.popularity === undefined || update.popularity === null)) {
    update.popularity = external.popularity;
  }
  if (typeof external.totalEpisodes === 'number' && (update.totalEpisodes === undefined || update.totalEpisodes === null)) {
    update.totalEpisodes = external.totalEpisodes;
  }
  if (external.releaseYear && (update.releaseYear === undefined || update.releaseYear === null)) {
    update.releaseYear = external.releaseYear;
  }
  if (external.seasonInfo && !update.seasonInfo) update.seasonInfo = external.seasonInfo;
  if (external.airingStatus && !update.airingStatus) update.airingStatus = external.airingStatus;

  // Link provider ids so future lookups do not need a title search.
  if (external.provider === 'anilist' && Number.isFinite(Number(external.externalId))) {
    update.anilistId = Number(external.externalId);
  }
  if (external.provider === 'jikan' && Number.isFinite(Number(external.externalId))) {
    update.jikanId = Number(external.externalId);
  }
  if (external.provider) update.metadataProvider = external.provider;
  if (external.externalId) update.metadataExternalId = external.externalId;
  if (!update.metadataFetchedAt) update.metadataFetchedAt = new Date();

  if (!Object.keys(update).length) return false;
  return Anime.findByIdAndUpdate(anime._id, { $set: update }, { new: true }).then((updated) => updated).catch(() => false);
}

async function backfillLocalAnimeMetadata() {
  const animeList = await Anime.find({}).lean();
  let updatedCount = 0;
  for (const anime of animeList) {
    const external = await findMatchingExternal(anime);
    if (!external) continue;
    const updated = await applyExternalMetadata(anime, external);
    if (updated) updatedCount += 1;
  }
  return updatedCount;
}

module.exports = { backfillLocalAnimeMetadata, findMatchingExternal, applyExternalMetadata };
