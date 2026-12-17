// Video Importer service: URL parsing, provider metadata fetching and
// anime identification for manually pasted YouTube / Facebook URLs.
//
// Security notes:
// - Only allowlisted platform hosts are accepted, so pasted URLs can never
//   turn the server into an SSRF proxy (no localhost/private hosts, no
//   credentials in URL, http(s) only).
// - Provider requests go to fixed official API hosts (googleapis.com /
//   graph.facebook.com) with timeouts; user input is only ever sent as a
//   query parameter value, never as a fetch target.
// - API secrets stay on the backend and are redacted from error messages.
const {
  extractYouTubeVideoId,
  fetchVideoMetadata,
  requestYouTube,
  buildVideoCandidate,
  extractAnimeMetadata,
  detectLanguageFromTitle,
  parseYouTubeDuration,
} = require('./youtube');
const crypto = require('node:crypto');
const {
  matchAnimeTitle,
  matchAnimeMentionedInMetadata,
} = require('./discovery');
const { searchExternal } = require('./externalAnimeService');

const LANGUAGE_CODES = ['hi', 'ja', 'en', 'te', 'ta', 'ml', 'bn', 'kn', 'mr'];
const LANGUAGE_LABELS = {
  hi: 'Hindi', ja: 'Japanese', en: 'English', te: 'Telugu', ta: 'Tamil',
  ml: 'Malayalam', bn: 'Bengali', kn: 'Kannada', mr: 'Marathi',
};

const YOUTUBE_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be',
  'www.youtube-nocookie.com', 'youtube-nocookie.com',
]);
const FACEBOOK_HOSTS = new Set([
  'facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch',
]);

function configuredExternalEmbedHosts() {
  return new Set(
    String(process.env.ZENOVA_EXTERNAL_EMBED_DOMINS || '')
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter((host) => /^[a-z0-9.-]+$/.test(host))
  );
}

function externalHostMatches(host, allowlist) {
  return allowlist.has(host) || Array.from(allowlist).some((allowed) =>
    allowed.startsWith('.') && (host === allowed.slice(1) || host.endsWith(allowed))
  );
}

function importError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function sanitizeText(value, maxLength) {
  return String(value || '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function parseVideoUrl(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw || raw.length > 2048) {
    throw importError(400, 'INVALID_URL', 'Paste a valid YouTube or Facebook video URL.');
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw importError(400, 'INVALID_URL', 'That does not look like a valid URL. Paste the full video link.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw importError(400, 'INVALID_URL', 'Only standard http(s) video URLs are supported.');
  }
  if (url.port && !['80', '443'].includes(url.port)) {
    throw importError(400, 'INVALID_URL', 'URLs with custom ports are not supported.');
  }

  const host = url.hostname.toLowerCase();

  if (YOUTUBE_HOSTS.has(host)) {
    const playlistId = url.searchParams.get('list') || '';
    if (url.pathname === '/playlist' && playlistId) {
      return { provider: 'youtube', kind: 'playlist', playlistId, externalVideoId: '', sourceUrl: url.href };
    }
    let videoId = extractYouTubeVideoId(url.href);
    if (!videoId) {
      const segment = /^\/(?:live|shorts|embed|v)\/([A-Za-z0-9_-]{11})/.exec(url.pathname);
      if (segment) videoId = segment[1];
    }
    if (!videoId) {
      throw importError(400, 'UNSUPPORTED_URL', 'Could not find a YouTube video ID in that URL. Use a watch, youtu.be, embed, shorts or playlist link.');
    }
    return {
      provider: 'youtube',
      kind: 'video',
      externalVideoId: videoId,
      playlistId,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    };
  }

  if (FACEBOOK_HOSTS.has(host)) {
    return parseFacebookUrl(url, host);
  }

  if (url.protocol === 'https:' && host) {
    const externalAllowlist = configuredExternalEmbedHosts();
    if (externalHostMatches(host, externalAllowlist)) {
      return {
        provider: 'external',
        kind: 'watch',
        externalVideoId: crypto.createHash('sha256').update(url.href).digest('hex').slice(0, 32),
        sourceUrl: url.href,
        sourceDomain: host,
      };
    }
    if (externalAllowlist.size === 0) {
      throw importError(
        409,
        'EXTERNAL_SOURCE_NOT_AUTHORIZED',
        'External watch pages require an administrator-approved embed/integration domain. Set ZENOVA_EXTERNAL_EMBED_DOMINS and confirm provider embedding terms before importing.'
      );
    }
  }

  throw importError(
    400,
    'UNSUPPORTED_PLATFORM',
    'Only YouTube and Facebook video URLs are supported by the Video Importer.'
  );
}

function parseFacebookUrl(url, host) {
  const unsupported = () => importError(
    400,
    'UNSUPPORTED_URL',
    'Could not find a Facebook video reference in that URL. Use a facebook.com/watch or /videos/ link to a public video.'
  );

  if (host === 'fb.watch') {
    const code = url.pathname.split('/').filter(Boolean)[0] || '';
    if (!/^[A-Za-z0-9_-]+$/.test(code)) throw unsupported();
    return {
      provider: 'facebook',
      kind: 'video',
      externalVideoId: code,
      sourceUrl: `https://fb.watch/${code}/`,
      shortCode: true,
    };
  }

  const watchId = url.searchParams.get('v') || '';
  if (watchId && /^[0-9]+$/.test(watchId)) {
    return {
      provider: 'facebook',
      kind: 'video',
      externalVideoId: watchId,
      sourceUrl: `https://www.facebook.com/watch/?v=${watchId}`,
    };
  }

  const section = /^\/(?:([^/]+)\/)?(?:videos|reel)\/([0-9]+)\/?$/.exec(url.pathname);
  if (section) {
    const [, username, id] = section;
    return {
      provider: 'facebook',
      kind: 'video',
      externalVideoId: id,
      pageUsername: username || '',
      sourceUrl: `https://www.facebook.com/watch/?v=${id}`,
    };
  }

  throw unsupported();
}

function youtubeEmbedReference(videoId) {
  return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}`;
}

function facebookEmbedReference(sourceUrl) {
  return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(sourceUrl)}&show_text=false&width=560&height=315`;
}

