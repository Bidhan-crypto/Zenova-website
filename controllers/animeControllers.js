const Anime = require('../models/animeModel');

// @desc    Search YouTube for anime videos
// @route   GET /api/discovery/search/:animeName
exports.searchYouTube = async (req, res) => {
  try {
    const animeName = req.params.animeName;
    const apiKey = process.env.YOUTUBE_API_KEY;

    if (!apiKey) {
      return res.status(500).json({ message: 'YouTube API key not configured' });
    }

    const searchQuery = encodeURIComponent(`${animeName} anime`);
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${searchQuery}&type=video&maxResults=25&key=${apiKey}`;

    const response = await fetch(url);
    const data = await response.json();

    if (data.error) {
      return res.status(500).json({ message: data.error.message || 'YouTube API error' });
    }

    // Get video IDs for duration lookup
    const videoIds = data.items.map(item => item.id.videoId).join(',');
    const detailsUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${videoIds}&key=${apiKey}`;
    const detailsResponse = await fetch(detailsUrl);
    const detailsData = await detailsResponse.json();

    // Build duration map
    const durationMap = {};
    if (detailsData.items) {
      detailsData.items.forEach(item => {
        durationMap[item.id] = item.contentDetails.duration;
      });
    }

    const animeResults = data.items.map(item => ({
      title: item.snippet.title,
      youtubeId: item.id.videoId,
      channel: item.snippet.channelTitle,
      description: item.snippet.description,
      duration: durationMap[item.id.videoId] || 'PT0S',
      thumbnail: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
    }));

    res.json(animeResults);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// @desc    Discover anime from YouTube sources
// @route   POST /api/discovery
exports.discoverAnime = async (req, res) => {
  try {
    const { name: animeName } = req.body;
    const apiKey = process.env.YOUTUBE_API_KEY;

    if (!apiKey) {
      return res.status(500).json({ message: 'YouTube API key not configured' });
    }

    if (!animeName) {
      return res.status(400).json({ message: 'Anime name is required' });
    }

    const searchQuery = encodeURIComponent(`${animeName} Season 1 Episode 1 Hindi Dub`);
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${searchQuery}&type=video&maxResults=25&key=${apiKey}`;

    const response = await fetch(url);
    const data = await response.json();

    if (data.error) {
      return res.status(500).json({ message: data.error.message || 'YouTube API error' });
    }

    // Get video IDs for duration lookup
    const videoIds = data.items.map(item => item.id.videoId).join(',');
    const detailsUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${videoIds}&key=${apiKey}`;
    const detailsResponse = await fetch(detailsUrl);
    const detailsData = await detailsResponse.json();

    // Build duration map
    const durationMap = {};
    if (detailsData.items) {
      detailsData.items.forEach(item => {
        durationMap[item.id] = item.contentDetails.duration;
      });
    }

    // Helper: Parse YouTube ISO 8601 duration into seconds
    function parseDuration(durationStr) {
      if (!durationStr) return 0;
      const match = durationStr.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
      if (!match) return 0;
      const hours = parseInt(match[1]) || 0;
      const minutes = parseInt(match[2]) || 0;
      const seconds = parseInt(match[3]) || 0;
      return hours * 3600 + minutes * 60 + seconds;
    }

    // Helper: Check if title/description indicates non-episode content
    function isNonEpisodeContent(title, description, channelTitle) {
      const lowerTitle = (title || '').toLowerCase();
      const lowerDesc = (description || '').toLowerCase();

      const rejectPatterns = [
        /music video/,
        /opening (|thema|song)/,
        /ending (|thema|song)/,
        /abridged series|abridged|amv|mv/,
        /trailer/,
        /teaser/,
        /preview/,
        /clip/,
        /scene/,
        /moments?/,
        /special/,
        /movie/,
        /shorts?/i,
        /funny|comedy|parody/,
      ];

      for (const pattern of rejectPatterns) {
        if (pattern.test(lowerTitle) || pattern.test(lowerDesc)) {
          return true;
        }
      }
      return false;
    }

    const discoveredAnime = [];

    data.items.forEach(item => {
      const title = item.snippet.title;
      const description = item.snippet.description;
      const channelTitle = item.snippet.channelTitle;
      const durationStr = durationMap[item.id.videoId] || 'PT0S';
      const durationSeconds = parseDuration(durationStr);

      // Strict duration filter: 18:00 - 26:00 minutes (1080 - 1560 seconds)
      if (durationSeconds < 1080 || durationSeconds > 1560) {
        discoveredAnime.push({
          youtubeId: item.id.videoId,
          title,
          channel: channelTitle,
          description,
          duration: durationStr,
          durationSeconds,
          thumbnail: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
          season: 1,
          episode: 1,
          status: 'rejected',
          rejectionReason: 'Duration below 18 minutes',
        });
        return;
      }

      if (durationSeconds > 1560) {
        discoveredAnime.push({
          youtubeId: item.id.videoId,
          title,
          channel: channelTitle,
          description,
          duration: durationStr,
          durationSeconds,
          thumbnail: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
          season: 1,
          episode: 1,
          status: 'rejected',
          rejectionReason: 'Duration above 26 minutes',
        });
        return;
      }

      // Additional validation: reject AMVs, edits, trailers, clips, etc.
      if (isNonEpisodeContent(title, description, channelTitle)) {
        discoveredAnime.push({
          youtubeId: item.id.videoId,
          title,
          channel: channelTitle,
          description,
          duration: durationStr,
          durationSeconds,
          thumbnail: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
          season: 1,
          episode: 1,
          status: 'rejected',
          rejectionReason: 'Possible AMV/edit',
        });
        return;
      }

      // Verify source: title should contain anime name
      const animeNameLower = animeName.toLowerCase();
      const titleLower = title.toLowerCase();
      if (!titleLower.includes(animeNameLower)) {
        discoveredAnime.push({
          youtubeId: item.id.videoId,
          title,
          channel: channelTitle,
          description,
          duration: durationStr,
          durationSeconds,
          thumbnail: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
          season: 1,
          episode: 1,
          status: 'rejected',
          rejectionReason: 'Source not verified',
        });
        return;
      }

      // All checks passed - pending admin review
      const seasonMatch = title.match(/season\s*(\d+)/i) || title.match(/s(\d+)/i);
      const episodeMatch = title.match(/episode\s*(\d+)/i) || title.match(/e(\d+)/i) || title.match(/-\s*(\d+)/);

      discoveredAnime.push({
        youtubeId: item.id.videoId,
        title,
        channel: channelTitle,
        description,
        duration: durationStr,
        durationSeconds,
        thumbnail: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url,
        season: seasonMatch ? parseInt(seasonMatch[1]) : 1,
        episode: episodeMatch ? parseInt(episodeMatch[1]) : 1,
        status: 'pending',
      });
    });

    res.json(discoveredAnime);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// @desc    Get anime details for dashboard
// @route   GET /api/discovery/dashboard
exports.getDashboard = async (req, res) => {
  try {
    const pendingAnime = await Anime.find({ discoveryStatus: 'pending' });
    const approvedAnime = await Anime.find({ discoveryStatus: 'approved' });
    const rejectedAnime = await Anime.find({ discoveryStatus: 'rejected' });

    res.json({
      pending: pendingAnime,
      approved: approvedAnime,
      rejected: rejectedAnime,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// @desc    Add anime to catalogue (admin)
// @route   POST /api/discovery/add
exports.addAnime = async (req, res) => {
  try {
    const { name, japaneseTitle, season, studio, totalEpisodes, originalAudio, language, hindiRestricted, animeId } = req.body;

    const anime = new Anime({
      animeId: animeId || name?.toLowerCase().replace(/\s+/g, '-'),
      name,
      japaneseTitle,
      season,
      studio,
      totalEpisodes: totalEpisodes || 0,
      originalAudio: originalAudio || 'Japanese',
      language: language || 'Japanese',
      hindiRestricted: hindiRestricted !== undefined ? hindiRestricted : false,
      discoveryStatus: 'pending',
    });

    const newAnime = await anime.save();
    res.status(201).json(newAnime);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// @desc    Update anime status (admin review)
// @route   PUT /api/discovery/:id/status
exports.updateStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const anime = await Anime.findByIdAndUpdate(req.params.id, { discoveryStatus: status }, { new: true });

    if (!anime) {
      return res.status(404).json({ message: 'Anime not found' });
    }

    res.json(anime);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// @desc    Get anime with pending episodes for review
// @route   GET /api/discovery/pending-episodes/:animeId
exports.getPendingEpisodes = async (req, res) => {
  try {
    const anime = await Anime.findById(req.params.animeId);
    if (!anime) {
      return res.status(404).json({ message: 'Anime not found' });
    }

    const pendingEpisodes = anime.episodes.filter(ep => ep.status === 'pending');
    res.json(pendingEpisodes);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};