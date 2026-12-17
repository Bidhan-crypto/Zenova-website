const { isPublicEpisode } = require('./publicCatalog');

function toChannelSet(channelIds) {
  return channelIds ? new Set(channelIds) : new Set();
}

function countPublicEpisodes(anime, channelIds) {
  const channelSet = toChannelSet(channelIds);
  let count = 0;
  for (const season of anime?.seasons || []) {
    for (const episode of season.episodes || []) {
      if (isPublicEpisode(episode, channelSet)) count += 1;
    }
  }
  return count;
}

function countKnownEpisodeSlots(anime) {
  // Known episode slots come from the anime record itself: totalEpisodes when
  // set, otherwise the number of episode records that reference a video id.
  if (Number.isFinite(anime?.totalEpisodes) && anime.totalEpisodes > 0) {
    return anime.totalEpisodes;
  }
  let count = 0;
  for (const season of anime?.seasons || []) {
    for (const episode of season.episodes || []) {
      if (episode?.youtubeVideoId) count += 1;
    }
  }
  return count;
}

function hasExternalMetadataLink(anime) {
  return Boolean(
    anime?.anilistId
    || anime?.malId
    || anime?.jikanId
    || anime?.metadataProvider
    || (anime?.alternativeTitles || []).length
  );
}

/**
 * Resolve the availability state for an anime document.
 * Availability is never derived from external metadata alone: external
 * provider data only decides COMING_SOON when the anime has no playable
 * Zenova episodes, and admin overrides always win.
 */
function resolveAvailability(anime, { publicEpisodeCount = null, channelIds = [] } = {}) {
  if (!anime) {
    return { status: 'UNAVAILABLE', canPlay: false, publicEpisodeCount: 0, knownEpisodeCount: 0 };
  }

  const override = anime.availabilityStatus;
  if (override === 'COMING_SOON') {
    return { status: 'COMING_SOON', canPlay: false, publicEpisodeCount: 0, knownEpisodeCount: 0 };
  }
  if (override === 'UNAVAILABLE') {
    return { status: 'UNAVAILABLE', canPlay: false, publicEpisodeCount: 0, knownEpisodeCount: 0 };
  }

  let playableCount = publicEpisodeCount;
  if (playableCount === null) {
    playableCount = countPublicEpisodes(anime, channelIds);
  }

  if (playableCount > 0) {
    const knownCount = countKnownEpisodeSlots(anime);
    // PARTIALLY_AVAILABLE means some (but not all) known episodes are playable.
    // The playable ones can still be watched, so canPlay must be true.
    if (knownCount > 0 && playableCount < knownCount) {
      return { status: 'PARTIALLY_AVAILABLE', canPlay: true, publicEpisodeCount: playableCount, knownEpisodeCount: knownCount };
    }
    return { status: 'AVAILABLE', canPlay: true, publicEpisodeCount: playableCount, knownEpisodeCount: knownCount };
  }

  // No playable episodes: external metadata presence means the anime is
  // known to the world catalogue (COMING SOON by default); otherwise it is
  // unavailable until an administrator confirms an upcoming release.
  if (hasExternalMetadataLink(anime)) {
    return { status: 'COMING_SOON', canPlay: false, publicEpisodeCount: 0, knownEpisodeCount: 0 };
  }
  return { status: 'UNAVAILABLE', canPlay: false, publicEpisodeCount: 0, knownEpisodeCount: 0 };
}

function getAvailability(anime, channelIds = []) {
  if (!anime) return resolveAvailability(null, {});
  return resolveAvailability(anime, { channelIds });
}

// An anime can be set to AVAILABLE only when at least one playable episode exists.
function canSetAvailability(anime, status, channelIds = []) {
  if (status !== 'AVAILABLE') return true;
  if (!anime) return false;
  if (!countPublicEpisodes(anime, channelIds)) return false;
  return true;
}

function availabilityLabel(status) {
  switch (status) {
    case 'AVAILABLE': return 'Available';
    case 'PARTIALLY_AVAILABLE': return 'Partially available';
    case 'COMING_SOON': return 'Coming soon';
    case 'UNAVAILABLE': return 'Currently unavailable';
    default: return 'Unavailable';
  }
}

module.exports = {
  countPublicEpisodes,
  countKnownEpisodeSlots,
  hasExternalMetadataLink,
  resolveAvailability,
  getAvailability,
  canSetAvailability,
  availabilityLabel,
};
