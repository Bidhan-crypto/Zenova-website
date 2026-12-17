const express = require('express');
const Anime = require('../models/animeModel');
const Video = require('../models/videoModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');
const DiscoveryRun = require('../models/discoveryRunModel');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/auth');
const { getCandidateReviewBlockers } = require('../services/videoReview');
const {
  runDiscoveryScan,
  makeAnimeId,
  findOrCreateAnime,
  linkCandidateEpisode,
} = require('../services/discovery');

const router = express.Router();
router.use(auth, authorizeRoles('ADMIN', 'SUPERADMIN'));

router.get('/overview', async (req, res) => {
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      totalDiscoveredVideos,
      newVideos,
      matchedAnime,
      pendingVerification,
      approvedEpisodes,
      rejectedVideos,
      latestRun,
      latestSuccessfulRun,
      activeChannels,
    ] = await Promise.all([
      Video.countDocuments(),
      Video.countDocuments({ createdAt: { $gte: since } }),
      Anime.countDocuments({ discoveryStatus: 'organized' }),
      Video.countDocuments({ verificationStatus: { $in: ['unverified', 'pending'] }, approved: false }),
      Video.countDocuments({ approved: true, publicationStatus: 'published', status: 'available' }),
      Video.countDocuments({ discoveryStatus: 'rejected' }),
      DiscoveryRun.findOne().sort({ startedAt: -1 }).lean(),
      DiscoveryRun.findOne({ status: 'succeeded' }).sort({ startedAt: -1 }).lean(),
      AuthorizedChannel.countDocuments({ active: true }),
    ]);

    res.json({
      totalDiscoveredVideos,
      newVideos,
      matchedAnime,
      pendingVerification,
      approvedEpisodes,
      rejectedVideos,
      activeChannels,
      lastScan: latestRun,
      lastSuccessfulScan: latestSuccessfulRun,
      scanIntervalMinutes: Math.max(Number.parseInt(process.env.YOUTUBE_SCAN_INTERVAL_MINUTES, 10) || 360, 30),
      scanMaxVideosPerChannel: Math.min(Number.parseInt(process.env.YOUTUBE_SCAN_MAX_VIDEOS_PER_CHANNEL, 10) || 50, 50),
    });
  } catch (error) {
    console.error(`Discovery overview failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load discovery overview.' });
  }
});

router.get('/channels', async (req, res) => {
  try {
    const channels = await AuthorizedChannel.find().sort({ createdAt: -1 }).lean();
    res.json({ channels });
  } catch (error) {
    console.error(`Load authorised channels failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load authorised channels.' });
  }
});

router.post('/channels', async (req, res) => {
  const {
    channelId,
    channelName,
    territory,
    permittedContent,
    permissionExpiresAt,
    rightsVerificationStatus = 'pending',
    rightsConfirmed,
  } = req.body;
  if ([channelId, channelName, territory, permittedContent].some((value) =>
    typeof value !== 'string' || !value.trim()
  )) {
    return res.status(400).json({
      message: 'Channel ID, channel name, territory, and permitted content are required.',
    });
  }
  if (!['pending', 'verified', 'rejected'].includes(rightsVerificationStatus)) {
    return res.status(400).json({ message: 'Invalid rights verification status.' });
  }
  if (rightsVerificationStatus === 'verified' && rightsConfirmed !== true) {
    return res.status(400).json({
      message: 'Confirm that channel permission and territory have been verified.',
    });
  }
  if (permissionExpiresAt && Number.isNaN(Date.parse(permissionExpiresAt))) {
    return res.status(400).json({ message: 'Permission expiry must be a valid date.' });
  }

  try {
    const channel = await AuthorizedChannel.create({
      channelId: channelId.trim(),
      channelName: channelName.trim(),
      territory: territory.trim(),
      permittedContent: permittedContent.trim(),
      permissionExpiresAt: permissionExpiresAt || null,
      rightsVerificationStatus,
      createdBy: req.user.id,
    });
    res.status(201).json({ message: 'Authorised channel added.', channel });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'This YouTube channel is already configured.' });
    }
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error(`Add authorised channel failed: ${error.name}`);
    res.status(500).json({ message: 'Could not add authorised channel.' });
  }
});

