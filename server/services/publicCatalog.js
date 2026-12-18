const AuthorizedChannel = require('../models/authorizedChannelModel');

const EMBED_ONLY_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'fb.watch',
  'vimeo.com',
  'player.vimeo.com',
  'dailymotion.com',
  'www.dailymotion.com',
  'tiktok.com',
  'www.tiktok.com',
  'instagram.com',
  'www.instagram.com',
  'twitter.com',
  'x.com',
  'twitch.tv',
  'www.twitch.tv',
]);

const DIRECT_MEDIA_EXTENSIONS = new Set(['mp4', 'm4v', 'webm', 'ogv', 'ogg', 'm3u8']);

function normalizeDirectVideoUrl(value, { allowExtensionless = true } = {}) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
  if (EMBED_ONLY_HOSTS.has(parsed.hostname.toLowerCase())) return '';
  const pathname = parsed.pathname.toLowerCase();
  const extension = /\.([a-z0-9]+)$/.exec(pathname)?.[1] || '';
  if (extension) {
    return DIRECT_MEDIA_EXTENSIONS.has(extension) ? parsed.href : '';
  }
  if (!allowExtensionless) return '';
  if (!pathname || pathname === '/') return '';
  // Reject page-like endpoints; only direct stream URLs may omit an extension.
  if (/^\/(embed|watch|player|video|videos|shorts|reel|reels)(\/|$)/.test(pathname)) return '';
  return parsed.href;
}

function getDirectEpisodeUrl(episode) {
  if (!episode) return '';
  const candidates = [
    episode.directVideoUrl,
    episode.videoUrl,
    episode.sourceUrl,
    episode.episodeUrl,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeDirectVideoUrl(candidate, { allowExtensionless: true });
    if (normalized) return normalized;
  }
  return '';
}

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
          {
            provider: 'direct',
            $or: [
              { directVideoUrl: { $exists: true, $nin: ['', null] } },
              { videoUrl: { $exists: true, $nin: ['', null] } },
              { sourceUrl: { $exists: true, $nin: ['', null] } },
              { episodeUrl: { $exists: true, $nin: ['', null] } },
            ],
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
  if (provider === 'external') {
    return Boolean(episode.embedReference)
      && /^https:\/\//i.test(episode.embedReference)
      && episode.authorizationConfirmed === true
      && Boolean(episode.importedBy);
  }
  if (provider === 'direct') {
    return Boolean(getDirectEpisodeUrl(episode))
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
          sourceUrl: (episode.provider === 'direct'
            ? (getDirectEpisodeUrl(episode) || episode.sourceUrl)
            : episode.sourceUrl) || '',
          embedReference: episode.embedReference || '',
          ...(episode.provider === 'facebook' ? {
            playbackStatus: episode.playbackConfirmed === true && episode.playbackStatus === 'available'
              ? 'available'
              : episode.playbackStatus === 'unavailable' ? 'unavailable' : 'unknown',
            playbackConfirmed: episode.playbackConfirmed === true && episode.playbackStatus === 'available',
          } : {}),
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
    posterUrl: anime.posterUrl || '',
    bannerUrl: anime.bannerUrl || '',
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
  getDirectEpisodeUrl,
  normalizeDirectVideoUrl,
  isPublicEpisode,
  summarizeAnime,
};

