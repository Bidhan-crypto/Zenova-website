const express = require('express');
const mongoose = require('mongoose');
const Anime = require('../models/animeModel');
const Video = require('../models/videoModel');
const VideoImport = require('../models/videoImportModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/auth');
const {
  LANGUAGE_CODES,
  LANGUAGE_LABELS,
  parseVideoUrl,
  sanitizeText,
  facebookEmbedReference,
  videoKeyFor,
  fetchYouTubeVideo,
  fetchYouTubePlaylist,
  fetchFacebookVideo,
  fetchExternalWatch,
  identifyAnime,
} = require('../services/videoImport');
const { findOrCreateAnime, makeAnimeId } = require('../services/discovery');
const { synchronizeReviewState } = require('../services/videoReview');
const { searchExternal } = require('../services/externalAnimeService');

const router = express.Router();
const adminOnly = [auth, authorizeRoles('ADMIN', 'SUPERADMIN')];
const superadminOnly = [auth, authorizeRoles('SUPERADMIN')];

function httpError(status, code, message, extra = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  Object.assign(error, extra);
  return error;
}

// Lightweight per-user rate limit for provider-backed endpoints (admin-only
// routes, so limits stay generous; they mainly guard against loops/quota burn).
const rateBuckets = new Map();
function rateLimit(windowMs, max) {
  return (req, res, next) => {
    const key = `${req.user?.id || req.ip}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now - bucket.start >= windowMs) {
      rateBuckets.set(key, { start: now, count: 1 });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > max) {
      return res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many importer requests. Wait a minute and try again.' });
    }
    return next();
  };
}

function stripTags(value, maxLength) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function validateHttpsUrl(value) {
  if (!value) return '';
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (['localhost', '127.0.0.1', '::1'].includes(url.hostname)) return null;
  return url.href;
}

// Short-lived metadata cache shared between /fetch or /playlist and /import.
// Import still re-validates playback from the cached metadata, but avoids
// calling YouTube/Facebook twice for the same video during one admin action.
const VIDEO_META_CACHE_TTL_MS = 5 * 60 * 1000;
const VIDEO_META_CACHE_LIMIT = 200;
const videoMetaCache = new Map();

function videoMetaCacheKey(provider, externalVideoId, sourceUrl = '') {
  return provider === 'facebook'
    ? `facebook:${externalVideoId}:${sourceUrl || ''}`
    : provider === 'external'
      ? `external:${externalVideoId}:${sourceUrl || ''}`
      : `${provider}:${externalVideoId}`;
}

function getCachedVideoMeta(provider, externalVideoId, sourceUrl = '') {
  const key = videoMetaCacheKey(provider, externalVideoId, sourceUrl);
  const entry = videoMetaCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    videoMetaCache.delete(key);
    return null;
  }
  return entry.meta;
}

function setCachedVideoMeta(provider, externalVideoId, meta, sourceUrl = '') {
  if (!provider || !externalVideoId || !meta) return;
  if (videoMetaCache.size >= VIDEO_META_CACHE_LIMIT) {
    const now = Date.now();
    for (const [key, entry] of videoMetaCache) {
      if (entry.expiresAt <= now) videoMetaCache.delete(key);
    }
    while (videoMetaCache.size >= VIDEO_META_CACHE_LIMIT) {
      const oldestKey = videoMetaCache.keys().next().value;
      if (oldestKey === undefined) break;
      videoMetaCache.delete(oldestKey);
    }
  }
  videoMetaCache.set(videoMetaCacheKey(provider, externalVideoId, sourceUrl), {
    meta,
    expiresAt: Date.now() + VIDEO_META_CACHE_TTL_MS,
  });
}

async function logAttempt(fields) {
  try {
    return await VideoImport.create(fields);
  } catch (error) {
    console.error(`Video import log failed: ${error.name}`);
    return null;
  }
}

function episodeRefOf(episode) {
  if (!episode) return '';
  return episode.provider === 'facebook'
    ? (episode.externalVideoId || '')
    : (episode.youtubeVideoId || episode.externalVideoId || '');
}

async function findExistingEpisode(provider, externalVideoId) {
  const query = provider === 'facebook' || provider === 'external'
    ? { 'seasons.episodes.externalVideoId': externalVideoId }
    : {
        $or: [
          { 'seasons.episodes.youtubeVideoId': externalVideoId },
          { 'seasons.episodes.externalVideoId': externalVideoId },
        ],
      };
  const anime = await Anime.findOne(query)
    .select('animeId name seasons.seasonNumber seasons.episodes')
    .lean();
  if (!anime) return null;
  for (const season of anime.seasons || []) {
    for (const episode of season.episodes || []) {
      if (episodeRefOf(episode) === externalVideoId) {
        return {
          animeId: anime.animeId,
          animeName: anime.name,
          seasonNumber: season.seasonNumber,
          episodeNumber: episode.episodeNumber,
          language: episode.language || '',
          provider: episode.provider || 'youtube',
        };
      }
    }
  }
  return null;
}

async function loadAnimeDocs() {
  return Anime.find({})
    .select('animeId name seasons.seasonNumber availableLanguages')
    .lean();
}

async function enrichCandidate(candidate, animeDocs) {
  const needsChannelLookup = candidate.provider === 'youtube' && Boolean(candidate.channelId);
  const [identification, duplicate, channel] = await Promise.all([
    identifyAnime(
      {
        title: candidate.title,
        description: candidate.description,
        channelTitle: candidate.channelTitle,
        playlistTitle: candidate.playlistTitle || '',
        animeTitle: candidate.animeTitle || '',
        identificationHints: candidate.identificationHints || {},
      },
      animeDocs,
      {
        allowDefaultSeason: candidate.provider !== 'facebook',
        allowExternalAnimeLookup: candidate.provider !== 'facebook',
      }
    ),
    findExistingEpisode(candidate.provider, candidate.externalVideoId),
    needsChannelLookup
      ? AuthorizedChannel.findOne({ channelId: candidate.channelId })
        .select('rightsVerificationStatus active permissionExpiresAt')
        .lean()
      : Promise.resolve(null),
  ]);

  let sourceAuthorization = 'confirmation-required';
  if (needsChannelLookup) {
    if (channel && channel.rightsVerificationStatus === 'verified' && channel.active
      && (!channel.permissionExpiresAt || new Date(channel.permissionExpiresAt) > new Date())) {
      sourceAuthorization = 'authorized-channel';
    }
  } else if (candidate.provider === 'external') {
    sourceAuthorization = 'embed-domain-authorized';
  }

  return { identification, duplicate, sourceAuthorization };
}

function positiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num >= 1 ? num : null;
}

async function createAnimeFromPayload(user, payload) {
  if (payload.newAnime && typeof payload.newAnime === 'object') {
    const incoming = payload.newAnime;
    const name = sanitizeText(incoming.name, 150);
    if (!name) throw httpError(400, 'ANIME_REQUIRED', 'Give the new anime a title before importing.');
    const posterUrl = validateHttpsUrl(sanitizeText(incoming.posterUrl, 1000));
    const bannerUrl = validateHttpsUrl(sanitizeText(incoming.bannerUrl, 1000));
    if (posterUrl === null || bannerUrl === null) {
      throw httpError(400, 'INVALID_ANIME_METADATA', 'Poster and banner must be valid https image URLs.');
    }
    const genres = (Array.isArray(incoming.genres) ? incoming.genres : [])
      .map((genre) => sanitizeText(genre, 40))
      .filter(Boolean)
      .slice(0, 20);
    const releaseYear = Number(incoming.releaseYear);
    const metadataProvider = ['anilist', 'jikan'].includes(incoming.metadataProvider)
      ? incoming.metadataProvider
      : null;
    const anime = await Anime.create({
      animeId: makeAnimeId(name) || `anime-${Date.now()}`,
      name,
      description: stripTags(incoming.description, 5000),
      posterUrl: posterUrl || '',
      bannerUrl: bannerUrl || posterUrl || '',
      thumbnailUrl: posterUrl || '',
      genres,
      releaseYear: Number.isInteger(releaseYear) && releaseYear >= 1900 && releaseYear <= 2100 ? releaseYear : undefined,
      status: sanitizeText(incoming.status, 40) || undefined,
      englishTitle: sanitizeText(incoming.englishTitle, 150),
      japaneseTitle: sanitizeText(incoming.japaneseTitle, 150),
      romajiTitle: sanitizeText(incoming.romajiTitle, 150),
      alternativeTitles: (Array.isArray(incoming.alternativeTitles) ? incoming.alternativeTitles : [])
        .map((title) => sanitizeText(title, 150)).filter(Boolean).slice(0, 20),
      metadataProvider,
      metadataExternalId: metadataProvider ? sanitizeText(incoming.metadataExternalId, 60) : null,
      anilistId: metadataProvider === 'anilist' && Number(incoming.metadataExternalId) > 0 ? Number(incoming.metadataExternalId) : undefined,
      malId: metadataProvider === 'jikan' && Number(incoming.metadataExternalId) > 0 ? Number(incoming.metadataExternalId) : undefined,
      metadataFetchedAt: metadataProvider ? new Date() : null,
      publicationStatus: 'pending',
      verificationStatus: 'pending',
      availableLanguages: [],
    });
    return { anime, created: true };
  }

  const title = sanitizeText(payload.animeTitle, 150);
  if (!title) throw httpError(400, 'ANIME_REQUIRED', 'Select an existing anime or confirm creating a new one.');
  const result = await findOrCreateAnime(title, {
    description: sanitizeText(payload.description, 5000),
    thumbnailUrl: sanitizeText(payload.thumbnailUrl, 1000),
    channelId: '',
    channelTitle: '',
    audioLanguage: LANGUAGE_CODES.includes(payload.language) ? payload.language : '',
    language: LANGUAGE_CODES.includes(payload.language) ? payload.language : '',
  });
  if (!result.anime) throw httpError(400, 'ANIME_REQUIRED', 'Could not create the anime record from that title.');
  return { anime: result.anime, created: Boolean(result.created) };
}

// Automatically creates an anime record using metadata resolved from AniList/Jikan,
// without requiring any manual input from the administrator.
async function createAnimeAutomatically(user, payload) {
  const name = sanitizeText(payload.name, 150);
  if (!name) throw httpError(400, 'ANIME_REQUIRED', 'Could not determine an anime title for this video.');
  const posterUrl = validateHttpsUrl(sanitizeText(payload.posterUrl || '', 1000)) || '';
  const bannerUrl = validateHttpsUrl(sanitizeText(payload.bannerUrl || '', 1000)) || posterUrl || '';
  const genres = (Array.isArray(payload.genres) ? payload.genres : [])
    .map((genre) => sanitizeText(genre, 40))
    .filter(Boolean)
    .slice(0, 20);
  const releaseYear = Number(payload.releaseYear);
  const metadataProvider = ['anilist', 'jikan'].includes(payload.metadataProvider)
    ? payload.metadataProvider
    : null;
  const metadataExternalId = metadataProvider ? sanitizeText(payload.metadataExternalId || '', 60) : null;
  const animeId = makeAnimeId(name) || `anime-${Date.now()}`;
  const language = ['hi', 'ja', 'en'].includes(payload.audioLanguage) ? payload.audioLanguage : '';
  const anime = await Anime.create({
    animeId,
    name,
    description: stripTags(payload.description || '', 5000),
    posterUrl,
    bannerUrl,
    thumbnailUrl: posterUrl || '',
    genres,
    releaseYear: Number.isInteger(releaseYear) && releaseYear >= 1900 && releaseYear <= 2100 ? releaseYear : undefined,
    metadataProvider,
    metadataExternalId,
    anilistId: metadataProvider === 'anilist' && Number(payload.metadataExternalId || 0) > 0 ? Number(payload.metadataExternalId) : undefined,
    malId: metadataProvider === 'jikan' && Number(payload.metadataExternalId || 0) > 0 ? Number(payload.metadataExternalId) : undefined,
    metadataFetchedAt: metadataProvider ? new Date() : null,
    totalEpisodes: Number.isInteger(payload.totalEpisodes) && payload.totalEpisodes > 0 ? payload.totalEpisodes : undefined,
    seasonInfo: sanitizeText(payload.seasonInfo || '', 100) || undefined,
    publicationStatus: 'pending',
    verificationStatus: 'pending',
    availableLanguages: language ? [language] : [],
  });
  return { anime, created: true };
}

async function performImport(user, payload, importSource, context = {}) {
  const provider = payload.provider;
  const externalVideoId = sanitizeText(payload.externalVideoId, 100);
  if (!['youtube', 'facebook', 'external'].includes(provider) || !externalVideoId) {
    throw httpError(400, 'INVALID_VIDEO', 'A valid provider and video reference are required.');
  }

  const requestedFacebookSourceUrl = sanitizeText(payload.sourceUrl, 2048)
    || `https://www.facebook.com/watch/?v=${externalVideoId}`;
  const cacheSourceUrl = provider === 'facebook'
    ? (validateHttpsUrl(requestedFacebookSourceUrl) || requestedFacebookSourceUrl)
    : provider === 'external'
      ? (validateHttpsUrl(sanitizeText(payload.sourceUrl, 2048)) || '')
      : '';

  // Avoid provider calls and identification work when this video is already
  // linked to an episode in the catalogue.
  const existingEpisode = await findExistingEpisode(provider, externalVideoId);
  if (existingEpisode) {
    throw httpError(409, 'DUPLICATE', 'THIS VIDEO HAS ALREADY BEEN ADDED.', { existing: existingEpisode });
  }

  // Re-verify against the provider server-side; never trust client metadata
  // for embeddability or the canonical source details. Metadata fetched
  // moments ago by /fetch or /playlist is reused for this short window.
  let meta = getCachedVideoMeta(provider, externalVideoId, cacheSourceUrl);
  if (!meta) {
    if (provider === 'youtube') {
      meta = await fetchYouTubeVideo(externalVideoId);
    } else if (provider === 'facebook') {
      meta = await fetchFacebookVideo({
        externalVideoId,
        sourceUrl: cacheSourceUrl || `https://www.facebook.com/watch/?v=${externalVideoId}`,
      });
    } else {
      meta = await fetchExternalWatch({
        provider,
        externalVideoId,
        sourceUrl: cacheSourceUrl,
      });
    }
    setCachedVideoMeta(provider, externalVideoId, meta, cacheSourceUrl);
  }
  if (provider === 'youtube') {
    if (meta.playbackStatus !== 'available') {
      throw httpError(409, 'VIDEO_UNAVAILABLE', 'That YouTube video cannot be embedded, so it cannot be imported as a playable episode.');
    }
  } else if (provider === 'external') {
    if (meta.playbackStatus !== 'available' || !meta.embedReference) {
      throw httpError(409, 'VIDEO_UNAVAILABLE', meta.playbackReason || 'This external watch page does not permit embedding.');
    }
    if (!payload.authorizationConfirmed || !payload.embedConfirmed) {
      throw httpError(400, 'EXTERNAL_AUTHORIZATION_REQUIRED', 'Confirm source authorization and embed permission before importing an external watch page.');
    }
  } else if (meta.playbackStatus === 'unavailable') {
    throw httpError(409, 'VIDEO_UNAVAILABLE', meta.playbackReason);
  }
  const playbackStatus = provider === 'facebook'
    ? (payload.playbackConfirmed === true ? 'available' : 'unknown')
    : (meta.playbackStatus || 'unknown');

  // Run anime identification server-side using the freshly fetched metadata.
  const animeDocs = context.animeDocs || await loadAnimeDocs();
  const identification = await identifyAnime(
    {
      title: meta.title,
      description: meta.description,
      channelTitle: meta.channelTitle,
      playlistTitle: meta.playlistTitle || '',
      animeTitle: meta.animeTitle || '',
      identificationHints: meta.identificationHints || {},
    },
    animeDocs,
    {
      allowDefaultSeason: provider !== 'facebook',
      allowExternalAnimeLookup: provider !== 'facebook',
    }
  );
  // If anime is identified, use the detected season/episode.
  // If not, we'll let the user enter them manually during import.
  // Do not block the import just because metadata is missing.

  const videoKey = videoKeyFor(provider, externalVideoId);
  const existingVideo = await Video.findOne({ videoId: videoKey }).select('_id approved publicationStatus').lean();
  if (existingVideo?.approved && existingVideo?.publicationStatus === 'published') {
    throw httpError(409, 'DUPLICATE', 'THIS VIDEO HAS ALREADY BEEN ADDED.', { existing: null });
  }

  // Determine season and episode numbers: use payload values if provided (from manual entry),
  // otherwise fall back to identification results, with YouTube defaulting to 1.
  const payloadSeason = payload.seasonNumber ? Number(payload.seasonNumber) : null;
  const payloadEpisode = payload.episodeNumber ? Number(payload.episodeNumber) : null;
  const seasonNumber = payloadSeason != null && payloadSeason >= 1
    ? payloadSeason
    : Number.isInteger(identification.seasonNumber) && identification.seasonNumber >= 1
      ? identification.seasonNumber
      : provider === 'youtube' ? 1 : null;
  const episodeNumber = payloadEpisode != null && payloadEpisode >= 1
    ? payloadEpisode
    : Number.isInteger(identification.episodeNumber) && identification.episodeNumber >= 1
      ? identification.episodeNumber
      : provider === 'youtube' ? 1 : null;

  // Detect language: use payload language if provided, otherwise fall back to identification.
  const payloadLanguage = payload.language ? String(payload.language).trim() : '';
  const detectedLanguage = payloadLanguage && LANGUAGE_CODES.includes(payloadLanguage)
    ? payloadLanguage
    : (identification.language && LANGUAGE_CODES.includes(identification.language)
      ? identification.language
      : 'unknown');

  // Find or create the anime record automatically. Manual fields from the
  // importer form were pre-filled from identification, so they are safe to
  // prefer when the administrator explicitly edits them.
  const payloadAnimeId = payload.animeId ? sanitizeText(payload.animeId, 200) : '';
  const payloadAnimeTitle = payload.animeTitle ? sanitizeText(payload.animeTitle, 150) : '';
  const identifiedTitle = String(identification.animeTitle || '').trim();
  const manualTitleDiffers = Boolean(payloadAnimeTitle)
    && payloadAnimeTitle.toLowerCase() !== identifiedTitle.toLowerCase()
    && payloadAnimeTitle.toLowerCase() !== String(identification.matchedAnime?.name || '').toLowerCase();
  const effectiveAnimeTitle = payloadAnimeTitle || identifiedTitle;

  // Facebook and external-watch imports have no safe default season/episode
  // fallback: anime, season, episode and language must be known before saving.
  if (provider === 'facebook' || provider === 'external') {
    const missingIdentity = [
      !effectiveAnimeTitle && 'anime',
      !(Number.isInteger(seasonNumber) && seasonNumber >= 1) && 'season',
      !(Number.isInteger(episodeNumber) && episodeNumber >= 1) && 'episode',
      !(detectedLanguage && detectedLanguage !== 'unknown') && 'language',
    ].filter(Boolean);
    if (missingIdentity.length) {
      throw httpError(
        409,
        'IDENTITY_INCOMPLETE',
        `${provider === 'facebook' ? 'Facebook videos' : 'External watch pages'} require the anime, season, episode number and language. Missing: ${missingIdentity.join(', ')}. Enter them manually and try again.`
      );
    }
  }

  let anime = null;
  let createdAnime = false;

  if (payloadAnimeId) {
    anime = await Anime.findOne({ animeId: payloadAnimeId });
    if (!anime) {
      throw httpError(404, 'ANIME_NOT_FOUND', 'The selected anime no longer exists.');
    }
  } else if (identification.matchedAnime && !manualTitleDiffers) {
    anime = await Anime.findOne({ animeId: identification.matchedAnime.animeId });
    if (!anime) throw httpError(404, 'ANIME_NOT_FOUND', 'The matched anime no longer exists.');
  }

  if (!anime && effectiveAnimeTitle) {
    if (manualTitleDiffers) {
      // The administrator chose a different title/anime: match an existing
      // catalogue entry by that title or create it without mixing metadata
      // from the originally detected (different) anime.
      const resolved = await findOrCreateAnime(effectiveAnimeTitle, {
        description: sanitizeText(meta.description || '', 5000),
        thumbnailUrl: sanitizeText(meta.thumbnailUrl || '', 1000),
        channelId: provider === 'youtube' ? (meta.channelId || '') : '',
        channelTitle: sanitizeText(meta.channelTitle || '', 200),
        audioLanguage: detectedLanguage,
        language: detectedLanguage,
      }, animeDocs);
      if (!resolved.anime) {
        throw httpError(400, 'ANIME_REQUIRED', 'Could not create the anime record from that title.');
      }
      // findOrCreateAnime matches against the lean catalogue list, so an
      // existing title match must be re-loaded as a Mongoose document before
      // seasons/episodes are edited and saved.
      anime = typeof resolved.anime.save === 'function'
        ? resolved.anime
        : await Anime.findOne({ animeId: resolved.anime.animeId });
      if (!anime) {
        throw httpError(404, 'ANIME_NOT_FOUND', 'The matched anime no longer exists.');
      }
      createdAnime = Boolean(resolved.created);
    } else {
      // Try to resolve via AniList/Jikan metadata first, then create a new anime record.
      const externalMeta = identification.animeMetadata || null;
      const created = await createAnimeAutomatically(user, {
        name: effectiveAnimeTitle,
        description: externalMeta?.description || meta.description || '',
        thumbnailUrl: externalMeta?.posterUrl || meta.thumbnailUrl || '',
        posterUrl: externalMeta?.posterUrl || meta.thumbnailUrl || '',
        bannerUrl: externalMeta?.bannerUrl || meta.thumbnailUrl || '',
        genres: externalMeta?.genres || [],
        releaseYear: externalMeta?.releaseYear || null,
        metadataProvider: externalMeta?.metadataProvider || null,
        metadataExternalId: externalMeta?.metadataExternalId || null,
        totalEpisodes: externalMeta?.totalEpisodes || null,
        seasonInfo: externalMeta?.seasonInfo || '',
        audioLanguage: detectedLanguage,
      });
      anime = created.anime;
      createdAnime = created.created;
    }
  }
  if (!anime) {
    throw httpError(400, 'ANIME_IDENTIFICATION_FAILED', 'Could not identify the anime from this video. The video may not be a recognised anime episode.');
  }

  if (anime.publicationStatus === 'rejected') {
    throw httpError(409, 'ANIME_REJECTED', 'That anime was rejected and cannot receive published episodes.');
  }

  // Find or create the season automatically.
  let season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
  if (!season) {
    anime.seasons.push({ seasonNumber, episodeCount: 0, episodes: [] });
    season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
  }

  let episode = season.episodes.find((item) => item.episodeNumber === episodeNumber);
  if (episode && episodeRefOf(episode) && episodeRefOf(episode) !== externalVideoId) {
    throw httpError(409, 'EPISODE_SLOT_TAKEN', 'That season/episode slot already has a different video. Choose another episode number or resolve the existing record first.', {
      existing: {
        animeId: anime.animeId,
        seasonNumber,
        episodeNumber,
        reference: episodeRefOf(episode),
      },
    });
  }
  if (!episode) {
    season.episodes.push({ episodeNumber, title: '' });
    episode = season.episodes.find((item) => item.episodeNumber === episodeNumber);
  }

  const now = new Date();
  const episodeTitle = sanitizeText(payload.episodeTitle || identification.episodeTitle || meta.title, 300);
  const description = sanitizeText(meta.description, 5000);
  // Thumbnail and duration are optional for Facebook imports: fall back to
  // the anime poster when the provider supplies no thumbnail. Duration may
  // stay 0 ("Unknown") without blocking the import.
  const thumbnailUrl = sanitizeText(meta.thumbnailUrl, 1000)
    || sanitizeText(anime.posterUrl, 1000)
    || sanitizeText(anime.thumbnailUrl, 1000)
    || '';
  const sourceUrl = provider === 'youtube'
    ? `https://www.youtube.com/watch?v=${externalVideoId}`
    : (validateHttpsUrl(sanitizeText(meta.sourceUrl, 2048)) || meta.sourceUrl);

  let video = await Video.findOne({ videoId: videoKey });
  if (!video) video = new Video({ videoId: videoKey });
  Object.assign(video, {
    provider,
    externalVideoId,
    title: sanitizeText(meta.title, 300) || sourceUrl,
    description,
    thumbnailUrl,
    channelId: provider === 'youtube' ? (meta.channelId || '') : '',
    channelTitle: sanitizeText(meta.channelTitle, 200),
    durationSeconds: meta.durationSeconds || 0,
    durationStr: meta.durationStr || '',
    publishedAt: meta.publishedAt || undefined,
    audioLanguage: detectedLanguage,
    language: ['hi', 'ja', 'en'].includes(detectedLanguage) ? detectedLanguage : 'unknown',
    videoUrl: sourceUrl,
    sourceUrl,
    embedReference: meta.embedReference,
    playbackStatus,
    playbackConfirmed: provider === 'facebook' && playbackStatus === 'available',
    importSource,
    importedBy: user.id,
    importedByUsername: user.username,
    importedAt: now,
    lastVerifiedAt: now,
    animeId: anime._id,
    animeTitle: anime.name,
    episodeTitle,
    seasonNumber,
    episodeNumber,
    metadataConfidence: identification.metadataConfidence || 'low',
    rejectionReason: '',
  });

  Object.assign(episode, {
    title: episodeTitle,
    provider,
    externalVideoId,
    sourceUrl,
    embedReference: meta.embedReference,
    playbackStatus,
    playbackConfirmed: provider === 'facebook' && playbackStatus === 'available',
    language: LANGUAGE_LABELS[detectedLanguage] || 'Japanese',
    ...( ['hi', 'ja', 'en'].includes(detectedLanguage) ? { titleLanguage: detectedLanguage } : {}),
    description,
    thumbnailUrl,
    durationSeconds: meta.durationSeconds || 0,
    channelId: provider === 'youtube' ? (meta.channelId || '') : '',
    channelTitle: sanitizeText(meta.channelTitle, 200),
    publishedAt: meta.publishedAt || undefined,
    verificationStatus: 'verified',
    authorizationConfirmed: true,
    importedBy: user.id,
    importedAt: now,
    lastVerifiedAt: now,
  });
  if (provider === 'youtube') episode.youtubeVideoId = externalVideoId;
  else episode.youtubeVideoId = undefined;

  season.episodeCount = season.episodes.length;
  anime.totalSeasons = anime.seasons.length;
  anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
  anime.publicationStatus = 'published';
  anime.verificationStatus = 'verified';
  anime.discoveryStatus = 'organized';
  if (detectedLanguage && detectedLanguage !== 'unknown' && !anime.availableLanguages.includes(detectedLanguage)) {
    anime.availableLanguages.push(detectedLanguage);
  }

  synchronizeReviewState(video, episode, 'approved');
  video.approvedBy = user.id;
  video.approvedAt = now;
  episode.approvedBy = user.id;
  episode.approvedAt = now;

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await anime.save({ session });
      await video.save({ session });
    });
  } finally {
    await session.endSession();
  }

  await logAttempt({
    provider,
    externalVideoId,
    sourceUrl,
    title: video.title,
    animeId: anime._id,
    animeSlug: anime.animeId,
    animeTitle: anime.name,
    seasonNumber,
    episodeNumber,
    language: detectedLanguage,
    status: 'SUCCESS',
    importSource,
    videoRef: video._id,
    importedBy: user.id,
    importedByUsername: user.username,
  });

  return {
    video,
    anime,
    createdAnime,
    seasonNumber,
    episodeNumber,
    watchPath: `/watch/${anime.animeId}/${seasonNumber}/${episodeNumber}`,
    identification,
  };
}

