const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const Anime = require('../models/animeModel');
const Video = require('../models/videoModel');

mongoose.connect(process.env.MONGODB_URI).then(async () => {
  const animeCount = await Anime.countDocuments();
  const videoCount = await Video.countDocuments();
  const publishedVideos = await Video.countDocuments({ approved: true, publicationStatus: 'published' });
  const pendingVideos = await Video.countDocuments({ approvalStatus: 'pending' });
  const rejectedVideos = await Video.countDocuments({ approvalStatus: 'rejected' });

  console.log('=== COUNTS ===');
  console.log('Anime:', animeCount);
  console.log('Videos:', videoCount);
  console.log('Published videos:', publishedVideos);
  console.log('Pending videos:', pendingVideos);
  console.log('Rejected videos:', rejectedVideos);

  console.log('\n=== ANIME LIST ===');
  const animeList = await Anime.find({}).lean();
  for (const a of animeList) {
    const seasonCount = (a.seasons || []).length;
    const epCount = (a.seasons || []).reduce((t, s) => t + (s.episodes || []).length, 0);
    const publishedEps = (a.seasons || []).reduce((t, s) => t + (s.episodes || []).filter(e => e.approved && e.youtubeVideoId).length, 0);
    console.log(a.animeId, '|', a.name, '|', a.discoveryStatus, '|', a.publicationStatus, '| seasons:', seasonCount, '| eps:', epCount, '| published:', publishedEps, '| poster:', a.posterUrl ? 'yes' : 'no');
  }

  console.log('\n=== VIDEOS BY CHANNEL ===');
  const byChannel = await Video.aggregate([
    { $group: { _id: '$channelTitle', count: { $sum: 1 }, approved: { $sum: { $cond: ['$approved', 1, 0] } } } }
  ]);
  for (const c of byChannel) {
    console.log(c._id, '| total:', c.count, '| approved:', c.approved);
  }

  mongoose.connection.close();
}).catch(err => {
  console.error('ERROR:', err.message);
  process.exitCode = 1;
});
