const express = require('express');
const mongoose = require('mongoose');
const Anime = require('../models/animeModel');
const Video = require('../models/videoModel');
const User = require('../models/userModel');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/auth');
const { isSuperadminEmail } = require('../services/superadmin');

const router = express.Router();
const adminOnly = authorizeRoles('ADMIN', 'SUPERADMIN');
const superadminOnly = authorizeRoles('SUPERADMIN');

router.use(auth);

router.get('/dashboard', adminOnly, async (req, res) => {
  try {
    const [totalAnime, totalVideos, pendingVideos, publishedVideos, rejectedVideos] = await Promise.all([
      Anime.countDocuments(),
      Video.countDocuments(),
      Video.countDocuments({ approvalStatus: 'pending', approved: false }),
      Video.countDocuments({
        approved: true,
        approvalStatus: 'approved',
        verificationStatus: 'verified',
        publicationStatus: 'published',
        status: 'available',
      }),
      Video.countDocuments({ approvalStatus: 'rejected', approved: false }),
    ]);

    const dashboard = { totalAnime, totalVideos, pendingVideos, publishedVideos, rejectedVideos };
    if (req.user.role === 'SUPERADMIN') {
      dashboard.totalUsers = await User.countDocuments();
    }

    res.json(dashboard);
  } catch (error) {
    console.error(`Admin dashboard failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load the admin dashboard.' });
  }
});

router.get('/stats', superadminOnly, async (req, res) => {
  try {
    const [totalAnime, totalUsers, totalVideos, approvedVideos, pendingVideos, viewStats] = await Promise.all([
      Anime.countDocuments(),
      User.countDocuments(),
      Video.countDocuments(),
      Video.countDocuments({ approved: true }),
      Video.countDocuments({ approvalStatus: 'pending' }),
      Video.aggregate([{ $group: { _id: null, totalViews: { $sum: '$viewCount' } } }]),
    ]);

    res.json({
      totalAnime,
      totalUsers,
      totalVideos,
      approvedVideos,
      pendingVideos,
      totalViews: viewStats[0]?.totalViews || 0,
    });
  } catch (error) {
    console.error(`Admin statistics failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load admin statistics.' });
  }
});

router.get('/users', superadminOnly, async (req, res) => {
  try {
    const users = await User.find()
      .select('username email role createdAt')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ users });
  } catch (error) {
    console.error(`User management list failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load users.' });
  }
});

router.patch('/users/:userId/role', superadminOnly, async (req, res) => {
  const role = req.body?.role;
  const validRoles = ['USER', 'ADMIN'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ message: 'Role must be USER or ADMIN. SUPERADMIN is assigned only by secure setup.' });
  }
  if (!mongoose.isValidObjectId(req.params.userId)) {
    return res.status(400).json({ message: 'Invalid user ID.' });
  }
  if (req.params.userId === req.user.id) {
    return res.status(400).json({ message: 'You cannot change your own role.' });
  }

  try {
    const target = await User.findById(req.params.userId);
    if (!target) return res.status(404).json({ message: 'User not found.' });
    if (isSuperadminEmail(target.email)) {
      return res.status(409).json({ message: 'The designated Superadmin role cannot be changed here.' });
    }

    target.role = role;
    await target.save();
    res.json({ message: 'User role updated.', user: { id: target._id, username: target.username, role: target.role } });
  } catch (error) {
    console.error(`User role update failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update user role.' });
  }
});

router.delete('/users/:userId', superadminOnly, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId)) {
    return res.status(400).json({ message: 'Invalid user ID.' });
  }
  if (req.params.userId === req.user.id) {
    return res.status(400).json({ message: 'You cannot delete your own account here.' });
  }

  try {
    const target = await User.findById(req.params.userId);
    if (!target) return res.status(404).json({ message: 'User not found.' });
    if (isSuperadminEmail(target.email)) {
      return res.status(409).json({ message: 'The designated Superadmin account cannot be deleted here.' });
    }

    await target.deleteOne();
    res.json({ message: 'User deleted.' });
  } catch (error) {
    console.error(`User deletion failed: ${error.name}`);
    res.status(500).json({ message: 'Could not delete user.' });
  }
});

