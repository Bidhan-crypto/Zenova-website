const mongoose = require('mongoose');

const discoveryRunSchema = new mongoose.Schema({
  status: {
    type: String,
    enum: ['running', 'succeeded', 'failed'],
    required: true,
  },
  startedAt: {
    type: Date,
    default: Date.now,
  },
  initiatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  completedAt: {
    type: Date,
  },
  channelCount: {
    type: Number,
    default: 0,
  },
  scannedChannelCount: {
    type: Number,
    default: 0,
  },
  rawVideoCount: {
    type: Number,
    default: 0,
  },
  newVideoCount: {
    type: Number,
    default: 0,
  },
  organizedCount: {
    type: Number,
    default: 0,
  },
  publishedCount: {
    type: Number,
    default: 0,
  },
  pendingReviewCount: {
    type: Number,
    default: 0,
  },
  rejectedCount: {
    type: Number,
    default: 0,
  },
  errorReason: {
    type: String,
    default: '',
  },
});

module.exports = mongoose.model('DiscoveryRun', discoveryRunSchema);
