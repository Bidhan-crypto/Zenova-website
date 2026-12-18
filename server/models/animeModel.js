const mongoose = require('mongoose');

const episodeSchema = new mongoose.Schema({
  episodeNumber: {
    type: Number,
    required: true
  },
  title: {
    type: String
  },
  youtubeVideoId: {
    type: String
  },
  youtubeId: {
    type: String
  },
  // Multi-provider playback (Video Importer / admin). Legacy episodes are YouTube.
  provider: {
    type: String,
    enum: ['youtube', 'facebook', 'direct', 'external'],
    default: 'youtube'
  },
  externalVideoId: {
    type: String
  },
  sourceUrl: {
    type: String
  },
  // Direct-hosted / streamable media URL played by Zenova's HTML5 player.
  videoUrl: {
    type: String
  },
  directVideoUrl: {
    type: String
  },
  embedReference: {
    type: String
  },
  playbackStatus: {
    type: String,
    enum: ['available', 'unavailable', 'unknown'],
    default: 'available'
  },
  playbackConfirmed: {
    type: Boolean,
    default: false
  },
  authorizationConfirmed: {
    type: Boolean,
    default: false
  },
  importedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  importedAt: {
    type: Date
  },
  lastVerifiedAt: {
    type: Date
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
  },
  publishedAt: {
    type: Date
  },
  durationSeconds: {
    type: Number
  },
  thumbnailUrl: {
    type: String
  },
  channelId: {
    type: String
  },
  channelTitle: {
    type: String
  },
  approved: {
    type: Boolean,
    default: false
  },
  approvalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  },
  verificationStatus: {
    type: String,
    enum: ['unverified', 'pending', 'verified', 'rejected'],
    default: 'unverified'
  },
  publicationStatus: {
    type: String,
    enum: ['unpublished', 'published', 'removed'],
    default: 'unpublished'
  }
});

const seasonSchema = new mongoose.Schema({
  seasonNumber: {
    type: Number,
    required: true,
    min: 1
  },
  episodeCount: {
    type: Number,
    default: 0
  },
  episodes: [episodeSchema]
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
  englishTitle: {
    type: String
  },
  romajiTitle: {
    type: String
  },
  japaneseTitle: {
    type: String
  },
  alternativeTitles: {
    type: [String],
    default: []
  },
  season: {
    type: Number,
    default: 1
  },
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
    default: undefined
  },
  hindiRestricted: {
    type: Boolean,
    default: false
  },
  episodes: [episodeSchema],
  seasons: [seasonSchema],
  source: {
    type: String,
    enum: ['youtube', 'other'],
    default: 'youtube'
  },
  youtubeChannel: {
    type: String
  },
  posterUrl: {
    type: String
  },
  // Poster provenance for the centralized poster system (Jikan/AniList/manual
  // official artwork vs. legacy YouTube thumbnails used before backfill).
  posterSource: {
    type: String,
    enum: ['', 'jikan', 'anilist', 'manual', 'youtube-thumb'],
    default: ''
  },
  posterLastUpdated: {
    type: Date,
    default: null
  },
  posterLookupAttemptedAt: {
    type: Date,
    default: null
  },
  bannerUrl: {
    type: String
  },
  thumbnailUrl: {
    type: String
  },
  channelId: {
    type: String
  },
  channelTitle: {
    type: String
  },
  availableLanguages: {
    type: [String],
    default: []
  },
  totalSeasons: {
    type: Number,
    default: 0
  },
  publicationStatus: {
    type: String,
    enum: ['pending', 'published', 'rejected'],
    default: 'pending'
  },
  verificationStatus: {
    type: String,
    enum: ['pending', 'verified', 'rejected'],
    default: 'pending'
  },
  mainCharacterArtwork: {
    type: String
  },
  genres: {
    type: [String],
    default: []
  },
  releaseYear: {
    type: Number
  },
  status: {
    type: String
  },
  popularity: {
    type: Number,
    default: 0
  },
  views: {
    type: Number,
    default: 0
  },
  // Metadata provider links (AniList primary, Jikan fallback).
  anilistId: {
    type: Number,
  },
  malId: {
    type: Number,
  },
  jikanId: {
    type: Number,
  },
  metadataProvider: {
    type: String,
    enum: ['anilist', 'jikan'],
    default: null
  },
  metadataExternalId: {
    type: String,
    default: null
  },
  metadataFetchedAt: {
    type: Date,
    default: null
  },
  seasonInfo: {
    type: String,
    default: null
  },
  airingStatus: {
    type: String,
    enum: ['FINISHED', 'ONGOING', 'NOT_YET_RELEASED'],
    default: null
  },
  rating: {
    type: Number,
  },
  availabilityStatus: {
    type: String,
    enum: ['AVAILABLE', 'PARTIALLY_AVAILABLE', 'COMING_SOON', 'UNAVAILABLE'],
    default: null
  },
  discoveryStatus: {
    type: String,
    enum: ['pending', 'pending_review', 'organized', 'approved', 'rejected'],
    default: 'pending'
  },
  adminNotes: {
    type: String
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// Index to prevent duplicate episodes across seasons
animeSchema.index({ 'seasons.episodes.youtubeVideoId': 1 }, { unique: true, partialFilterExpression: { 'seasons.episodes.youtubeVideoId': { $exists: true, $ne: null } } });
// Backward compatibility index for flat episodes.youtubeId
animeSchema.index({ 'episodes.youtubeId': 1 }, { unique: true, partialFilterExpression: { 'episodes.youtubeId': { $exists: true, $ne: null } } });
// Video Importer: one imported provider reference per episode across the catalogue.
animeSchema.index({ 'seasons.episodes.externalVideoId': 1 }, { unique: true, partialFilterExpression: { 'seasons.episodes.externalVideoId': { $exists: true, $nin: [null, ''] } } });
// Index for search
animeSchema.index({ name: 'text' });
// Indexes for catalogue listing, sorting and filtering performance.
animeSchema.index({ publicationStatus: 1, createdAt: -1 });
animeSchema.index({ popularity: -1, name: 1 });
animeSchema.index({ views: -1, name: 1 });
// Compound index for the home endpoint sort (popularity, views, recency).
animeSchema.index({ popularity: -1, views: -1, createdAt: -1 });
animeSchema.index({ releaseYear: 1 });
animeSchema.index({ genres: 1 });
animeSchema.index({ genres: 1, popularity: -1, views: -1 });
animeSchema.index({ publicationStatus: 1, genres: 1, popularity: -1 });
animeSchema.index({ availabilityStatus: 1 });
animeSchema.index({ status: 1 });

module.exports = mongoose.model('Anime', animeSchema);
