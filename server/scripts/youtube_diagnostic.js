const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const {
  MIN_DURATION_SECONDS,
  MAX_DURATION_SECONDS,
  parseYouTubeDuration,
  getContentReviewFlags,
} = require('../services/youtube');

const apiKey = process.env.YOUTUBE_API_KEY;

function logApiError(step, response, data) {
  const reason = data.error?.errors?.[0]?.reason || data.error?.status || 'unknown';
  const classification = {
    quotaExceeded: 'YouTube API quota exceeded',
    dailyLimitExceeded: 'YouTube API daily quota exceeded',
    keyInvalid: 'YouTube API key is invalid',
    forbidden: 'YouTube API request is forbidden; check API enablement and key restrictions',
    accessNotConfigured: 'YouTube Data API v3 is not enabled for this Google Cloud project',
    ipRefererBlocked: 'The API key is restricted to a different IP address or referrer',
    youtubeSignupRequired: 'The Google account/project is not enabled for YouTube API access',
  }[reason] || 'YouTube API request failed';

  const message = String(data.error?.message || classification)
    .replaceAll(apiKey, '[redacted]')
    .replaceAll(encodeURIComponent(apiKey), '[redacted]');
  console.error(JSON.stringify({
    step,
    httpStatus: response.status,
    reason,
    message,
  }));
}

async function requestYouTube(step, endpoint, params) {
  const searchParams = new URLSearchParams({ ...params, key: apiKey });
  let response;
  let data;
  try {
    response = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${searchParams}`);
    data = await response.json();
  } catch (error) {
    console.error(JSON.stringify({
      step,
      networkError: error.name,
      cause: error.cause?.code || 'request-or-response-failed',
    }));
    process.exitCode = 1;
    return null;
  }

  if (!response.ok || data.error) {
    logApiError(step, response, data);
    process.exitCode = 1;
    return null;
  }

  console.log(JSON.stringify({ step, httpStatus: response.status }));
  return data;
}

async function main() {
  console.log(JSON.stringify({ youtubeKeyPresent: Boolean(apiKey) }));
  if (!apiKey) {
    console.error('Set YOUTUBE_API_KEY in server/.env or the project .env file.');
    process.exitCode = 1;
    return;
  }

  const search = await requestYouTube('search', 'search', {
    part: 'snippet',
    q: 'anime official episode',
    type: 'video',
    maxResults: '5',
  });
  if (!search) return;

  const rawResults = search.items || [];
  const searchResults = rawResults.filter((item) => item.id?.videoId);
  console.log(JSON.stringify({
    step: 'search-results',
    rawResultCount: rawResults.length,
    videoIdCount: searchResults.length,
  }));
  if (searchResults.length === 0) return;

  const details = await requestYouTube('details', 'videos', {
    part: 'snippet,contentDetails',
    id: searchResults.map((item) => item.id.videoId).join(','),
  });
  if (!details) return;

  const detailItems = details.items || [];
  const detailById = new Map(detailItems.map((item) => [item.id, item]));
  let durationPassCount = 0;
  let durationRejectedCount = 0;
  const videos = searchResults.map((item) => {
    const video = detailById.get(item.id.videoId);
    const snippet = video?.snippet || item.snippet || {};
    const durationStr = video?.contentDetails?.duration || '';
    const durationSeconds = parseYouTubeDuration(durationStr);
    const durationPasses = Boolean(video) && durationSeconds >= MIN_DURATION_SECONDS
      && durationSeconds <= MAX_DURATION_SECONDS;

    if (durationPasses) durationPassCount += 1;
    else if (video) durationRejectedCount += 1;

    return {
      videoId: item.id.videoId,
      title: snippet.title || '',
      channelTitle: snippet.channelTitle || '',
      channelId: snippet.channelId || '',
      durationStr,
      durationSeconds,
      durationPasses,
      reviewFlags: getContentReviewFlags(snippet.title, snippet.description),
    };
  });

  console.log(JSON.stringify({
    step: 'details-results',
    detailsCount: detailItems.length,
    durationPassCount,
    durationRejectedCount,
    rejectedByOtherFiltersCount: searchResults.length - detailItems.length,
    flaggedForManualReviewCount: videos.filter((video) => video.reviewFlags.length > 0).length,
    missingDetailsCount: searchResults.length - detailItems.length,
    videos,
  }));
}

main().catch((error) => {
  console.error(JSON.stringify({ diagnosticFailed: error.name }));
  process.exitCode = 1;
});
