const express = require('express');
const router = express.Router();
const animeControllers = require('../controllers/animeControllers');

// @route   GET /api/discovery/dashboard
router.get('/dashboard', animeControllers.getDashboard);

// @route   GET /api/discovery/search/:animeName
router.get('/search/:animeName', animeControllers.searchYouTube);

// @route   POST /api/discovery
router.post('/', animeControllers.discoverAnime);

// @route   POST /api/discovery/add
router.post('/add', animeControllers.addAnime);

// @route   PUT /api/discovery/:id/status
router.put('/:id/status', animeControllers.updateStatus);

// @route   GET /api/discovery/pending-episodes/:animeId
router.get('/pending-episodes/:animeId', animeControllers.getPendingEpisodes);

module.exports = router;