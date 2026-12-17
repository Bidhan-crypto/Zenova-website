const AuthorizedChannel = require('../models/authorizedChannelModel');

async function getAuthorizedChannelIds() {
  return AuthorizedChannel.distinct('channelId', {
    active: true,
    rightsVerificationStatus: 'verified',
    $or: [
      { permissionExpiresAt: null },
      { permissionExpiresAt: { $gt: new Date() } },
    ],
  });
}

function getApprovedEpisodeFilter(channelIds) {
  return {
    approved: true,
    approvalStatus: 'approved',
    verificationStatus: 'verified',
    publicationStatus: 'published',
    $or: [
      // Discovery/library episodes: YouTube video from a verified channel.
      {
        youtubeVideoId: { $exists: true, $nin: ['', null] },
        channelId: { $in: channelIds },
      },
      // Video Importer episodes: an administrator explicitly confirmed
      // authorization, identity and content review for this exact video.
      {
        authorizationConfirmed: true,
        importedBy: { $exists: true, $nin: [null] },
        $or: [
          { youtubeVideoId: { $exists: true, $nin: ['', null] } },
          {
            provider: 'facebook',
            externalVideoId: { $exists: true, $nin: ['', null] },
          },
        ],
      },
    ],
  };
}

function getPublishedAnimeFilter(channelIds) {
  return {
    $and: [
      {
        $or: [
          { publicationStatus: 'published' },
          { publicationStatus: { $exists: false } },
        ],
      },
      {
        seasons: {
          $elemMatch: {
            episodes: {
              $elemMatch: getApprovedEpisodeFilter(channelIds),
            },
          },
        },
      },
    ],
  };
}

function isPublicEpisode(episode, authorizedChannelIds) {
  const baseApproved = episode.approved === true
    && episode.approvalStatus === 'approved'
    && episode.verificationStatus === 'verified'
    && episode.publicationStatus === 'published';
  if (!baseApproved) return false;

  const provider = episode.provider || 'youtube';
  if (provider === 'facebook') {
    return Boolean(episode.externalVideoId)
      && episode.authorizationConfirmed === true
      && Boolean(episode.importedBy);
  }

  if (!episode.youtubeVideoId) return false;
  return authorizedChannelIds.has(episode.channelId)
    || (episode.authorizationConfirmed === true && Boolean(episode.importedBy));
}

/**
 * Build a lightweight, collection-safe representation of one anime document.
 * Episodes are filtered to the public catalogue, grouped by season, and sorted
 * so the UI never has to flatten episode records into duplicate anime cards.
 */
function summarizeAnime(anime, authorizedChannelIds) {
  const seasons = (anime.seasons || [])
    .map((season) => {
      const episodes = (season.episodes || [])
        .filter((episode) => isPublicEpisode(episode, authorizedChannelIds))
        .map((episode) => ({
          episodeNumber: episode.episodeNumber,
          title: episode.title || '',
          youtubeVideoId: episode.youtubeVideoId || '',
          provider: episode.provider || 'youtube',
          externalVideoId: episode.externalVideoId || episode.youtubeVideoId || '',
          sourceUrl: episode.sourceUrl || '',
          embedReference: episode.embedReference || '',
          language: episode.language || '',
          thumbnailUrl: episode.thumbnailUrl || '',
          publishedAt: episode.publishedAt || null,
        }))
        .sort((a, b) => a.episodeNumber - b.episodeNumber);

      return {
        seasonNumber: season.seasonNumber,
        episodes,
      };
    })
    .filter((season) => season.episodes.length > 0)
    .sort((a, b) => a.seasonNumber - b.seasonNumber);

  const episodes = seasons.flatMap((season) =>
    season.episodes.map((episode) => ({
      ...episode,
      seasonNumber: season.seasonNumber,
    }))
  );
  const firstEpisode = episodes[0] || null;
  const latestEpisode = episodes[episodes.length - 1] || null;

  return {
    animeId: anime.animeId,
    name: anime.name,
    japaneseTitle: anime.japaneseTitle || '',
    description: anime.description || '',
    genres: Array.isArray(anime.genres) ? anime.genres : [],
    posterUrl: anime.posterUrl || anime.thumbnailUrl || anime.bannerUrl || '',
    bannerUrl: anime.bannerUrl || anime.thumbnailUrl || anime.posterUrl || '',
    availableLanguages: Array.isArray(anime.availableLanguages) ? anime.availableLanguages : [],
    episodeCount: episodes.length,
    seasonCount: seasons.length,
    firstEpisode,
    latestEpisodeAt: latestEpisode?.publishedAt || anime.updatedAt || anime.createdAt,
    popularity: anime.popularity || 0,
    views: anime.views || 0,
    releaseYear: anime.releaseYear || null,
    status: anime.status || '',
    createdAt: anime.createdAt,
    updatedAt: anime.updatedAt,
  };
}

module.exports = {
  getAuthorizedChannelIds,
  getApprovedEpisodeFilter,
  getPublishedAnimeFilter,
  isPublicEpisode,
  summarizeAnime,
};