function videoKeyFor(provider, externalVideoId) {
  return provider === 'facebook'
    ? `facebook:${externalVideoId}`
    : provider === 'external'
      ? `external:${externalVideoId}`
      : externalVideoId;
}

function requireYouTubeKey() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    throw importError(503, 'YOUTUBE_NOT_CONFIGURED', 'YouTube import is not configured on the server. Set YOUTUBE_API_KEY in the backend environment.');
  }
  return apiKey;
}

function normalizeCandidate(candidate, playlistTitle = '') {
  const warnings = [];
  if (candidate.durationPasses === false && candidate.durationSeconds > 0) {
    warnings.push('Duration is outside the usual 20–31 minute episode range. Confirm this is a full episode.');
  }
  if (candidate.contentRejectionReason) warnings.push(candidate.contentRejectionReason);
  if (candidate.territoryBlocked) warnings.push('YouTube reports this video is blocked in India (region restriction).');
  return {
    provider: 'youtube',
    externalVideoId: candidate.videoId,
    videoKey: candidate.videoId,
    title: sanitizeText(candidate.title, 300),
    description: sanitizeText(candidate.description, 5000),
    thumbnailUrl: candidate.thumbnailUrl || '',
    channelId: candidate.channelId || '',
    channelTitle: sanitizeText(candidate.channelTitle, 200),
    durationSeconds: candidate.durationSeconds || 0,
    durationStr: candidate.durationStr || '',
    publishedAt: candidate.publishedAt || null,
    sourceUrl: candidate.videoUrl || `https://www.youtube.com/watch?v=${candidate.videoId}`,
    embedReference: youtubeEmbedReference(candidate.videoId),
    embeddable: candidate.embeddable !== false,
    playbackStatus: candidate.embeddable === false ? 'unavailable' : 'available',
    language: candidate.audioLanguage || 'unknown',
    animeTitle: candidate.animeTitle || '',
    episodeTitle: candidate.episodeTitle || '',
    seasonNumber: candidate.seasonNumber ?? null,
    episodeNumber: candidate.episodeNumber ?? null,
    metadataConfidence: candidate.metadataConfidence || 'low',
    durationPasses: Boolean(candidate.durationPasses),
    playlistTitle,
    warnings,
    reviewFlags: candidate.reviewFlags || [],
  };
}

