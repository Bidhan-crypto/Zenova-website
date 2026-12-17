// Re-runs the automatic import pipeline over every stored YouTube candidate.
//
// Use this once after upgrading the importer: it fixes polluted titles, links
// episodes to the correct anime, publishes genuine full-length episodes from
// verified channels, and leaves anything uncertain unpublished.
const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const Anime = require('../models/animeModel');
const Video = require('../models/videoModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');
const {
  reprocessExistingVideo,
  normalizeAnimeTitle,
} = require('../services/discovery');

const POLLUTED_NAME = /^[\s《「『\[(（]*(?:hindi|tamil|telugu|english|japanese|malayalam|bengali|kannada|marathi|punjabi|gujarati|urdu|spanish|portuguese|indonesian|thai|vietnamese|korean|chinese|mandarin|cantonese)\s*(?:dub(?:bed)?|sub(?:bed)?)\b/i;
const BRACKETED_NAME = /[《》「」『』]/;

function isEmptyAnime(anime) {
  const nestedEpisodes = (anime.seasons || [])
    .reduce((total, season) => total + (season.episodes?.length || 0), 0);
  return nestedEpisodes === 0 && (anime.episodes?.length || 0) === 0;
}

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('Set MONGODB_URI before running the auto-import backfill.');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log('Connected to MongoDB.');

  const channels = await AuthorizedChannel.find({});
  const channelById = new Map(channels.map((channel) => [channel.channelId, channel]));
  console.log(`Authorized channels configured: ${channels.length}`);

  const videos = await Video.find({}).sort({ createdAt: 1 });
  const summary = {
    scanned: videos.length,
    published: 0,
    unpublished: 0,
    skipped: 0,
    linked: 0,
    animeCreated: 0,
    channelsMissing: 0,
    errors: [],
  };

  for (const [index, video] of videos.entries()) {
    const channel = channelById.get(video.channelId);
    if (!channel) {
      summary.channelsMissing += 1;
      summary.unpublished += 1;
      continue;
    }
    try {
      const result = await reprocessExistingVideo(video, channel);
      if (result.published) summary.published += 1;
      else if (result.skipped) summary.skipped += 1;
      else summary.unpublished += 1;
      if (result.animeLinked) summary.linked += 1;
      if (result.animeCreated) summary.animeCreated += 1;
    } catch (error) {
      summary.errors.push({
        videoId: video.videoId,
        message: error.message,
      });
    }
    if ((index + 1) % 25 === 0) {
      console.log(`Processed ${index + 1}/${videos.length} videos...`);
    }
  }

  // Remove empty drafts that were created from polluted titles such as
  // "TELUGU DUB BLUE LOCK" or "《UQ Holder!》". They never render publicly, but
  // keeping them clutters the admin catalogue and invites future duplicates.
  const animeList = await Anime.find({});
  let removedDrafts = 0;
  for (const anime of animeList) {
    if (!isEmptyAnime(anime)) continue;
    const referenced = await Video.exists({ animeId: anime._id });
    if (referenced) continue;
    const polluted = POLLUTED_NAME.test(anime.name) || BRACKETED_NAME.test(anime.name);
    if (!polluted) continue;
    await anime.deleteOne();
    removedDrafts += 1;
  }

  // Publish anime that still hold at least one published episode but were left
  // in a pending publication state by the old approval workflow.
  const publishedAnime = await Anime.find({
    seasons: {
      $elemMatch: {
        episodes: {
          $elemMatch: {
            approved: true,
            approvalStatus: 'approved',
            verificationStatus: 'verified',
            publicationStatus: 'published',
            youtubeVideoId: { $exists: true, $nin: ['', null] },
          },
        },
      },
    },
  });
  let animePublished = 0;
  for (const anime of publishedAnime) {
    if (anime.publicationStatus === 'published' && anime.verificationStatus === 'verified') continue;
    anime.publicationStatus = 'published';
    anime.verificationStatus = 'verified';
    anime.discoveryStatus = 'organized';
    anime.updatedAt = new Date();
    await anime.save();
    animePublished += 1;
  }

  console.log('\nBackfill summary');
  console.log(JSON.stringify({
    ...summary,
    removedEmptyDrafts: removedDrafts,
    animePublished,
  }, null, 2));

  if (summary.errors.length) {
    console.log('\nErrors:');
    for (const error of summary.errors) {
      console.log(`- ${error.videoId}: ${error.message}`);
    }
  }

  const uniqueAnime = await Anime.countDocuments();
  console.log(`\nAnime records now: ${uniqueAnime}`);
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(`Backfill failed: ${error.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
