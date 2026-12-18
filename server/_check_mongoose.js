require('dotenv').config({ path: [require('path').join(__dirname, '.env'), require('path').join(__dirname, '..', '.env')] });
const mongoose = require('mongoose');
const Anime = require('./models/animeModel');
console.log('MONGODB_URI present:', !!process.env.MONGODB_URI);
console.log('URI:', process.env.MONGODB_URI);
mongoose.connect(process.env.MONGODB_URI).then(async ()=>{
  console.log('Connected DB name:', mongoose.connection.db.databaseName);
  const count = await Anime.countDocuments({});
  console.log('Anime count via mongoose:', count);
  const sample = await Anime.find({}).limit(5).lean();
  for (const a of sample) console.log(' ', a.animeId, '|', a.name);
  const rg = await Anime.find({ name: { $regex: 'rent-a-girlfriend', $options: 'i' } }).lean();
  console.log('search rent-a-girlfriend via mongoose:', rg.length);
  mongoose.connection.close();
}).catch(e=>console.log('ERR:', e.message));
