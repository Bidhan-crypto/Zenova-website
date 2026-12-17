// AniList GraphQL client (primary metadata provider).
const { fetchJson, createThrottle, ProviderError } = require('./providerHttp');

const GRAPHQL_ENDPOINT = 'https://graphql.anilist.co';
const MIN_INTERVAL_MS = 750; // public rate limit ~90 requests/minute

// Throttled so background synchronization does not hammer the provider.
const throttle = createThrottle({ minIntervalMs: MIN_INTERVAL_MS });

const DETAIL_FIELDS = `
  id
  title {
    romaji
    english
    native
  }
  description
  genres
  coverImage {
    extraLarge
    large
    medium
  }
  bannerImage
  averageScore
  meanScore
  popularity
  episodes
  seasonYear
  status
  format
  synonyms
`;

const DETAIL_QUERY = `query { Media(id: %s) { ${DETAIL_FIELDS} } }`;

// Build a search query. The current public schema resolves a search to a
// single media, so we request one media and let the caller decide whether
// more results are needed (Jikan is the list provider for search).
function buildSearchQuery(query) {
  return `query { Media(search: ${JSON.stringify(query)}, type: ANIME) { id title { romaji english native } synonyms coverImage { extraLarge large medium } bannerImage } }`;
}

async function graphQL(query) {
  return fetchJson(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { query },
  });
}

async function search(query) {
  const data = await throttle.run(() => graphQL(buildSearchQuery(query)));
  const media = data?.data?.Media;
  if (!media) return null;
  if (Array.isArray(media)) return media[0] || null;
  return media;
}

async function getById(id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    throw new ProviderError('AniList media id must be a positive integer.');
  }
  const query = DETAIL_QUERY.replace('%s', String(numericId));
  const data = await throttle.run(() => graphQL(query));
  return data?.data?.Media || null;
}

module.exports = { search, getById, ProviderError };
