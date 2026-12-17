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
  const provider = String(episode.provider || '').toLowerCase();
  if (provider === 'facebook') {
    return Boolean(episode.externalVideoId) || isFacebookUrl(episode.sourceUrl);
  }
  if (provider === 'direct') {
    return Boolean(getDirectPlaybackSource(episode));
  }
  if (provider === 'youtube') {
    return Boolean(episode.youtubeVideoId || episode.externalVideoId);
  }
  if (provider) {
    // Unknown provider: keep legacy id references playable, or a validated
    // direct stream URL.
    return Boolean(episode.youtubeVideoId || episode.youtubeId || episode.externalVideoId)
      || Boolean(getDirectPlaybackSource(episode));
  }
  return Boolean(episode.youtubeVideoId || episode.youtubeId || episode.externalVideoId)
    || isFacebookUrl(episode.sourceUrl)
    || Boolean(getDirectPlaybackSource(episode));
}

// Return the direct/custom video source URL for an episode, if one is set.
export function getSourceUrl(episode) {
  if (!episode) return '';
  return episode.directVideoUrl || episode.videoUrl || episode.sourceUrl || episode.episodeUrl || '';
}

// Return the embed reference for an episode, if one is set.
export function getEmbedReference(episode) {
  if (!episode) return '';
  return episode.embedReference || '';
}

// Return true when an episode has a playable video reference of any kind.
export function canPlay(episode) {
  if (!episode) return false;
  const kind = resolvePlaybackSource(episode).kind;
  return kind === 'youtube' || kind === 'facebook' || kind === 'external' || kind === 'html5';
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const FACEBOOK_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'fb.watch',
]);

// Hosts that serve embeddable pages, never raw media streams.
const UNSUPPORTED_EMBED_HOSTS = new Set([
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

const DIRECT_EXTENSIONS = {
  mp4: 'progressive',
  m4v: 'progressive',
  webm: 'progressive',
  ogv: 'progressive',
  ogg: 'progressive',
  m3u8: 'hls',
};

const DIRECT_PROVIDERS = new Set(['direct', 'custom', 'html5', 'stream', 'self', 'selfhosted', 'self-hosted']);

function parseSafeUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isYouTubeUrl(value) {
  const parsed = parseSafeUrl(value);
  return Boolean(parsed && YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase()));
}

export function isFacebookUrl(value) {
  const parsed = parseSafeUrl(value);
  return Boolean(parsed && FACEBOOK_HOSTS.has(parsed.hostname.toLowerCase()));
}

function isValidYouTubeId(value) {
  const id = String(value || '').trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : '';
}

export function extractYouTubeVideoId(value) {
  const parsed = parseSafeUrl(value);
  if (!parsed) return '';
  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return '';
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const segment = parsed.pathname.split('/').filter(Boolean)[0];
    return isValidYouTubeId(segment);
  }
  if (parsed.pathname === '/watch') {
    return isValidYouTubeId(parsed.searchParams.get('v'));
  }
  const match = /^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]+)/.exec(parsed.pathname);
  return match ? isValidYouTubeId(match[1]) : '';
}

function classifyDirectUrl(value, { allowExtensionless = false } = {}) {
  const parsed = parseSafeUrl(value);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (YOUTUBE_HOSTS.has(host) || FACEBOOK_HOSTS.has(host) || UNSUPPORTED_EMBED_HOSTS.has(host)) {
    return null;
  }
  const pathname = parsed.pathname.toLowerCase();
  const extensionMatch = /\.([a-z0-9]+)$/.exec(pathname);
  const extension = extensionMatch?.[1] || '';
  if (extension && Object.prototype.hasOwnProperty.call(DIRECT_EXTENSIONS, extension)) {
    return { url: parsed.href, mediaType: DIRECT_EXTENSIONS[extension] };
  }
  if (extension) return null;
  if (!allowExtensionless) return null;
  if (!pathname || pathname === '/') return null;
  // Reject page-like endpoints; direct streams may omit an extension only on
  // stream-style paths (for example /stream/abc123).
  if (/^\/(embed|watch|player|video|videos|shorts|reel|reels)(\/|$)/.test(pathname)) return null;
  return { url: parsed.href, mediaType: 'progressive' };
}

function getDirectPlaybackSource(episode) {
  if (!episode) return null;
  const provider = String(episode.provider || '').toLowerCase();
  const allowExtensionless = DIRECT_PROVIDERS.has(provider) || Boolean(episode.directVideoUrl);
  const explicitCandidates = [
    episode.directVideoUrl,
    episode.videoUrl,
    episode.episodeUrl,
  ].filter(Boolean);
  for (const candidate of explicitCandidates) {
    const resolved = classifyDirectUrl(candidate, { allowExtensionless: true });
    if (resolved) return resolved;
  }
  if (episode.sourceUrl) {
    const resolved = classifyDirectUrl(episode.sourceUrl, { allowExtensionless });
    if (resolved) return resolved;
  }
  return null;
}