async function fetchYouTubeVideo(videoId) {
  requireYouTubeKey();
  let candidate;
  try {
    candidate = await fetchVideoMetadata(videoId);
  } catch (error) {
    if (error.status === 404) {
      throw importError(404, 'VIDEO_UNAVAILABLE', 'That YouTube video was not found. It may have been deleted or the link is wrong.');
    }
    if (error.status === 429) {
      throw importError(429, 'QUOTA_EXCEEDED', 'The YouTube API daily quota is exhausted. Try again later or check the server API key quota.');
    }
    if (error.status === 503) {
      throw error;
    }
    throw importError(502, 'PROVIDER_ERROR', 'The YouTube Data API could not be reached. Try again in a moment.');
  }
  if (/private|unlisted|unavailable/i.test(candidate.rejectionReason || '') && candidate.embeddable === false) {
    throw importError(409, 'VIDEO_UNAVAILABLE', 'That YouTube video is private or unavailable, so it cannot be imported.');
  }
  return normalizeCandidate(candidate);
}

async function fetchYouTubePlaylist(playlistId, { maxItems = 500 } = {}) {
  const apiKey = requireYouTubeKey();
  const boundedMax = Math.min(Math.max(Number(maxItems) || 500, 1), 1000);

  let playlistMeta;
  try {
    playlistMeta = await requestYouTube('playlists', { part: 'snippet,status', id: playlistId }, apiKey);
  } catch (error) {
    if (error.status === 429) throw importError(429, 'QUOTA_EXCEEDED', 'The YouTube API daily quota is exhausted. Try again later.');
    throw importError(404, 'PLAYLIST_NOT_FOUND', 'That YouTube playlist was not found or is not public.');
  }
  const playlist = playlistMeta.items?.[0];
  if (!playlist) {
    throw importError(404, 'PLAYLIST_NOT_FOUND', 'That YouTube playlist was not found or is not public.');
  }

  // Page through playlistItems with nextPageToken until the cap is reached.
  const orderedIds = [];
  const seen = new Set();
  let pageToken = '';
  let pagesFetched = 0;
  while (orderedIds.length < boundedMax && pagesFetched < 20) {
    const params = {
      part: 'snippet,contentDetails',
      playlistId,
      maxResults: '50',
    };
    if (pageToken) params.pageToken = pageToken;
    let page;
    try {
      page = await requestYouTube('playlistItems', params, apiKey);
    } catch (error) {
      if (error.status === 429) throw importError(429, 'QUOTA_EXCEEDED', 'The YouTube API quota ran out while reading the playlist. Import in smaller batches later.');
      throw importError(502, 'PROVIDER_ERROR', 'Reading the playlist from YouTube failed. Try again in a moment.');
    }
    pagesFetched += 1;
    for (const item of page.items || []) {
      const id = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
      if (id && !seen.has(id)) {
        seen.add(id);
        orderedIds.push(id);
      }
    }
    pageToken = page.nextPageToken || '';
    if (!pageToken) break;
  }

  const cappedIds = orderedIds.slice(0, boundedMax);
  const videos = [];
  for (let i = 0; i < cappedIds.length; i += 50) {
    const batch = cappedIds.slice(i, i + 50);
    let details;
    try {
      details = await requestYouTube('videos', { part: 'snippet,contentDetails,status', id: batch.join(',') }, apiKey);
    } catch (error) {
      if (error.status === 429) throw importError(429, 'QUOTA_EXCEEDED', 'The YouTube API quota ran out while fetching playlist details. Try again later.');
      throw importError(502, 'PROVIDER_ERROR', 'Fetching playlist video details from YouTube failed.');
    }
    const byId = new Map((details.items || []).map((item) => [item.id, item]));
    for (const id of batch) {
      const video = byId.get(id);
      if (!video) continue;
      const candidate = buildVideoCandidate({
        video,
        videoId: id,
        channelId: video.snippet?.channelId || '',
        channelName: video.snippet?.channelTitle || '',
        channelDescription: '',
        playlistTitle: playlist.snippet?.title || '',
        territory: 'IN',
      });
      videos.push(normalizeCandidate(candidate, playlist.snippet?.title || ''));
    }
  }

  const returnedIds = new Set(videos.map((video) => video.externalVideoId));
  const unavailableIds = cappedIds.filter((id) => !returnedIds.has(id));
  const missingEpisodeNumbers = computeMissingEpisodes(videos);

  return {
    playlist: {
      id: playlistId,
      title: sanitizeText(playlist.snippet?.title, 300),
      channelTitle: sanitizeText(playlist.snippet?.channelTitle, 200),
      channelId: playlist.snippet?.channelId || '',
      itemCount: playlist.contentDetails?.itemCount ?? orderedIds.length,
    },
    videos,
    unavailableIds,
    missingEpisodeNumbers,
    pagesFetched,
    truncated: orderedIds.length > boundedMax,
  };
}

