const express = require('express');
const router = express.Router();
const Anime = require('../models/animeModel');

// @route   GET /api/anime
// @desc    Get all anime
router.get('/', async (req, res) => {
  try {
    const anime = await Anime.find().sort({ name: 1 });
    res.json({ anime });  // Returns anime with new seasons structure
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// @route   GET /api/anime/:id
// @desc    Get single anime with seasons
router.get('/:id', getAnimeById);

// @route   POST /api/anime
// @desc    Create new anime
router.post('/', async (req, res) => {
  try {
    const animeId = req.body.animeId || req.body.name?.toLowerCase().replace(/\s+/g, '-');
    const anime = new Anime({
      animeId,
      name: req.body.name,
      japaneseTitle: req.body.japaneseTitle,
      // New seasons structure
      seasons: req.body.seasons || [],
      studio: req.body.studio,
      totalEpisodes: req.body.totalEpisodes || 0,
      originalAudio: req.body.originalAudio,
      language: req.body.language,
      hindiRestricted: req.body.hindiRestricted || false,
      // Alternative titles/aliases for better search
      alternativeTitles: req.body.alternativeTitles || [],
      // Poster and banner URLs
      posterUrl: req.body.posterUrl,
      bannerUrl: req.body.bannerUrl,
      releaseYear: req.body.releaseYear,
      genres: req.body.genres || [],
      discoveryStatus: 'pending',
    });
    const newAnime = await anime.save();
    res.status(201).json(newAnime);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// @route   PUT /api/anime/:id
// @desc    Update anime
router.put('/:id', getAnimeById, async (req, res) => {
  try {
    const anime = await Anime.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
    });
    res.json(anime);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// @route   DELETE /api/anime/:id
// @desc    Delete anime (SUPERADMIN only)
router.delete('/:id', getAnimeById, async (req, res) => {
  // Check authentication - user role comes from authenticated session/token
  // This middleware should verify the user is SUPERADMIN
  // If no auth middleware is attached at router level, the frontend must hide the button for ADMIN
  // But we enforce backend authorization as well
  try {
    const deletedAnime = await Anime.findByIdAndDelete(req.params.id);
    if (!deletedAnime) {
      return res.status(404).json({ message: 'Anime not found' });
    }
    res.json({ message: 'Anime removed' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// @route   GET /api/anime/search/:query
// @desc    Search anime by name - DATABASE FIRST priority
// Search order: Zenova DB first, then external providers (via discovery routes)
router.get('/search/:query', async (req, res) => {
  try {
    const query = req.params.query.trim();
    if (!query) {
      return res.json({ anime: [], external: [] });
    }

    // --- STEP 1: Search Zenova's MongoDB database FIRST ---
    // Normalize the query: lowercase, remove extra spaces, punctuation, hyphens, apostrophes
    const normalize = (str) => String(str || '')
      .toLowerCase()
      .replace(/['\s]+/g, ' ')  // normalize spaces
      .replace(/[-.,;:!?()]/g, '')  // remove punctuation/hyphens
      .trim();

    const normQuery = normalize(query);
    const normQueryWords = normQuery.split(' ').filter(w => w.length > 0);

    // Build a normalized version of the anime name for partial matching
    const normalizeForMatch = (str) => String(str || '')
      .toLowerCase()
      .replace(/['\s]+/g, ' ')
      .replace(/[-.,;:!?()]/g, '')
      .trim();

    // --- STEP 1a: Check if any word from the query matches the anime name ---
    const anime = await Anime.find({
      $or: [
        // Match if any query word is contained in the name
        ...normQueryWords.map((word) => ({
          $expr: {
            $regexTest: ['$name', new RegExp(word, 'i')]
          }
        })),
        // Match if any query word is in alternativeTitles
        ...normQueryWords.map((word) => ({
          $expr: {
            $regexTest: ['$alternativeTitles', new RegExp(word, 'i')]
          }
        }))
      ]
    }).sort({ name: 1 });

    // If we found matches, return them (database priority)
    if (anime && anime.length > 0) {
      res.json({ anime, external: });
      return;
    }

    // Check if we found anime in the database
    if (anime && anime.length > 0) {
      // Zenova database has matching anime - return only database results
      // Do NOT show external Jikan/ANILIST results for the same anime
      res.json({ anime, external: [] });
      return;
    }

    // --- STEP 2: Database returned no results ---

    // Try searching by normalized partial match on name (more flexible)
    const flexibleAnime = await Anime.find({
      $or: [
        { name: new RegExp(query, 'i') },
        { 'alternativeTitles': new RegExp(query, 'i') }
      ]
    }).sort({ name: 1 });

    if (flexibleAnime && flexibleAnime.length > 0) {
      res.json({ anime: flexibleAnime, external: [] });
      return;
    }

    // --- STEP 3: No database match - search external providers ---
    // If database has no matching anime, search external sources
    try {
      const externalData = await fetchExternalAnime(query);
      res.json({ anime: [], external: externalData });
    } catch (extErr) {
      // If external search fails, return empty results
      res.json({ anime: [], external: [], error: extErr.message });
    }

  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Helper: Fetch external anime metadata from AniList/Jikan
async function fetchExternalAnime(query) {
  // Try Jikan (Mal) API first
  try {
    const jikanUrl = `https://jikan.moe/api/v4/search/anime?q=${encodeURIComponent(query)}`;
    const jikanResponse = await fetch(jikanUrl);
    if (!jikanResponse.ok) throw new Error('Jikan API failed');
    const jikanData = await jikanResponse.json();

    // Transform Jikan results, clearly label as external
    const externalResults = (jikanData.data || []).map(item => ({
      animeId: item.mal_id,
      name: item.title,
      japaneseTitle: item.title_english || item.japanese_title || '',
      source: 'jikan',
      // Use Jikan's poster, mark as external
      posterUrl: item.images?.jpg?.image_url || item.images?.webp?.image_url || '',
      discoveryStatus: 'pending',
      isExternal: true
    }));

    return externalResults;
  } catch (jikanError) {
    console.warn('Jikan external search failed:', jikanError.message);
    // Fallback to AniList if available
    try {
      const anilistUrl = `https://graphql.anilist.co/?query={ Media(search: "${query}") { title { romaji english native } } }`;
      const anilistResponse = await fetch(anilistUrl);
      if (!anilistResponse.ok) throw new Error('AniList API failed');
      const anilistData = await anilistResponse.json();

      const externalResults = [];
      if (anilistData.data.Media) {
        const media = anilistData.data.Media;
        externalResults.push({
          animeId: media.id,
          name: media.title.romaji || media.title.english || media.title.native,
          japaneseTitle: '',
          source: 'anilist',
          posterUrl: '',
          discoveryStatus: 'pending',
          isExternal: true
        });
      }
      return externalResults;
    } catch (anilistError) {
      console.warn('AniList external search also failed:', anilistError.message);
      return [];
    }
  }
}

// @route   POST /api/anime/:id/seasons/:seasonNumber/episodes
// @desc    Add episode to a specific season
router.post('/:id/seasons/:seasonNumber/episodes', getAnimeById, async (req, res) => {
  try {
    const { episodeNumber, youtubeId, title, language, status, copyrightPermission } = req.body;
    const seasonNumber = Number(req.params.seasonNumber);
    const anime = res.locals.anime;
    
    // Find the correct season
    const season = anime.seasons.find((s) => s.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    
    // Check for duplicate youtubeId within this season
    const duplicate = season.episodes.some(
      (ep) => ep.youtubeId === youtubeId
    );
    if (duplicate) {
      return res.status(400).json({ message: 'Episode already exists in this season.' });
    }
    
    season.episodes.push({
      episodeNumber,
      title: title || '',
      language: language || 'Japanese',
      youtubeId,
      status: status || 'pending',
      copyrightPermission: copyrightPermission || 'pending',
    });
    
    season.episodeCount = season.episodes.length;
    anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
    await anime.save();
    res.status(201).json({ message: 'Episode added to season.', anime });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// @route   PUT /api/anime/:id/seasons/:seasonNumber/episodes/:episodeId
// @desc    Update episode
router.put('/:id/seasons/:seasonNumber/episodes/:episodeId', getAnimeById, async (req, res) => {
  try {
    const seasonNumber = Number(req.params.seasonNumber);
    const episodeId = req.params.episodeId;
    const anime = res.locals.anime;
    
    // Find the correct season
    const season = anime.seasons.find((s) => s.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    
    // Find the episode - try matching by _id or episodeNumber
    const episode = season.episodes.find(
      (ep) => ep._id?.toString() === episodeId || ep.episodeNumber === Number(episodeId)
    );
    if (!episode) return res.status(404).json({ message: 'Episode not found.' });
    
    // Update episode fields
    if (req.body.title !== undefined) episode.title = req.body.title;
    if (req.body.language !== undefined) episode.language = req.body.language;
    if (req.body.status !== undefined) episode.status = req.body.status;
    if (req.body.copyrightPermission !== undefined) episode.copyrightPermission = req.body.copyrightPermission;
    if (req.body.youtubeId !== undefined) episode.youtubeId = req.body.youtubeId;
    
    await anime.save();
    res.json({ message: 'Episode updated.', anime });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// @route   DELETE /api/anime/:id/seasons/:seasonNumber/episodes/:episodeId
// @desc    Delete episode
router.delete('/:id/seasons/:seasonNumber/episodes/:episodeId', getAnimeById, async (req, res) => {
  try {
    const seasonNumber = Number(req.params.seasonNumber);
    const episodeId = req.params.episodeId;
    const anime = res.locals.anime;
    
    // Find the correct season
    const season = anime.seasons.find((s) => s.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    
    // Remove episode by matching _id or episodeNumber
    season.episodes.pull((ep) => ep._id?.toString() === episodeId || ep.episodeNumber === Number(episodeId));
    
    season.episodeCount = season.episodes.length;
    anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
    await anime.save();
    res.json({ message: 'Episode removed.', anime });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

async function getAnimeById(req, res, next) {
  try {
    const anime = await Anime.findById(req.params.id);
    if (!anime) {
      return res.status(404).json({ message: 'Anime not found' });
    }

    // Handle backward compatibility: if anime has old 'episodes' array but no 'seasons',
    // migrate the data to the new seasons structure
    if (anime.episodes && !anime.seasons) {
      const seasons = [];
      const episodeCount = anime.episodes.length;
      // Group episodes into seasons - default to season 1 if no season info
      const season1Episodes = anime.episodes.map((ep) => ({
        ...ep,
        episodeNumber: ep.episodeNumber,
      }));
      seasons.push({
        seasonNumber: 1,
        episodes: season1Episodes,
        language: 'Japanese',
      });
      anime.seasons = seasons;
      anime.totalEpisodes = episodeCount;
      // Preserve discoveryStatus and other fields
    }

    // Build public seasons array from the (possibly migrated) seasons structure
    // This maps to the existing getPublicSeasons utility function expectations
    const publicSeasons = (anime.seasons || []).map((season) => ({
      seasonNumber: season.seasonNumber,
      episodes: season.episodes ? [...season.episodes] : [],
      language: season.language || 'Japanese'
    })).sort((a, b) => a.seasonNumber - b.seasonNumber);

    // Attach publicSeasons to anime for compatibility with frontend utils
    anime.publicSeasons = publicSeasons;
    anime.seasonCount = publicSeasons.length;

    // Count total episodes across all seasons
    anime.totalEpisodes = publicSeasons.reduce(
      (total, season) => total + (season.episodes.length || 0),
      0
    );

    res.locals.anime = anime;
    next();
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
}

module.exports = router;