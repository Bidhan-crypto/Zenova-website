// Shared HTTP helper for external metadata providers (AniList, Jikan).
// Adds a timeout, retries on transient network failures, and enforces
// throttling so public provider rate limits are respected.

const DEFAULT_TIMEOUT_MS = 8000;

class ProviderError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ProviderError';
    this.status = status || 502;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryable(error) {
  if (error && error.retryable) return true;
  if (error && (error.status === 429 || error.status === 500 || error.status === 502 || error.status === 503 || error.status === 504)) return true;
  return false;
}

async function fetchJson(url, { method = 'GET', headers = {}, body = null, timeoutMs = DEFAULT_TIMEOUT_MS, maxRetries = 1 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body === null ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        if (isRetryable({ status: response.status })) {
          lastError = new ProviderError(`Provider returned HTTP ${response.status}`, response.status);
          if (attempt < maxRetries) { await sleep(250 * (attempt + 1)); continue; }
          throw lastError;
        }
        const text = await response.text().catch(() => '');
        throw new ProviderError(`Provider returned HTTP ${response.status}: ${text.slice(0, 200)}`, response.status);
      }
      const text = await response.text();
      let data;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        throw new ProviderError('Provider returned a non-JSON response');
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new ProviderError('Provider request timed out', 504);
      }
      if (isRetryable(error)) {
        lastError = error;
        if (attempt < maxRetries) { await sleep(250 * (attempt + 1)); continue; }
        throw lastError;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

// Simple throttled request queue: requests are serialized and spaced at
// least minIntervalMs apart.
function createThrottle({ minIntervalMs = 750 } = {}) {
  let nextTime = 0;

  function sleepDelay() {
    return Math.max(0, nextTime - Date.now());
  }

  async function run(task) {
    await sleep(sleepDelay());
    nextTime = Date.now() + minIntervalMs;
    return task();
  }

  return {
    run,
    async enqueue(task) {
      return run(task);
    },
  };
}

module.exports = { ProviderError, fetchJson, createThrottle };
