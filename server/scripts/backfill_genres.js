const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const Anime = require('../models/animeModel');

// Additive genre metadata for the existing catalogue. This never removes or
// rewrites existing fields, and it is safe to run more than once.
const GENRES_BY_ANIME_ID = {
  'a-tale-of-the-secret-saint-d60276': ['Adventure', 'Fantasy'],
  'aoashi-6172be': ['Sports', 'Drama'],
  'ace-of-the-diamond-actii-02bab9': ['Sports', 'Drama'],
  'bleach-thousand-year-blood-war-f95975': ['Action', 'Adventure', 'Supernatural'],
  'blue-lock-faab43': ['Sports', 'Drama'],
  'classroom-of-the-elite-e22ffd': ['Drama'],
  'crayon-shinchan-c99dd0': ['Comedy', 'Slice of Life'],
  'fairy-tail-02fe01': ['Action', 'Adventure', 'Comedy', 'Fantasy'],
  'hunter-hunter-fe186e': ['Action', 'Adventure', 'Fantasy'],
  'love-unseen-beneath-the-clear-night-sky-34da5b': ['Drama', 'Romance'],
  'my-hero-academia-eae562': ['Action', 'Adventure', 'Supernatural'],
  'magic-knight-rayearth-8ee2d4': ['Adventure', 'Fantasy'],
  'magic-repo-man-dumped-by-my-party-i-ll-cash-in-with-a-cute-support-fairy-to-become-the-strongest-3b47ee': ['Adventure', 'Fantasy', 'Comedy'],
  'magical-girl-raising-project-restart-046429': ['Action', 'Fantasy'],
  'magical-warfare-14d167': ['Action', 'Fantasy'],
  'my-unique-skill-makes-me-op-even-at-level-1-b50805': ['Adventure', 'Fantasy', 'Comedy'],
  're-zero-starting-life-in-another-world-ab584e': ['Drama', 'Fantasy', 'Supernatural'],
  'reincarnated-as-a-sword-a06d47': ['Adventure', 'Fantasy'],
  'so-what-s-wrong-with-getting-reborn-as-a-goblin-5dcb3b': ['Adventure', 'Fantasy'],
  'tetsuryo-meet-with-tetsudou-musume-3ca1d6': ['Comedy', 'Slice of Life'],
  'that-time-i-got-reincarnated-as-a-slime-0d86fa': ['Adventure', 'Fantasy', 'Comedy'],
  'the-detective-is-already-dead-9eb897': ['Mystery', 'Drama', 'Supernatural'],
  'the-exiled-heavy-knight-knows-how-to-game-the-system-66d696': ['Adventure', 'Fantasy'],
  'uq-holder-2881e5': ['Action', 'Fantasy', 'Supernatural'],
  'welcome-to-demon-school-iruma-kun-611e57': ['Comedy', 'Fantasy', 'Supernatural'],
};

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);
  let updated = 0;

  for (const [animeId, genres] of Object.entries(GENRES_BY_ANIME_ID)) {
    const result = await Anime.updateOne(
      { animeId },
      { $addToSet: { genres: { $each: genres } } }
    );
    if (result.matchedCount > 0) updated += 1;
    console.log(`${animeId}: matched=${result.matchedCount} modified=${result.modifiedCount}`);
  }

  console.log(`Genre metadata checked for ${updated} anime record(s).`);
  await mongoose.connection.close();
}

main().catch(async (error) => {
  console.error(`Genre backfill failed: ${error.message}`);
  await mongoose.connection.close().catch(() => {});
  process.exitCode = 1;
});
