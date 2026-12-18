const mongoose = require('mongoose');

const videoSchema = new mongoose.Schema({
  videoId: {
    type: String,
    required: [true, 'Video ID is required'],
    unique: true,
    trim: true,
  },
  animeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Anime',
  },
  episodeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Episode',
  },
  seasonNumber: {
    type: Number,
    min: 1,
  },
  episodeNumber: {
    type: Number,
    min: 1,
  },
  title: {
    type: String,
    required: [true, 'Video title is required'],
    trim: true,
  },
  animeTitle: {
    type: String,
    default: '',
  },
  playlistTitle: {
    type: String,
    default: '',
  },
  playlistDescription: {
    type: String,
    default: '',
  },
  channelDescription: {
    type: String,
    default: '',
  },
  videoUrl: {
    type: String,
    default: '',
  },
  episodeTitle: {
    type: String,
    default: '',
  },
  metadataConfidence: {
    type: String,
    enum: ['high', 'low'],
    default: 'low',
  },
  discoveryStatus: {
    type: String,
    enum: ['pending_review', 'organized', 'rejected'],
    default: 'pending_review',
  },
  verificationStatus: {
    type: String,
    enum: ['unverified', 'pending', 'verified', 'rejected'],
    default: 'unverified',
  },
  publicationStatus: {
    type: String,
    enum: ['unpublished', 'published', 'removed'],
    default: 'unpublished',
  },
  reviewFlags: {
    type: [String],
    default: [],
  },
  description: {
    type: String,
    default: '',
  },
  thumbnailUrl: {
    type: String,
    default: '',
  },
  channelId: {
    type: String,
    default: '',
  },
  channelTitle: {
    type: String,
    default: '',
  },
  publishedAt: {
    type: Date,
  },
  audioLanguage: {
    type: String,
    default: 'unknown',
  },
  durationSeconds: {
    type: Number,
    default: 0,
  },
  durationStr: {
    type: String,
    default: '',
  },
  videoDuration: {
    type: Number, // in seconds
    default: 0,
  },
  resolution: {
    type: String,
    default: '360p',
  },
  language: {
    type: String,
    enum: ['hi', 'ja', 'en', 'unknown'],
    default: 'unknown',
  },
  authorizationConfirmed: {
    type: Boolean,
    default: false,
  },
  identityConfirmed: {
    type: Boolean,
    default: false,
  },
  contentReviewed: {
    type: Boolean,
    default: false,
  },
  approved: {
    type: Boolean,
    default: false,
  },
  approvalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
  },
  rejectionReason: {
    type: String,
    default: '',
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  approvedAt: {
    type: Date,
  },
  sourceUrl: {
    type: String,
    default: '',
  },
  // Video Importer fields (multi-provider imports; discovery stays YouTube).
  provider: {
    type: String,
    enum: ['youtube', 'facebook', 'external'],
    default: 'youtube',
  },
  externalVideoId: {
    type: String,
    default: '',
  },
  embedReference: {
    type: String,
    default: '',
  },
  playbackStatus: {
    type: String,
    enum: ['available', 'unavailable', 'unknown'],
    default: 'unknown',
  },
  playbackConfirmed: {
    type: Boolean,
    default: false,
  },
  importSource: {
    type: String,
    enum: ['discovery', 'manual', 'playlist'],
    default: 'discovery',
  },
  importedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  importedByUsername: {
    type: String,
    default: '',
  },
  importedAt: {
    type: Date,
  },
  lastVerifiedAt: {
    type: Date,
  },
  status: {
    type: String,
    enum: ['available', 'removed', 'pending_review'],
    default: 'pending',
  },
  viewCount: {
    type: Number,
    default: 0,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Index for searching by anime
videoSchema.index({ animeId: 1, language: 1, approved: 1 });

// Method to check if video is approved Hindi video
videoSchema.methods.isApprovedHindi = function () {
  return this.approved && this.language === 'hi';
};

// Method to get anime name
videoSchema.methods.getAnimeName = async function () {
  if (this.animeId) {
    const Anime = mongoose.model('Anime');
    const anime = await Anime.findById(this.animeId);
    return anime ? anime.name : null;
  }
  return null;
};

module.exports = mongoose.model('Video', videoSchema);