async function performImportLogged(user, payload, importSource = 'manual', context = {}) {
  try {
    return await performImport(user, payload, importSource, context);
  } catch (error) {
    const status = error.code === 'DUPLICATE' || error.code === 'EPISODE_SLOT_TAKEN'
      ? 'DUPLICATE'
      : error.code === 'VIDEO_UNAVAILABLE'
        ? 'UNAVAILABLE'
        : 'FAILED';
    await logAttempt({
      provider: payload.provider || 'youtube',
      externalVideoId: sanitizeText(payload.externalVideoId, 100),
      sourceUrl: sanitizeText(payload.sourceUrl, 2048),
      title: sanitizeText(payload.videoTitle || payload.episodeTitle, 300),
      animeSlug: sanitizeText(payload.animeId, 200),
      animeTitle: sanitizeText(payload.animeTitle, 150),
      seasonNumber: positiveInt(payload.seasonNumber) || undefined,
      episodeNumber: positiveInt(payload.episodeNumber) || undefined,
      language: sanitizeText(payload.language, 10),
      status,
      errorMessage: sanitizeText(error.message, 300),
      importSource,
      importedBy: user.id,
      importedByUsername: user.username,
    });
    throw error;
  }
}

function sendError(res, error) {
  if (error.status) {
    return res.status(error.status).json({
      code: error.code || 'IMPORT_FAILED',
      message: error.message,
      ...(error.existing ? { existing: error.existing } : {}),
      ...(error.availableSeasons ? { availableSeasons: error.availableSeasons } : {}),
    });
  }
  console.error(`Video import failed: ${error.name}`);
  return res.status(500).json({ code: 'IMPORT_FAILED', message: 'The video importer could not complete that request. Check the server logs.' });
}