function computeMissingEpisodes(videos) {
  const bySeason = new Map();
  for (const video of videos) {
    if (!Number.isInteger(video.episodeNumber)) continue;
    const season = Number.isInteger(video.seasonNumber) ? video.seasonNumber : 1;
    if (!bySeason.has(season)) bySeason.set(season, new Set());
    bySeason.get(season).add(video.episodeNumber);
  }
  const missing = [];
  for (const [, episodes] of bySeason) {
    if (episodes.size < 2) continue;
    const min = Math.min(...episodes);
    const max = Math.max(...episodes);
    for (let n = min; n <= max; n += 1) {
      if (!episodes.has(n)) missing.push(n);
    }
  }
  return [...new Set(missing)].sort((a, b) => a - b);
}

function stripHtmlText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (entity, value) => decodeHtmlCodePoint(Number(value), entity))
    .replace(/&#x([0-9a-f]+);/gi, (entity, value) => decodeHtmlCodePoint(parseInt(value, 16), entity))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlCodePoint(codePoint, original) {
  return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
    ? String.fromCodePoint(codePoint)
    : original;
}

function facebookHtmlMetadata(html) {
  const content = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html || '')?.[1] || '';
  const author = /Posted by\s*<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(html || '')?.[1] || '';
  const published = /\bon\s+([^<]+)<\/blockquote/i.exec(html || '')?.[1] || '';
  return {
    description: stripHtmlText(content),
    author: stripHtmlText(author),
    publishedAt: published ? stripHtmlText(published) : null,
  };
}

function parseFacebookDuration(value) {
  if (Number.isFinite(Number(value)) && Number(value) > 0) return Math.floor(Number(value));
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(String(value || ''));
  if (!match) return 0;
  return Math.floor((Number(match[1]) || 0) * 3600 + (Number(match[2]) || 0) * 60 + (Number(match[3]) || 0));
}

