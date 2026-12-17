const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const User = require('../models/userModel');
const Video = require('../models/videoModel');
const Anime = require('../models/animeModel');
const { runDiscoveryScan } = require('../services/discovery');

mongoose.connect(process.env.MONGODB_URI).then(async () => {
  const vDel = await Video.deleteMany({});
  const aDel = await Anime.deleteMany({});
  console.log('Cleared:', vDel.deletedCount, 'videos,', aDel.deletedCount, 'anime');

  const admin = await User.findOne({ email: 'admin@zenova.local' });
  const result = await runDiscoveryScan({ initiatedBy: admin._id });
  console.log('SCAN RESULT:', JSON.stringify(result, null, 2));

  const animeCount = await Anime.countDocuments();
  const videoCount = await Video.countDocuments();
  console.log('\nAfter scan: Anime:', animeCount, '| Videos:', videoCount);

  const animeList = await Anime.find({}).lean();
  for (const a of animeList) {
    const seasonCount = (a.seasons || []).length;
    const epCount = (a.seasons || []).reduce((t, s) => t + (s.episodes || []).length, 0);
    console.log(a.animeId, '|', a.name, '| seasons:', seasonCount, '| eps:', epCount, '| poster:', a.posterUrl ? 'yes' : 'no');
  }

  mongoose.connection.close();
}).catch(err => {
  console.error('ERROR:', err.message);
  process.exitCode = 1;
});
