const express = require('express');
const mongoose = require('mongoose');
const Anime = require('../models/animeModel');
const Episode = require('../models/episodeModel');
const Video = require('../models/videoModel');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/auth');
const ExternalAnime = require('../models/externalAnimeModel');
const {
  getAuthorizedChannelIds,
  getApprovedEpisodeFilter,
  getPublishedAnimeFilter,
  getDirectEpisodeUrl,
  normalizeDirectVideoUrl,
  isPublicEpisode,
  summarizeAnime,
} = require('../services/publicCatalog');
const {
  searchExternal,
  getExternalByIdentifier,
  parseExternalIdentifier,
} = require('../services/externalAnimeService');
const {
  getAvailability,
  canSetAvailability,
  availabilityLabel,
} = require('../services/availability');
const { makeAnimeId } = require('../services/discovery');
const {
  fillMissingPosters,
  getAnimePoster,
  isYouTubeThumb,
  needsPoster,
} = require('../services/posterService');

const router = express.Router();
const adminOnly = [auth, authorizeRoles('ADMIN', 'SUPERADMIN')];
const superadminOnly = [auth, authorizeRoles('SUPERADMIN')];

function parsePageValue(value, fallback, maximum) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return maximum ? Math.min(parsed, maximum) : parsed;
}

function wantsSummary(value) {
  return value === '1' || value === 'true';
}

function getSort(sort) {
  if (sort === 'recent') return { createdAt: -1, name: 1 };
  if (sort === 'name') return { name: 1 };
  return { popularity: -1, views: -1, name: 1 };
}