router.get('/config', ...adminOnly, (req, res) => {
  res.json({
    youtubeConfigured: Boolean(process.env.YOUTUBE_API_KEY),
    facebookConfigured: true,
    facebookGraphConfigured: Boolean(String(process.env.META_API_KEY || '').trim()),
  });
});

router.post('/fetch', ...adminOnly, rateLimit(60 * 1000, 120), async (req, res) => {
  let parsed;
  try {
    parsed = parseVideoUrl(req.body?.url);
  } catch (error) {
    return sendError(res, error);
  }
  if (parsed.kind === 'playlist') {
    return res.status(400).json({
      code: 'PLAYLIST_URL',
      message: 'That is a playlist link. Use Bulk Playlist Import to fetch its videos.',
    });
  }

  try {
    const candidate = parsed.provider === 'youtube'
      ? await fetchYouTubeVideo(parsed.externalVideoId)
      : parsed.provider === 'facebook'
        ? await fetchFacebookVideo(parsed)
        : await fetchExternalWatch(parsed);
    setCachedVideoMeta(
      candidate.provider,
      candidate.externalVideoId,
      candidate,
      candidate.provider === 'facebook' || candidate.provider === 'external' ? candidate.sourceUrl : ''
    );
    const animeDocs = await loadAnimeDocs();
    const enriched = await enrichCandidate(candidate, animeDocs);
    return res.json({ video: candidate, ...enriched });
  } catch (error) {
    if (error.status) {
      await logAttempt({
        provider: parsed.provider,
        externalVideoId: parsed.externalVideoId,
        sourceUrl: parsed.sourceUrl,
        status: error.code === 'VIDEO_UNAVAILABLE' ? 'UNAVAILABLE' : 'FAILED',
        errorMessage: sanitizeText(error.message, 300),
        importedBy: req.user.id,
        importedByUsername: req.user.username,
      });
    }
    return sendError(res, error);
  }
});