async function fetchFacebookMetadata(sourceUrl, externalVideoId) {
  const result = {
    status: 'unavailable',
    reason: '',
    title: '',
    description: '',
    channelTitle: '',
    thumbnailUrl: '',
    durationSeconds: 0,
    publishedAt: null,
    canonicalUrl: '',
    publicEmbed: false,
    graphWarning: '',
  };

  // 1) Current official Meta oEmbed endpoint. Public Facebook video oEmbed
  // needs no access token (since June 15, 2026) and its public payload only
  // carries html/width/height — never expect thumbnail_url or duration here.
  let oembedHtml = '';
  try {
    const response = await fetch(
      `https://graph.facebook.com/v24.0/oembed_video?url=${encodeURIComponent(sourceUrl)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    if (!response.ok || data?.error) {
      const code = data?.error?.code;
      let reason = 'Facebook did not provide oEmbed data for this link. It may be private, deleted, or login-restricted.';
      if (code === 100) reason = 'Facebook reports that this video does not exist or is not public. It may be deleted, private, or login-restricted.';
      else if (code === 200) reason = 'Facebook denied metadata access for this link. The video may be private or restricted.';
      else if (code === 190) reason = 'Meta rejected the oEmbed request (error 190).';
      result.reason = reason;
    } else {
      oembedHtml = typeof data?.html === 'string' ? data.html : '';
      const fromHtml = facebookHtmlMetadata(oembedHtml);
      const cite = /<blockquote[^>]*\bcite="([^"]+)"/i.exec(oembedHtml)?.[1] || '';
      result.canonicalUrl = stripHtmlText(cite);
      result.publicEmbed = /class=["']fb-video["']|plugins\/video\.php/i.test(oembedHtml);
      const description = sanitizeText(fromHtml.description, 5000);
      result.description = description;
      result.title = sanitizeText(data.title || description.slice(0, 300), 300);
      result.channelTitle = sanitizeText(data.author_name || fromHtml.author, 200);
      const publishedAtValue = data.published_time || fromHtml.publishedAt;
      if (publishedAtValue) {
        const cleaned = String(publishedAtValue).replace(/^[A-Za-z]+,\s*/, '');
        const dateOnly = !/[T ]\d{1,2}:\d{2}/.test(cleaned);
        const parsed = new Date(dateOnly ? `${cleaned} UTC` : cleaned);
        if (!Number.isNaN(parsed.getTime())) result.publishedAt = parsed.toISOString();
      }
      result.status = (result.title || result.description || result.channelTitle || result.publishedAt)
        ? 'ok'
        : 'partial';
    }
  } catch (error) {
    const detail = error?.cause?.code || error?.name || 'network error';
    result.reason = `Facebook oEmbed request failed (${detail}). Playback is checked separately.`;
  }

  // 2) Optional Graph API enrichment using META_API_KEY (server-side only).
  // Access tokens can only read video fields the token is permitted to see;
  // any Graph error is surfaced honestly but never blocks the import.
  const token = String(process.env.META_API_KEY || '').trim();
  if (token && /^[A-Za-z0-9_]+$/.test(String(externalVideoId || ''))) {
    const redact = (text) => String(text || '').split(token).join('[redacted]');
    try {
      const fields = 'id,title,description,length,created_time,permalink_url,picture,thumbnails{uri,width,height,is_preferred}';
      const graphUrl = `https://graph.facebook.com/v24.0/${externalVideoId}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(token)}`;
      const response = await fetch(graphUrl, { signal: AbortSignal.timeout(8000) });
      let data = null;
      try { data = await response.json(); } catch { data = null; }
      if (!response.ok || data?.error) {
        const err = data?.error || {};
        const message = sanitizeText(redact(err.message || 'request rejected'), 200);
        result.graphWarning = `Meta Graph API metadata unavailable (${err.code ? `error ${err.code}: ` : ''}${message}). Thumbnail and duration stay optional; import is not blocked.`;
      } else {
        if (data?.title) {
          const graphTitle = sanitizeText(redact(data.title), 300);
          const hasEpisodeInfo = (text) => /(?:episode|ep\.?|season|e)\s*\d+/i.test(String(text || ''));
          // Keep caption-derived title if the Graph title is more generic and
          // the caption carried the season/episode identity.
          if (!result.title || hasEpisodeInfo(graphTitle) || !hasEpisodeInfo(result.title)) {
            result.title = graphTitle;
          }
        }
        if (data?.description) result.description = sanitizeText(redact(data.description), 5000);
        if (Number(data?.length) > 0) result.durationSeconds = Math.floor(Number(data.length));
        const thumbs = Array.isArray(data?.thumbnails?.data)
          ? data.thumbnails.data.filter((item) => item?.uri)
          : [];
        thumbs.sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0));
        const preferred = thumbs.find((item) => item.is_preferred) || thumbs[0];
        const graphThumb = preferred?.uri
          || data?.picture?.data?.url
          || (typeof data?.picture === 'string' ? data.picture : '');
        if (graphThumb) result.thumbnailUrl = sanitizeText(graphThumb, 1000);
        if (data?.created_time) {
          const parsed = new Date(data.created_time);
          if (!Number.isNaN(parsed.getTime())) result.publishedAt = parsed.toISOString();
        }
        if (data?.permalink_url) result.canonicalUrl = sanitizeText(data.permalink_url, 2048);
        if (!result.publicEmbed) result.publicEmbed = true;
        if (!result.title && result.description) result.title = result.description.slice(0, 300);
        result.status = 'ok';
      }
    } catch (error) {
      const detail = error?.cause?.code || error?.name || 'network error';
      result.graphWarning = `Meta Graph API metadata request failed (${detail}). Thumbnail and duration stay optional; import is not blocked.`;
    }
  }

  return result;
}