router.post('/anime/:animeId/seasons', adminOnly, async (req, res) => {
  const seasonNumber = Number(req.body.seasonNumber);
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1) {
    return res.status(400).json({ message: 'A positive season number is required.' });
  }

  try {
    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    if (anime.seasons.some((season) => season.seasonNumber === seasonNumber)) {
      return res.status(409).json({ message: 'Season already exists.' });
    }

    anime.seasons.push({
      seasonNumber,
      episodeCount: Number(req.body.episodeCount) || 0,
      episodes: [],
    });
    anime.totalSeasons = anime.seasons.length;
    await anime.save();
    res.status(201).json({ message: 'Season added.', anime });
  } catch (error) {
    console.error(`Add season failed: ${error.name}`);
    res.status(500).json({ message: 'Could not add season.' });
  }
});

router.post('/anime/:animeId/seasons/:seasonNumber/episodes', adminOnly, async (req, res) => {
  const episodeNumber = Number(req.body.episodeNumber);
  const seasonNumber = Number(req.params.seasonNumber);
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    return res.status(400).json({ message: 'A positive episode number is required.' });
  }

  try {
    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    const season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    if (season.episodes.some((item) => item.episodeNumber === episodeNumber)) {
      return res.status(409).json({ message: 'Episode already exists.' });
    }

    season.episodes.push({
      episodeNumber,
      title: req.body.title || '',
      language: req.body.language || 'Japanese',
      status: req.body.status || 'pending',
      copyrightPermission: req.body.copyrightPermission || 'pending',
    });
    season.episodeCount = season.episodes.length;
    anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
    await anime.save();
    res.status(201).json({ message: 'Episode added with language support.', anime });
  } catch (error) {
    console.error(`Add episode failed: ${error.name}`);
    res.status(500).json({ message: 'Could not add episode.' });
  }
});

router.put('/anime/:animeId/seasons/:seasonNumber/episodes/:episodeId/language', adminOnly, async (req, res) => {
  const episodeId = req.params.episodeId;
  const language = req.body.language;

  try {
    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    const season = anime.seasons.find((item) => item.seasonNumber === Number(req.params.seasonNumber));
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    const episode = season.episodes.find((item) => item._id?.toString() === episodeId || item.episodeNumber === Number(episodeId));
    if (!episode) return res.status(404).json({ message: 'Episode not found.' });

    episode.language = language;
    await anime.save();
    res.json({ message: 'Episode language updated.', anime });
  } catch (error) {
    console.error(`Update episode language failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update episode language.' });
  }
});

router.put('/anime/:animeId/seasons/:seasonNumber/episodes/:episodeId', adminOnly, async (req, res) => {
  const episodeId = req.params.episodeId;
  const seasonNumber = Number(req.params.seasonNumber);

  try {
    const anime = await Anime.findOne({ animeId: req.params.animeId });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });
    const season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
    if (!season) return res.status(404).json({ message: 'Season not found.' });
    const episode = season.episodes.find((item) => item._id?.toString() === episodeId || item.episodeNumber === Number(episodeId));
    if (!episode) return res.status(404).json({ message: 'Episode not found.' });

    episode.title = req.body.title !== undefined ? req.body.title : episode.title;
    episode.language = req.body.language !== undefined ? req.body.language : episode.language;
    episode.status = req.body.status !== undefined ? req.body.status : episode.status;
    episode.copyrightPermission = req.body.copyrightPermission !== undefined ? req.body.copyrightPermission : episode.copyrightPermission;
    await anime.save();
    res.json({ message: 'Episode updated.', anime });
  } catch (error) {
    console.error(`Update episode failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update episode.' });
  }
});

module.exports = router;
