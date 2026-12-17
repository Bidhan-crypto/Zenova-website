// Base URL of the Zenova Express backend (server/). Override with VITE_API_URL
// when the API is served from a different host than http://localhost:5000.
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const AUTH_CHANGE_EVENT = 'zenova-auth-change';
const pendingGetRequests = new Map();
// In-memory response cache for GET requests so back/forward navigation
// does not re-fetch data that was just loaded. Entries expire after 60s.
const getResponseCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

function notifyAuthChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new window.Event(AUTH_CHANGE_EVENT));
  }
}

export function saveAuthSession({ token, user }) {
  localStorage.setItem('zenova_token', token);
  localStorage.setItem('zenova_user', JSON.stringify(user));
  notifyAuthChange();
}

export function clearAuthSession() {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('zenova_token');
    localStorage.removeItem('zenova_user');
  }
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
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (error) {
    throw new Error(
      `Cannot reach the Zenova API at ${API_BASE_URL}. Is the backend running on port 5000?`
    );
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && token && localStorage.getItem('zenova_token') === token) {
      clearAuthSession();
    }
    throw new Error(data?.message || `Request failed (${response.status}) for ${path}`);
  }

  return data;
}

export function apiGet(path) {
  const token = typeof localStorage !== 'undefined' && localStorage.getItem('zenova_token');
  const requestKey = `${path}:${token || ''}`;

  // Return cached response if it is still fresh.
  const cached = getResponseCache.get(requestKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return Promise.resolve(cached.data);
  }
  // Stale entries are dropped before fetching again.
  if (cached) getResponseCache.delete(requestKey);

  const pendingRequest = pendingGetRequests.get(requestKey);
  if (pendingRequest) return pendingRequest;

  const request = apiRequest(path).then((data) => {
    getResponseCache.set(requestKey, { data, timestamp: Date.now() });
    return data;
  }).finally(() => pendingGetRequests.delete(requestKey));
  pendingGetRequests.set(requestKey, request);
  return request;
}

export { API_BASE_URL, AUTH_CHANGE_EVENT };
export function apiPost(path, body) {
  return apiRequest(path, { method: 'POST', body });
}

export function apiPut(path, body) {
  return apiRequest(path, { method: 'PUT', body });
}

export function apiPatch(path, body) {
  return apiRequest(path, { method: 'PATCH', body });
}

export function apiDelete(path) {
  return apiRequest(path, { method: 'DELETE' });
}
