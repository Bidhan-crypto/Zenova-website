const mongoose = require('mongoose');

// Cached external anime metadata (AniList primary, Jikan fallback).
// External records never contain playable episodes; they only store
// provider metadata so searches, details pages and background sync can
// resolve anime without repeated provider requests.
const externalAnimeSchema = new mongoose.Schema({
  // Provider identifier for de-duplication.
  provider: {
    type: String,
    required: true,
    enum: ['anilist', 'jikan'],
    trim: true,
  },
  externalId: {
    type: String,
    required: true,
    trim: true,
  },
  title: {
    type: String,
    required: true,
  },
  englishTitle: {
    type: String,
    default: '',
  },
  japaneseTitle: {
    type: String,
    default: '',
  },
  romajiTitle: {
    type: String,
    default: '',
  },
  alternativeTitles: {
    type: [String],
    default: [],
  },
  description: {
    type: String,
    default: '',
  },
  genres: {
    type: [String],
    default: [],
  },
  coverUrl: {
    type: String,
    default: '',
  },
  bannerUrl: {
    type: String,
    default: '',
  },
  rating: {
    type: Number,
  },
  weightedScore: {
    type: Number,
  },
  popularity: {
    type: Number,
  },
  totalEpisodes: {
    type: Number,
  },
  season: {
    type: Number,
  },
  seasonInfo: {
    type: String,
  },
  releaseYear: {
    type: Number,
  },
  airingStatus: {
    type: String,
    enum: ['FINISHED', 'ONGOING', 'NOT_YET_RELEASED'],
    default: 'FINISHED',
  },
  status: {
    type: String,
    enum: ['FINISHED', 'ONGOING', 'NOT_YET_RELEASED'],
    default: 'FINISHED',
  },
  url: {
    type: String,
    default: '',
  },
  // Admin-controlled availability override for external (not imported) anime.
  availabilityOverride: {
    type: String,
    enum: ['COMING_SOON', 'UNAVAILABLE'],
    default: null,
  },
  imported: {
    type: Boolean,
    default: false,
  },
  // Cache freshness bookkeeping (refresh intelligently).
  fetchedAt: {
    type: Date,
    default: Date.now,
  },
  fetchedFrom: {
    type: String,
    default: 'anilist',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
}, {
  // Fast lookups for search/details/synchronization.
  indexes: [
    { externalId: 1, provider: 1, unique: true },
    { 'title': 'text' },
  ],
});

const ExternalAnime = mongoose.model('ExternalAnime', externalAnimeSchema);

module.exports = ExternalAnime;
