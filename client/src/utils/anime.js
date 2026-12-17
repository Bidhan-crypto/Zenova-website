const LANGUAGE_LABELS = {
  hi: 'Hindi',
  ja: 'Japanese',
  en: 'English',
  te: 'Telugu',
  ta: 'Tamil',
  ml: 'Malayalam',
  kn: 'Kannada',
  bn: 'Bengali',
  mr: 'Marathi',
  unknown: '',
  '': '',
};

export function languageLabel(code) {
  if (!code) return '';
  const normalized = String(code).toLowerCase();
  if (Object.prototype.hasOwnProperty.call(LANGUAGE_LABELS, normalized)) {
    return LANGUAGE_LABELS[normalized];
  }
  return String(code);
}

export function languageLabels(codes = []) {
  if (!Array.isArray(codes)) return [];
  return [...new Set(codes.map(languageLabel).filter(Boolean))];
}

export function getEpisodeProvider(episode) {
  return episode?.provider || 'youtube';
}

export function hasPlayableEpisodeRef(episode) {
  if (!episode) return false;
  if (getEpisodeProvider(episode) === 'facebook') return Boolean(episode.externalVideoId);
  return Boolean(episode.youtubeVideoId || episode.externalVideoId);
}

// Return the direct/custom video source URL for an episode, if one is set.
export function getSourceUrl(episode) {
  if (!episode) return '';
  return episode.sourceUrl || episode.videoUrl || episode.directVideoUrl || '';
}

// Return the embed reference for an episode, if one is set.
export function getEmbedReference(episode) {
  if (!episode) return '';
  return episode.embedReference || '';
}

// Return true when an episode has a playable video reference of any kind.
export function canPlay(episode) {
  if (!episode) return false;
  return Boolean(
    episode.youtubeVideoId ||
    episode.youtubeId ||
    episode.externalVideoId ||
    episode.sourceUrl ||
    episode.videoUrl ||
    episode.directVideoUrl
  );
}

// Updated: getPublicSeasons now works with the new seasons array structure
export function getPublicSeasons(anime) {
  if (!anime || !anime.seasons) return [];
  return anime.seasons
    .map((season) => ({
      seasonNumber: season.seasonNumber,
      episodes: [...(season.episodes || [])]
        .filter((episode) => episode && hasPlayableEpisodeRef(episode))
        .sort((a, b) => a.episodeNumber - b.episodeNumber),
      language: season.language || 'Japanese',
    }))
    .filter((season) => season.episodes.length > 0)
    .sort((a, b) => a.seasonNumber - b.seasonNumber);
}

export function getFlatEpisodes(seasons = []) {
  return seasons.flatMap((season) =>
    season.episodes.map((episode) => ({
      ...episode,
      seasonNumber: season.seasonNumber,
    }))
  );
}

export function getEpisodeCount(anime) {
  if (Number.isFinite(anime?.episodeCount)) return anime.episodeCount;
  if (Number.isFinite(anime?.totalEpisodes) && anime.totalEpisodes > 0) return anime.totalEpisodes;
  const seasons = getPublicSeasons(anime);
  return seasons.reduce((total, season) => total + season.episodes.length, 0);
}

export function getSeasonCount(anime) {
  if (Number.isFinite(anime?.seasonCount)) return anime.seasonCount;
  if (Number.isFinite(anime?.totalSeasons) && anime.totalSeasons > 0) return anime.totalSeasons;
  const seasons = getPublicSeasons(anime);
  return seasons.length;
}

export function getAnimeDescription(anime) {
  const description = typeof anime?.description === 'string' ? anime.description.trim() : '';
  if (description) return description;

  const languages = languageLabels(anime?.availableLanguages || []);
  const languageText = languages.length ? ` in ${languages.join(' and ')}` : '';
  const episodeCount = getEpisodeCount(anime);
  const episodeText = episodeCount > 0
    ? `${episodeCount} episode${episodeCount === 1 ? '' : 's'} available now.`
    : 'Episodes are added as they are approved.';

  return `Stream ${anime?.name || 'this anime'} on Zenova${languageText}. ${episodeText}`;
}

export function getEpisodeLabel(episode) {
  const title = typeof episode?.title === 'string' ? episode.title.trim() : '';
  if (!title) return `Episode ${episode?.episodeNumber ?? ''}`.trim();
  return title.length > 82 ? `${title.slice(0, 79)}...` : title;
}

export function getPosterUrl(anime) {
  return anime?.posterUrl || anime?.thumbnailUrl || anime?.bannerUrl || '';
}

export function getBackdropUrl(anime) {
  return anime?.bannerUrl || anime?.thumbnailUrl || anime?.posterUrl || '';
}

export function getWatchPath(animeId, episode) {
  if (!animeId || !episode) return null;
  const seasonNumber = episode.seasonNumber ?? episode.season;
  if (seasonNumber === undefined || seasonNumber === null) return null;
  return `/watch/${animeId}/${seasonNumber}/${episode.episodeNumber}`;
}

export function getFirstEpisode(anime) {
  const flat = getFlatEpisodes(getPublicSeasons(anime));
  return flat.length > 0 ? flat[0] : null;
}

export function formatWatchDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Collapse watch-history records into one entry per anime, keeping the most
 * recent episode. Rendering one card per anime avoids duplicate collections.
 */
export function getContinueWatching(watchHistory = []) {
  const latestByAnime = new Map();

  for (const entry of watchHistory) {
    const anime = entry?.animeId;
    if (!anime || typeof anime !== 'object' || !anime.animeId) continue;

    const key = anime.animeId;
    const watchedAt = new Date(entry.watchedAt || 0).getTime();
    const previous = latestByAnime.get(key);
    if (!previous || watchedAt > previous.watchedAt) {
      latestByAnime.set(key, {
        anime,
        seasonNumber: entry.seasonNumber,
        episodeNumber: entry.episodeNumber,
        watchedAt,
      });
    }
  }

  return [...latestByAnime.values()].sort((a, b) => b.watchedAt - a.watchedAt);
}