router.post('/playlist', ...adminOnly, rateLimit(60 * 1000, 20), async (req, res) => {
  let parsed;
  try {
    parsed = parseVideoUrl(req.body?.url);
  } catch (error) {
    return sendError(res, error);
  }
  if (parsed.provider !== 'youtube') {
    return res.status(400).json({ code: 'UNSUPPORTED_PLATFORM', message: 'Bulk playlist import currently supports YouTube playlists only.' });
  }
  const playlistId = parsed.kind === 'playlist' ? parsed.playlistId : parsed.playlistId;
  if (!playlistId) {
    return res.status(400).json({ code: 'UNSUPPORTED_URL', message: 'That link has no playlist ID. Paste a youtube.com/playlist?list=… link.' });
  }

  try {
    const result = await fetchYouTubePlaylist(playlistId, { maxItems: req.body?.maxItems });
    // One catalogue query supplies both anime identification fields and the
    // duplicate-reference map (previously this loaded the collection twice).
    const animeDocs = await Anime.find({})
      .select('animeId name seasons.seasonNumber availableLanguages seasons.episodes.provider seasons.episodes.youtubeVideoId seasons.episodes.externalVideoId seasons.episodes.episodeNumber')
      .lean();
    const refMap = new Map();
    for (const anime of animeDocs) {
      for (const season of anime.seasons || []) {
        for (const episode of season.episodes || []) {
          const ref = episode.provider === 'facebook' || episode.provider === 'external'
            ? episode.externalVideoId
            : (episode.youtubeVideoId || episode.externalVideoId);
          if (ref) {
            refMap.set(ref, {
              animeId: anime.animeId,
              animeName: anime.name,
              seasonNumber: season.seasonNumber,
              episodeNumber: episode.episodeNumber,
            });
          }
        }
      }
    }
    for (const video of result.videos) {
      setCachedVideoMeta(video.provider || 'youtube', video.externalVideoId, video);
    }
    const videos = await Promise.all(result.videos.map(async (video) => ({
      ...video,
      identification: await identifyAnime(
        { title: video.title, description: video.description, channelTitle: video.channelTitle },
        animeDocs
      ),
      duplicate: refMap.get(video.externalVideoId) || null,
    })));
    return res.json({
      playlist: result.playlist,
      videos,
      unavailableIds: result.unavailableIds,
      missingEpisodeNumbers: result.missingEpisodeNumbers,
      truncated: result.truncated,
      pagesFetched: result.pagesFetched,
    });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/import', ...adminOnly, rateLimit(60 * 1000, 60), async (req, res) => {
  try {
    const result = await performImportLogged(req.user, req.body || {}, 'manual');
    return res.status(201).json({
      message: 'Episode added to Zenova.',
      videoId: result.video.videoId,
      animeId: result.anime.animeId,
      seasonNumber: result.seasonNumber,
      episodeNumber: result.episodeNumber,
      createdAnime: result.createdAnime,
      watchPath: result.watchPath,
    });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/import-batch', ...adminOnly, rateLimit(60 * 1000, 10), async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length || items.length > 50) {
    return res.status(400).json({ code: 'INVALID_BATCH', message: 'Send between 1 and 50 videos per batch import.' });
  }
  const results = [];
  // Load the catalogue once for the whole batch instead of once per video.
  // Keep the in-memory list in sync as episodes create or extend anime.
  const context = { animeDocs: await loadAnimeDocs() };
  for (const item of items) {
    try {
      const result = await performImportLogged(req.user, item || {}, 'playlist', context);
      if (result?.anime) {
        const { anime } = result;
        let doc = context.animeDocs.find((entry) => entry.animeId === anime.animeId);
        if (!doc) {
          doc = {
            _id: anime._id,
            animeId: anime.animeId,
            name: anime.name,
            seasons: [],
            availableLanguages: [],
          };
          context.animeDocs.push(doc);
        }
        doc.name = anime.name || doc.name;
        doc.seasons = doc.seasons || [];
        for (const season of anime.seasons || []) {
          if (!doc.seasons.some((entry) => entry.seasonNumber === season.seasonNumber)) {
            doc.seasons.push({ seasonNumber: season.seasonNumber });
          }
        }
        if (Array.isArray(anime.availableLanguages)) {
          doc.availableLanguages = anime.availableLanguages;
        }
      }
      results.push({
        externalVideoId: item.externalVideoId || '',
        provider: item.provider || 'youtube',
        status: 'SUCCESS',
        message: 'Episode added to Zenova.',
        watchPath: result.watchPath,
      });
    } catch (error) {
      results.push({
        externalVideoId: item?.externalVideoId || '',
        provider: item?.provider || 'youtube',
        status: error.code === 'DUPLICATE' || error.code === 'EPISODE_SLOT_TAKEN' ? 'DUPLICATE' : 'FAILED',
        code: error.code || 'IMPORT_FAILED',
        message: error.message,
        ...(error.existing ? { existing: error.existing } : {}),
        ...(error.availableSeasons ? { availableSeasons: error.availableSeasons } : {}),
      });
    }
  }
  return res.json({
    results,
    summary: {
      total: results.length,
      succeeded: results.filter((r) => r.status === 'SUCCESS').length,
      failed: results.filter((r) => r.status === 'FAILED').length,
      duplicates: results.filter((r) => r.status === 'DUPLICATE').length,
    },
  });
});

router.get('/anime-options', ...adminOnly, async (req, res) => {
  try {
    const animeList = await Anime.find({})
      .select('animeId name seasons.seasonNumber availableLanguages')
      .sort({ name: 1 })
      .lean();
    res.json({
      anime: animeList.map((anime) => ({
        animeId: anime.animeId,
        name: anime.name,
        seasons: [...new Set((anime.seasons || []).map((s) => s.seasonNumber))].sort((a, b) => a - b),
        availableLanguages: anime.availableLanguages || [],
      })),
    });
  } catch (error) {
    console.error(`Anime options failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load the anime list.' });
  }
});

router.get('/anime-suggestions', ...adminOnly, async (req, res) => {
  const query = sanitizeText(req.query.title, 150);
  if (!query) return res.status(400).json({ message: 'Pass ?title= to search AniList/Jikan.' });
  try {
    const results = await searchExternal(query);
    res.json({
      suggestions: results.slice(0, 6).map((entry) => ({
        provider: entry.provider,
        externalId: entry.externalId,
        name: entry.title,
        englishTitle: entry.englishTitle || '',
        japaneseTitle: entry.japaneseTitle || '',
        romajiTitle: entry.romajiTitle || '',
        alternativeTitles: entry.alternativeTitles || [],
        description: stripTags(entry.description, 1200),
        genres: entry.genres || [],
        posterUrl: entry.coverUrl || '',
        bannerUrl: entry.bannerUrl || '',
        releaseYear: entry.releaseYear ?? null,
        totalEpisodes: entry.totalEpisodes ?? null,
      })),
    });
  } catch (error) {
    console.error(`Anime suggestions failed: ${error.name}`);
    res.status(502).json({ message: 'External anime search (AniList/Jikan) is unavailable right now. You can still create the anime manually.' });
  }
});

function parseHistoryQuery(req, { failedOnly = false } = {}) {
  const query = {};
  if (failedOnly) query.status = { $in: ['FAILED', 'UNAVAILABLE'] };
  else if (req.query.status) query.status = sanitizeText(req.query.status, 20);
  if (req.query.provider) query.provider = sanitizeText(req.query.provider, 20);
  if (req.query.anime) {
    const escaped = sanitizeText(req.query.anime, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.animeTitle = { $regex: escaped, $options: 'i' };
  }
  if (req.query.from || req.query.to) {
    query.createdAt = {};
    if (req.query.from) query.createdAt.$gte = new Date(req.query.from);
    if (req.query.to) query.createdAt.$lte = new Date(req.query.to);
  }
  if (req.user.role === 'SUPERADMIN' && req.query.importedBy) {
    query.importedBy = req.query.importedBy;
  } else if (req.user.role !== 'SUPERADMIN') {
    query.importedBy = req.user.id;
  }
  return query;
}

async function listHistory(req, res, options) {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const query = parseHistoryQuery(req, options);
    const [attempts, total] = await Promise.all([
      VideoImport.find(query)
        .populate('animeId', 'animeId name')
        .populate('videoRef', 'thumbnailUrl')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      VideoImport.countDocuments(query),
    ]);
    res.json({ attempts, total, page, pages: Math.max(Math.ceil(total / limit), 1), limit });
  } catch (error) {
    console.error(`Import history failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load import history.' });
  }
}

router.get('/history', ...adminOnly, (req, res) => listHistory(req, res, {}));
router.get('/failed', ...adminOnly, (req, res) => listHistory(req, res, { failedOnly: true }));

router.post('/retry', ...adminOnly, rateLimit(60 * 1000, 30), async (req, res) => {
  try {
    const attemptId = req.body?.attemptId;
    if (!attemptId || !mongoose.isValidObjectId(attemptId)) {
      return res.status(400).json({ code: 'INVALID_RETRY', message: 'Pass a valid attemptId to retry.' });
    }
    const attempt = await VideoImport.findById(attemptId);
    if (!attempt) return res.status(404).json({ code: 'ATTEMPT_NOT_FOUND', message: 'That import attempt no longer exists.' });
    if (req.user.role !== 'SUPERADMIN' && String(attempt.importedBy || '') !== String(req.user.id)) {
      return res.status(403).json({ code: 'FORBIDDEN', message: 'You can only retry your own failed imports.' });
    }
    if (!attempt.externalVideoId) {
      return res.status(400).json({
        code: 'RETRY_UNAVAILABLE',
        message: 'This failed attempt has no video reference. Fetch the video URL again and try again.',
      });
    }
    const result = await performImportLogged(req.user, {
      provider: attempt.provider,
      externalVideoId: attempt.externalVideoId,
      sourceUrl: attempt.sourceUrl,
    }, 'retry');
    return res.status(201).json({
      message: 'Episode added to Zenova.',
      videoId: result.video.videoId,
      animeId: result.anime.animeId,
      seasonNumber: result.seasonNumber,
      episodeNumber: result.episodeNumber,
      watchPath: result.watchPath,
    });
  } catch (error) {
    return sendError(res, error);
  }
});

router.delete('/records/:videoId', ...superadminOnly, async (req, res) => {
  try {
    const video = await Video.findOne({ videoId: req.params.videoId });
    if (!video) return res.status(404).json({ message: 'Imported video record not found.' });
    const provider = video.provider || 'youtube';
    const externalVideoId = video.externalVideoId || video.videoId;
    const anime = video.animeId ? await Anime.findById(video.animeId) : null;
    if (anime) {
      for (const season of anime.seasons || []) {
        season.episodes = season.episodes.filter((episode) => episodeRefOf(episode) !== externalVideoId);
        season.episodeCount = season.episodes.length;
      }
      anime.seasons = anime.seasons.filter((season) => season.episodes.length > 0 || season.episodeCount > 0);
      anime.totalSeasons = anime.seasons.length;
      anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
      await anime.save();
    }
    await video.deleteOne();
    await logAttempt({
      provider,
      externalVideoId,
      sourceUrl: video.sourceUrl || '',
      title: video.title || '',
      animeId: anime?._id,
      animeSlug: anime?.animeId || '',
      animeTitle: video.animeTitle || anime?.name || '',
      seasonNumber: video.seasonNumber,
      episodeNumber: video.episodeNumber,
      language: video.audioLanguage || '',
      status: 'FAILED',
      errorMessage: 'Imported record removed by Superadmin.',
      importSource: 'manual',
      importedBy: req.user.id,
      importedByUsername: req.user.username,
    });
    return res.json({ message: 'Imported video record removed.' });
  } catch (error) {
    console.error(`Remove imported record failed: ${error.name}`);
    return res.status(500).json({ message: 'Could not remove that imported record.' });
  }
});

router.get('/sources', ...superadminOnly, async (req, res) => {
  try {
    const channels = await AuthorizedChannel.find({}).sort({ channelName: 1 }).lean();
    res.json({
      integrations: {
        youtube: { configured: Boolean(process.env.YOUTUBE_API_KEY), envVar: 'YOUTUBE_API_KEY' },
        facebook: {
          configured: true,
          graphTokenConfigured: Boolean(String(process.env.META_API_KEY || '').trim()),
          envVar: 'META_API_KEY',
          note: 'Public Meta oEmbed and the official Facebook embedded player need no access token. META_API_KEY is optional and only used server-side for Graph video metadata the token is permitted to read.',
        },
      },
      channels,
    });
  } catch (error) {
    console.error(`Trusted sources load failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load trusted sources.' });
  }
});

router.post('/sources/youtube', ...superadminOnly, async (req, res) => {
  const channelId = sanitizeText(req.body?.channelId, 100);
  const channelName = sanitizeText(req.body?.channelName, 200);
  const territory = sanitizeText(req.body?.territory, 20);
  const permittedContent = sanitizeText(req.body?.permittedContent, 300);
  if (!channelId || !channelName || !territory || !permittedContent) {
    return res.status(400).json({ message: 'Channel ID, name, territory and permitted content are required.' });
  }
  try {
    let channel = await AuthorizedChannel.findOne({ channelId });
    if (!channel) channel = new AuthorizedChannel({ channelId, createdBy: req.user.id });
    Object.assign(channel, {
      channelName,
      territory,
      permittedContent,
      uploadsPlaylistId: sanitizeText(req.body?.uploadsPlaylistId, 100),
      rightsVerificationStatus: ['pending', 'verified', 'rejected'].includes(req.body?.rightsVerificationStatus)
        ? req.body.rightsVerificationStatus
        : 'pending',
      active: req.body?.active !== false,
      permissionExpiresAt: req.body?.permissionExpiresAt ? new Date(req.body.permissionExpiresAt) : null,
      updatedAt: new Date(),
    });
    await channel.save();
    res.status(201).json({ message: 'Trusted YouTube source saved.', channel });
  } catch (error) {
    console.error(`Trusted source save failed: ${error.name}`);
    res.status(500).json({ message: 'Could not save that trusted source.' });
  }
});

router.patch('/sources/youtube/:channelId', ...superadminOnly, async (req, res) => {
  try {
    const channel = await AuthorizedChannel.findOne({ channelId: req.params.channelId });
    if (!channel) return res.status(404).json({ message: 'Trusted source not found.' });
    if (typeof req.body?.active === 'boolean') channel.active = req.body.active;
    if (['pending', 'verified', 'rejected'].includes(req.body?.rightsVerificationStatus)) {
      channel.rightsVerificationStatus = req.body.rightsVerificationStatus;
    }
    if (req.body?.permissionExpiresAt !== undefined) {
      channel.permissionExpiresAt = req.body.permissionExpiresAt ? new Date(req.body.permissionExpiresAt) : null;
    }
    channel.updatedAt = new Date();
    await channel.save();
    res.json({ message: 'Trusted source updated.', channel });
  } catch (error) {
    console.error(`Trusted source update failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update that trusted source.' });
  }
});

router.delete('/sources/youtube/:channelId', ...superadminOnly, async (req, res) => {
  try {
    const deleted = await AuthorizedChannel.findOneAndDelete({ channelId: req.params.channelId });
    if (!deleted) return res.status(404).json({ message: 'Trusted source not found.' });
    res.json({ message: 'Trusted source removed.' });
  } catch (error) {
    console.error(`Trusted source delete failed: ${error.name}`);
    res.status(500).json({ message: 'Could not remove that trusted source.' });
  }
});

module.exports = router;
