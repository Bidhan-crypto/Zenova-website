// Zenova automatic YouTube import helpers.
//
// Only videos that are genuine full-length episodes are accepted. The title
// formats currently used by Muse India and Ani-One India are the primary
// targets, but the parsers stay tolerant of the common YouTube conventions
// used by other official anime channels.
const MIN_DURATION_SECONDS = 20 * 60;
const MAX_DURATION_SECONDS = 31 * 60; // "approximately 20–30 minutes"

const WORD_SEASONS = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
};

const LANGUAGE_WORDS = [
  'hindi', 'tamil', 'telugu', 'english', 'japanese', 'malayalam', 'bengali',
  'kannada', 'marathi', 'punjabi', 'gujarati', 'urdu', 'spanish', 'portuguese',
  'indonesian', 'thai', 'vietnamese', 'korean', 'chinese', 'mandarin',
  'cantonese', 'filipino', 'tagalog',
];

const LANGUAGE_CODE_WORDS = ['en', 'eng', 'jp', 'jpn', 'hi', 'hin', 'ta', 'tam', 'te', 'tel'];

function collapseWhitespace(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function stripOuterBrackets(value) {
  return String(value || '')
    .replace(/[⟪⟫《》「」『』【】\[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAudioLanguage(language = '') {
  const normalized = String(language || '').toLowerCase();
  if (normalized.startsWith('hi')) return 'hi';
  if (normalized.startsWith('ja')) return 'ja';
  if (normalized.startsWith('en')) return 'en';
  if (normalized.startsWith('ta')) return 'ta';
  if (normalized.startsWith('te')) return 'te';
  return 'unknown';
}

function isLanguageTag(value) {
  const cleaned = collapseWhitespace(
    String(value || '').replace(/[⟪⟫《》「」『』【】\[\]():]/g, ' ')
  ).toLowerCase();
  if (!cleaned) return false;
  const simple = new RegExp(
    `^(?:${LANGUAGE_WORDS.join('|')})\\s*(?:dub(?:bed)?|sub(?:bed)?|audio|with)?$`,
    'i'
  );
  if (simple.test(cleaned)) return true;
  return new RegExp(
    `^(?:${LANGUAGE_CODE_WORDS.join('|')})\\s*(?:dub(?:bed)?|sub(?:bed)?)$`,
    'i'
  ).test(cleaned);
}

function detectLanguageFromTitle(title = '') {
  const text = String(title || '');
  if (/\bhindi\s*(?:dub(?:bed)?|audio)\b/i.test(text)) return 'hi';
  if (/\btamil\s*(?:dub(?:bed)?|audio)\b/i.test(text)) return 'ta';
  if (/\btelugu\s*(?:dub(?:bed)?|audio)\b/i.test(text)) return 'te';
  if (/\b(?:english|eng)\s*(?:dub(?:bed)?|audio)\b/i.test(text)) return 'en';
  // "EN Sub / JP Dub" describes the original Japanese audio with subtitles.
  if (/\b(?:en|eng|english)\s*(?:sub(?:bed)?)\b/i.test(text) && /\b(?:jp|jpn|japanese)\s*(?:dub(?:bed)?)\b/i.test(text)) return 'ja';
  if (/\b(?:jp|jpn|japanese)\s*(?:dub(?:bed)?)\b/i.test(text)) return 'ja';
  if (/\b(?:en|eng|english)\s*(?:sub(?:bed)?)\b/i.test(text)) return 'ja';
  // Bare language tags such as "Blue Lock Episode 10 Hindi".
  if (/\bhindi\b/i.test(text)) return 'hi';
  if (/\btamil\b/i.test(text)) return 'ta';
  if (/\btelugu\b/i.test(text)) return 'te';
  return 'unknown';
}

function findSeasonEpisodeMarkers(text) {
  const value = String(text || '');
  const result = {};

  const compact = /\bS\s*(\d{1,2})\s*E\s*(\d{1,3})\b/i.exec(value);
  if (compact) {
    result.seasonNumber = Number(compact[1]);
    result.episodeNumber = Number(compact[2]);
    result.index = compact.index;
    result.length = compact[0].length;
  }

  if (result.seasonNumber === undefined) {
    const ordinal = /\b(\d{1,2})(?:st|nd|rd|th)\s+season\b/i.exec(value);
    const word = /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/i.exec(value);
    const plain = /\bseason\s*(\d{1,2})\b/i.exec(value);
    const match = ordinal || word || plain;
    if (match) {
      result.seasonNumber = ordinal
        ? Number(ordinal[1])
        : word
          ? WORD_SEASONS[word[1].toLowerCase()]
          : Number(plain[1]);
      result.seasonIndex = match.index;
      result.seasonLength = match[0].length;
    }
  }

  if (result.episodeNumber === undefined) {
    const episode = /\b(?:episode|ep\.?|e)\s*[-—:.#]?\s*0*(\d{1,3})\b/i.exec(value);
    if (episode) {
      result.episodeNumber = Number(episode[1]);
      result.episodeIndex = episode.index;
      result.episodeLength = episode[0].length;
    }
  }

  return result;
}

function findTitleCutIndex(value) {
  const text = String(value || '');
  const patterns = [
    /\bS\s*\d{1,2}\s*E\s*\d{1,3}\b/i,
    /\b(?:episode|ep\.)\s*[-—:.#]?\s*0*\d{1,3}\b/i,
    /\b(?:season\s*\d{1,2}|\d{1,2}(?:st|nd|rd|th)\s+season)\b/i,
    /\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/i,
  ];
  let cut = text.length;
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match && match.index < cut) cut = match.index;
  }
  return cut;
}

function removeTrailingSeasonMarker(value) {
  let cleaned = collapseWhitespace(value);
  let previous;
  do {
    previous = cleaned;
    cleaned = cleaned
      .replace(/\s*[-–—|:]?\s*\b(?:season\s*\d{1,2}|\d{1,2}(?:st|nd|rd|th)\s+season|(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season)\b\s*[-–—|:]?\s*$/i, '')
      .trim();
  } while (cleaned !== previous);
  return cleaned;
}

function cleanAnimeName(value) {
  let cleaned = String(value || '')
    .normalize('NFKC')
    .replace(/【[^】]*】\s*$/g, ' ')
    .replace(/\|\s*Muse\s*(?:IN|India)\s*$/i, ' ')
    .replace(/[⟪⟫《》「」『』【】\[\]()]/g, ' ')
    .replace(/^\s*(?:hindi|tamil|telugu|english|japanese|malayalam|bengali|kannada|marathi|punjabi|gujarati|urdu|spanish|portuguese|indonesian|thai|vietnamese|korean|chinese|mandarin|cantonese)\s*(?:dub(?:bed)?|sub(?:bed)?)\b[\s:\-|]*/i, '')
    .replace(/[\s:\-|–—]*(?:hindi|tamil|telugu|english|japanese|malayalam|bengali|kannada|marathi|punjabi|gujarati|urdu|spanish|portuguese|indonesian|thai|vietnamese|korean|chinese|mandarin|cantonese)\s*(?:dub(?:bed)?|sub(?:bed)?)\s*$/i, '');
  cleaned = collapseWhitespace(cleaned)
    .replace(/^[\s\-:|–—]+|[\s\-:|–—]+$/g, '')
    .trim();
  cleaned = removeTrailingSeasonMarker(cleaned)
    .replace(/^[\s\-:|–—]+|[\s\-:|–—]+$/g, '')
    .trim();
  if (!cleaned || /^(?:episode|ep\.?|e)\s*\d*$/i.test(cleaned)) return '';
  return cleaned;
}

function extractBracketTitleToken(title) {
  const tokens = [];
  const pattern = /[⟪《「『]([^⟫》」』]+)[⟫》」』]/g;
  let match;
  while ((match = pattern.exec(String(title || '')))) {
    const token = collapseWhitespace(match[1]);
    if (token && !isLanguageTag(token)) tokens.push(token);
  }
  return tokens[0] || '';
}

function deriveAnimeTitleFromText(title) {
  let working = String(title || '')
    .normalize('NFKC')
    .replace(/【[^】]*】\s*$/g, ' ')
    .replace(/\|\s*Muse\s*(?:IN|India)\s*$/i, ' ')
    .replace(/[⟪⟫《》「」『』【】\[\]()]/g, ' ');

  const markers = findSeasonEpisodeMarkers(working);
  let cutIndex = working.length;
  for (const index of [markers.seasonIndex, markers.episodeIndex, markers.index]) {
    if (Number.isInteger(index) && index >= 0) cutIndex = Math.min(cutIndex, index);
  }
  cutIndex = Math.min(cutIndex, findTitleCutIndex(working));

  let candidate = working.slice(0, cutIndex)
    .replace(/^\s*#+\s*|\s*#+\s*$/g, '')
    .replace(/^\s*(?:hindi|tamil|telugu|english|japanese|malayalam|bengali|kannada|marathi|punjabi|gujarati|urdu|spanish|portuguese|indonesian|thai|vietnamese|korean|chinese|mandarin|cantonese)\s*(?:dub(?:bed)?|sub(?:bed)?)\b[\s:\-|]*/i, '')
    .replace(/^[\s\-:|–—]+|[\s\-:|–—]+$/g, '');
  candidate = collapseWhitespace(candidate);
  return cleanAnimeName(candidate);
}

function cleanEpisodeTitle(value) {
  let cleaned = collapseWhitespace(value)
    .replace(/\b(?:in\s+)?(?:hindi|tamil|telugu|english|japanese|malayalam|bengali|kannada|marathi)\s*(?:dub(?:bed)?|sub(?:bed)?).*/i, ' ')
    .replace(/[【(]\s*(?:ani-one(?:\s+india)?|muse(?:\s+(?:in|india))?)\s*[】)]\s*$/gi, ' ')
    .replace(/\|\s*(?:muse|ani-one)\b.*$/i, ' ')
    .replace(/[⟪⟫《》「」『』【】\[\]()]/g, ' ')
    .replace(/\bS\s*\d{1,2}\s*E\s*\d{1,3}\b/gi, ' ')
    .replace(/\b(?:hindi|tamil|telugu|english|japanese)\s*(?:dub(?:bed)?|sub(?:bed)?)\b.*$/i, ' ')
    .replace(/\b(?:en|jp|jpn|eng)\s*(?:sub(?:bed)?|dub(?:bed)?)\b.*$/i, ' ')
    .replace(/\b(?:official|full\s+episode|1080p|720p|4k)\b.*$/i, ' ')
    .replace(/\|\s*Muse\s*(?:IN|India)\s*$/i, ' ')
    .replace(/^[\s\-:|–—]+|[\s\-:|–—]+$/g, ' ');
  cleaned = collapseWhitespace(cleaned).replace(/^[)\]}>\s]+/, '').trim();
  if (!/[a-z0-9]{2}/i.test(cleaned)
    || /^(?:full|full\s+episode|episode\s*(?:summary|\d*)?|ep\.?\s*\d*|summary|synopsis|description|explained(?:\s+in\b.*)?|#.*)$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function extractEpisodeTitleFromDescription(description = '') {
  const anione = /episode\s*[-—:]?\s*\d+\s*[⟪《「『]([^⟫》」』]+)[⟫》」』]/i.exec(description);
  if (anione && !isLanguageTag(anione[1])) return cleanEpisodeTitle(anione[1]);

  const labeled = /episode\s*(?:title|name)\s*[:：]\s*([^\r\n|]+)/i.exec(description);
  if (labeled) return cleanEpisodeTitle(labeled[1]);

  const colon = /episode\s*\d+\s*[:：]\s*([^\r\n]+)/i.exec(description);
  if (colon) return cleanEpisodeTitle(colon[1]);

  return '';
}

function getEpisodeTitleSuffix(title, markers) {
  const value = String(title || '');
  if (Number.isInteger(markers.episodeIndex) && Number.isInteger(markers.episodeLength)) {
    return cleanEpisodeTitle(value.slice(markers.episodeIndex + markers.episodeLength));
  }
  if (Number.isInteger(markers.index) && Number.isInteger(markers.length)) {
    return cleanEpisodeTitle(value.slice(markers.index + markers.length));
  }
  return '';
}

function parseAnimeEpisodeMetadata(title) {
  const rawTitle = collapseWhitespace(title);
  if (!rawTitle) return null;

  const markers = findSeasonEpisodeMarkers(rawTitle);
  const bracketTitle = extractBracketTitleToken(rawTitle);
  const animeTitle = bracketTitle
    ? cleanAnimeName(bracketTitle)
    : deriveAnimeTitleFromText(rawTitle);

  const episodeNumber = markers.episodeNumber;
  const seasonNumber = markers.seasonNumber ?? (episodeNumber ? 1 : undefined);

  if (!animeTitle || !Number.isInteger(episodeNumber) || episodeNumber < 1) return null;
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1) return null;
  if (animeTitle.length > 150) return null;

  return {
    animeTitle,
    seasonNumber,
    episodeNumber,
    episodeTitle: getEpisodeTitleSuffix(rawTitle, markers),
  };
}

function parsePartialEpisodeMetadata(title) {
  const parsed = parseAnimeEpisodeMetadata(title);
  if (parsed) return parsed;

  const rawTitle = collapseWhitespace(title);
  if (!rawTitle) return null;

  const bracketTitle = extractBracketTitleToken(rawTitle);
  const animeTitle = bracketTitle
    ? cleanAnimeName(bracketTitle)
    : deriveAnimeTitleFromText(rawTitle);
  if (!animeTitle) return null;

  const markers = findSeasonEpisodeMarkers(rawTitle);
  if (!markers.seasonNumber && !markers.episodeNumber) return null;

  return {
    animeTitle,
    seasonNumber: markers.seasonNumber,
    episodeNumber: markers.episodeNumber,
    episodeTitle: getEpisodeTitleSuffix(rawTitle, markers),
  };
}

function getLikelyAnimeTitle(title) {
  const bracketTitle = extractBracketTitleToken(title);
  const cleaned = bracketTitle
    ? cleanAnimeName(bracketTitle)
    : deriveAnimeTitleFromText(title);
  if (!cleaned) return '';
  return cleaned;
}

function extractAnimeTitleFromText(text) {
  const match = /(?:anime|series|show)\s*(?:title|name)\s*[:：]\s*(?:\[([^\]]+)\]|["“]([^"”]+)["”]|([^|\r\n;]+))/i.exec(text || '');
  return cleanAnimeName((match?.[1] || match?.[2] || match?.[3] || '')
    .replace(/[\])"'”\s]+$/, '')
    .replace(/^[[(\s"'“]+/, '')
    .trim());
}

function normalizeNameForComparison(value) {
  return cleanAnimeName(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(?:the|a|an)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

const GENERIC_METADATA_TITLE = /^(?:series|anime|show|title|name|episode|episodes|synopsis|summary|description|series\s+name|anime\s+title|episode\s+summary)\b/i;

function isGenericMetadataTitle(value) {
  const cleaned = collapseWhitespace(value);
  return !cleaned || GENERIC_METADATA_TITLE.test(cleaned);
}

function extractAnimeMetadata({
  title = '',
  description = '',
  playlistTitle = '',
  playlistDescription = '',
  channelTitle = '',
  channelDescription = '',
} = {}) {
  const titleMetadata = parsePartialEpisodeMetadata(title);
  const playlistMetadata = parsePartialEpisodeMetadata(playlistTitle);
  const descriptionCandidate = parsePartialEpisodeMetadata(description);
  // Channel boilerplate ("Series Name\n\nEpisode 01: Episode Summary:") is not
  // anime metadata; ignore it instead of flagging a false title conflict.
  const descriptionMetadata = isGenericMetadataTitle(descriptionCandidate?.animeTitle)
    ? null
    : descriptionCandidate;
  const directExplicitTitles = [
    { title: extractAnimeTitleFromText(description), source: 'description' },
    { title: extractAnimeTitleFromText(title), source: 'title' },
    { title: extractAnimeTitleFromText(playlistDescription), source: 'playlistDescription' },
    { title: extractAnimeTitleFromText(playlistTitle), source: 'playlistTitle' },
  ].filter((entry) => entry.title && !isGenericMetadataTitle(entry.title));
  const channelExplicitTitle = [
    { title: extractAnimeTitleFromText(channelDescription), source: 'channelDescription' },
    { title: extractAnimeTitleFromText(channelTitle), source: 'channelTitle' },
  ].find((entry) => entry.title && !isGenericMetadataTitle(entry.title));
  const metadataSources = [titleMetadata, descriptionMetadata, playlistMetadata]
    .filter((metadata) => metadata && !isGenericMetadataTitle(metadata.animeTitle));
  const explicitSeason = findSeasonEpisodeMarkers(directExplicitTitles[0]?.title || '');

  const animeTitle = cleanAnimeName(
    directExplicitTitles[0]?.title
    || titleMetadata?.animeTitle
    || playlistMetadata?.animeTitle
    || channelExplicitTitle?.title
    || getLikelyAnimeTitle(title)
    || ''
  );
  const animeTitleSource = directExplicitTitles[0]?.source
    || (titleMetadata ? 'videoMetadata' : '')
    || channelExplicitTitle?.source
    || (getLikelyAnimeTitle(title) ? 'videoTitle' : '');

  const candidateTitles = [
    directExplicitTitles[0]?.title,
    ...metadataSources.map((metadata) => metadata.animeTitle),
  ].filter(Boolean);
  const sourceConflict = new Set(
    candidateTitles.map(normalizeNameForComparison).filter(Boolean)
  ).size > 1;

  const seasonNumber = titleMetadata?.seasonNumber
    ?? descriptionMetadata?.seasonNumber
    ?? explicitSeason.seasonNumber
    ?? playlistMetadata?.seasonNumber;
  const episodeNumber = titleMetadata?.episodeNumber
    ?? descriptionMetadata?.episodeNumber
    ?? playlistMetadata?.episodeNumber;
  const episodeTitle = extractEpisodeTitleFromDescription(description)
    || metadataSources.find((metadata) => metadata.episodeTitle)?.episodeTitle
    || '';

  const reviewFlags = [];
  if (sourceConflict) reviewFlags.push('Anime title differs between YouTube metadata sources; verify manually.');
  if (!animeTitle) reviewFlags.push('Anime title could not be determined; verify manually.');
  if (channelExplicitTitle && !directExplicitTitles.length && !titleMetadata) {
    reviewFlags.push('Anime title is based only on channel metadata; verify manually.');
  }
  if (animeTitle && !directExplicitTitles.length && !titleMetadata?.episodeNumber) {
    reviewFlags.push('Anime title is based on secondary metadata; verify manually.');
  }

  return {
    animeTitle,
    animeTitleSource,
    episodeTitle,
    seasonNumber,
    episodeNumber,
    metadataConfidence: animeTitle && !sourceConflict
      && (directExplicitTitles.length > 0 || titleMetadata?.episodeNumber)
      ? 'high'
      : 'low',
    reviewFlags,
  };
}

function getContentRejectionReason(title, description = '') {
  const titleText = String(title || '');
  const text = `${titleText} ${description || ''}`;
  const patterns = [
    { pattern: /\b(?:amv|anime\s+music\s+video|music\s+video|opening\s+song|ending\s+song|ost|lyric\s+video)\b/i, reason: 'Music video or AMV content' },
    { pattern: /\b(?:fan[\s-]?edits?|edits?|edited|abridged|parody|compilation|recap|look\s*back|in\s+a\s+nutshell)\b/i, reason: 'Edited or compilation content' },
    { pattern: /\b(?:trailer|teaser|preview|shorts?|#shorts|behind\s+the\s+scenes|interview|reaction|review|explained)\b/i, reason: 'Trailer, preview, clip, or short content' },
    { pattern: /\b(?:movie|film|special|ova|oad|ona|picture\s+drama)\b/i, reason: 'Not a regular episode' },
  ];
  const titleOnlyPatterns = [
    { pattern: /\bclip\b/i, reason: 'Trailer, preview, clip, or short content' },
    { pattern: /\b(?:pv|cm)\b/i, reason: 'Trailer, preview, clip, or short content' },
  ];

  return patterns.find(({ pattern }) => pattern.test(text))?.reason
    || titleOnlyPatterns.find(({ pattern }) => pattern.test(titleText))?.reason
    || '';
}

function getContentReviewFlags(title, description = '') {
  const reason = getContentRejectionReason(title, description);
  if (!reason) return [];
  if (/AMV|Music/i.test(reason)) return ['Possible music video or AMV'];
  if (/Edited|compilation/i.test(reason)) return ['Possible edit or compilation'];
  if (/Trailer|short/i.test(reason)) return ['Possible trailer, preview, clip, or short'];
  return ['Possible movie, special, or non-episode content'];
}

function parseYouTubeDuration(duration) {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration || '');
  if (!match) return 0;

  const [, days, hours, minutes, seconds] = match;
  return (Number(days) || 0) * 86400
    + (Number(hours) || 0) * 3600
    + (Number(minutes) || 0) * 60
    + (Number(seconds) || 0);
}

async function requestYouTube(endpoint, params, apiKey) {
  const searchParams = new URLSearchParams({ ...params, key: apiKey });
  let response;
  let data;
  try {
    response = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${searchParams}`);
    data = await response.json();
  } catch {
    const error = new Error(
      response ? 'YouTube API returned an unreadable response.' : 'Could not reach the YouTube Data API.'
    );
    error.status = 502;
    error.reason = response ? 'invalidResponse' : 'networkError';
    throw error;
  }

  if (!response.ok || data?.error) {
    const reason = data?.error?.errors?.[0]?.reason || data?.error?.status || 'youtubeApiError';
    const providerMessage = String(data?.error?.message || `YouTube API request failed (${reason}).`)
      .replaceAll(apiKey, '[redacted]')
      .replaceAll(encodeURIComponent(apiKey), '[redacted]');
    const error = new Error(providerMessage);
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      error.status = 429;
    } else if (reason === 'accessNotConfigured') {
      error.status = 503;
    } else {
      error.status = 502;
    }
    error.upstreamStatus = response.status;
    error.reason = reason;
    throw error;
  }

  return data;
}

function buildVideoCandidate({
  video,
  videoId,
  channelId,
  channelName,
  channelDescription,
  playlistTitle = '',
  playlistDescription = '',
  playlistSnippet = {},
  territory = 'IN',
}) {
  const snippet = video.snippet || playlistSnippet || {};
  const details = video.contentDetails || {};
  const status = video.status || {};
  const durationStr = details.duration || '';
  const durationSeconds = parseYouTubeDuration(durationStr);
  const blockedRegions = details.regionRestriction?.blocked || [];
  const territoryBlocked = Boolean(territory && blockedRegions.includes(territory));
  const embeddable = status.embeddable !== false;
  const unavailable = status.privacyStatus === 'private'
    || status.privacyStatus === 'unlisted'
    || status.uploadStatus === 'deleted';
  const contentRejectionReason = getContentRejectionReason(
    snippet.title || playlistSnippet.title,
    snippet.description || playlistSnippet.description
  );
  const durationPasses = durationSeconds >= MIN_DURATION_SECONDS
    && durationSeconds <= MAX_DURATION_SECONDS;
  const metadata = extractAnimeMetadata({
    title: snippet.title || playlistSnippet.title,
    description: snippet.description || playlistSnippet.description,
    playlistTitle,
    playlistDescription,
    channelTitle: snippet.channelTitle || channelName,
    channelDescription,
  });
  const detectedLanguage = detectLanguageFromTitle(snippet.title || playlistSnippet.title || '');
  const audioLanguage = detectedLanguage !== 'unknown'
    ? detectedLanguage
    : normalizeAudioLanguage(snippet.defaultAudioLanguage || snippet.defaultLanguage);

  let rejectionReason = '';
  if (unavailable) rejectionReason = 'Video is private, unlisted, or unavailable.';
  else if (!embeddable) rejectionReason = 'Video is not embeddable.';
  else if (territoryBlocked) rejectionReason = `Video is blocked in the ${territory} territory.`;
  else if (contentRejectionReason) rejectionReason = contentRejectionReason;
  else if (!durationPasses) {
    rejectionReason = durationSeconds < MIN_DURATION_SECONDS
      ? 'Duration is below 20 minutes'
      : 'Duration is above 31 minutes';
  }

  return {
    videoId,
    title: snippet.title || playlistSnippet.title || '',
    description: snippet.description || playlistSnippet.description || '',
    thumbnailUrl: snippet.thumbnails?.high?.url
      || snippet.thumbnails?.maxres?.url
      || snippet.thumbnails?.default?.url
      || '',
    channelId: snippet.channelId || channelId,
    channelTitle: snippet.channelTitle || channelName,
    channelDescription,
    playlistTitle,
    playlistDescription,
    videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
    publishedAt: snippet.publishedAt ? new Date(snippet.publishedAt) : undefined,
    audioLanguage,
    language: audioLanguage,
    durationSeconds,
    durationStr,
    embeddable,
    territoryBlocked,
    animeTitle: metadata.animeTitle || '',
    animeTitleSource: metadata.animeTitleSource,
    episodeTitle: metadata.episodeTitle || '',
    seasonNumber: metadata.seasonNumber,
    episodeNumber: metadata.episodeNumber,
    metadataConfidence: metadata.metadataConfidence,
    durationPasses,
    contentRejectionReason,
    rejectionReason,
    reviewFlags: [...getContentReviewFlags(snippet.title, snippet.description), ...metadata.reviewFlags],
  };
}

async function fetchChannelUploads({ channelId, uploadsPlaylistId = '', maxResults = 50, territory = 'IN' }) {
  if (!channelId) throw new Error('YouTube channel ID is required.');
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    const error = new Error('YouTube discovery is not configured. Set YOUTUBE_API_KEY on the backend.');
    error.status = 503;
    throw error;
  }

  const channelData = await requestYouTube('channels', {
    part: 'snippet,contentDetails',
    id: channelId,
  }, apiKey);
  const channel = channelData.items?.[0];
  if (!channel) {
    const error = new Error('The configured YouTube channel was not found or is unavailable.');
    error.status = 404;
    error.reason = 'channelNotFound';
    throw error;
  }
  const playlistId = uploadsPlaylistId || channel.contentDetails?.relatedPlaylists?.uploads || '';
  const channelName = channel.snippet?.title || '';
  const channelDescription = channel.snippet?.description || '';

  if (!playlistId) {
    const error = new Error('The YouTube channel has no accessible uploads playlist.');
    error.status = 502;
    error.reason = 'uploadsPlaylistUnavailable';
    throw error;
  }

  const playlistMetadata = await requestYouTube('playlists', {
    part: 'snippet',
    id: playlistId,
  }, apiKey);
  const playlistSnippet = playlistMetadata.items?.[0]?.snippet || {};
  const playlistTitle = playlistSnippet.title || '';
  const playlistDescription = playlistSnippet.description || '';

  const boundedLimit = Math.min(Math.max(Number(maxResults) || 50, 1), 50);
  const playlist = await requestYouTube('playlistItems', {
    part: 'snippet,contentDetails',
    playlistId,
    maxResults: String(boundedLimit),
  }, apiKey);
  const playlistItems = (playlist.items || []).filter((item) =>
    item.contentDetails?.videoId || item.snippet?.resourceId?.videoId
  );
  const ids = [...new Set(playlistItems.map((item) =>
    item.contentDetails?.videoId || item.snippet.resourceId.videoId
  ))];
  if (ids.length === 0) {
    return {
      channelName,
      uploadsPlaylistId: playlistId,
      playlistTitle,
      videos: [],
      unavailableIds: [],
      diagnostics: {
        rawResultCount: 0,
        detailsCount: 0,
        durationPassCount: 0,
        durationRejectedCount: 0,
        contentRejectedCount: 0,
        notEmbeddableCount: 0,
      },
    };
  }

  const details = await requestYouTube('videos', {
    part: 'snippet,contentDetails,status',
    id: ids.join(','),
  }, apiKey);
  const detailsById = new Map((details.items || []).map((video) => [video.id, video]));
  const playlistItemsById = new Map(playlistItems.map((item) => [
    item.contentDetails?.videoId || item.snippet?.resourceId?.videoId,
    item,
  ]));
  const unavailableIds = ids.filter((videoId) => {
    const video = detailsById.get(videoId);
    const status = video?.status || {};
    return !video || status.privacyStatus === 'private' || status.uploadStatus === 'deleted';
  });
  const videos = ids.flatMap((videoId) => {
    const video = detailsById.get(videoId);
    if (!video || unavailableIds.includes(videoId)) return [];
    const playlistItem = playlistItemsById.get(videoId);
    const candidate = buildVideoCandidate({
      video,
      videoId,
      channelId,
      channelName,
      channelDescription,
      playlistTitle,
      playlistDescription,
      playlistSnippet: playlistItem?.snippet?.title
        ? { title: playlistItem.snippet.title, description: playlistItem.snippet.description }
        : {},
      territory,
    });
    return [candidate];
  });

  return {
    channelName,
    uploadsPlaylistId: playlistId,
    playlistTitle,
    videos,
    unavailableIds,
    diagnostics: {
      rawResultCount: playlistItems.length,
      detailsCount: detailsById.size,
      durationPassCount: videos.filter((video) => video.durationPasses).length,
      durationRejectedCount: videos.filter((video) => !video.durationPasses).length,
      contentRejectedCount: videos.filter((video) => video.contentRejectionReason).length,
      notEmbeddableCount: videos.filter((video) => video.embeddable === false).length,
    },
  };
}

async function discoverVideoCandidates({ query, maxResults = 25 }) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    const error = new Error('YouTube discovery is not configured. Set YOUTUBE_API_KEY on the backend.');
    error.status = 503;
    throw error;
  }

  const search = await requestYouTube('search', {
    part: 'snippet',
    q: query,
    type: 'video',
    maxResults: String(maxResults),
  }, apiKey);

  const rawResults = search.items || [];
  const items = rawResults.filter((item) => item.id?.videoId);
  if (!items.length) {
    return {
      videos: [],
      diagnostics: {
        rawResultCount: rawResults.length,
        videoIdCount: 0,
        detailsCount: 0,
        durationPassCount: 0,
        durationRejectedCount: 0,
        missingDetailsCount: 0,
      },
    };
  }

  const details = await requestYouTube('videos', {
    part: 'contentDetails,snippet,status,statistics',
    id: items.map((item) => item.id.videoId).join(','),
  }, apiKey);
  const detailsById = new Map((details.items || []).map((item) => [item.id, item]));
  let durationPassCount = 0;
  let durationRejectedCount = 0;

  const videos = items.flatMap((item) => {
    const video = detailsById.get(item.id.videoId);
    if (!video) return [];

    const candidate = buildVideoCandidate({
      video,
      videoId: video.id,
      channelId: video.snippet?.channelId || '',
      channelName: video.snippet?.channelTitle || '',
      channelDescription: '',
      playlistTitle: item.snippet?.playlistTitle || '',
      playlistDescription: '',
      playlistSnippet: item.snippet || {},
      territory: 'IN',
    });

    if (candidate.durationPasses) durationPassCount += 1;
    else durationRejectedCount += 1;

    return [{
      ...candidate,
      viewCount: Number(video.statistics?.viewCount) || 0,
      rejectionReason: candidate.rejectionReason,
    }];
  });

  return {
    videos,
    diagnostics: {
      rawResultCount: rawResults.length,
      videoIdCount: items.length,
      detailsCount: detailsById.size,
      durationPassCount,
      durationRejectedCount,
      missingDetailsCount: items.length - detailsById.size,
    },
  };
}

function extractYouTubeVideoId(value) {
  const raw = String(value || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=)([a-zA-Z0-9_-]{11})/i,
    /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/i,
    /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/i,
    /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(raw);
    if (match) return match[1];
  }
  return '';
}

async function fetchVideoMetadata(videoId) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    const error = new Error('YouTube is not configured. Set YOUTUBE_API_KEY on the backend.');
    error.status = 503;
    throw error;
  }
  const details = await requestYouTube('videos', {
    part: 'snippet,contentDetails,status',
    id: videoId,
  }, apiKey);
  const video = details.items?.[0];
  if (!video) {
    const error = new Error('That YouTube video was not found.');
    error.status = 404;
    error.reason = 'videoNotFound';
    throw error;
  }
  return buildVideoCandidate({
    video,
    videoId: video.id,
    channelId: video.snippet?.channelId || '',
    channelName: video.snippet?.channelTitle || '',
    channelDescription: '',
    territory: 'IN',
  });
}

async function discoverVideos(options) {
  const result = await discoverVideoCandidates(options);
  return result.videos;
}

module.exports = {
  MIN_DURATION_SECONDS,
  MAX_DURATION_SECONDS,
  parseYouTubeDuration,
  getContentRejectionReason,
  getContentReviewFlags,
  parseAnimeEpisodeMetadata,
  parsePartialEpisodeMetadata,
  extractAnimeTitleFromText,
  extractAnimeMetadata,
  normalizeAudioLanguage,
  detectLanguageFromTitle,
  cleanAnimeName,
  findSeasonEpisodeMarkers,
  extractYouTubeVideoId,
  fetchChannelUploads,
  fetchVideoMetadata,
  requestYouTube,
  buildVideoCandidate,
  discoverVideoCandidates,
  discoverVideos,
};
