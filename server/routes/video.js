const express = require('express');
const mongoose = require('mongoose');
const Anime = require('../models/animeModel');
const Video = require('../models/videoModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/auth');
const { findOrCreateAnime, saveCandidate } = require('../services/discovery');
const {
  getChannelPermissionBlockers,
  synchronizeReviewState,
} = require('../services/videoReview');
const {
  getAuthorizedChannelIds,
  getPublishedAnimeFilter,
  isPublicEpisode,
} = require('../services/publicCatalog');
const { getAvailability } = require('../services/availability');
const {
  MIN_DURATION_SECONDS,
  MAX_DURATION_SECONDS,
  discoverVideoCandidates,
} = require('../services/youtube');

const router = express.Router();
const adminOnly = [auth, authorizeRoles('ADMIN', 'SUPERADMIN')];

router.post('/discover', ...adminOnly, async (req, res) => {
  const { animeName, animeId, seasonNumber, episodeNumber } = req.body;
  if (typeof animeName !== 'string' || !animeName.trim()) {
    return res.status(400).json({ message: 'Anime title is required.' });
  }
  if ((seasonNumber !== undefined && (!Number.isInteger(Number(seasonNumber)) || Number(seasonNumber) < 1))
    || (episodeNumber !== undefined && (!Number.isInteger(Number(episodeNumber)) || Number(episodeNumber) < 1))) {
    return res.status(400).json({ message: 'Season and episode numbers must be positive integers.' });
  }

  let youtubeSearchCompleted = false;
  try {
    const anime = animeId ? await Anime.findOne({ animeId }) : null;
    if (animeId && !anime) return res.status(404).json({ message: 'Create or select a catalogue anime before discovery.' });

    const discovered = await discoverVideoCandidates({
      query: `${animeName.trim()} ${seasonNumber ? `Season ${seasonNumber} ` : ''}${episodeNumber ? `Episode ${episodeNumber}` : ''}`.trim(),
    });
    youtubeSearchCompleted = true;
    const channelIds = [...new Set(discovered.videos.map((candidate) => candidate.channelId).filter(Boolean))];
    const channels = await AuthorizedChannel.find({ channelId: { $in: channelIds } });
    const channelsById = new Map(channels.map((channel) => [channel.channelId, channel]));
    const videos = [];
    for (const candidate of discovered.videos) {
      const source = channelsById.get(candidate.channelId) || {
        channelId: candidate.channelId,
        channelName: candidate.channelTitle,
        rightsVerificationStatus: 'pending',
        active: false,
        permissionExpiresAt: null,
      };
      const saved = await saveCandidate(candidate, source);
      if (!saved.video) continue;
      videos.push({
        videoId: saved.video.videoId,
        title: saved.video.title,
        animeTitle: saved.video.animeTitle,
        episodeTitle: saved.video.episodeTitle,
        seasonNumber: saved.video.seasonNumber,
        episodeNumber: saved.video.episodeNumber,
        animeId: saved.video.animeId,
        description: saved.video.description,
        thumbnailUrl: saved.video.thumbnailUrl,
        channelId: saved.video.channelId,
        channelTitle: saved.video.channelTitle,
        durationSeconds: saved.video.durationSeconds,
        durationStr: saved.video.durationStr,
        approvalStatus: saved.video.approvalStatus,
        rejectionReason: saved.video.rejectionReason,
        reviewFlags: saved.video.reviewFlags,
      });
    }

    const authorisedChannelIds = channels
      .filter((channel) =>
        channel.active
        && channel.rightsVerificationStatus === 'verified'
        && (!channel.permissionExpiresAt || channel.permissionExpiresAt > new Date())
      )
      .map((channel) => channel.channelId);

    res.json({
      videos,
      diagnostics: {
        ...discovered.diagnostics,
        rejectedByOtherFiltersCount: discovered.diagnostics.missingDetailsCount,
      },
      sourceAllowListConfigured: authorisedChannelIds.length > 0,
      message: authorisedChannelIds.length
        ? undefined
        : 'Configure a channel with verified rights in Auto Discovery settings before approving videos.',
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        message: error.message,
        reason: error.reason,
        upstreamStatus: error.upstreamStatus,
      });
    }
    console.error(`Video discovery failed: ${error.name}`);
    if (youtubeSearchCompleted) {
      return res.status(500).json({
        message: 'YouTube search completed, but candidate videos could not be saved. Check the backend database connection.',
      });
    }
    res.status(500).json({ message: 'Video discovery failed before results could be saved.' });
  }
});

