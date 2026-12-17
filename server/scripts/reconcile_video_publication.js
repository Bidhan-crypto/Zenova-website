const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const Anime = require('../models/animeModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');
const Video = require('../models/videoModel');
const {
  reprocessExistingVideo,
} = require('../services/discovery');
const {
  getChannelPermissionBlockers,
  synchronizeReviewState,
} = require('../services/videoReview');

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function findLinkedEpisode(anime, videoId) {
  return (anime?.seasons || [])
    .flatMap((season) => season.episodes || [])
    .find((episode) => episode.youtubeVideoId === videoId);
}

function isPreviouslyPublishable(video, anime, episode, channel) {
  return video.approved === true
    && video.approvalStatus === 'approved'
    && video.verificationStatus === 'verified'
    && video.publicationStatus === 'published'
    && video.status === 'available'
    && Boolean(String(video.animeTitle || '').trim())
    && Boolean(anime)
    && isPositiveInteger(video.seasonNumber)
    && isPositiveInteger(video.episodeNumber)
    && episode?.youtubeVideoId === video.videoId
    && episode.approved === true
    && episode.approvalStatus === 'approved'
    && episode.verificationStatus === 'verified'
    && episode.publicationStatus === 'published'
    && getChannelPermissionBlockers(video, channel).length === 0;
}

