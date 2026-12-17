const express = require('express');
const User = require('../models/userModel');
const Anime = require('../models/animeModel');
const auth = require('../middleware/auth');
const { SUPERADMIN_EMAIL, getEffectiveRole, isSuperadminEmail } = require('../services/superadmin');

const router = express.Router();

router.post('/register', async (req, res) => {
  const { username, email, password } = req.body;
  if (typeof username !== 'string' || typeof email !== 'string'
    || typeof password !== 'string' || !username.trim() || !email.trim() || !password) {
    return res.status(400).json({ message: 'Username, email, and password are required.' });
  }

  try {
    if (isSuperadminEmail(email)) {
      return res.status(403).json({
        message: `This email is reserved. Use the secure Superadmin setup command for ${SUPERADMIN_EMAIL}.`,
      });
    }

    const existing = await User.findOne({
      $or: [{ username: username.trim() }, { email: email.trim().toLowerCase() }],
    });
    if (existing) return res.status(409).json({ message: 'Username or email already exists.' });

    const user = await User.create({ username, email, password, role: 'USER' });
    res.status(201).json({
      message: 'User registered successfully.',
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      },
    });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Username or email already exists.' });
    }
    console.error(`Registration failed: ${error.name}`);
    res.status(500).json({ message: 'Could not register user.' });
  }
});

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) {
    return res.status(400).json({ message: 'Username and password are required.' });
  }

  try {
    const loginIdentifier = username.trim();
    const user = await User.findOne({
      $or: [
        { username: loginIdentifier },
        { email: loginIdentifier.toLowerCase() },
      ],
    }).select('+password');
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid credentials.' });
    }

    res.json({
      message: 'Login successful.',
      token: user.generateAuthToken(),
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        displayName: user.displayName,
        profilePicture: user.profilePicture,
        role: getEffectiveRole(user),
      },
    });
  } catch (error) {
    console.error(`Login failed: ${error.name}`);
    res.status(500).json({ message: 'Could not sign in.' });
  }
});

router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('-password')
      .populate({
        path: 'watchHistory',
        options: { sort: { watchedAt: -1 }, limit: 100 },
        populate: { path: 'animeId', select: 'animeId name posterUrl totalEpisodes' },
      })
      .populate({
        path: 'myList',
        options: { limit: 200 },
        populate: { path: 'animeId', select: 'animeId name posterUrl totalEpisodes' },
      });
    if (!user) return res.status(404).json({ message: 'User not found.' });
    user.role = getEffectiveRole(req.user);
    res.json({ user });
  } catch (error) {
    console.error(`Load user profile failed: ${error.name}`);
    res.status(500).json({ message: 'Could not load user profile.' });
  }
});

router.post('/logout', auth, (req, res) => {
  res.json({ message: 'Logged out successfully.' });
});

router.post('/watch-history', auth, async (req, res) => {
  const { animeId, seasonNumber = 1, episodeNumber } = req.body;
  if (!animeId || !Number.isInteger(Number(episodeNumber)) || Number(episodeNumber) < 1) {
    return res.status(400).json({ message: 'Anime ID and a positive episode number are required.' });
  }

  try {
    const [user, anime] = await Promise.all([
      User.findById(req.user.id),
      Anime.findOne({ animeId }),
    ]);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });

    const existing = user.watchHistory.find((entry) =>
      entry.animeId?.equals(anime._id)
      && entry.seasonNumber === Number(seasonNumber)
      && entry.episodeNumber === Number(episodeNumber)
    );
    if (existing) {
      existing.watchedAt = new Date();
    } else {
      user.watchHistory.push({
        animeId: anime._id,
        seasonNumber: Number(seasonNumber),
        episodeNumber: Number(episodeNumber),
        lastWatchedEpisode: Number(episodeNumber),
      });
    }

    await user.save();
    await user.populate('watchHistory.animeId', 'animeId name posterUrl totalEpisodes');
    res.json({ message: 'Watch history updated.', watchHistory: user.watchHistory });
  } catch (error) {
    console.error(`Update watch history failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update watch history.' });
  }
});

router.post('/my-list', auth, async (req, res) => {
  const { animeId } = req.body;
  if (!animeId) return res.status(400).json({ message: 'Anime ID is required.' });

  try {
    const [user, anime] = await Promise.all([
      User.findById(req.user.id),
      Anime.findOne({ animeId }),
    ]);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    if (!anime) return res.status(404).json({ message: 'Anime not found.' });

    const index = user.myList.findIndex((entry) => entry.animeId?.equals(anime._id));
    const inMyList = index < 0;
    if (inMyList) user.myList.push({ animeId: anime._id });
    else user.myList.splice(index, 1);
    await user.save();
    res.json({ message: inMyList ? 'Added to My List.' : 'Removed from My List.', inMyList });
  } catch (error) {
    console.error(`Update My List failed: ${error.name}`);
    res.status(500).json({ message: 'Could not update My List.' });
  }
});

module.exports = router;