function summarizeList(documents, channelIds) {
  const authorizedChannelSet = new Set(channelIds);
  return documents
    .map((document) => summarizeAnime(document, authorizedChannelSet))
    .filter((anime) => anime.episodeCount > 0);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// A local anime is visible on the detail endpoint when it is published or
// when it has playable episodes or an explicit admin availability state.
function isVisibleLocalAnime(anime, channelIds) {
  if (!anime) return false;
  if (anime.publicationStatus === 'published' || !anime.publicationStatus) return true;
  if (anime.availabilityStatus) return true;
  return false;
}

// Strip seasons/episodes from a detail payload when the anime has no
// playable episodes at all (COMING_SOON / UNAVAILABLE). PARTIALLY_AVAILABLE
// anime still have playable public episodes that must remain visible.
function applyAvailabilityToDetail(anime, availability) {
  if (!anime) return anime;
  if (availability.status === 'AVAILABLE' || availability.status === 'PARTIALLY_AVAILABLE') return anime;
  return {
    ...anime,
    seasons: [],
    episodes: [],
  };
}

function availabilityPayload(availability) {
  if (!availability) return null;
  return {
    status: availability.status,
    canPlay: Boolean(availability.canPlay),
    label: availabilityLabel(availability.status),
  };
}

router.get('/', async (req, res) => {
  try {
    const page = parsePageValue(req.query.page, 1);
    const limit = parsePageValue(req.query.limit, 20, 100);
    const channelIds = await getAuthorizedChannelIds();
    const filter = getPublishedAnimeFilter(channelIds);

    if (typeof req.query.language === 'string') {
      filter.availableLanguages = req.query.language;
    }
    if (typeof req.query.status === 'string') {
      filter.status = req.query.status;
    }
    if (typeof req.query.genre === 'string') {
      filter.genres = req.query.genre;
    }

    const [documents, total] = await Promise.all([
      Anime.find(filter)
        .sort(getSort(req.query.sort))
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Anime.countDocuments(filter),
    ]);

    const anime = wantsSummary(req.query.summary)
      ? summarizeList(documents, channelIds)
      : documents;

    res.json({ anime, total, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error(`Get anime failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load the anime catalogue.' });
  }
});

router.get('/search/:query', async (req, res) => {
  try {
    const query = req.params.query.trim();
    if (!query) return res.status(400).json({ message: 'Search query is required.' });

    const page = parsePageValue(req.query.page, 1);
    const limit = parsePageValue(req.query.limit, 20, 100);
    const channelIds = await getAuthorizedChannelIds();
    // Search the same published, playable collection used by Browse and Home.
    // Escaped tokens separated by any punctuation/spacing match equivalent
    // formatting (for example, "rent a girlfriend" and "Rent-a-Girlfriend").
    const terms = query.trim().split(/[\\s\\p{P}\\p{S}]+/u).filter(Boolean);
    if (!terms.length) return res.json({ anime: [], total: 0, page, pages: 1, external: [], externalTotal: 0 });
    const normalizedPattern = terms.map(escapeRegex).join('[\\\\s\\\\p{P}\\\\p{S}]*');
    const titleMatch = { $regex: normalizedPattern, $options: 'i' };
    const filter = {
      $and: [
        getPublishedAnimeFilter(channelIds),
        {
          $or: [
            { name: titleMatch },
            { englishTitle: titleMatch },
            { romajiTitle: titleMatch },
            { japaneseTitle: titleMatch },
            { alternativeTitles: titleMatch },
          ],
        },
      ],
    };
    const [documents, total] = await Promise.all([
      Anime.find(filter)
        .sort(getSort(req.query.sort))
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Anime.countDocuments(filter),
    ]);

    const anime = summarizeList(documents, channelIds);

    // Zenova's own database is searched first. External providers are only
    // consulted when nothing was found locally.
    if (!total) {
      let external = [];
      try {
        external = await searchExternal(query, { limit });
      } catch (searchError) {
        console.error(`External search failed: ${searchError.message}`);
      }
      const mappedExternal = external.map((entry) => ({
        ...entry,
        animeId: entry.provider === 'anilist'
          ? `anilist-${entry.externalId}`
          : `jikan-${entry.externalId}`,
        posterUrl: entry.coverUrl || '',
        bannerUrl: entry.bannerUrl || entry.coverUrl || '',
      }));
      return res.json({
        anime,
        total: 0,
        page,
        pages: 1,
        external: mappedExternal,
        externalTotal: mappedExternal.length,
      });
    }

    res.json({ anime, total, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error(`Anime search failed: ${error.name}`);
    res.status(500).json({ message: 'Could not search the anime catalogue.' });
  }
});

router.get('/admin/catalogue', ...adminOnly, async (req, res) => {
  try {
    const page = parsePageValue(req.query.page, 1);
    const limit = parsePageValue(req.query.limit, 100, 1000);
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const filter = query
      ? { name: { $regex: escapeRegex(query), $options: 'i' } }
      : {};
    const [anime, total] = await Promise.all([
      Anime.find(filter)
        .sort({ updatedAt: -1, name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Anime.countDocuments(filter),
    ]);
    const collectionTotal = query ? await Anime.countDocuments() : total;
    res.json({ anime, total, collectionTotal, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error(`Admin anime catalogue failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load the admin anime catalogue.' });
  }
});

// List cached external (discovered) anime records for the admin dashboard.
router.get('/admin/discovered', ...adminOnly, async (req, res) => {
  try {
    const page = parsePageValue(req.query.page, 1);
    const limit = parsePageValue(req.query.limit, 20, 100);
    const [records, total] = await Promise.all([
      ExternalAnime.find()
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ExternalAnime.countDocuments(),
    ]);
    res.json({ external: records, total, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error(`Admin discovered list failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load discovered external anime.' });
  }
});

// Dismiss a cached external anime record (does not affect imported catalogue anime).
router.delete('/admin/discovered/:identifier', ...adminOnly, async (req, res) => {
  try {
    const parsed = parseExternalIdentifier(req.params.identifier);
    if (!parsed) return res.status(400).json({ message: 'Unknown external anime identifier.' });
    const record = await ExternalAnime.findOneAndDelete({
      provider: parsed.provider,
      externalId: parsed.externalId,
    });
    if (!record) return res.status(404).json({ message: 'Discovered anime not found.' });
    res.json({ message: 'Discovered anime dismissed.' });
  } catch (error) {
    console.error(`Dismiss discovered anime failed: ${error.name}`);
    res.status(500).json({ message: 'Could not dismiss discovered anime.' });
  }
});

// Import an external anime record into Zenova's own catalogue.
router.post('/import/:identifier', ...adminOnly, async (req, res) => {
  try {
    const external = await getExternalByIdentifier(req.params.identifier);
    if (!external) return res.status(404).json({ message: 'External anime was not found.' });

    const anilistId = external.provider === 'anilist' ? Number(external.externalId) : undefined;
    const malId = external.provider === 'jikan' ? Number(external.externalId) : undefined;

    // Link to an existing local anime when one was already imported.
    let anime = anilistId
      ? await Anime.findOne({ anilistId }).lean()
      : null;
    if (!anime && malId) anime = await Anime.findOne({ malId }).lean();
    if (!anime) {
      anime = await Anime.findOne({
        $or: [
          { name: external.title },
          { englishTitle: external.englishTitle },
          { japaneseTitle: external.japaneseTitle },
          { romajiTitle: external.romajiTitle },
        ],
      }).lean();
    }

    if (!anime) {
      const animeId = makeAnimeId(external.title) || external.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      anime = await Anime.create({
        animeId,
        name: external.title,
        englishTitle: external.englishTitle || '',
        romajiTitle: external.romajiTitle || '',
        japaneseTitle: external.japaneseTitle || '',
        alternativeTitles: Array.isArray(external.alternativeTitles) ? external.alternativeTitles : [],
        description: external.description || '',
        genres: Array.isArray(external.genres) ? external.genres : [],
        posterUrl: external.coverUrl || '',
        posterSource: external.coverUrl ? external.provider : '',
        posterLastUpdated: external.coverUrl ? new Date() : null,
        bannerUrl: external.bannerUrl || '',
        releaseYear: external.releaseYear || null,
        seasonInfo: external.seasonInfo || '',
        totalEpisodes: typeof external.totalEpisodes === 'number' ? external.totalEpisodes : 0,
        rating: external.rating ?? null,
        popularity: external.popularity ?? null,
        availabilityStatus: 'COMING_SOON',
        anilistId,
        malId,
        metadataProvider: external.provider,
        metadataExternalId: external.externalId,
      });
      if (!external.coverUrl) await getAnimePoster(anime);
    } else {
      // Update the existing local record with provider link information.
      const posterNeedsCorrection = needsPoster(anime);
      anime = await Anime.findOneAndUpdate(
        { _id: anime._id },
        {
          $set: {
            ...(external.englishTitle ? { englishTitle: external.englishTitle } : {}),
            ...(external.romajiTitle ? { romajiTitle: external.romajiTitle } : {}),
            ...(external.japaneseTitle ? { japaneseTitle: external.japaneseTitle } : {}),
            ...(Array.isArray(external.alternativeTitles) && external.alternativeTitles.length
              ? { alternativeTitles: external.alternativeTitles }
              : {}),
            ...(external.coverUrl && posterNeedsCorrection ? {
              posterUrl: external.coverUrl,
              posterSource: external.provider,
              posterLastUpdated: new Date(),
              posterLookupAttemptedAt: new Date(),
            } : {}),
            ...(external.bannerUrl && (!anime.bannerUrl || isYouTubeThumb(anime.bannerUrl))
              ? { bannerUrl: external.bannerUrl }
              : isYouTubeThumb(anime.bannerUrl) ? { bannerUrl: '' } : {}),
            ...(isYouTubeThumb(anime.thumbnailUrl) ? { thumbnailUrl: '' } : {}),
            ...(external.description ? { description: external.description } : {}),
            ...(external.genres && external.genres.length ? { genres: external.genres } : {}),
            ...(external.releaseYear ? { releaseYear: external.releaseYear } : {}),
            ...(anilistId ? { anilistId } : {}),
            ...(malId ? { malId } : {}),
            ...(external.provider ? { metadataProvider: external.provider } : {}),
            ...(external.externalId ? { metadataExternalId: external.externalId } : {}),
          },
        },
        { returnDocument: 'after' },
      ).lean();
      if (!external.coverUrl && posterNeedsCorrection) await getAnimePoster(anime);
    }

    // Link the external record as imported.
    await ExternalAnime.updateOne(
      { provider: external.provider, externalId: external.externalId },
      { $set: { imported: true } },
    );

    res.status(201).json({ message: 'External anime imported into the catalogue.', anime });
  } catch (error) {
    console.error(`Import external anime failed: ${error.name}`);
    res.status(500).json({ message: 'Could not import the external anime.' });
  }
});

// Set admin-controlled availability for a local anime.
router.patch('/:animeId/availability', ...adminOnly, async (req, res) => {
  try {
    const { availabilityStatus } = req.body || {};
    if (!['AVAILABLE', 'PARTIALLY_AVAILABLE', 'COMING_SOON', 'UNAVAILABLE'].includes(availabilityStatus)) {
      return res.status(400).json({ message: 'availabilityStatus must be AVAILABLE, PARTIALLY_AVAILABLE, COMING_SOON or UNAVAILABLE.' });
    }

    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });

    if ((availabilityStatus === 'AVAILABLE' || availabilityStatus === 'PARTIALLY_AVAILABLE') && !canSetAvailability(anime, availabilityStatus, await getAuthorizedChannelIds())) {
      return res.status(409).json({ message: 'Only AVAILABLE (or PARTIALLY_AVAILABLE) requires at least one playable episode.' });
    }

    anime.availabilityStatus = availabilityStatus;
    await anime.save();
    res.json({ message: 'Availability updated.', anime });
  } catch (error) {
    console.error(`Availability update failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update availability.' });
  }
});

// Set admin-controlled availability for a cached external anime.
router.patch('/external/:identifier/availability', ...adminOnly, async (req, res) => {
  try {
    const parsed = parseExternalIdentifier(req.params.identifier);
    if (!parsed) return res.status(400).json({ message: 'Unknown external anime identifier.' });
    const { availabilityStatus } = req.body || {};
    if (!['COMING_SOON', 'UNAVAILABLE'].includes(availabilityStatus)) {
      return res.status(400).json({ message: 'External availability can only be COMING_SOON or UNAVAILABLE.' });
    }
    const record = await ExternalAnime.findOne({ provider: parsed.provider, externalId: parsed.externalId });
    if (!record) return res.status(404).json({ message: 'External anime was not found.' });
    record.availabilityOverride = availabilityStatus;
    await record.save();
    res.json({ message: 'External availability updated.', external: record });
  } catch (error) {
    console.error(`External availability update failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update external availability.' });
  }
});

router.get('/home', async (req, res) => {
  try {
    const channelIds = await getAuthorizedChannelIds();
    const authorizedChannelSet = new Set(channelIds);

    // Fetch only the fields needed for cards, and cap the scan so the home
    // endpoint does not load the entire collection into memory.
    const documents = await Anime.find(getPublishedAnimeFilter(channelIds))
      .select('animeId name englishTitle romajiTitle japaneseTitle alternativeTitles description genres posterUrl posterSource posterLastUpdated posterLookupAttemptedAt malId bannerUrl thumbnailUrl availableLanguages totalEpisodes totalSeasons popularity views releaseYear status createdAt updatedAt seasons')
      .sort({ popularity: -1, views: -1, createdAt: -1 })
      .limit(200)
      .lean();

    const summaries = documents
      .map((document) => summarizeAnime(document, authorizedChannelSet))
      .filter((anime) => anime.episodeCount > 0);

    const trending = [...summaries].sort((a, b) =>
      (b.views - a.views)
      || (b.popularity - a.popularity)
      || (b.episodeCount - a.episodeCount)
      || a.name.localeCompare(b.name)
    ).slice(0, 12);
    const recent = [...summaries].sort((a, b) =>
      (new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      || a.name.localeCompare(b.name)
    ).slice(0, 12);
    const popular = [...summaries].sort((a, b) =>
      (b.popularity - a.popularity)
      || (b.views - a.views)
      || (b.episodeCount - a.episodeCount)
      || a.name.localeCompare(b.name)
    ).slice(0, 12);

    const genreCounts = new Map();
    for (const anime of summaries) {
      for (const genre of anime.genres) {
        if (!genre) continue;
        genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
      }
    }
    const genres = [...genreCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name))
      .slice(0, 20);

    const heroSlides = trending.slice(0, 5);

    // Background lookups are limited and cached to avoid repeated provider calls.
    void fillMissingPosters(documents).catch((error) => {
      console.error(`Background poster lookup failed: ${error.message}`);
    });

    res.json({
      hero: heroSlides,
      trending,
      recent,
      popular,
      genres,
      total: summaries.length,
    });
  } catch (error) {
    console.error(`Get home catalogue failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load the home catalogue.' });
  }
});

router.get('/:animeId', async (req, res) => {
  try {
    const channelIds = await getAuthorizedChannelIds();
    let anime = await Anime.findOne({
      animeId: req.params.animeId,
    }).lean();

    if (!anime) {
      // The id may identify an externally discovered anime.
      const external = await getExternalByIdentifier(req.params.animeId);
      if (!external) return res.status(404).json({ message: 'Anime not found.' });

      const availability = external.availabilityOverride === 'UNAVAILABLE'
        ? { status: 'UNAVAILABLE', canPlay: false }
        : { status: 'COMING_SOON', canPlay: false };
      return res.json({
        animeId: req.params.animeId,
        name: external.title,
        englishTitle: external.englishTitle || '',
        japaneseTitle: external.japaneseTitle || '',
        romajiTitle: external.romajiTitle || '',
        alternativeTitles: Array.isArray(external.alternativeTitles) ? external.alternativeTitles : [],
        description: external.description || '',
        genres: Array.isArray(external.genres) ? external.genres : [],
        posterUrl: external.coverUrl || '',
        bannerUrl: external.bannerUrl || external.coverUrl || '',
        coverUrl: external.coverUrl || '',
        rating: external.rating ?? null,
        popularity: external.popularity ?? null,
        totalEpisodes: typeof external.totalEpisodes === 'number' ? external.totalEpisodes : 0,
        releaseYear: external.releaseYear ?? null,
        seasonInfo: external.seasonInfo || '',
        airingStatus: external.airingStatus || 'FINISHED',
        status: external.status || 'FINISHED',
        sourceScope: 'external',
        availability: availabilityPayload(availability),
        seasons: [],
        episodes: [],
      });
    }

    // The anime exists locally. Compute availability from Zenova's own
    // verified episode records plus any admin override.
    const availability = getAvailability(anime, channelIds);
    if (!isVisibleLocalAnime(anime, channelIds)) {
      return res.status(404).json({ message: 'Anime not found.' });
    }

    let detail = applyAvailabilityToDetail(anime, availability);
    detail.availability = availabilityPayload(availability);

    // Keep only public episodes in the seasons/episodes shown on the page.
    const authorizedChannelSet = new Set(channelIds);
    detail.seasons = (detail.seasons || []).map((season) => ({
      ...season,
      episodes: (season.episodes || []).filter((episode) => isPublicEpisode(episode, authorizedChannelSet)),
    }));

    res.json(detail);
  } catch (error) {
    console.error(`Get anime detail failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load anime details.' });
  }
});

router.post('/', ...adminOnly, async (req, res) => {
  try {
    const {
      animeId, name, posterUrl, bannerUrl, mainCharacterArtwork, description,
      genres, releaseYear, availableLanguages, status,
      englishTitle, romajiTitle, japaneseTitle, alternativeTitles,
      rating, popularity, totalEpisodes, seasonInfo, airingStatus,
    } = req.body;
    if (!animeId || !name) {
      return res.status(400).json({ message: 'Anime ID and name are required.' });
    }

    const manualPosterUrl = typeof posterUrl === 'string' ? posterUrl.trim() : '';
    const anime = await Anime.create({
      animeId,
      name,
      posterUrl: manualPosterUrl,
      posterSource: manualPosterUrl ? 'manual' : '',
      posterLastUpdated: manualPosterUrl ? new Date() : null,
      bannerUrl,
      mainCharacterArtwork,
      description,
      genres: genres || [],
      releaseYear,
      availableLanguages: availableLanguages || ['hi'],
      status,
      englishTitle,
      romajiTitle,
      japaneseTitle,
      alternativeTitles: Array.isArray(alternativeTitles) ? alternativeTitles : [],
      rating,
      popularity,
      totalEpisodes,
      seasonInfo,
      airingStatus,
    });

    if (!manualPosterUrl) await getAnimePoster(anime);
    res.status(201).json({ message: 'Anime added successfully.', anime });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Anime ID already exists.' });
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error(`Create anime failed: ${error.name}`);
    res.status(500).json({ message: 'Could not create anime.' });
  }
});

router.put('/:animeId', ...adminOnly, async (req, res) => {
  try {
    const allowedFields = [
      'name', 'posterUrl', 'bannerUrl', 'mainCharacterArtwork', 'description',
      'genres', 'releaseYear', 'availableLanguages', 'status',
      'englishTitle', 'romajiTitle', 'japaneseTitle', 'alternativeTitles',
      'rating', 'popularity', 'totalEpisodes', 'seasonInfo', 'airingStatus',
      'anilistId', 'malId', 'jikanId', 'metadataProvider', 'metadataExternalId',
    ];
    const update = Object.fromEntries(
      Object.entries(req.body).filter(([key]) => allowedFields.includes(key))
    );
    if (!Object.keys(update).length) {
      return res.status(400).json({ message: 'No editable anime fields were provided.' });
    }

    const existing = await Anime.findOne({ animeId: req.params.animeId });
    if (!existing) return res.status(404).json({ message: 'Anime not found.' });
    if (Object.prototype.hasOwnProperty.call(update, 'posterUrl')) {
      update.posterUrl = String(update.posterUrl || '').trim();
      if (update.posterUrl !== (existing.posterUrl || '')) {
        if (update.posterUrl) {
          let parsed;
          try { parsed = new URL(update.posterUrl); } catch { parsed = null; }
          if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) {
            return res.status(400).json({ message: 'Poster URL must be a valid https URL.' });
          }
        }
        update.posterSource = update.posterUrl ? 'manual' : '';
        update.posterLastUpdated = update.posterUrl ? new Date() : null;
        update.posterLookupAttemptedAt = null;
      }
    }
    const titleFields = ['name', 'englishTitle', 'romajiTitle', 'japaneseTitle', 'alternativeTitles'];
    if (titleFields.some((field) => update[field] !== undefined
      && JSON.stringify(update[field]) !== JSON.stringify(existing[field]))) {
      update.posterLookupAttemptedAt = null;
    }

    const anime = await Anime.findOneAndUpdate(
      { animeId: req.params.animeId },
      { $set: { ...update, updatedAt: new Date() } },
      { returnDocument: 'after', runValidators: true }
    );
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    if (!Object.prototype.hasOwnProperty.call(update, 'posterUrl') && needsPoster(anime)) {
      await getAnimePoster(anime);
    }
    res.json({ message: 'Anime updated successfully.', anime });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error(`Update anime failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update anime.' });
  }
});

// Update episode title/description (Admin can edit, Superadmin can delete)
router.patch('/:animeId/seasons/:seasonNumber/episodes/:episodeNumber', ...adminOnly, async (req, res) => {
  try {
    const { title, description } = req.body || {};
    const seasonNumber = Number(req.params.seasonNumber);
    const episodeNumber = Number(req.params.episodeNumber);

    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    const season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    const episode = season.episodes.find((item) => item.episodeNumber === episodeNumber);
    if (!episode) return res.status(404).json({ message: 'Episode not found.' });

    if (title !== undefined) episode.title = title;
    if (description !== undefined) episode.description = description;

    anime.markModified('seasons');
    await anime.save();
    res.json({ message: 'Episode updated.', anime });
  } catch (error) {
    console.error(`Episode update failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update episode.' });
  }
});

// Change episode video URL (Admin can update, Superadmin can replace/delete)
router.patch('/:animeId/seasons/:seasonNumber/episodes/:episodeNumber/video', ...adminOnly, async (req, res) => {
  try {
    const { videoUrl, directVideoUrl, sourceUrl, provider, externalVideoId } = req.body || {};
    const seasonNumber = Number(req.params.seasonNumber);
    const episodeNumber = Number(req.params.episodeNumber);

    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    const season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    const episode = season.episodes.find((item) => item.episodeNumber === episodeNumber);
    if (!episode) return res.status(404).json({ message: 'Episode not found.' });

    const nextProvider = provider
      ? String(provider).trim().toLowerCase()
      : String(episode.provider || 'youtube').toLowerCase();
    if (!['youtube', 'facebook', 'direct'].includes(nextProvider)) {
      return res.status(400).json({ message: 'provider must be youtube, facebook or direct.' });
    }

    if (nextProvider === 'direct') {
      const candidate = directVideoUrl || videoUrl || sourceUrl
        || getDirectEpisodeUrl(episode);
      const validatedUrl = normalizeDirectVideoUrl(candidate, { allowExtensionless: true });
      if (!validatedUrl) {
        return res.status(400).json({
          message: 'Direct videos need a supported HTTPS media URL (.mp4, .m4v, .webm, .ogv, .ogg, .m3u8 or a direct stream path).',
        });
      }
      episode.provider = 'direct';
      episode.videoUrl = validatedUrl;
      episode.directVideoUrl = validatedUrl;
      episode.sourceUrl = validatedUrl;
      // Setting a direct stream URL is an explicit administrative action;
      // record it so the public catalogue can admit this verified episode.
      episode.authorizationConfirmed = true;
      if (!episode.importedBy) episode.importedBy = req.user.id;
    } else {
      episode.videoUrl = videoUrl || episode.videoUrl;
      episode.sourceUrl = sourceUrl || episode.sourceUrl;
      episode.provider = nextProvider;
      if (externalVideoId) episode.externalVideoId = externalVideoId;
    }

    anime.markModified('seasons');
    await anime.save();
    res.json({ message: 'Episode video URL updated.', anime });
  } catch (error) {
    console.error(`Episode video update failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update episode video.' });
  }
});

// Delete a specific episode (Superadmin only)
router.delete('/:animeId/seasons/:seasonNumber/episodes/:episodeNumber', superadminOnly, async (req, res) => {
  try {
    const seasonNumber = Number(req.params.seasonNumber);
    const episodeNumber = Number(req.params.episodeNumber);

    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    const season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });

    // Remove the episode from the season
    season.episodes = season.episodes.filter((item) => item.episodeNumber !== episodeNumber);
    season.episodeCount = season.episodes.length;

    // Recalculate anime totals
    anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
    anime.totalSeasons = anime.seasons.length;

    // Remove episodes with no remaining episodes in season (optional - keep empty seasons)
    anime.seasons = anime.seasons.filter((season) => season.episodes.length > 0 || season.episodeCount > 0);

    await anime.save();
    res.json({ message: 'Episode deleted.', anime });
  } catch (error) {
    console.error(`Episode deletion failed: ${error.name}`);
    res.status(500).json({ message: 'Could not delete episode.' });
  }
});

// Activity log endpoint (Superadmin only)
router.get('/:animeId/activity-log', superadminOnly, async (req, res) => {
  try {
    // This would ideally query a log collection, but for now return structured info
    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });

    // Return anime metadata as activity context
    res.json({
      animeId: anime.animeId,
      animeName: anime.name,
      totalSeasons: anime.seasons.length,
      totalEpisodes: anime.totalEpisodes,
      lastUpdated: anime.updatedAt,
      seasons: anime.seasons.map((season) => ({
        seasonNumber: season.seasonNumber,
        episodeCount: season.episodeCount,
        episodes: season.episodes.map((ep) => ({
          episodeNumber: ep.episodeNumber,
          hasVideoUrl: !!ep.videoUrl,
          approved: ep.approved,
          approvalStatus: ep.approvalStatus,
        }))
      }))
    });
  } catch (error) {
    console.error(`Activity log failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load activity log.' });
  }
});

router.patch('/:animeId/poster', ...adminOnly, async (req, res) => {
  try {
    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    const manualUrl = String(req.body?.posterUrl || '').trim();
    if (manualUrl) {
      let parsed;
      try { parsed = new URL(manualUrl); } catch { parsed = null; }
      if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        return res.status(400).json({ message: 'Poster URL must be a valid https URL.' });
      }
      anime.posterUrl = manualUrl;
      anime.posterSource = 'manual';
      anime.posterLastUpdated = new Date();
      await anime.save();
      return res.json({ message: 'Poster updated.', posterUrl: anime.posterUrl, posterSource: anime.posterSource });
    }
    if (anime.posterSource === 'manual') {
      return res.status(409).json({ message: 'A manual poster is set. Replace it with a URL before refreshing metadata artwork.' });
    }
    const resolved = await getAnimePoster(anime, { force: true });
    if (!resolved) return res.status(404).json({ message: 'No confident AniList or Jikan poster match was found for this anime.' });
    res.json({ message: 'Poster refreshed from external metadata.', posterUrl: resolved, posterSource: anime.posterSource });
  } catch (error) {
    console.error(`Poster update failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update the poster.' });
  }
});

function isTransactionUnsupported(error) {
  const message = String(error?.message || '');
  return error?.code === 20
    || error?.codeName === 'IllegalOperation'
    || /Transaction numbers are only allowed|transactions are not supported|does not support transactions/i.test(message);
}

function relatedVideoFilter(animeObjectId, episodeIds) {
  return {
    $or: [
      { animeId: animeObjectId },
      { episodeId: { $in: episodeIds } },
    ],
  };
}

async function deleteAnimeAndRelations(animeId) {
  let session;
  try {
    session = await mongoose.startSession();
    let deletedAnime = null;
    await session.withTransaction(async () => {
      const anime = await Anime.findOne({ animeId }).session(session);
      if (!anime) return;
      const episodes = await Episode.find({ animeId: anime._id })
        .select('_id')
        .session(session)
        .lean();
      const episodeIds = episodes.map((episode) => episode._id);
      await Video.deleteMany(relatedVideoFilter(anime._id, episodeIds), { session });
      await Episode.deleteMany({ animeId: anime._id }, { session });
      const deletion = await Anime.deleteOne({ _id: anime._id }, { session });
      if (!deletion.deletedCount) {
        const error = new Error('Anime was removed before its related records could be deleted.');
        error.code = 'ANIME_DELETE_RACE';
        throw error;
      }
      deletedAnime = anime;
    });
    return deletedAnime;
  } catch (error) {
    if (!isTransactionUnsupported(error)) throw error;

    const anime = await Anime.findOne({ animeId });
    if (!anime) return null;
    const episodes = await Episode.find({ animeId: anime._id }).select('_id').lean();
    await Video.deleteMany(relatedVideoFilter(anime._id, episodes.map((episode) => episode._id)));
    await Episode.deleteMany({ animeId: anime._id });
    const deletion = await Anime.deleteOne({ _id: anime._id });
    return deletion.deletedCount ? anime : null;
  } finally {
    if (session) await session.endSession();
  }
}

router.delete('/:animeId', ...superadminOnly, async (req, res) => {
  try {
    const anime = await deleteAnimeAndRelations(req.params.animeId);
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    res.json({ message: 'Anime deleted successfully.' });
  } catch (error) {
    console.error(`Delete anime failed: ${error.name}`);
    res.status(500).json({ message: 'Could not delete anime.' });
  }
});

module.exports = router;