async function checkFacebookPlayback(embedReference, externalVideoId, oembedConfirmed) {
  try {
    const response = await fetch(embedReference, { signal: AbortSignal.timeout(10000) });
    const body = await response.text();
    const unavailable = /this content isn't available|content isn't available|content is unavailable|video unavailable|video has been removed|not available for embedding|isn't available right now/i.test(body);
    if (unavailable || [400, 403, 404, 410].includes(response.status)) {
      return {
        status: 'unavailable',
        reason: 'Facebook’s embedded player reports that this video is private, removed, restricted, or not permitted to embed.',
      };
    }
    if (response.ok) {
      const videoReference = new RegExp(`"video_id"\\s*:\\s*"?${externalVideoId}"?`).test(body);
      // A successful public oEmbed response carrying an fb-video/plugins
      // player payload is Meta confirming the video is public and embeddable;
      // Facebook's player bootstrap page does not always list the raw id.
      if (videoReference || oembedConfirmed) {
        return { status: 'available', reason: '' };
      }
    }
    return {
      status: 'unknown',
      reason: 'Facebook’s player page responded without an availability error, but playback could not be confirmed server-side. The official Facebook player will still be embedded.',
    };
  } catch (error) {
    const detail = error?.cause?.code || error?.name || 'network error';
    return {
      status: 'unknown',
      reason: `Facebook’s embedded player could not be reached to verify playback (${detail}). The official Facebook player will still be embedded.`,
    };
  }
}

async function fetchFacebookVideo(parsed) {
  const { externalVideoId, sourceUrl } = parsed;
  const embedReference = facebookEmbedReference(sourceUrl);
  const base = {
    provider: 'facebook',
    externalVideoId,
    videoKey: videoKeyFor('facebook', externalVideoId),
    title: '',
    description: '',
    thumbnailUrl: '',
    channelId: '',
    channelTitle: sanitizeText(parsed.pageUsername || '', 200),
    durationSeconds: 0,
    durationStr: '',
    publishedAt: null,
    sourceUrl,
    embedReference,
    embeddable: false,
    playbackStatus: 'unknown',
    playbackReason: '',
    language: 'unknown',
    animeTitle: '',
    episodeTitle: '',
    seasonNumber: null,
    episodeNumber: null,
    metadataConfidence: 'low',
    durationPasses: false,
    warnings: [],
    reviewFlags: [],
    metadataStatus: 'unavailable',
    unavailableReason: '',
  };

  const metadata = await fetchFacebookMetadata(sourceUrl, externalVideoId);
  const playback = await checkFacebookPlayback(embedReference, externalVideoId, metadata.publicEmbed);
  const animeMeta = extractAnimeMetadata({
    title: metadata.title || '',
    description: metadata.description || '',
    channelTitle: metadata.channelTitle || base.channelTitle,
  });
  // Thumbnail and duration are optional: a missing value never blocks import.
  const missingMetadataFields = [
    !metadata.thumbnailUrl && 'thumbnail',
    !metadata.durationSeconds && 'duration',
  ].filter(Boolean);
  const warnings = [];
  if (metadata.graphWarning) warnings.push(metadata.graphWarning);
  if (metadata.status === 'unavailable' && playback.status !== 'unavailable') {
    warnings.push(`${metadata.reason} You can still add the video if it plays in the preview and you confirm authorization.`);
  }

  return {
    ...base,
    title: metadata.title || '',
    description: metadata.description || '',
    channelTitle: metadata.channelTitle || base.channelTitle,
    thumbnailUrl: metadata.thumbnailUrl || '',
    durationSeconds: metadata.durationSeconds || 0,
    publishedAt: metadata.publishedAt || null,
    playbackStatus: playback.status,
    playbackReason: playback.reason,
    embeddable: playback.status === 'available',
    metadataStatus: metadata.status,
    unavailableReason: playback.status === 'unavailable'
      ? playback.reason
      : (metadata.status === 'unavailable' ? metadata.reason : ''),
    missingMetadataFields,
    warnings,
    animeTitle: animeMeta.animeTitle || '',
    episodeTitle: animeMeta.episodeTitle || '',
    seasonNumber: animeMeta.seasonNumber ?? null,
    episodeNumber: animeMeta.episodeNumber ?? null,
    language: detectLanguageFromTitle(`${metadata.title || ''} ${metadata.description || ''}`),
    metadataConfidence: animeMeta.metadataConfidence || 'low',
  };
}