router.patch('/channels/:channelId', async (req, res) => {
  const allowedFields = [
    'channelName',
    'territory',
    'permittedContent',
    'permissionExpiresAt',
    'rightsVerificationStatus',
    'active',
  ];
  const update = Object.fromEntries(
    Object.entries(req.body).filter(([key]) => allowedFields.includes(key))
  );
  if (!Object.keys(update).length) {
    return res.status(400).json({ message: 'No editable channel fields were provided.' });
  }
  if (update.rightsVerificationStatus === 'verified' && req.body.rightsConfirmed !== true) {
    return res.status(400).json({
      message: 'Confirm that channel permission and territory have been verified.',
    });
  }
  if (update.permissionExpiresAt && Number.isNaN(Date.parse(update.permissionExpiresAt))) {
    return res.status(400).json({ message: 'Permission expiry must be a valid date.' });
  }
  if (typeof update.active === 'string') update.active = update.active === 'true';
  update.updatedAt = new Date();

  try {
    const channel = await AuthorizedChannel.findOneAndUpdate(
      { channelId: req.params.channelId },
      { $set: update },
      { new: true, runValidators: true }
    );
    if (!channel) return res.status(404).json({ message: 'Configured channel not found.' });
    res.json({ message: 'Authorised channel updated.', channel });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error(`Update authorised channel failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update authorised channel.' });
  }
});

router.post('/scan', async (req, res) => {
  try {
    const result = await runDiscoveryScan({ initiatedBy: req.user.id });
    res.json({ message: 'YouTube discovery scan completed.', ...result });
  } catch (error) {
    console.error(`Manual discovery scan failed: ${error.reason || error.name}`);
    res.status(error.status || 502).json({
      message: error.message || 'YouTube discovery scan failed.',
      reason: error.reason,
    });
  }
});

router.get('/candidates', async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const filter = { approved: false };
    if (['pending_review', 'organized', 'rejected'].includes(req.query.status)) {
      filter.discoveryStatus = req.query.status;
    } else if (req.query.status === 'all') {
      filter.discoveryStatus = { $in: ['pending_review', 'organized', 'rejected'] };
    } else {
      filter.discoveryStatus = { $in: ['pending_review', 'organized'] };
    }
    if (req.query.status === 'rejected') {
      filter.approvalStatus = 'rejected';
    } else if (req.query.status !== 'all') {
      filter.approvalStatus = 'pending';
    }

    const [videos, total] = await Promise.all([
      Video.find(filter)
        .populate('animeId', 'animeId name publicationStatus')
        .sort({ publishedAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Video.countDocuments(filter),
    ]);
    const channelIds = [...new Set(videos.map((video) => video.channelId).filter(Boolean))];
    const channels = channelIds.length
      ? await AuthorizedChannel.find({ channelId: { $in: channelIds } }).lean()
      : [];
    const channelsById = new Map(channels.map((channel) => [channel.channelId, channel]));
    res.json({
      videos: videos.map((video) => ({
        ...video,
        reviewBlockers: getCandidateReviewBlockers(video, channelsById.get(video.channelId)),
      })),
      total,
      page,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error(`Load discovery candidates failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load discovery candidates.' });
  }
});

router.patch('/candidates/:videoId/metadata', async (req, res) => {
  const { animeId, animeTitle, episodeTitle, seasonNumber, episodeNumber, language } = req.body || {};
  const editableFields = ['animeId', 'animeTitle', 'episodeTitle', 'seasonNumber', 'episodeNumber', 'language'];
  if (!editableFields.some((field) => Object.hasOwn(req.body || {}, field))) {
    return res.status(400).json({ message: 'Provide at least one metadata field to update.' });
  }
  if (animeId !== undefined && (typeof animeId !== 'string' || !animeId.trim())) {
    return res.status(400).json({ message: 'Anime ID must be a non-empty string.' });
  }
  if (animeTitle !== undefined && (typeof animeTitle !== 'string' || !animeTitle.trim())) {
    return res.status(400).json({ message: 'Anime title cannot be empty.' });
  }
  if (episodeTitle !== undefined && typeof episodeTitle !== 'string') {
    return res.status(400).json({ message: 'Episode title must be text.' });
  }
  const parsedSeason = seasonNumber === undefined || seasonNumber === ''
    ? undefined
    : Number(seasonNumber);
  const parsedEpisode = episodeNumber === undefined || episodeNumber === ''
    ? undefined
    : Number(episodeNumber);
  if ((parsedSeason !== undefined && (!Number.isInteger(parsedSeason) || parsedSeason < 1))
    || (parsedEpisode !== undefined && (!Number.isInteger(parsedEpisode) || parsedEpisode < 1))) {
    return res.status(400).json({ message: 'Season and episode numbers must be positive integers.' });
  }
  if (language !== undefined && !['hi', 'ja', 'en', 'unknown'].includes(language)) {
    return res.status(400).json({ message: 'Language must be hi, ja, en, or unknown.' });
  }

  try {
    const video = await Video.findOne({ videoId: req.params.videoId });
    if (!video) return res.status(404).json({ message: 'Discovered video not found.' });
    if (video.approved) return res.status(409).json({ message: 'An approved video cannot be edited.' });

    let anime = animeId
      ? await Anime.findOne({ animeId: animeId.trim() })
      : animeTitle
        ? null
        : video.animeId
          ? await Anime.findById(video.animeId)
          : null;
    if (animeId && !anime) return res.status(404).json({ message: 'Selected anime was not found.' });
    if (!anime && animeTitle) {
      const result = await findOrCreateAnime(animeTitle.trim(), {
        description: video.description,
        thumbnailUrl: video.thumbnailUrl,
        channelId: video.channelId,
        channelTitle: video.channelTitle,
        audioLanguage: language || video.audioLanguage,
      });
      anime = result.anime;
    }

    if (anime) {
      video.animeId = anime._id;
      video.animeTitle = anime.name;
    } else if (animeTitle) {
      video.animeTitle = animeTitle.trim();
    }
    if (episodeTitle !== undefined) video.episodeTitle = episodeTitle.trim();
    if (parsedSeason !== undefined) video.seasonNumber = parsedSeason;
    if (parsedEpisode !== undefined) video.episodeNumber = parsedEpisode;
    if (language !== undefined) {
      video.audioLanguage = language;
      video.language = language;
    }
    if (anime) {
      const link = linkCandidateEpisode(video, anime);
      if (link.conflict) {
        return res.status(409).json({ message: 'That season and episode already link to a different video.' });
      }
      if (link.changed) await anime.save();
      video.discoveryStatus = 'organized';
    }
    video.metadataConfidence = video.animeTitle
      && Number.isInteger(video.seasonNumber)
      && video.seasonNumber > 0
      && Number.isInteger(video.episodeNumber)
      && video.episodeNumber > 0
      ? 'high'
      : 'low';
    video.updatedAt = new Date();
    await video.save();
    res.json({
      message: 'Candidate metadata updated; it remains unpublished pending authorized review.',
      video,
    });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error(`Candidate metadata update failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update candidate metadata.' });
  }
});

router.post('/candidates/:videoId/organize', async (req, res) => {
  const { animeId, animeTitle, episodeTitle, seasonNumber, episodeNumber } = req.body;
  const season = Number(seasonNumber);
  const episodeNo = Number(episodeNumber);
  if (!Number.isInteger(season) || season < 1 || !Number.isInteger(episodeNo) || episodeNo < 1) {
    return res.status(400).json({ message: 'Enter the verified season and episode numbers.' });
  }
  if (!animeId && (typeof animeTitle !== 'string' || !animeTitle.trim())) {
    return res.status(400).json({ message: 'Select an anime or enter its verified title.' });
  }

  try {
    const video = await Video.findOne({ videoId: req.params.videoId });
    if (!video) return res.status(404).json({ message: 'Discovered video not found.' });
    if (video.approved) return res.status(409).json({ message: 'An approved video cannot be reorganized.' });

    let anime = animeId
      ? await Anime.findOne({ animeId })
      : await Anime.findOne({
        name: { $regex: `^${animeTitle.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
        publicationStatus: { $ne: 'rejected' },
      });
    if (animeId && !anime) return res.status(404).json({ message: 'Selected anime was not found.' });
    if (!anime) {
      const generatedId = makeAnimeId(animeTitle.trim());
      if (!generatedId) return res.status(400).json({ message: 'Anime title cannot be converted to an ID.' });
      anime = await Anime.create({
        animeId: generatedId,
        name: animeTitle.trim(),
        posterUrl: video.thumbnailUrl || '',
        description: video.playlistDescription || video.description || '',
        bannerUrl: video.thumbnailUrl || '',
        thumbnailUrl: video.thumbnailUrl || '',
        channelId: video.channelId || '',
        channelTitle: video.channelTitle || '',
        discoveryStatus: 'pending_review',
        verificationStatus: 'pending',
        publicationStatus: 'pending',
        availableLanguages: [],
      });
    }

    let targetSeason = anime.seasons.find((item) => item.seasonNumber === season);
    if (!targetSeason) {
      anime.seasons.push({ seasonNumber: season, episodeCount: 0, episodes: [] });
      targetSeason = anime.seasons.find((item) => item.seasonNumber === season);
    }
    let targetEpisode = targetSeason.episodes.find((item) => item.episodeNumber === episodeNo);
    if (targetEpisode?.youtubeVideoId && targetEpisode.youtubeVideoId !== video.videoId) {
      return res.status(409).json({ message: 'This episode already links to a different video.' });
    }
    if (!targetEpisode) {
      targetSeason.episodes.push({ episodeNumber: episodeNo });
      targetEpisode = targetSeason.episodes.find((item) => item.episodeNumber === episodeNo);
    }

    targetEpisode.title = typeof episodeTitle === 'string' && episodeTitle.trim()
      ? episodeTitle.trim()
      : video.episodeTitle || `Episode ${episodeNo}`;
    targetEpisode.youtubeVideoId = video.videoId;
    targetEpisode.publishedAt = video.publishedAt;
    targetEpisode.durationSeconds = video.durationSeconds;
    targetEpisode.thumbnailUrl = video.thumbnailUrl;
    targetEpisode.channelId = video.channelId;
    targetEpisode.channelTitle = video.channelTitle;
    targetEpisode.titleLanguage = video.audioLanguage === 'unknown' ? 'unknown' : video.audioLanguage;
    targetEpisode.description = video.description;
    targetEpisode.approved = false;
    targetEpisode.approvalStatus = 'pending';
    targetEpisode.verificationStatus = 'pending';
    targetEpisode.publicationStatus = 'unpublished';
    targetSeason.episodeCount = targetSeason.episodes.length;
    anime.totalSeasons = anime.seasons.length;
    anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
    anime.discoveryStatus = 'organized';
    anime.verificationStatus = 'pending';
    if (anime.publicationStatus !== 'published') anime.publicationStatus = 'pending';
    await anime.save();

    video.animeId = anime._id;
    video.animeTitle = anime.name;
    video.episodeTitle = targetEpisode.title;
    video.seasonNumber = season;
    video.episodeNumber = episodeNo;
    video.discoveryStatus = 'organized';
    video.verificationStatus = 'pending';
    video.publicationStatus = 'unpublished';
    await video.save();
    res.json({ message: 'Candidate organized; verification and approval are still required.', anime, video });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Anime already exists; select it and retry.' });
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error(`Organize discovery candidate failed: ${error.name}`);
    res.status(500).json({ message: 'Could not organize discovery candidate.' });
  }
});

module.exports = router;
