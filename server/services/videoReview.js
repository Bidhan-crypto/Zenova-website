const { MIN_DURATION_SECONDS, MAX_DURATION_SECONDS } = require('./youtube');

function getChannelPermissionBlockers(video, channel, now = new Date()) {
  const missingRequirements = [];

  if (!video.channelId) {
    missingRequirements.push('The candidate has no YouTube channel ID.');
  } else if (!channel) {
    missingRequirements.push(`Channel ${video.channelId} is not configured in Auto Discovery.`);
  } else {
    if (channel.channelId !== video.channelId) {
      missingRequirements.push('Configured channel ID does not match the candidate channel ID.');
    }
    if (channel.active !== true) {
      missingRequirements.push('The configured channel is inactive.');
    }
    if (channel.rightsVerificationStatus !== 'verified') {
      missingRequirements.push(`Channel rights are ${channel.rightsVerificationStatus || 'not verified'}; verified rights are required.`);
    }
    if (channel.permissionExpiresAt && channel.permissionExpiresAt <= now) {
      missingRequirements.push('Channel permission has expired.');
    }
    if (typeof channel.territory !== 'string' || !channel.territory.trim()) {
      missingRequirements.push('The channel rights territory is missing.');
    }
    if (typeof channel.permittedContent !== 'string' || !channel.permittedContent.trim()) {
      missingRequirements.push('The permitted content scope is missing.');
    } else if (!/\bepisodes?\b/i.test(channel.permittedContent)) {
      missingRequirements.push('The verified content scope does not explicitly permit episodes.');
    }
  }

  return missingRequirements;
}

function getCandidateReviewBlockers(video, channel, now = new Date()) {
  const missingRequirements = getChannelPermissionBlockers(video, channel, now);
  const linkedAnimeTitle = typeof video.animeId === 'object'
    ? video.animeId?.name
    : '';
  if (!String(video.animeTitle || linkedAnimeTitle || '').trim()) {
    missingRequirements.push('A verified anime title is required.');
  }
  if (!Number.isInteger(Number(video.seasonNumber)) || Number(video.seasonNumber) < 1) {
    missingRequirements.push('A verified season number is required.');
  }
  if (!Number.isInteger(Number(video.episodeNumber)) || Number(video.episodeNumber) < 1) {
    missingRequirements.push('A verified episode number is required.');
  }
  if (!['hi', 'ja', 'en'].includes(video.audioLanguage)
    && !['hi', 'ja', 'en'].includes(video.language)) {
    missingRequirements.push('A verified video language is required.');
  }
  if (!Number.isFinite(video.durationSeconds)
    || video.durationSeconds < MIN_DURATION_SECONDS
    || video.durationSeconds > MAX_DURATION_SECONDS) {
    missingRequirements.push('Video duration must be from 20:00 through 31:00 minutes.');
  }
  return missingRequirements;
}

function synchronizeReviewState(video, episode, state) {
  if (!['pending', 'approved', 'rejected'].includes(state)) {
    throw new Error(`Unsupported video review state: ${state}`);
  }

  const approved = state === 'approved';
  const rejected = state === 'rejected';
  const discoveryStatus = rejected
    ? 'rejected'
    : video.animeId && video.seasonNumber && video.episodeNumber
      ? 'organized'
      : 'pending_review';
  const verificationStatus = approved ? 'verified' : rejected ? 'rejected' : 'pending';
  const publicationStatus = approved ? 'published' : 'unpublished';

  Object.assign(video, {
    approved,
    approvalStatus: state,
    verificationStatus,
    publicationStatus,
    discoveryStatus,
    status: approved ? 'available' : rejected ? 'removed' : 'pending_review',
    authorizationConfirmed: approved,
    identityConfirmed: approved,
    contentReviewed: approved,
  });

  if (episode) {
    Object.assign(episode, {
      approved,
      approvalStatus: state,
      verificationStatus,
      publicationStatus,
    });
  }
}

module.exports = {
  getChannelPermissionBlockers,
  getCandidateReviewBlockers,
  synchronizeReviewState,
};
