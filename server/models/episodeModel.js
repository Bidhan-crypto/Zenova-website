const mongoose = require('mongoose');

const episodeSchema = new mongoose.Schema({
  animeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Anime',
    required: true,
  },
  seasonNumber: {
    type: Number,
    required: true,
    min: 1,
  },
  episodeNumber: {
    type: Number,
    required: true,
    min: 1,
  },
  title: {
    type: String,
    required: true,
    trim: true,
  },
  youtubeVideoId: {
    type: String,
    required: true,
    trim: true,
  },
  titleLanguage: {
    type: String,
    enum: ['hi', 'ja', 'en'],
    default: 'hi',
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
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  approvedAt: {
    type: Date,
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
  viewCount: {
    type: Number,
    default: 0,
  },
  likeCount: {
    type: Number,
    default: 0,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  
  // Ensure unique combination of anime + season + episode
}, {
  indexes: [
    { animeId: 1, seasonNumber: 1, episodeNumber: 1, unique: true },
  ],
});

// Static method to get episode by anime and season/episode
episodeSchema.statics.findByAnimeEpisode = function (animeId, seasonNum, episodeNum) {
  return this.findOne({ animeId, seasonNumber: seasonNum, episodeNumber: episodeNum });
};

// Method to get next episode
episodeSchema.methods.getNextEpisode = function () {
  const episode = this;
  const season = episode.season;
  const currentEpisodeNum = episode.episodeNumber;
  
  // Find next episode in same season
  const nextEpisode = season.episodes.find(
    (e) => e.episodeNumber === currentEpisodeNum + 1
  );
  
  return nextEpisode || null;
};

// Method to get previous episode
episodeSchema.methods.getPreviousEpisode = function () {
  const episode = this;
  const currentEpisodeNum = episode.episodeNumber;
  
  const prevEpisode = season.episodes.find(
    (e) => e.episodeNumber === currentEpisodeNum - 1
  );
  
  return prevEpisode || null;
};

module.exports = mongoose.model('Episode', episodeSchema);