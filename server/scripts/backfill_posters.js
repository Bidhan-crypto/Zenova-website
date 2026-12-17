// Backfill official Jikan posters for anime still using YouTube thumbnails.
// Usage: node scripts/backfill_posters.js [--force]
const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});
const mongoose = require('mongoose');
const Anime = require('../models/animeModel');
const { getAnimePoster, needsPoster } = require('../services/posterService');

(async () => {
  const force = process.argv.includes('--force');
  await mongoose.connect(process.env.MONGODB_URI);
  const docs = await Anime.find({}).lean();
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  for (const doc of docs) {
    if (!force && !needsPoster(doc)) {
      skipped += 1;
      continue;
    }
    const before = doc.posterUrl || '';
    const poster = await getAnimePoster(doc, { force });
    if (poster && poster !== before) {
      updated += 1;
      console.log(`POSTER ${doc.name} -> ${poster.slice(0, 80)}`);
    } else if (poster) {
      skipped += 1;
      console.log(`KEPT   ${doc.name} (no confident Jikan match; kept ${poster.slice(0, 60)})`);
    } else {
      failed += 1;
      console.log(`NONE   ${doc.name}`);
    }
  }
  console.log(`DONE updated=${updated} kept=${skipped} none=${failed} total=${docs.length}`);
  await mongoose.disconnect();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
