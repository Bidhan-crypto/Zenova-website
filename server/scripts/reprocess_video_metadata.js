const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const Video = require('../models/videoModel');
const {
  reprocessExistingVideo,
  reconcileDuplicateAnimeDrafts,
} = require('../services/discovery');

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('Set MONGODB_URI in server/.env before reprocessing video metadata.');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  const videos = await Video.find({}).sort({ createdAt: 1 });
  const summary = {
    scanned: videos.length,
    metadataUpdated: 0,
    animeLinked: 0,
    animeCreated: 0,
    episodesCreated: 0,
    errors: 0,
  };
  const classroomRecords = videos.filter((video) =>
    /classroom\s+of\s+(?:the\s+)?elite/i.test([
      video.title,
      video.animeTitle,
      video.description,
      video.playlistTitle,
    ].filter(Boolean).join(' '))
  );

  for (const video of videos) {
    try {
      const result = await reprocessExistingVideo(video);
      if (result.metadataUpdated) summary.metadataUpdated += 1;
      if (result.animeLinked) summary.animeLinked += 1;
      if (result.animeCreated) summary.animeCreated += 1;
      if (result.episodeCreated) summary.episodesCreated += 1;
    } catch (error) {
      summary.errors += 1;
      console.error(`Reprocessing failed for video ${video.videoId}: ${error.name}`);
    }
  }

  summary.duplicateDraftsRejected = await reconcileDuplicateAnimeDrafts();

  const classroom = [];
  for (const video of classroomRecords) {
    const refreshed = await Video.findOne({ videoId: video.videoId })
      .populate('animeId', 'animeId name publicationStatus')
      .lean();
    if (refreshed) {
      classroom.push({
        videoId: refreshed.videoId,
        animeTitle: refreshed.animeTitle,
        episodeTitle: refreshed.episodeTitle,
        seasonNumber: refreshed.seasonNumber,
        episodeNumber: refreshed.episodeNumber,
        linkedAnime: refreshed.animeId ? {
          animeId: refreshed.animeId.animeId,
          name: refreshed.animeId.name,
          publicationStatus: refreshed.animeId.publicationStatus,
        } : null,
        approvalStatus: refreshed.approvalStatus,
        publicationStatus: refreshed.publicationStatus,
      });
    }
  }

  console.log(JSON.stringify({ ...summary, classroomRecords: classroom }, null, 2));
  if (summary.errors) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(`Video metadata reprocessing failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
