const mongoose = require('mongoose');

// Audit log for Video Importer attempts (successes, failures, duplicates).
// Kept separate from Video candidates so failed fetches/imports also have a
// durable, filterable history without polluting the discovery review queue.
const videoImportSchema = new mongoose.Schema({
  provider: {
    type: String,
    enum: ['youtube', 'facebook', 'external'],
    default: 'youtube',
  },
  externalVideoId: {
    type: String,
    default: '',
    trim: true,
  },
  sourceUrl: {
    type: String,
    default: '',
  },
  title: {
    type: String,
    default: '',
  },
  animeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Anime',
  },
  animeSlug: {
    type: String,
    default: '',
  },
  animeTitle: {
    type: String,
    default: '',
  },
  seasonNumber: {
    type: Number,
    min: 1,
  },
  episodeNumber: {
    type: Number,
    min: 1,
  },
  language: {
    type: String,
    default: '',
  },
  status: {
    type: String,
    enum: ['SUCCESS', 'FAILED', 'DUPLICATE', 'PENDING_REVIEW', 'UNAVAILABLE'],
    required: true,
  },
  errorMessage: {
    type: String,
    default: '',
  },
  importSource: {
    type: String,
    enum: ['manual', 'playlist', 'retry'],
    default: 'manual',
  },
  videoRef: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Video',
  },
  importedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  importedByUsername: {
    type: String,
    default: '',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

videoImportSchema.index({ importedBy: 1, createdAt: -1 });
videoImportSchema.index({ status: 1, createdAt: -1 });
videoImportSchema.index({ provider: 1, externalVideoId: 1, createdAt: -1 });

module.exports = mongoose.model('VideoImport', videoImportSchema);