async function fetchExternalWatch(parsed) {
  const allowlist = configuredExternalEmbedHosts();
  const sourceUrl = new URL(parsed.sourceUrl);
  if (!externalHostMatches(sourceUrl.hostname.toLowerCase(), allowlist)) {
    throw importError(
      409,
      'EXTERNAL_SOURCE_NOT_AUTHORIZED',
      `Embedding is not authorized for ${sourceUrl.hostname}. Configure ZENOVA_EXTERNAL_EMBED_DOMINS only for domains you have permission to integrate.`
    );
  }

  let response;
  try {
    response = await fetch(sourceUrl.href, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'Zenova-Server/1.0 (+authorized-embed-preview)',
      },
    });
  } catch (error) {
    throw importError(502, 'EXTERNAL_SOURCE_UNREACHABLE', `The external watch page could not be accessed: ${sanitizeText(error.message, 160)}`);
  }

  if (response.status >= 300 && response.status < 400) {
    throw importError(409, 'EXTERNAL_SOURCE_REDIRECT', 'The external watch page redirects; only directly authorized HTTPS watch URLs can be imported.');
  }
  if ([401, 403, 404, 410].includes(response.status)) {
    throw importError(409, 'VIDEO_UNAVAILABLE', `The external watch page is unavailable (HTTP ${response.status}) and cannot be embedded.`);
  }
  if (!response.ok) {
    throw importError(502, 'EXTERNAL_SOURCE_ERROR', `The external watch page returned HTTP ${response.status}.`);
  }

  const xFrameOptions = String(response.headers.get('x-frame-options') || '').toLowerCase();
  const csp = String(response.headers.get('content-security-policy') || '').toLowerCase();
  const frameAncestors = csp.match(/frame-ancestors\s+([^;]+)/)?.[1]?.trim() || '';
  const blocksFrame =
    ['deny', 'sameorigin'].includes(xFrameOptions)
    || (frameAncestors && !frameAncestors.includes('*') && !frameAncestors.includes('https:'));

  let html = '';
  try {
    html = (await response.text()).slice(0, 500000);
  } catch {
    html = '';
  }

  const metaTag = (property) => {
    const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match =
      new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i').exec(html)
      || new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, 'i').exec(html);
    return sanitizeText(match?.[1] || '', 300);
  };
  const htmlTitle = sanitizeText((/<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1] || '').replace(/&[^;]+;/g, ' ').trim(), 300);
  const title = metaTag('og:title') || htmlTitle || sourceUrl.hostname;
  const description = metaTag('og:description') || metaTag('description');
  const thumbnailUrl = metaTag('og:image');

  const episodeParam = sourceUrl.searchParams.get('ep') || '';
  const episodeMatch = /(?:episode|ep)[=\-/:_ ]*(\d+)/i.exec(`${sourceUrl.pathname}?${sourceUrl.searchParams}${title}`);
  const episodeNumber = Number(episodeParam) || Number(episodeMatch?.[1]) || null;
  const seasonMatch = /(?:season|s)[=\-/:_ ]*(\d+)/i.exec(`${sourceUrl.pathname} ${title}`);
  const seasonNumber = Number(seasonMatch?.[1]) || 1;
  const animeMeta = extractAnimeMetadata({ title, description });

  return {
    provider: 'external',
    kind: 'watch',
    externalVideoId: parsed.externalVideoId,
    videoKey: `external:${parsed.externalVideoId}`,
    title,
    description,
    thumbnailUrl: /^https:\/\//i.test(thumbnailUrl) ? thumbnailUrl : '',
    durationSeconds: 0,
    durationStr: '',
    publishedAt: null,
    sourceUrl: sourceUrl.href,
    embedReference: blocksFrame ? '' : sourceUrl.href,
    sourceDomain: sourceUrl.hostname.toLowerCase(),
    embeddable: !blocksFrame,
    playbackStatus: blocksFrame ? 'unavailable' : 'available',
    playbackReason: blocksFrame
      ? 'The provider blocks iframe embedding. Zenova cannot bypass or circumvent this restriction.'
      : '',
    metadataStatus: title !== sourceUrl.hostname ? 'ok' : 'partial',
    missingMetadataFields: [],
    language: animeMeta.language || 'unknown',
    animeTitle: animeMeta.animeTitle || '',
    identificationHints: {
      seasonNumber,
      episodeNumber,
      episodeTitle: '',
    },
  };
}