function hasPublicEpisode(anime, channelsById) {
  return (anime.seasons || []).some((season) =>
    (season.episodes || []).some((episode) =>
      episode.approved === true
      && episode.approvalStatus === 'approved'
      && episode.verificationStatus === 'verified'
      && episode.publicationStatus === 'published'
      && Boolean(episode.youtubeVideoId)
      && getChannelPermissionBlockers(episode, channelsById.get(episode.channelId)).length === 0
    )
  );
}

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('Set MONGODB_URI in server/.env before reconciling video publication states.');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  const videos = await Video.find({}).sort({ createdAt: 1 });
  const configuredChannels = await AuthorizedChannel.find({});
  const channelsById = new Map(configuredChannels.map((channel) => [channel.channelId, channel]));
  const summary = {
    scanned: videos.length,
    metadataUpdated: 0,
    animeLinksAdded: 0,
    animeCreated: 0,
    episodesCreated: 0,
    titlesRecovered: 0,
    titlesUnresolved: 0,
    statusesCorrected: 0,
    animeStatusesCorrected: 0,
    previouslyPublishedPreserved: 0,
    previouslyPublishedDemoted: 0,
    episodesSynchronized: 0,
    errors: 0,
  };

  for (const originalVideo of videos) {
    try {
      const hadTitle = Boolean(String(originalVideo.animeTitle || '').trim());
      const metadataResult = await reprocessExistingVideo(originalVideo);
      if (metadataResult.metadataUpdated) summary.metadataUpdated += 1;
      if (!originalVideo.animeId && metadataResult.animeLinked) summary.animeLinksAdded += 1;
      if (metadataResult.animeCreated) summary.animeCreated += 1;
      if (metadataResult.episodeCreated) summary.episodesCreated += 1;

      const video = await Video.findById(originalVideo._id);
      if (!video) continue;

      let anime = video.animeId ? await Anime.findById(video.animeId) : null;
      if (!String(video.animeTitle || '').trim() && anime?.name) {
        video.animeTitle = anime.name.trim();
      }
      if (!String(video.animeTitle || '').trim()) summary.titlesUnresolved += 1;
      else if (!hadTitle) summary.titlesRecovered += 1;

      const episode = findLinkedEpisode(anime, video.videoId);
      const channel = channelsById.get(video.channelId);
      const wasRejected = video.approvalStatus === 'rejected'
        || video.discoveryStatus === 'rejected';
      const wasPublished = video.approvalStatus === 'approved'
        || video.approved === true
        || video.publicationStatus === 'published';
      const state = wasRejected
        ? 'rejected'
        : isPreviouslyPublishable(video, anime, episode, channel)
          ? 'approved'
          : 'pending';

      const previousState = [
        video.approved,
        video.approvalStatus,
        video.verificationStatus,
        video.publicationStatus,
        video.discoveryStatus,
        video.status,
        video.authorizationConfirmed,
        video.identityConfirmed,
        video.contentReviewed,
      ].join('|');
      const previousEpisodeState = episode
        ? [episode.approved, episode.approvalStatus, episode.verificationStatus, episode.publicationStatus].join('|')
        : '';

      synchronizeReviewState(video, episode, state);
      if (!String(video.animeTitle || '').trim() && state === 'approved') {
        throw new Error('A published video cannot have an empty anime title.');
      }
      const nextState = [
        video.approved,
        video.approvalStatus,
        video.verificationStatus,
        video.publicationStatus,
        video.discoveryStatus,
        video.status,
        video.authorizationConfirmed,
        video.identityConfirmed,
        video.contentReviewed,
      ].join('|');
      const nextEpisodeState = episode
        ? [episode.approved, episode.approvalStatus, episode.verificationStatus, episode.publicationStatus].join('|')
        : '';
      const videoChanged = previousState !== nextState
        || video.animeTitle !== originalVideo.animeTitle;
      const episodeChanged = previousEpisodeState !== nextEpisodeState;
      if (videoChanged) {
        video.updatedAt = new Date();
        await video.save();
        summary.statusesCorrected += 1;
      }
      if (episodeChanged && anime) {
        await anime.save();
        summary.episodesSynchronized += 1;
      }

      if (wasPublished && state === 'approved') summary.previouslyPublishedPreserved += 1;
      if (wasPublished && state !== 'approved') summary.previouslyPublishedDemoted += 1;
      if (anime && anime.publicationStatus !== 'rejected') {
        const nextAnimeStatus = hasPublicEpisode(anime, channelsById) ? 'published' : 'pending';
        if (anime.publicationStatus !== nextAnimeStatus) {
          anime.publicationStatus = nextAnimeStatus;
          await anime.save();
          summary.animeStatusesCorrected += 1;
        }
      }
    } catch (error) {
      summary.errors += 1;
      console.error(`Publication reconciliation failed for video ${originalVideo.videoId}: ${error.name}`);
    }
  }

  const [
    pendingVideos,
    publishedVideos,
    rejectedVideos,
    inconsistentStatusVideos,
    publishedVideosWithoutAnimeTitle,
  ] = await Promise.all([
    Video.countDocuments({
      approved: false,
      approvalStatus: 'pending',
      publicationStatus: 'unpublished',
      status: 'pending_review',
    }),
    Video.countDocuments({
      approved: true,
      approvalStatus: 'approved',
      verificationStatus: 'verified',
      publicationStatus: 'published',
      status: 'available',
    }),
    Video.countDocuments({
      approved: false,
      approvalStatus: 'rejected',
      publicationStatus: 'unpublished',
      discoveryStatus: 'rejected',
    }),
    Video.countDocuments({
      $or: [
        { approved: true, approvalStatus: { $ne: 'approved' } },
        { approvalStatus: 'approved', approved: { $ne: true } },
        { approvalStatus: 'approved', publicationStatus: { $ne: 'published' } },
        { approvalStatus: 'approved', verificationStatus: { $ne: 'verified' } },
        { approvalStatus: 'approved', discoveryStatus: { $ne: 'organized' } },
        { approvalStatus: 'approved', status: { $ne: 'available' } },
        { approvalStatus: 'approved', authorizationConfirmed: { $ne: true } },
        { approvalStatus: 'approved', identityConfirmed: { $ne: true } },
        { approvalStatus: 'approved', contentReviewed: { $ne: true } },
        { approvalStatus: 'pending', publicationStatus: { $ne: 'unpublished' } },
        { approvalStatus: 'pending', approved: { $ne: false } },
        { approvalStatus: 'pending', verificationStatus: { $ne: 'pending' } },
        { approvalStatus: 'pending', authorizationConfirmed: { $ne: false } },
        { approvalStatus: 'pending', identityConfirmed: { $ne: false } },
        { approvalStatus: 'pending', contentReviewed: { $ne: false } },
        { approvalStatus: 'rejected', publicationStatus: { $ne: 'unpublished' } },
        { approvalStatus: 'rejected', approved: { $ne: false } },
        { approvalStatus: 'rejected', verificationStatus: { $ne: 'rejected' } },
        { approvalStatus: 'rejected', discoveryStatus: { $ne: 'rejected' } },
        { approvalStatus: 'rejected', status: { $ne: 'removed' } },
      ],
    }),
    Video.countDocuments({
      publicationStatus: 'published',
      $or: [
        { animeTitle: '' },
        { animeTitle: null },
        { animeTitle: { $exists: false } },
      ],
    }),
  ]);
  summary.finalCounts = {
    pendingVideos,
    publishedVideos,
    rejectedVideos,
    inconsistentStatusVideos,
    publishedVideosWithoutAnimeTitle,
  };

  console.log(JSON.stringify(summary, null, 2));
  if (summary.errors) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(`Video publication reconciliation failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
