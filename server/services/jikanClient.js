// Jikan REST client (fallback metadata provider).
const { fetchJson, createThrottle } = require('./providerHttp');

const BASE_URL = 'https://api.jikan.moe/v4';
// Jikan allows ~3 requests/second.
const MIN_INTERVAL_MS = 400;

const throttle = createThrottle({ minIntervalMs: MIN_INTERVAL_MS });

async function search(query, { page = 1, limit = 25 } = {}) {
  const url = `${BASE_URL}/anime?q=${encodeURIComponent(query)}&page=${page}&limit=${limit}`;
  const data = await throttle.run(() => fetchJson(url, { timeoutMs: 10000, maxRetries: 2 }));
  if (!Array.isArray(data)) return [];
  return data;
}

async function getById(id) {
  if (!/^\d+$/.test(String(id))) {
    throw new Error('Jikan anime id must be numeric.');
  }
  const data = await throttle.run(() => fetchJson(`${BASE_URL}/anime/${id}`, { timeoutMs: 10000, maxRetries: 2 }));
  return data || null;
}

module.exports = { search, getById };