async function identifyAnime(
  { title = '', description = '', channelTitle = '', playlistTitle = '', animeTitle = '', identificationHints = {} },
  animeDocs = [],
  { allowDefaultSeason = true, allowExternalAnimeLookup = true } = {}
) {
  const metadata = extractAnimeMetadata({ title, description, playlistTitle, channelTitle });
  if (animeTitle) metadata.animeTitle = animeTitle;
  if (identificationHints.seasonNumber) metadata.seasonNumber = identificationHints.seasonNumber;
  if (identificationHints.episodeNumber) metadata.episodeNumber = identificationHints.episodeNumber;
  let match = metadata.animeTitle
    ? matchAnimeTitle(metadata.animeTitle, animeDocs)
    : { anime: null, fuzzyMatch: false };
  if (!match.anime) {
    const mentioned = matchAnimeMentionedInMetadata(
      { title, description, playlistTitle, playlistDescription: '' },
      animeDocs
    );
    match = mentioned
      ? { anime: mentioned, fuzzyMatch: true }
      : { anime: null, fuzzyMatch: false };
  }

  const detectedLanguage = detectLanguageFromTitle(title) !== 'unknown'
    ? detectLanguageFromTitle(title)
    : detectLanguageFromTitle(description);

  // Resolve external anime metadata (AniList primary, Jikan fallback) when we
  // detected an anime title but have no local catalogue match. This supplies
  // poster, banner, description, genres, release year and episode count for
  // automatic anime record creation.
  let animeMetadata = null;
  if (metadata.animeTitle && !match.anime && allowExternalAnimeLookup) {
    try {
      const results = await searchExternal(metadata.animeTitle, { limit: 1 });
      const external = results?.[0] || null;
      if (external) {
        animeMetadata = {
          name: external.title,
          posterUrl: external.coverUrl || '',
          bannerUrl: external.bannerUrl || '',
          description: external.description || '',
          genres: external.genres || [],
          releaseYear: external.releaseYear || null,
          totalEpisodes: external.totalEpisodes || null,
          seasonInfo: external.seasonInfo || '',
          metadataProvider: external.provider || '',
          metadataExternalId: String(external.externalId || ''),
        };
      }
    } catch {
      // External metadata is optional; proceed without it.
    }
  }

  return {
    animeTitle: match.anime?.name || metadata.animeTitle || '',
    seasonNumber: metadata.seasonNumber
      ?? (allowDefaultSeason && metadata.episodeNumber ? 1 : null)
      ?? (match.anime?.seasons?.length === 1 ? match.anime.seasons[0].seasonNumber : null),
    episodeNumber: metadata.episodeNumber ?? null,
    episodeTitle: metadata.episodeTitle || '',
    language: LANGUAGE_CODES.includes(detectedLanguage) ? detectedLanguage : 'unknown',
    confidence: match.anime
      ? (match.fuzzyMatch ? 'medium' : 'high')
      : 'none',
    metadataConfidence: metadata.metadataConfidence || 'low',
    matchedAnime: match.anime
      ? {
          _id: String(match.anime._id),
          animeId: match.anime.animeId,
          name: match.anime.name,
          seasons: [...new Set((match.anime.seasons || []).map((s) => s.seasonNumber))].sort((a, b) => a - b),
        }
      : null,
    reviewFlags: metadata.reviewFlags || [],
    animeMetadata,
  };
}

module.exports = {
  LANGUAGE_CODES,
  LANGUAGE_LABELS,
  parseVideoUrl,
  sanitizeText,
  youtubeEmbedReference,
  facebookEmbedReference,
  videoKeyFor,
  fetchYouTubeVideo,
  fetchYouTubePlaylist,
  fetchFacebookVideo,
  fetchExternalWatch,
  identifyAnime,
  computeMissingEpisodes,
  importError,
  parseYouTubeDuration,
};
