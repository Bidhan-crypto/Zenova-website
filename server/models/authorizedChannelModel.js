const mongoose = require('mongoose');

const authorizedChannelSchema = new mongoose.Schema({
  channelId: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  channelName: {
    type: String,
    required: true,
    trim: true,
  },
  uploadsPlaylistId: {
    type: String,
    default: '',
  },
  rightsVerificationStatus: {
    type: String,
    enum: ['pending', 'verified', 'rejected'],
    default: 'pending',
  },
  territory: {
    type: String,
    required: true,
    trim: true,
  },
  permittedContent: {
    type: String,
    required: true,
    trim: true,
  },
  permissionExpiresAt: {
    type: Date,
    default: null,
  },
  active: {
    type: Boolean,
    default: true,
  },
  lastScannedAt: {
    type: Date,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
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

// Supports the public catalogue authorization lookup (active, verified,
// unexpired channels) without scanning the whole collection.
authorizedChannelSchema.index({ active: 1, rightsVerificationStatus: 1, permissionExpiresAt: 1, channelId: 1 });

module.exports = mongoose.model('AuthorizedChannel', authorizedChannelSchema);