function buildYouTubeResolution(videoId) {
  const id = isValidYouTubeId(videoId);
  if (!id) return null;
  return {
    kind: 'youtube',
    videoId: id,
    embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1&playsinline=1&color=white`,
    watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
  };
}

function buildFacebookResolution(episode) {
  if (!episode) return null;
  const externalId = String(episode.externalVideoId || '').trim();
  let watchUrl = '';
  if (isFacebookUrl(episode.sourceUrl)) {
    watchUrl = episode.sourceUrl;
  } else if (/^[A-Za-z0-9_-]+$/.test(externalId)) {
    watchUrl = `https://www.facebook.com/watch/?v=${encodeURIComponent(externalId)}`;
  }
  const embedReference = String(episode.embedReference || '').trim();
  const parsedReference = parseSafeUrl(embedReference);
  const isPluginReference = Boolean(
    parsedReference
    && ['facebook.com', 'www.facebook.com'].includes(parsedReference.hostname.toLowerCase())
    && parsedReference.pathname === '/plugins/video.php'
  );
  const embedUrl = isPluginReference
    ? parsedReference.href
    : (watchUrl
      ? `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(watchUrl)}&show_text=false&width=560&height=315`
      : '');
  if (!embedUrl) return null;
  if (!watchUrl && parsedReference) {
    const href = parsedReference.searchParams.get('href');
    if (isFacebookUrl(href)) watchUrl = href;
  }
  return {
    kind: 'facebook',
    embedUrl,
    watchUrl,
  };
}

function buildExternalResolution(episode) {
  if (!episode) return null;
  const embedReference = String(episode.embedReference || '').trim();
  const sourceUrl = String(episode.sourceUrl || '').trim();
  const candidate = embedReference || sourceUrl;
  const parsed = parseSafeUrl(candidate);
  if (!parsed || !['https:'].includes(parsed.protocol)) return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  return {
    kind: 'external',
    embedUrl: parsed.href,
    watchUrl: isFacebookUrl(sourceUrl) ? sourceUrl : parsed.href,
  };
}

/**
 * Decide how an episode should be played. Only official YouTube/Facebook
 * embeds or validated direct media URLs reach a player; unknown or malformed
 * sources return an explanatory result instead of being handed to <video>.
 */
export function resolvePlaybackSource(episode) {
  if (!episode) {
    return { kind: 'none', reason: 'No episode is selected.' };
  }
  const provider = String(episode.provider || '').toLowerCase();

  if (provider === 'youtube') {
    const candidates = [episode.youtubeVideoId, episode.youtubeId, episode.externalVideoId];
    for (const candidate of candidates) {
      const resolved = buildYouTubeResolution(candidate);
      if (resolved) return resolved;
    }
    const fromUrl = extractYouTubeVideoId(episode.sourceUrl)
      || extractYouTubeVideoId(episode.embedReference)
      || extractYouTubeVideoId(episode.videoUrl);
    if (fromUrl) return buildYouTubeResolution(fromUrl);
    return {
      kind: 'unsupported',
      reason: 'This episode is missing its YouTube video ID, so the official YouTube player cannot be loaded.',
    };
  }

  if (provider === 'facebook') {
    const resolved = buildFacebookResolution(episode);
    if (resolved) return resolved;
    return {
      kind: 'unsupported',
      reason: 'This episode is missing its Facebook video reference, so the official Facebook player cannot be loaded.',
    };
  }

  if (provider === 'external') {
    const resolved = buildExternalResolution(episode);
    if (resolved) return resolved;
    return {
      kind: 'unsupported',
      reason: 'This external source is missing an authorized HTTPS embed reference.',
    };
  }

  if (DIRECT_PROVIDERS.has(provider)) {
    const direct = getDirectPlaybackSource(episode);
    if (direct) return { kind: 'html5', ...direct };
    return {
      kind: 'unsupported',
      reason: 'This direct stream URL is missing or is not a supported HTTPS video source.',
    };
  }

  if (provider) {
    // Legacy or unrecognised provider names: allow real provider references
    // only when the fields themselves are unambiguous.
    const ytId = isValidYouTubeId(episode.youtubeVideoId);
    if (ytId && !episode.externalVideoId) return buildYouTubeResolution(ytId);
    if (isFacebookUrl(episode.sourceUrl) || isFacebookUrl(episode.embedReference)) {
      const facebook = buildFacebookResolution(episode);
      if (facebook) return facebook;
    }
    const direct = getDirectPlaybackSource(episode);
    if (direct) return { kind: 'html5', ...direct };
    return {
      kind: 'unsupported',
      reason: 'This episode uses a playback source that Zenova does not support in the browser.',
    };
  }

  // Records saved before the provider field existed (legacy YouTube episodes,
  // or administrator-entered direct URLs).
  const legacyYouTubeId = isValidYouTubeId(episode.youtubeVideoId)
    || isValidYouTubeId(episode.youtubeId)
    || extractYouTubeVideoId(episode.sourceUrl)
    || extractYouTubeVideoId(episode.embedReference)
    || extractYouTubeVideoId(episode.videoUrl);
  if (legacyYouTubeId) return buildYouTubeResolution(legacyYouTubeId);

  if (isFacebookUrl(episode.sourceUrl) || isFacebookUrl(episode.embedReference) || (episode.externalVideoId && !episode.youtubeVideoId)) {
    const facebook = buildFacebookResolution(episode);
    if (facebook) return facebook;
  }

  const direct = getDirectPlaybackSource(episode);
  if (direct) return { kind: 'html5', ...direct };

  return { kind: 'none', reason: 'This episode does not have a playable video source yet.' };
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
  const seasonNumber = Number(episode.seasonNumber ?? episode.season);
  const episodeNumber = Number(episode.episodeNumber);
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1) return null;
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) return null;
  return `/watch/${encodeURIComponent(String(animeId))}/${seasonNumber}/${episodeNumber}`;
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
