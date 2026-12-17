// Base URL of the Zenova Express backend (server/). Override with VITE_API_URL
// when the API is served from a different host than http://localhost:5000.
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const AUTH_CHANGE_EVENT = 'zenova-auth-change';
const pendingGetRequests = new Map();
// In-memory response cache for public GET requests so back/forward navigation
// does not re-fetch data that was just loaded. Entries expire after 60s.
const getResponseCache = new Map();
const CACHE_TTL_MS = 60 * 1000;
const DEFAULT_TIMEOUT_MS = 20000;

function notifyAuthChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new window.Event(AUTH_CHANGE_EVENT));
  }
}

function invalidateResponseCache() {
  getResponseCache.clear();
}

// Only public anime metadata is cached in memory. Private/admin endpoints and
// per-user responses must never be served from a shared cache entry.
function isCacheableGetPath(path) {
  const pathname = String(path || '').split('?')[0];
  if (!pathname.startsWith('/api/anime')) return false;
  if (pathname === '/api/anime/admin' || pathname.startsWith('/api/anime/admin/')) return false;
  if (pathname === '/api/anime') return true;
  if (pathname === '/api/anime/home') return true;
  if (pathname.startsWith('/api/anime/search/')) return true;
  // Public detail lookup: /api/anime/:animeId (single segment).
  return /^\/api\/anime\/[^/]+$/.test(pathname);
}

function shouldInvalidateCacheAfterMutation(path) {
  const pathname = String(path || '').split('?')[0];
  return pathname.startsWith('/api/anime')
    || pathname.startsWith('/api/videos')
    || pathname.startsWith('/api/video-import')
    || pathname.startsWith('/api/discovery')
    || pathname.startsWith('/api/admin');
}

export function saveAuthSession({ token, user }) {
  localStorage.setItem('zenova_token', token);
  localStorage.setItem('zenova_user', JSON.stringify(user));
  invalidateResponseCache();
  notifyAuthChange();
}

export function clearAuthSession() {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('zenova_token');
    localStorage.removeItem('zenova_user');
  }
  invalidateResponseCache();
  notifyAuthChange();
}

/**
 * Fetch JSON from the backend.
 * Rejects on non-2xx responses so callers can show an error instead of
 * rendering an empty catalogue.
 */
export async function apiRequest(path, options = {}) {
  const url = `${API_BASE_URL}${path}`;
  const headers = { ...options.headers };
  const token = typeof localStorage !== 'undefined' && localStorage.getItem('zenova_token');

  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      if (externalSignal?.aborted) {
        const abortError = new Error('Request was cancelled.');
        abortError.name = 'AbortError';
        throw abortError;
      }
      throw new Error('The request timed out. Check your connection and try again.');
    }
    throw new Error(`Cannot reach the Zenova API at ${API_BASE_URL}. Check your connection and try again.`);
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }

  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && token && localStorage.getItem('zenova_token') === token) {
      clearAuthSession();
    }
    const error = new Error(data?.message || `Request failed (${response.status}) for ${path}`);
    error.status = response.status;
    if (data?.code) error.code = data.code;
    throw error;
  }

  return data;
}

export function apiGet(path) {
  const token = typeof localStorage !== 'undefined' && localStorage.getItem('zenova_token');
  const cacheable = isCacheableGetPath(path);
  const requestKey = `${path}:${token || ''}`;

  if (cacheable) {
    // Return cached response if it is still fresh.
    const cached = getResponseCache.get(requestKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return Promise.resolve(cached.data);
    }
    // Stale entries are dropped before fetching again.
    if (cached) getResponseCache.delete(requestKey);
  }

  const pendingRequest = pendingGetRequests.get(requestKey);
  if (pendingRequest) return pendingRequest;

  const request = apiRequest(path).then((data) => {
    if (cacheable) {
      getResponseCache.set(requestKey, { data, timestamp: Date.now() });
    }
    return data;
  }).finally(() => pendingGetRequests.delete(requestKey));
  pendingGetRequests.set(requestKey, request);
  return request;
}

async function apiMutate(path, options) {
  const result = await apiRequest(path, options);
  if (shouldInvalidateCacheAfterMutation(path)) {
    invalidateResponseCache();
  }
  return result;
}

export { API_BASE_URL, AUTH_CHANGE_EVENT, invalidateResponseCache };
export function apiPost(path, body) {
  return apiMutate(path, { method: 'POST', body });
}

export function apiPut(path, body) {
  return apiMutate(path, { method: 'PUT', body });
}

export function apiPatch(path, body) {
  return apiMutate(path, { method: 'PATCH', body });
}

export function apiDelete(path) {
  return apiMutate(path, { method: 'DELETE' });
}
