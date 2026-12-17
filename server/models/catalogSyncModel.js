const mongoose = require('mongoose');

// Progress record for the background global catalogue synchronization.
// `lastPage` stores the last successfully completed page so an
// interrupted synchronization can resume from there.
const catalogSyncSchema = new mongoose.Schema({
  status: {
    type: String,
    enum: ['running', 'succeeded', 'failed', 'idle'],
    default: 'idle',
  },
  startedAt: {
    type: Date,
    default: Date.now,
  },
  lastRunAt: {
    type: Date,
  },
  lastPage: {
    type: Number,
    default: 0,
  },
  totalDiscovered: {
    type: Number,
    default: 0,
  },
  totalCached: {
    type: Number,
    default: 0,
  },
  totalUpdated: {
    type: Number,
    default: 0,
  },
  errorReason: {
    type: String,
    default: '',
  },
  completedAt: {
    type: Date,
  },
});

const CatalogSyncRun = mongoose.model('CatalogSyncRun', catalogSyncSchema);

module.exports = CatalogSyncRun;