router.get('/pending', ...adminOnly, async (req, res) => {
  try {
    const videos = await Video.find({ approvalStatus: 'pending' })
      .populate('animeId', 'animeId name')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    const verifiedChannelCount = await AuthorizedChannel.countDocuments({
      active: true,
      rightsVerificationStatus: 'verified',
      $or: [{ permissionExpiresAt: null }, { permissionExpiresAt: { $gt: new Date() } }],
    });
    res.json({ videos, sourceAllowListConfigured: verifiedChannelCount > 0 });
  } catch (error) {
    console.error(`Load candidate videos failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load candidate videos.' });
  }
});

router.post('/:videoId/review', ...adminOnly, async (req, res) => {
  const { action } = req.body || {};
  if (!['approve', 'reject'].includes(action)) {
    return res.status(400).json({ message: 'Action must be approve or reject.' });
  }

  try {
    const video = await Video.findOne({ videoId: req.params.videoId });
    if (!video) return res.status(404).json({ message: 'Candidate video not found.' });
    if (action === 'reject') {
      video.rejectionReason = typeof req.body.rejectionReason === 'string'
        ? req.body.rejectionReason.trim().slice(0, 500)
        : 'Rejected during administrator review.';
      const anime = video.animeId ? await Anime.findById(video.animeId) : null;
      let linkedEpisode = null;
      if (anime) {
        linkedEpisode = anime.seasons
          .flatMap((season) => season.episodes)
          .find((episode) => episode.youtubeVideoId === video.videoId);
      }
      synchronizeReviewState(video, linkedEpisode, 'rejected');
      video.approvedBy = req.user.id;
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          if (anime) await anime.save({ session });
          await video.save({ session });
        });
      } finally {
        await session.endSession();
      }
      return res.json({ message: 'Candidate rejected.', video });
    }

    if (video.approved || video.approvalStatus !== 'pending' || video.discoveryStatus === 'rejected') {
      return res.status(409).json({ message: 'Only pending, unapproved candidates can be approved.' });
    }

    const channel = video.channelId
      ? await AuthorizedChannel.findOne({ channelId: video.channelId })
      : null;
    const missingRequirements = getChannelPermissionBlockers(video, channel);
    if (missingRequirements.length) {
      return res.status(403).json({
        code: 'SOURCE_NOT_AUTHORIZED',
        message: `Video cannot be approved: ${missingRequirements.join(' ')}`,
        missingRequirements,
      });
    }
    if (req.body.authorizationConfirmed !== true
      || req.body.identityConfirmed !== true
      || req.body.contentReviewed !== true) {
      return res.status(400).json({
        message: 'Confirm source authorization, episode identity, and manual video content review.',
      });
    }
    if (video.durationSeconds < MIN_DURATION_SECONDS || video.durationSeconds > MAX_DURATION_SECONDS) {
      return res.status(400).json({ message: 'Only videos from 20:00 through 31:00 minutes can be approved.' });
    }
    const { animeId, seasonNumber, episodeNumber } = req.body;
    let anime = typeof animeId === 'string' && animeId.trim()
      ? await Anime.findOne({ animeId: animeId.trim() })
      : video.animeId
        ? await Anime.findById(video.animeId)
        : null;
    const verifiedAnimeTitle = String(video.animeTitle || anime?.name || '').trim();
    if (!anime && verifiedAnimeTitle) {
      const result = await findOrCreateAnime(verifiedAnimeTitle, video);
      anime = result.anime;
    }
    if (!verifiedAnimeTitle) {
      return res.status(400).json({ message: 'A verified anime title is required before approval.' });
    }
    if (!anime) return res.status(404).json({ message: 'Could not find or create the target anime record.' });
    const catalogueAnimeTitle = typeof anime.name === 'string' ? anime.name.trim() : '';
    if (!catalogueAnimeTitle) {
      return res.status(409).json({ message: 'The target anime record has no title; correct it before approval.' });
    }
    if (anime.publicationStatus === 'rejected') {
      return res.status(409).json({ message: 'The target anime was rejected and cannot receive published episodes.' });
    }

    const seasonValue = Number(seasonNumber === undefined ? video.seasonNumber : seasonNumber);
    const episodeValue = Number(episodeNumber === undefined ? video.episodeNumber : episodeNumber);
    if (!Number.isInteger(seasonValue) || seasonValue < 1 || !Number.isInteger(episodeValue) || episodeValue < 1) {
      return res.status(400).json({ message: 'Select a positive season and episode number.' });
    }
    const requestedLanguage = req.body.language;
    const language = ['hi', 'ja', 'en'].includes(requestedLanguage)
      ? requestedLanguage
      : ['hi', 'ja', 'en'].includes(video.language)
        ? video.language
        : video.audioLanguage;
    if (!['hi', 'ja', 'en'].includes(language)) {
      return res.status(400).json({ message: 'Select the verified video language.' });
    }

    let season = anime.seasons.find((item) => item.seasonNumber === seasonValue);
    if (!season) {
      season = anime.seasons.create({ seasonNumber: seasonValue, episodeCount: 0, episodes: [] });
      anime.seasons.push(season);
      season = anime.seasons.find((item) => item.seasonNumber === seasonValue);
    }

    let episode = season.episodes.find((item) => item.episodeNumber === episodeValue);
    const existingVideoLink = anime.seasons
      .flatMap((item) => item.episodes.map((itemEpisode) => ({
        seasonNumber: item.seasonNumber,
        episode: itemEpisode,
      })))
      .find((item) => item.episode.youtubeVideoId === video.videoId);
    const linkedAnime = await Anime.findOne({
      'seasons.episodes.youtubeVideoId': video.videoId,
    });
    if (linkedAnime && String(linkedAnime._id) !== String(anime._id)) {
      return res.status(409).json({ message: 'This video is already linked to a different anime.' });
    }
    if (existingVideoLink
      && (existingVideoLink.seasonNumber !== seasonValue
        || existingVideoLink.episode.episodeNumber !== episodeValue)) {
      return res.status(409).json({ message: 'This video is already linked to a different anime episode.' });
    }
    if (episode?.youtubeVideoId && episode.youtubeVideoId !== video.videoId) {
      return res.status(409).json({ message: 'This episode is linked to a different candidate. Resolve the candidate match before approval.' });
    }
    if (!episode) {
      season.episodes.push({ episodeNumber: episodeValue, title: video.episodeTitle || '' });
      episode = season.episodes.find((item) => item.episodeNumber === episodeValue);
    }

    const verifiedEpisodeTitle = String(video.episodeTitle || '').trim()
      || String(episode.title || '').trim();
    if (verifiedEpisodeTitle) {
      episode.title = verifiedEpisodeTitle;
      video.episodeTitle = verifiedEpisodeTitle;
    }
    episode.youtubeVideoId = video.videoId;
    episode.description = video.description;
    episode.titleLanguage = language;
    episode.language = language === 'hi' ? 'Hindi' : language === 'en' ? 'English' : 'Japanese';
    episode.durationSeconds = video.durationSeconds;
    episode.thumbnailUrl = video.thumbnailUrl;
    episode.channelId = video.channelId;
    episode.channelTitle = video.channelTitle;
    episode.publishedAt = video.publishedAt;
    episode.verificationStatus = 'verified';
    season.episodeCount = season.episodes.length;
    anime.totalSeasons = anime.seasons.length;
    anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
    anime.publicationStatus = 'published';
    anime.verificationStatus = 'verified';
    anime.discoveryStatus = 'organized';
    if (!anime.availableLanguages.includes(language)) anime.availableLanguages.push(language);

    video.animeId = anime._id;
    video.animeTitle = catalogueAnimeTitle;
    video.seasonNumber = seasonValue;
    video.episodeNumber = episodeValue;
    video.language = language;
    synchronizeReviewState(video, episode, 'approved');
    video.rejectionReason = '';
    video.approvedBy = req.user.id;
    const approvedAt = new Date();
    video.approvedAt = approvedAt;
    episode.approvedBy = req.user.id;
    episode.approvedAt = approvedAt;
    video.videoUrl = video.videoUrl || video.sourceUrl || `https://www.youtube.com/watch?v=${video.videoId}`;
    video.sourceUrl = video.sourceUrl || video.videoUrl;

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await anime.save({ session });
        await video.save({ session });
      });
    } finally {
      await session.endSession();
    }
    res.json({ message: 'Verified episode approved and published.', video });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    const errorCode = ['string', 'number'].includes(typeof error.code) ? ` (code ${error.code})` : '';
    console.error(`Review candidate failed: ${error.name}${errorCode}`);
    res.status(500).json({ message: 'Could not review candidate video.' });
  }
});

