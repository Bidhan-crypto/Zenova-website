const mongoose = require('mongoose');

const episodeSchema = new mongoose.Schema({
  episodeNumber: {
    type: Number,
    required: true
  },
  title: {
    type: String
  },
  youtubeId: {
    type: String,
    unique: true
  },
  titleAvailable: {
    type: Boolean,
    default: false
  },
  hindiAvailable: {
    type: Boolean,
    default: false
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'unavailable'],
    default: 'pending'
  },
  copyrightPermission: {
    type: String,
    enum: ['authorized', 'unauthorized', 'pending'],
    default: 'pending'
  },
  language: {
    type: String,
    default: 'Japanese'
  },
  description: {
    type: String
  },
  episodeUrl: {
    type: String
  }
});

// New season schema - groups episodes by season number
const seasonSchema = new mongoose.Schema({
  seasonNumber: {
    type: Number,
    required: true
  },
  episodes: [episodeSchema],
  language: {
    type: String,
    default: 'Japanese'
  }
});

const animeSchema = new mongoose.Schema({
  animeId: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  name: {
    type: String,
    required: true
  },
  japaneseTitle: {
    type: String
  },
  // Seasons array - each season is a separate card
  seasons: [seasonSchema],
  studio: {
    type: String
  },
  totalEpisodes: {
    type: Number,
    default: 0
  },
  originalAudio: {
    type: String,
    default: 'Japanese'
  },
  language: {
    type: String,
    default: 'Japanese'
  },
  hindiRestricted: {
    type: Boolean,
    default: false
  },
  // For backward compatibility - keep a single episodes array if needed
  // episodes: [episodeSchema],
  source: {
    type: String,
    enum: ['youtube', 'other'],
    default: 'youtube'
  },
  youtubeChannel: {
    type: String
  },
  discoveryStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  },
  adminNotes: {
    type: String
  },
  // Alternative titles/aliases for better search matching
  alternativeTitles: [{
    type: String
  }],
  // Poster and banner URLs
  posterUrl: {
    type: String
  },
  bannerUrl: {
    type: String
  },
  // Release metadata
  releaseYear: {
    type: Number
  },
  // Genres
  genres: [{
    type: String
  }],
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Index to prevent duplicate episodes per season
animeSchema.index({ 'seasons.episodes.youtubeId': 1 }, { unique: true });

// Index for search - text index on name and alternativeTitles
animeSchema.index({ name: 'text', 'alternativeTitles': 'text' });

module.exports = mongoose.model('Anime', animeSchema);