router.get('/approved', async (req, res) => {
  try {
    const channelIds = await getAuthorizedChannelIds();
    const filter = {
      approved: true,
      approvalStatus: 'approved',
      verificationStatus: 'verified',
      publicationStatus: 'published',
      status: 'available',
      channelId: { $in: channelIds },
    };
    if (req.query.animeId) {
      const anime = await Anime.findOne({
        animeId: req.query.animeId,
        ...getPublishedAnimeFilter(channelIds),
      }).select('_id');
      if (!anime) return res.status(404).json({ message: 'Anime not found.' });
      filter.animeId = anime._id;
    }

    const videos = await Video.find(filter).sort({ viewCount: -1 }).limit(50).lean();
    res.json({ videos });
  } catch (error) {
    console.error(`Load approved videos failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load approved videos.' });
  }
});

router.get('/:animeId/episodes', async (req, res) => {
  try {
    const channelIds = await getAuthorizedChannelIds();
    const anime = await Anime.findOne({
      animeId: req.params.animeId,
      ...getPublishedAnimeFilter(channelIds),
    }).lean();
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });

    // Availability is admin-controlled: only AVAILABLE anime can expose episodes.
    const availability = getAvailability(anime, channelIds);
    if (availability.status !== 'AVAILABLE') {
      return res.status(404).json({ message: 'Anime is not available for playback.' });
    }

    const authorizedChannelSet = new Set(channelIds);
    const episodes = (anime.seasons || []).flatMap((season) =>
      (season.episodes || [])
        .filter((episode) => isPublicEpisode(episode, authorizedChannelSet))
        .map((episode) => ({ ...episode, seasonNumber: season.seasonNumber }))
    ).sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);

    res.json({ episodes });
  } catch (error) {
    console.error(`Load anime episodes failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load approved episodes.' });
  }
});

router.post('/:animeId/:season/:episode', async (req, res) => {
  const seasonNumber = Number(req.params.season);
  const episodeNumber = Number(req.params.episode);
  try {
    const channelIds = await getAuthorizedChannelIds();
    const anime = await Anime.findOne({
      animeId: req.params.animeId,
      ...getPublishedAnimeFilter(channelIds),
    });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    // Availability is admin-controlled: only AVAILABLE anime can play episodes.
    const availability = getAvailability(anime, channelIds);
    if (availability.status !== 'AVAILABLE') {
      return res.status(404).json({ message: 'Anime is not available for playback.' });
    }
    const season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    const episode = season.episodes.find((item) => item.episodeNumber === episodeNumber);
    if (!episode || !isPublicEpisode(episode, new Set(channelIds))) {
      return res.status(404).json({ message: 'Approved episode not found.' });
    }

    episode.viewCount = (episode.viewCount || 0) + 1;
    await anime.save();
    res.json({ episode, anime: anime.name });
  } catch (error) {
    console.error(`Load episode failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load episode.' });
  }
});

module.exports = router;
