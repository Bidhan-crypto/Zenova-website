import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Facebook,
  History,
  Link2,
  ListVideo,
  PlayCircle,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { API_BASE_URL, apiGet, apiPost, apiPatch, apiDelete } from '../services/api.js';
import { PageLoader } from '../components/ui/Feedback.jsx';
import { languageLabel } from '../utils/anime.js';

const LANGUAGE_OPTIONS = [
  ['hi', 'Hindi'],
  ['ja', 'Japanese'],
  ['en', 'English'],
  ['te', 'Telugu'],
  ['ta', 'Tamil'],
  ['ml', 'Malayalam'],
  ['bn', 'Bengali'],
  ['kn', 'Kannada'],
  ['mr', 'Marathi'],
];

const TABS = [
  { id: 'import', label: 'Import Video' },
  { id: 'bulk', label: 'Bulk Playlist Import' },
  { id: 'imported', label: 'Imported Videos' },
  { id: 'history', label: 'Import History' },
  { id: 'failed', label: 'Failed Imports' },
];

function formatDuration(totalSeconds) {
  const seconds = Number(totalSeconds) || 0;
  if (!seconds) return 'Unknown';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function StatusChip({ status }) {
  const normalized = String(status || '').toUpperCase();
  const tone = normalized === 'SUCCESS'
    ? 'zn-badge-soft zn-importer-status-success'
    : normalized === 'FAILED' || normalized === 'UNAVAILABLE'
      ? 'zn-badge-soft zn-importer-status-danger'
      : normalized === 'DUPLICATE'
        ? 'zn-badge-soft zn-importer-status-warn'
        : 'zn-badge-soft';
  return <span className={tone}>{normalized || 'PENDING'}</span>;
}

async function importRequest(path, body) {
  const token = localStorage.getItem('zenova_token');
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120000);
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (requestError) {
    if (requestError?.name === 'AbortError') {
      throw new Error('The importer request timed out. Check your connection and try again.');
    }
    throw new Error('Cannot reach the Zenova API. Check your connection and try again.');
  } finally {
    clearTimeout(timeoutId);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.message || `Request failed (${response.status})`);
    error.code = data?.code || '';
    error.existing = data?.existing || null;
    error.availableSeasons = data?.availableSeasons || null;
    error.status = response.status;
    throw error;
  }
  return data;
}

function parsePositiveInteger(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) return NaN;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : NaN;
}

function watchPathFor(attempt) {
  if (attempt?.animeSlug && attempt?.seasonNumber && attempt?.episodeNumber) {
    return `/watch/${attempt.animeSlug}/${attempt.seasonNumber}/${attempt.episodeNumber}`;
  }
  return '';
}

function AttemptTable({ attempts, showRetry = false, showImporter = false, onRetry, onRemove, busyId }) {
  if (!attempts.length) {
    return <p className="zn-muted">No records match these filters yet.</p>;
  }
  return (
    <div className="zn-importer-table-wrap">
      <table className="zn-importer-table">
        <thead>
          <tr>
            <th>Video</th>
            <th>Anime</th>
            <th>Episode</th>
            <th>Language</th>
            <th>Source</th>
            <th>Imported by</th>
            <th>Date</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {attempts.map((attempt) => (
            <tr key={attempt._id}>
              <td>
                <span className="zn-importer-cell-video">
                  {attempt.thumbnailUrl || attempt.videoRef?.thumbnailUrl ? <img src={attempt.thumbnailUrl || attempt.videoRef.thumbnailUrl} alt="" loading="lazy" width={46} height={46} /> : null}
                  <span>
                    <strong>{attempt.title || attempt.externalVideoId || 'Unknown video'}</strong>
                    {attempt.errorMessage ? <small>{attempt.errorMessage}</small> : null}
                  </span>
                </span>
              </td>
              <td>{attempt.animeTitle || attempt.animeSlug || '—'}</td>
              <td>{attempt.seasonNumber && attempt.episodeNumber ? `S${attempt.seasonNumber} E${attempt.episodeNumber}` : '—'}</td>
              <td>{languageLabel(attempt.language || '') || attempt.language || '—'}</td>
              <td>{attempt.provider === 'facebook' ? 'Facebook' : attempt.provider === 'external' ? 'External' : 'YouTube'}</td>
              <td>{attempt.importedByUsername || '—'}</td>
              <td>{formatDate(attempt.createdAt)}</td>
              <td><StatusChip status={attempt.status} /></td>
              <td>
                <span className="zn-importer-row-actions">
                  {watchPathFor(attempt) ? (
                    <Link to={watchPathFor(attempt)} className="zn-btn zn-btn-secondary zn-btn-sm">Watch</Link>
                  ) : null}
                  {showRetry ? (
                    <button
                      type="button"
                      className="zn-btn zn-btn-secondary zn-btn-sm"
                      disabled={busyId === attempt._id}
                      onClick={() => onRetry?.(attempt)}
                    >
                      <RefreshCw size={14} aria-hidden="true" /> Retry
                    </button>
                  ) : null}
                  {showImporter ? (
                    <button
                      type="button"
                      className="zn-btn zn-btn-danger zn-btn-sm"
                      disabled={busyId === attempt._id}
                      onClick={() => onRemove?.(attempt)}
                    >
                      <Trash2 size={14} aria-hidden="true" /> Remove
                    </button>
                  ) : null}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AttemptList({ fixedStatus, showRetry = false, canRemove = false, emptyNote }) {
  const [attempts, setAttempts] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [filters, setFilters] = useState({ provider: '', status: fixedStatus || '', anime: '', from: '', to: '' });
  const [applied, setApplied] = useState(filters);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
        ...(applied.provider ? { provider: applied.provider } : {}),
        ...(applied.status ? { status: applied.status } : {}),
        ...(applied.anime ? { anime: applied.anime } : {}),
        ...(applied.from ? { from: applied.from } : {}),
        ...(applied.to ? { to: applied.to } : {}),
      });
      const endpoint = fixedStatus === 'FAILED-ONLY' ? '/api/video-import/failed' : '/api/video-import/history';
      const data = await apiGet(`${endpoint}?${params}`);
      setAttempts(data.attempts || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [page, applied, fixedStatus]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRetry = async (attempt) => {
    setBusyId(attempt._id);
    setError('');
    setNotice('');
    try {
      const result = await importRequest('/api/video-import/retry', { attemptId: attempt._id });
      setNotice(`Retry succeeded. ${result.watchPath ? 'The episode is now live.' : ''}`);
      await load();
    } catch (requestError) {
      setError(`${requestError.message}${requestError.code === 'RETRY_UNAVAILABLE' ? ' Fetch the URL again in Import Video instead.' : ''}`);
    } finally {
      setBusyId('');
    }
  };

  const handleRemove = async (attempt) => {
    const videoKey = attempt.provider === 'facebook'
      ? `facebook:${attempt.externalVideoId}`
      : attempt.externalVideoId;
    if (!window.confirm(`Remove "${attempt.title || attempt.externalVideoId}" from Zenova? This also unlinks its episode.`)) return;
    setBusyId(attempt._id);
    setError('');
    setNotice('');
    try {
      await apiDelete(`/api/video-import/records/${encodeURIComponent(videoKey)}`);
      setNotice('Imported record removed.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyId('');
    }
  };

  return (
    <div>
      {!fixedStatus || fixedStatus !== 'SUCCESS' ? (
        <div className="zn-importer-filters">
          <select className="zn-input" aria-label="Filter by platform" value={filters.provider} onChange={(e) => setFilters({ ...filters, provider: e.target.value })}>
            <option value="">All platforms</option>
            <option value="youtube">YouTube</option>
            <option value="facebook">Facebook</option>
            <option value="external">External watch page</option>
          </select>
          {fixedStatus !== 'FAILED-ONLY' ? (
            <select className="zn-input" aria-label="Filter by status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
              <option value="">All statuses</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="FAILED">FAILED</option>
              <option value="DUPLICATE">DUPLICATE</option>
              <option value="PENDING_REVIEW">PENDING REVIEW</option>
              <option value="UNAVAILABLE">UNAVAILABLE</option>
            </select>
          ) : null}
          <input className="zn-input" aria-label="Filter by anime" placeholder="Anime title contains…" value={filters.anime} onChange={(e) => setFilters({ ...filters, anime: e.target.value })} />
          <input className="zn-input" aria-label="From date" type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
          <input className="zn-input" aria-label="To date" type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
          <button
            type="button"
            className="zn-btn zn-btn-secondary"
            onClick={() => { setPage(1); setApplied(filters); }}
          >
            Apply filters
          </button>
        </div>
      ) : null}

      {error ? <p className="zn-inline-alert" role="alert">{error}</p> : null}
      {notice ? <p className="zn-inline-success" role="status">{notice}</p> : null}
      {loading ? <PageLoader label="Loading import records..." /> : (
        <>
          <p className="zn-muted zn-importer-count">{total} record{total === 1 ? '' : 's'}{emptyNote ? ` — ${emptyNote}` : ''}</p>
          <AttemptTable
            attempts={attempts}
            showRetry={showRetry}
            showImporter={canRemove}
            onRetry={handleRetry}
            onRemove={handleRemove}
            busyId={busyId}
          />
          {pages > 1 ? (
            <div className="zn-importer-pagination">
              <button type="button" className="zn-btn zn-btn-secondary zn-btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span>Page {page} of {pages}</span>
              <button type="button" className="zn-btn zn-btn-secondary zn-btn-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function SourcesPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [channelForm, setChannelForm] = useState({
    channelId: '', channelName: '', territory: 'IN', permittedContent: 'Episodes',
    rightsVerificationStatus: 'pending', active: true, permissionExpiresAt: '', uploadsPlaylistId: '',
  });

  const load = useCallback(async () => {
    try {
      setData(await apiGet('/api/video-import/sources'));
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveChannel = async (event) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await apiPost('/api/video-import/sources/youtube', channelForm);
      setNotice('Trusted YouTube source saved.');
      setChannelForm({ channelId: '', channelName: '', territory: 'IN', permittedContent: 'Episodes', rightsVerificationStatus: 'pending', active: true, permissionExpiresAt: '', uploadsPlaylistId: '' });
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally { setBusy(false); }
  };

  const patchChannel = async (channel, patch) => {
    setBusy(true); setError('');
    try {
      await apiPatch(`/api/video-import/sources/youtube/${encodeURIComponent(channel.channelId)}`, patch);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally { setBusy(false); }
  };

  const deleteChannel = async (channel) => {
    if (!window.confirm(`Remove trusted source "${channel.channelName}"?`)) return;
    setBusy(true); setError('');
    try {
      await apiDelete(`/api/video-import/sources/youtube/${encodeURIComponent(channel.channelId)}`);
      setNotice('Trusted source removed.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally { setBusy(false); }
  };

  if (!data && !error) return <PageLoader label="Loading integration settings..." />;

  return (
    <section className="zn-panel zn-admin-panel">
      <div className="zn-panel-head">
        <div>
          <p className="zn-eyebrow">Superadmin</p>
          <h2>Trusted sources &amp; integrations</h2>
        </div>
      </div>
      {error ? <p className="zn-inline-alert" role="alert">{error}</p> : null}
      {notice ? <p className="zn-inline-success" role="status">{notice}</p> : null}
      <div className="zn-importer-config-grid">
        <div className="zn-importer-config-card">
          <strong>YouTube Data API v3</strong>
          <span className={data.integrations.youtube.configured ? 'zn-importer-status-success-text' : 'zn-importer-status-danger-text'}>
            {data.integrations.youtube.configured ? 'Configured (YOUTUBE_API_KEY on server)' : 'Missing — set YOUTUBE_API_KEY in the server .env'}
          </span>
        </div>
        <div className="zn-importer-config-card">
          <strong>Facebook (Meta oEmbed)</strong>
          <span className="zn-importer-status-success-text">Metadata retrieval only</span>
          <small>{data.integrations.facebook.note} oEmbed does not confirm playback or embedding permission.</small>
        </div>
      </div>
      <p className="zn-muted">
        API credentials are never shown here or sent to the browser. YouTube credentials remain server-side.
      </p>

      <h3 className="zn-importer-subhead">Trusted YouTube channels</h3>
      {data.channels.length ? (
        <div className="zn-admin-scroll">
          {data.channels.map((channel) => (
            <div key={channel._id} className="zn-importer-source-row">
              <span>
                <strong>{channel.channelName}</strong>
                <small>{channel.channelId} · {channel.territory} · {channel.permittedContent}</small>
              </span>
              <select
                className="zn-input"
                aria-label={`Rights status for ${channel.channelName}`}
                value={channel.rightsVerificationStatus}
                disabled={busy}
                onChange={(e) => patchChannel(channel, { rightsVerificationStatus: e.target.value })}
              >
                <option value="pending">Pending</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
              </select>
              <label className="zn-importer-inline-check">
                <input type="checkbox" checked={Boolean(channel.active)} disabled={busy} onChange={(e) => patchChannel(channel, { active: e.target.checked })} />
                Active
              </label>
              <button type="button" className="zn-btn zn-btn-danger zn-btn-sm" disabled={busy} onClick={() => deleteChannel(channel)}>
                <Trash2 size={14} aria-hidden="true" /> Remove
              </button>
            </div>
          ))}
        </div>
      ) : <p className="zn-muted">No trusted channels configured yet. Channels added here are also used by Auto Discovery.</p>}

      <form onSubmit={saveChannel} className="zn-admin-form">
        <input aria-label="YouTube channel ID" required placeholder="Channel ID (UC…)" className="zn-input" value={channelForm.channelId} onChange={(e) => setChannelForm({ ...channelForm, channelId: e.target.value })} />
        <input aria-label="Channel name" required placeholder="Channel name" className="zn-input" value={channelForm.channelName} onChange={(e) => setChannelForm({ ...channelForm, channelName: e.target.value })} />
        <input aria-label="Territory" required placeholder="Territory (e.g. IN)" className="zn-input" value={channelForm.territory} onChange={(e) => setChannelForm({ ...channelForm, territory: e.target.value })} />
        <input aria-label="Permitted content" required placeholder="Permitted content (e.g. Episodes)" className="zn-input" value={channelForm.permittedContent} onChange={(e) => setChannelForm({ ...channelForm, permittedContent: e.target.value })} />
        <input aria-label="Uploads playlist ID" placeholder="Uploads playlist ID (optional)" className="zn-input" value={channelForm.uploadsPlaylistId} onChange={(e) => setChannelForm({ ...channelForm, uploadsPlaylistId: e.target.value })} />
        <input aria-label="Permission expires" type="date" className="zn-input" value={channelForm.permissionExpiresAt} onChange={(e) => setChannelForm({ ...channelForm, permissionExpiresAt: e.target.value })} />
        <select aria-label="Rights verification" className="zn-input" value={channelForm.rightsVerificationStatus} onChange={(e) => setChannelForm({ ...channelForm, rightsVerificationStatus: e.target.value })}>
          <option value="pending">Rights: Pending</option>
          <option value="verified">Rights: Verified</option>
          <option value="rejected">Rights: Rejected</option>
        </select>
        <button type="submit" className="zn-btn zn-btn-primary" disabled={busy}>Save source</button>
      </form>
    </section>
  );
}

function VideoImporterPage() {
  const { user } = useAuth();
  const isSuperadmin = user?.role === 'SUPERADMIN';
  const [tab, setTab] = useState('import');
  const [config, setConfig] = useState({ youtubeConfigured: false, facebookConfigured: false });

  // Single-video import state
  const [url, setUrl] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [preview, setPreview] = useState(null);
  const [facebookPlaybackStatus, setFacebookPlaybackStatus] = useState('unknown');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState(null);
  const [importSuccess, setImportSuccess] = useState(null);

  // Manual entry for missing season/episode/language
  const [manualSeasonNumber, setManualSeasonNumber] = useState('');
  const [manualEpisodeNumber, setManualEpisodeNumber] = useState('');
  const [manualAnimeTitle, setManualAnimeTitle] = useState('');
  const [manualLanguage, setManualLanguage] = useState('hi');

  // Bulk playlist state
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [playlistError, setPlaylistError] = useState('');
  const [playlistData, setPlaylistData] = useState(null);
  const [rowEdits, setRowEdits] = useState({});
  const [rowResults, setRowResults] = useState({});
  const [bulkProgress, setBulkProgress] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState({ authorization: false, identity: false, content: false });
  const [externalConfirm, setExternalConfirm] = useState({ authorization: false, embed: false });
  // Synchronous guards prevent a rapid double click from dispatching the same
  // provider fetch or save twice before React re-renders the disabled buttons.
  const fetchInFlightRef = useRef(false);
  const importInFlightRef = useRef(false);
  const playlistInFlightRef = useRef(false);
  const bulkInFlightRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    apiGet('/api/video-import/config').then((data) => { if (!cancelled) setConfig(data); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!preview) {
      setManualSeasonNumber('');
      setManualEpisodeNumber('');
      setManualAnimeTitle('');
      setManualLanguage('hi');
      setExternalConfirm({ authorization: false, embed: false });
      setFacebookPlaybackStatus('unknown');
      return;
    }
    const detected = preview.identification || {};
    setFacebookPlaybackStatus(
      preview.video?.provider === 'facebook' && preview.video.playbackStatus === 'unavailable'
        ? 'unavailable'
        : 'unknown'
    );
    setManualSeasonNumber(detected.seasonNumber != null ? String(detected.seasonNumber) : '');
    setManualEpisodeNumber(detected.episodeNumber != null ? String(detected.episodeNumber) : '');
    setManualAnimeTitle(detected.animeTitle || detected.matchedAnime?.name || '');
    setManualLanguage(LANGUAGE_OPTIONS.some(([code]) => code === detected.language) ? detected.language : 'hi');
  }, [preview]);

  const handleFetch = async (event) => {
    event.preventDefault();
    if (fetching || importing || fetchInFlightRef.current) return;
    const targetUrl = url.trim();
    if (!targetUrl) {
      setFetchError('Paste a YouTube, Facebook or authorized external watch-page URL first.');
      return;
    }
    fetchInFlightRef.current = true;
    setFetching(true);
    setFetchError('');
    setPreview(null);
    setImportError(null);
    setImportSuccess(null);
    try {
      const data = await apiPost('/api/video-import/fetch', { url: targetUrl });
      setPreview(data);
    } catch (requestError) {
      setFetchError(requestError.message);
    } finally {
      fetchInFlightRef.current = false;
      setFetching(false);
    }
  };

  const handleImport = async (event) => {
    event.preventDefault();
    if (importing || fetching || importSuccess || importInFlightRef.current || !preview?.video) return;
    const videoMeta = preview.video;
    const animeTitle = manualAnimeTitle.trim();
    const seasonNumber = parsePositiveInteger(manualSeasonNumber);
    const episodeNumber = parsePositiveInteger(manualEpisodeNumber);
    const language = LANGUAGE_OPTIONS.some(([code]) => code === manualLanguage) ? manualLanguage : '';

    if (Number.isNaN(seasonNumber) || Number.isNaN(episodeNumber)) {
      setImportError(new Error('Season and episode numbers must be positive whole numbers.'));
      return;
    }
    if (videoMeta.provider === 'facebook' || videoMeta.provider === 'external') {
      const missing = [
        !animeTitle && 'anime',
        seasonNumber == null && 'season',
        episodeNumber == null && 'episode',
        !language && 'language',
      ].filter(Boolean);
      if (missing.length) {
        setImportError(new Error(`${videoMeta.provider === 'facebook' ? 'Facebook videos' : 'External watch pages'} require the anime, season, episode number and language. Missing: ${missing.join(', ')}.`));
        return;
      }
    }
    if (videoMeta.provider === 'external' && (!externalConfirm.authorization || !externalConfirm.embed)) {
      setImportError(new Error('Confirm source authorization and embed permission before importing this external watch page.'));
      return;
    }

    importInFlightRef.current = true;
    setImporting(true);
    setImportError(null);
    setImportSuccess(null);
    try {
      const result = await importRequest('/api/video-import/import', {
        provider: videoMeta.provider,
        externalVideoId: videoMeta.externalVideoId,
        sourceUrl: videoMeta.sourceUrl,
        animeTitle,
        ...(seasonNumber != null ? { seasonNumber } : {}),
        ...(episodeNumber != null ? { episodeNumber } : {}),
        ...(language ? { language } : {}),
        videoTitle: videoMeta.title || '',
        ...(videoMeta.provider === 'facebook'
          ? { playbackConfirmed: facebookPlaybackStatus === 'available' }
          : {}),
        ...(videoMeta.provider === 'external'
          ? { authorizationConfirmed: externalConfirm.authorization, embedConfirmed: externalConfirm.embed }
          : {}),
      });
      setImportSuccess(result);
    } catch (requestError) {
      setImportError(requestError);
    } finally {
      importInFlightRef.current = false;
      setImporting(false);
    }
  };

  const handleFetchPlaylist = async (event) => {
    event.preventDefault();
    if (playlistBusy || bulkBusy || playlistInFlightRef.current) return;
    const targetUrl = playlistUrl.trim();
    if (!targetUrl) {
      setPlaylistError('Paste a YouTube playlist URL first.');
      return;
    }
    playlistInFlightRef.current = true;
    setPlaylistBusy(true);
    setPlaylistError('');
    setPlaylistData(null);
    setRowEdits({});
    setRowResults({});
    setBulkProgress('');
    try {
      const data = await apiPost('/api/video-import/playlist', { url: targetUrl });
      setPlaylistData(data);
      const edits = {};
      for (const video of data.videos || []) {
        edits[video.externalVideoId] = {
          selected: !video.duplicate,
          seasonNumber: video.identification?.seasonNumber ?? 1,
          episodeNumber: video.identification?.episodeNumber ?? '',
          language: LANGUAGE_OPTIONS.some(([code]) => code === video.identification?.language)
            ? video.identification.language
            : 'hi',
        };
      }
      setRowEdits(edits);
    } catch (requestError) {
      setPlaylistError(requestError.message);
    } finally {
      playlistInFlightRef.current = false;
      setPlaylistBusy(false);
    }
  };

  const updateRowEdit = (videoId, patch) => {
    setRowEdits((current) => ({ ...current, [videoId]: { ...current[videoId], ...patch } }));
  };

  const runBulkImport = async (onlyFailed = false) => {
    if (!playlistData || bulkBusy || playlistBusy || bulkInFlightRef.current) return;
    if (!bulkConfirm.authorization || !bulkConfirm.identity || !bulkConfirm.content) {
      setPlaylistError('Confirm source authorization, identity verification and content review before importing.');
      return;
    }
    const targets = playlistData.videos.filter((video) => {
      const edit = rowEdits[video.externalVideoId];
      if (!edit?.selected && !onlyFailed) return false;
      if (onlyFailed) return rowResults[video.externalVideoId]?.status === 'FAILED';
      return true;
    });
    if (!targets.length) {
      setPlaylistError(onlyFailed ? 'No failed rows to retry. Import selected videos first.' : 'Select at least one video to import.');
      return;
    }
    const invalidTargets = [];
    const prepared = targets.map((video) => {
      const edit = rowEdits[video.externalVideoId] || {};
      const seasonNumber = parsePositiveInteger(edit.seasonNumber);
      const episodeNumber = parsePositiveInteger(edit.episodeNumber);
      const language = LANGUAGE_OPTIONS.some(([code]) => code === edit.language) ? edit.language : 'hi';
      if (seasonNumber == null || Number.isNaN(seasonNumber) || episodeNumber == null || Number.isNaN(episodeNumber)) {
        invalidTargets.push(video.title || video.externalVideoId);
      }
      const matched = video.identification?.matchedAnime;
      return {
        provider: video.provider,
        externalVideoId: video.externalVideoId,
        sourceUrl: video.sourceUrl,
        videoTitle: video.title,
        animeId: matched?.animeId || undefined,
        createAnime: !matched,
        animeTitle: matched?.name || video.identification?.animeTitle || '',
        seasonNumber,
        episodeNumber,
        episodeTitle: video.identification?.episodeTitle || '',
        language,
        description: video.description || '',
        thumbnailUrl: video.thumbnailUrl || '',
        authorizationConfirmed: bulkConfirm.authorization,
        identityConfirmed: bulkConfirm.identity,
        contentReviewed: bulkConfirm.content,
        embedConfirmed: true,
        confirmCreateSeason: true,
      };
    });
    if (invalidTargets.length) {
      setPlaylistError(`Enter valid season and episode numbers for: ${invalidTargets.slice(0, 3).join(', ')}${invalidTargets.length > 3 ? '…' : ''}`);
      return;
    }
    bulkInFlightRef.current = true;
    setBulkBusy(true);
    setPlaylistError('');
    setBulkProgress(`Saving 0 of ${targets.length}…`);
    let done = 0;
    let failedCount = 0;
    try {
      for (let i = 0; i < prepared.length; i += 10) {
        const chunk = prepared.slice(i, i + 10);
        const data = await importRequest('/api/video-import/import-batch', { items: chunk });
        for (const result of data.results || []) {
          if (result.status === 'FAILED') failedCount += 1;
        }
        setRowResults((current) => {
          const next = { ...current };
          for (const result of data.results || []) {
            next[result.externalVideoId] = result;
          }
          return next;
        });
        done += chunk.length;
        setBulkProgress(`Saving ${done} of ${targets.length}…`);
      }
      setBulkProgress(`Completed — saved ${Math.max(0, targets.length - failedCount)} of ${targets.length} video${targets.length === 1 ? '' : 's'}.`);
    } catch (requestError) {
      setPlaylistError(requestError.message);
      setBulkProgress(done ? `Stopped after saving ${done} of ${targets.length}.` : 'Saving failed.');
    } finally {
      bulkInFlightRef.current = false;
      setBulkBusy(false);
    }
  };

  const video = preview?.video;
  const identification = preview?.identification;
  const duplicate = preview?.duplicate;
  const playbackStatus = video?.provider === 'facebook'
    ? (video.playbackStatus === 'unavailable' ? 'unavailable' : facebookPlaybackStatus)
    : video?.playbackStatus;
  const identityComplete = Boolean(
    identification?.matchedAnime
    && Number.isInteger(identification.seasonNumber)
    && identification.seasonNumber >= 1
    && Number.isInteger(identification.episodeNumber)
    && identification.episodeNumber >= 1
  );
  // A missing thumbnail/duration never blocks import. Facebook playback stays
  // unknown until an administrator tests the preview or marks it unavailable.
  const canAddVideo = Boolean(
    video
    && !duplicate
    && playbackStatus !== 'unavailable'
  );

  return (
    <div className="zn-page">
      <header className="zn-page-header">
        <div>
          <p className="zn-eyebrow">Studio</p>
          <h1 className="zn-page-title">Video Importer</h1>
          <p className="zn-page-description">
            Paste a YouTube or Facebook video URL, click Fetch, then add it to Zenova. Everything is identified automatically.
          </p>
        </div>
        <div className="zn-importer-config-badges">
          <span className={config.youtubeConfigured ? 'zn-badge zn-badge-soft zn-importer-status-success' : 'zn-badge zn-badge-soft zn-importer-status-warn'}>
            YouTube API {config.youtubeConfigured ? 'configured' : 'not configured'}
          </span>
          <span className="zn-badge zn-badge-soft">
            Facebook metadata via oEmbed
          </span>
        </div>
      </header>

      <div className="zn-importer-tabs" role="tablist" aria-label="Video importer sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`zn-importer-tab${tab === item.id ? ' is-active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'import' ? (
        <>
          <section className="zn-panel">
            <div className="zn-panel-head">
              <div>
                <p className="zn-eyebrow">Step 1</p>
                <h2><Link2 size={18} aria-hidden="true" /> Import Video</h2>
              </div>
            </div>
            <form onSubmit={handleFetch} className="zn-importer-url-row">
              <input
                aria-label="Video URL"
                className="zn-input"
                placeholder="Paste a YouTube, Facebook or authorized external watch-page URL…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
              <button type="submit" className="zn-btn zn-btn-primary" disabled={fetching || importing}>
                <Search size={16} aria-hidden="true" /> {fetching ? 'Fetching…' : 'Fetch'}
              </button>
            </form>
            <p className="zn-muted">
              YouTube: watch, youtu.be, embed, shorts or live links. Facebook: public watch or /videos/ links.
              External watch pages are accepted only for domains configured and authorized by an administrator. Private, deleted or non-embeddable sources are reported honestly — nothing is bypassed.
            </p>
            {fetchError ? <p className="zn-inline-alert" role="alert">{fetchError}</p> : null}
            {fetching ? <PageLoader label="Fetching video information..." /> : null}
          </section>

          {video ? (
            <>
              <section className="zn-panel zn-admin-panel">
                <div className="zn-panel-head">
                  <div>
                    <p className="zn-eyebrow">Step 2 — Automatic preview</p>
                    <h2>{video.title || 'Untitled video'}</h2>
                  </div>
                  <span className="zn-importer-config-badges">
                    <span className="zn-badge zn-badge-soft">
                      {video.provider === 'facebook' ? <Facebook size={14} aria-hidden="true" /> : <PlayCircle size={14} aria-hidden="true" />}
                      {video.provider === 'facebook' ? ' Facebook' : video.provider === 'external' ? ` External · ${video.sourceDomain || 'watch page'}` : ' YouTube'}
                    </span>
                    <span
                      className={`zn-badge zn-badge-soft ${
                        importSuccess
                          ? 'zn-importer-status-success'
                          : importing
                            ? 'zn-importer-status-warn'
                            : 'zn-badge-soft'
                      }`}
                    >
                      {importSuccess ? 'Completed' : importing ? 'Saving…' : 'Ready to save'}
                    </span>
                  </span>
                </div>

                {duplicate ? (
                  <p className="zn-admin-warning" role="alert">
                    <strong>THIS VIDEO HAS ALREADY BEEN ADDED</strong> to {duplicate.animeName} · Season {duplicate.seasonNumber} · Episode {duplicate.episodeNumber}.{' '}
                    <Link to={`/watch/${duplicate.animeId}/${duplicate.seasonNumber}/${duplicate.episodeNumber}`}>View existing episode</Link>
                  </p>
                ) : null}
                {video.metadataStatus === 'unavailable' ? (
                  <p className="zn-admin-warning" role="alert">
                    <AlertTriangle size={15} aria-hidden="true" /> {video.metadataReason || 'Facebook metadata could not be retrieved. Playback status is checked separately.'}
                  </p>
                ) : null}
                {video.provider === 'facebook' && video.metadataStatus !== 'unavailable' && video.missingMetadataFields?.length ? (
                  <p className="zn-admin-warning">
                    Optional Facebook details unavailable: {video.missingMetadataFields.join(', ')}. Import is still allowed — missing duration stays Unknown and the thumbnail falls back to Zenova’s default when saved.
                  </p>
                ) : null}
                {(video.warnings || []).map((warning) => (
                  <p key={warning} className="zn-admin-warning" role="alert">{warning}</p>
                ))}

                <div className="zn-importer-preview-grid">
                  <div className="zn-importer-media">
                    {video.thumbnailUrl ? (
                      <img className="zn-importer-thumb" src={video.thumbnailUrl} alt="" loading="lazy" width={160} height={90} />
                    ) : (
                      <span className="zn-importer-thumb zn-importer-thumb-empty"><PlayCircle size={28} /></span>
                    )}
                    <div className="zn-player-frame zn-importer-player">
                      {video.provider === 'facebook' && playbackStatus === 'unavailable' ? (
                        <div className="zn-player-empty" role="alert">
                          <span className="zn-player-empty-icon" aria-hidden="true"><AlertTriangle size={26} /></span>
                          <h3>Facebook refused playback</h3>
                          <p>{video.playbackStatus === 'unavailable'
                            ? video.playbackReason || 'This video cannot be played in Zenova’s Facebook embed.'
                            : 'You marked this Facebook preview as unavailable.'}</p>
                        </div>
                      ) : (
                        <iframe
                          className="zn-player-iframe is-loaded"
                          style={{ opacity: 1 }}
                          src={video.embedReference}
                          title={`${video.title || 'Video'} preview`}
                          loading="lazy"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          referrerPolicy="strict-origin-when-cross-origin"
                          allowFullScreen
                        />
                      )}
                    </div>
                    {video.provider === 'facebook' ? (
                      <div className="zn-importer-fb-playback" aria-live="polite">
                        <p
                          className={playbackStatus === 'unavailable' ? 'zn-admin-warning' : 'zn-muted'}
                          role={playbackStatus === 'unavailable' ? 'alert' : 'status'}
                        >
                          {playbackStatus === 'unavailable'
                            ? 'Facebook playback is unavailable in Zenova.'
                            : playbackStatus === 'available'
                              ? 'Playback manually confirmed after testing the preview.'
                              : 'Metadata retrieved — playback not verified. If Facebook refuses the preview, playback is unavailable in Zenova.'}
                        </p>
                        {video.playbackStatus !== 'unavailable' ? (
                          <div className="zn-importer-fb-playback-checks">
                            <label className="zn-importer-inline-check">
                              <input
                                type="checkbox"
                                checked={playbackStatus === 'available'}
                                disabled={importing || Boolean(importSuccess)}
                                onChange={(event) => setFacebookPlaybackStatus(event.target.checked ? 'available' : 'unknown')}
                              />
                              I watched the preview play successfully
                            </label>
                            <label className="zn-importer-inline-check">
                              <input
                                type="checkbox"
                                checked={playbackStatus === 'unavailable'}
                                disabled={importing || Boolean(importSuccess)}
                                onChange={(event) => setFacebookPlaybackStatus(event.target.checked ? 'unavailable' : 'unknown')}
                              />
                              Facebook refused playback
                            </label>
                          </div>
                        ) : null}
                        <a href={video.sourceUrl} target="_blank" rel="noreferrer">
                          Watch original video on Facebook
                        </a>
                      </div>
                    ) : null}
                  </div>
                  <dl className="zn-importer-facts">
                    <div><dt>Channel / Page</dt><dd>{video.channelTitle || 'Not detected'}</dd></div>
                    <div><dt>Description</dt><dd>{video.description || 'Not detected'}</dd></div>
                    <div><dt>Duration</dt><dd>{formatDuration(video.durationSeconds)}</dd></div>
                    <div><dt>Published</dt><dd>{formatDate(video.publishedAt)}</dd></div>
                    <div><dt>Original URL</dt><dd><a href={video.sourceUrl} target="_blank" rel="noreferrer">{video.provider === 'facebook' ? 'Watch original video on Facebook' : video.sourceUrl}</a></dd></div>
                    <div><dt>Metadata</dt><dd>{video.metadataStatus === 'ok' ? 'Retrieved' : video.metadataStatus === 'partial' ? 'Partial' : 'Unavailable'}{video.metadataReason ? ` — ${video.metadataReason}` : ''}</dd></div>
                    {video.provider === 'facebook' ? (
                      <div><dt>Embed</dt><dd>{video.embedStatus === 'generated' ? 'Official Facebook embed URL generated; playback and permission are not confirmed' : 'Embed URL unavailable'}</dd></div>
                    ) : null}
                    <div><dt>Playback</dt><dd>{playbackStatus === 'available' ? 'Manually confirmed by an administrator after testing the preview' : playbackStatus === 'unknown' ? 'Metadata retrieved — playback not verified' : (video.playbackReason || 'Playback was marked unavailable after testing the preview')}</dd></div>
                    <div><dt>Source authorization</dt><dd>{video.provider === 'facebook' ? 'oEmbed retrieves metadata only; it does not verify playback or embedding permission' : preview.sourceAuthorization === 'authorized-channel' ? 'Verified channel in Zenova' : preview.sourceAuthorization === 'embed-domain-authorized' ? 'Administrator-approved embed domain' : 'Requires your confirmation'}</dd></div>
                    <div><dt>Detected anime</dt><dd>{identification?.animeTitle || 'Not detected'}</dd></div>
                    <div><dt>Detected episode</dt><dd>{identification?.episodeNumber ? `Season ${identification.seasonNumber ?? 1} · Episode ${identification.episodeNumber}` : 'Not detected — enter manually below'}</dd></div>
                    <div><dt>Detected language</dt><dd>{languageLabel(identification?.language || '') || 'Unknown'}</dd></div>
                    <div><dt>Match confidence</dt><dd>{identification?.matchedAnime ? `${identification.confidence} match with “${identification.matchedAnime.name}”` : video.provider === 'facebook' ? 'No existing Zenova anime matched' : 'No existing anime matched — will be created automatically'}</dd></div>
                  </dl>
                </div>

                {identification?.animeMetadata ? (
                  <div className="zn-importer-anime-meta">
                    <h3>Anime details (from {identification.animeMetadata.metadataProvider || 'external database'})</h3>
                    <div className="zn-importer-anime-meta-grid">
                      {identification.animeMetadata.posterUrl ? (
                        <img src={identification.animeMetadata.posterUrl} alt="" className="zn-importer-anime-poster" loading="lazy" width={80} height={120} />
                      ) : null}
                      <div className="zn-importer-anime-info">
                        <div><strong>Title:</strong> {identification.animeMetadata.name}</div>
                        {identification.animeMetadata.releaseYear && <div><strong>Release year:</strong> {identification.animeMetadata.releaseYear}</div>}
                        {identification.animeMetadata.totalEpisodes && <div><strong>Total episodes:</strong> {identification.animeMetadata.totalEpisodes}</div>}
                        {identification.animeMetadata.genres?.length && <div><strong>Genres:</strong> {identification.animeMetadata.genres.join(', ')}</div>}
                        {identification.animeMetadata.description && <div><strong>Description:</strong> {identification.animeMetadata.description}</div>}
                      </div>
                    </div>
                  </div>
                ) : null}

                {(identification?.reviewFlags || []).map((flag) => (
                  <p key={flag} className="zn-admin-warning">{flag}</p>
                ))}
              </section>

              {canAddVideo ? (
                <section className="zn-panel zn-admin-panel">
                  <div className="zn-panel-head">
                    <div>
                      <p className="zn-eyebrow">Step 3 — Add to Zenova</p>
                      <h2><Download size={18} aria-hidden="true" /> Import episode</h2>
                    </div>
                  </div>

                  <div className="zn-importer-import-details">
                    <div className="zn-importer-import-row">
                      <label className="zn-importer-import-label">Anime / Series</label>
                      <input
                        className="zn-input zn-importer-anime"
                        type="text"
                        placeholder="Anime name (e.g. Blue Box)"
                        value={manualAnimeTitle}
                        onChange={(e) => setManualAnimeTitle(e.target.value)}
                        required
                      />
                    </div>
                    <div className="zn-importer-import-row">
                      <label className="zn-importer-import-label">Season</label>
                      <input
                        className="zn-input zn-importer-num"
                        type="number"
                        min="1"
                        value={manualSeasonNumber}
                        onChange={(e) => setManualSeasonNumber(e.target.value)}
                        placeholder="e.g. 2"
                      />
                      <label className="zn-importer-import-label">Episode</label>
                      <input
                        className="zn-input zn-importer-num"
                        type="number"
                        min="1"
                        value={manualEpisodeNumber}
                        onChange={(e) => setManualEpisodeNumber(e.target.value)}
                        placeholder="e.g. 10"
                      />
                    </div>
                    <div className="zn-importer-import-row">
                      <label className="zn-importer-import-label">Language</label>
                      <select className="zn-input zn-importer-lang" value={manualLanguage} onChange={(e) => setManualLanguage(e.target.value)}>
                        <option value="hi">Hindi</option>
                        <option value="ja">Japanese</option>
                        <option value="en">English</option>
                        <option value="te">Telugu</option>
                        <option value="ta">Tamil</option>
                        <option value="ml">Malayalam</option>
                        <option value="bn">Bengali</option>
                        <option value="kn">Kannada</option>
                        <option value="mr">Marathi</option>
                      </select>
                    </div>
                    {video.provider === 'external' ? (
                      <div className="zn-importer-confirmations">
                        <label className="zn-importer-inline-check">
                          <input
                            type="checkbox"
                            checked={externalConfirm.authorization}
                            onChange={(event) => setExternalConfirm((current) => ({ ...current, authorization: event.target.checked }))}
                          />
                          I confirm Zenova has authorization to integrate this external source.
                        </label>
                        <label className="zn-importer-inline-check">
                          <input
                            type="checkbox"
                            checked={externalConfirm.embed}
                            onChange={(event) => setExternalConfirm((current) => ({ ...current, embed: event.target.checked }))}
                          />
                          The source documentation or provider terms explicitly permit embedding.
                        </label>
                      </div>
                    ) : null}
                  </div>

                  {importSuccess ? (
                    <p className="zn-inline-success" role="status">
                      <CheckCircle2 size={16} aria-hidden="true" /> {importSuccess.message}{' '}
                      {importSuccess.watchPath ? <Link to={importSuccess.watchPath}>Watch the episode</Link> : null}
                      {' · '}<Link to={`/anime/${importSuccess.animeId}`}>Open anime page</Link>
                    </p>
                  ) : null}
                  {importError ? (
                    <p className="zn-inline-alert" role="alert">
                      <XCircle size={16} aria-hidden="true" /> {importError.message}
                      {importError.code === 'DUPLICATE' && importError.existing ? (
                        <> <Link to={`/watch/${importError.existing.animeId}/${importError.existing.seasonNumber}/${importError.existing.episodeNumber}`}>View existing episode</Link></>
                      ) : null}
                    </p>
                  ) : null}

                  <button
                    type="button"
                    className="zn-btn zn-btn-primary"
                    disabled={importing || fetching || Boolean(importSuccess)}
                    onClick={handleImport}
                  >
                    <Download size={16} aria-hidden="true" /> {importing ? 'Saving to Zenova…' : importSuccess ? 'SAVED' : 'ADD TO ZENOVA'}
                  </button>
                  <p className="zn-muted">
                    {importing
                      ? 'Saving the anime, season and episode records…'
                      : 'Fetching only reads metadata. Zenova saves the anime, season and episode records when you click Add to Zenova. Edit the fields above to override auto-detection.'}
                  </p>
                </section>
              ) : null}

              {!duplicate && !canAddVideo ? (
                <section className="zn-panel zn-admin-panel">
                  <div className="zn-panel-head">
                    <div>
                      <p className="zn-eyebrow">Import requirements</p>
                      <h2>{playbackStatus === 'unavailable' ? 'Video not playable' : playbackStatus === 'unknown' ? 'Metadata retrieved — playback not verified' : 'Cannot add yet'}</h2>
                    </div>
                  </div>
                  <p className="zn-admin-warning" role="alert">
                    {playbackStatus === 'unavailable'
                      ? (video.playbackReason || 'Playback was marked unavailable after testing the preview.')
                      : 'This video cannot be added right now.'}
                    {video.provider === 'facebook' ? (
                      <> <a href={video.sourceUrl} target="_blank" rel="noreferrer">Watch original video on Facebook</a>.</>
                    ) : null}
                  </p>
                </section>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'bulk' ? (
        <section className="zn-panel">
          <div className="zn-panel-head">
            <div>
              <p className="zn-eyebrow">YouTube playlists</p>
              <h2><ListVideo size={18} aria-hidden="true" /> Bulk Playlist Import</h2>
            </div>
          </div>
          <form onSubmit={handleFetchPlaylist} className="zn-importer-url-row">
            <input
              aria-label="Playlist URL"
              className="zn-input"
              placeholder="Paste a YouTube playlist URL…"
              value={playlistUrl}
              onChange={(e) => setPlaylistUrl(e.target.value)}
              required
            />
            <button type="submit" className="zn-btn zn-btn-primary" disabled={playlistBusy || bulkBusy}>
              <Search size={16} aria-hidden="true" /> {playlistBusy ? 'Fetching…' : 'Fetch Playlist'}
            </button>
            <button type="button" className="zn-btn zn-btn-secondary" disabled={playlistBusy || bulkBusy || !playlistUrl.trim()} onClick={handleFetchPlaylist}>
              <RefreshCw size={15} aria-hidden="true" /> Refresh Results
            </button>
          </form>
          <p className="zn-muted">
            All accessible playlist pages are read with YouTube pagination (capped for quota safety). Correct any row before importing — missing episodes are never invented.
          </p>
          {playlistError ? <p className="zn-inline-alert" role="alert">{playlistError}</p> : null}
          {playlistBusy && !playlistData ? <PageLoader label="Fetching playlist videos..." /> : null}

          {playlistData ? (
            <>
              <p className="zn-importer-playlist-meta">
                <strong>{playlistData.playlist.title || 'Playlist'}</strong> · {playlistData.playlist.channelTitle || 'Unknown channel'} ·{' '}
                {playlistData.videos.length} video(s) fetched
                {playlistData.truncated ? ' (capped — narrow the playlist to import the rest)' : ''}
                {playlistData.unavailableIds?.length ? ` · ${playlistData.unavailableIds.length} unavailable/private skipped` : ''}
              </p>
              {playlistData.missingEpisodeNumbers?.length ? (
                <p className="zn-admin-warning" role="alert">
                  Missing episode numbers detected in this playlist: {playlistData.missingEpisodeNumbers.join(', ')}. These episodes are not in the playlist and will not be created.
                </p>
              ) : null}

              <div className="zn-importer-bulk-actions">
                <button type="button" className="zn-btn zn-btn-secondary zn-btn-sm" disabled={bulkBusy} onClick={() => {
                  const duplicateIds = new Set((playlistData.videos || []).filter((video) => video.duplicate).map((video) => video.externalVideoId));
                  setRowEdits((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { ...v, selected: !duplicateIds.has(k) }])));
                }}>Select All</button>
                <button type="button" className="zn-btn zn-btn-secondary zn-btn-sm" disabled={bulkBusy} onClick={() => setRowEdits((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { ...v, selected: false }])))}>Deselect All</button>
                <label className="zn-importer-inline-check">
                  <input type="checkbox" disabled={bulkBusy} checked={bulkConfirm.authorization} onChange={(e) => setBulkConfirm({ ...bulkConfirm, authorization: e.target.checked })} /> Source authorized
                </label>
                <label className="zn-importer-inline-check">
                  <input type="checkbox" disabled={bulkBusy} checked={bulkConfirm.identity} onChange={(e) => setBulkConfirm({ ...bulkConfirm, identity: e.target.checked })} /> Identities verified
                </label>
                <label className="zn-importer-inline-check">
                  <input type="checkbox" disabled={bulkBusy} checked={bulkConfirm.content} onChange={(e) => setBulkConfirm({ ...bulkConfirm, content: e.target.checked })} /> Content reviewed
                </label>
                <button
                  type="button"
                  className="zn-btn zn-btn-primary zn-btn-sm"
                  disabled={bulkBusy || !bulkConfirm.authorization || !bulkConfirm.identity || !bulkConfirm.content}
                  onClick={() => runBulkImport(false)}
                >
                  <Download size={15} aria-hidden="true" /> Import Selected
                </button>
                <button
                  type="button"
                  className="zn-btn zn-btn-secondary zn-btn-sm"
                  disabled={bulkBusy || !bulkConfirm.authorization}
                  onClick={() => runBulkImport(true)}
                >
                  <RefreshCw size={14} aria-hidden="true" /> Retry Failed
                </button>
              </div>
              {bulkProgress ? <p className="zn-muted" role="status">{bulkProgress}</p> : null}

              <div className="zn-importer-table-wrap">
                <table className="zn-importer-table">
                  <thead>
                    <tr>
                      <th aria-label="Select" />
                      <th>Video</th>
                      <th>Season</th>
                      <th>Episode</th>
                      <th>Language</th>
                      <th>Duration</th>
                      <th>Channel</th>
                      <th>Playback</th>
                      <th>Import status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {playlistData.videos.map((video) => {
                      const edit = rowEdits[video.externalVideoId] || {};
                      const result = rowResults[video.externalVideoId];
                      return (
                        <tr key={video.externalVideoId}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${video.title}`}
                              checked={Boolean(edit.selected)}
                              disabled={Boolean(video.duplicate) || bulkBusy}
                              onChange={(e) => updateRowEdit(video.externalVideoId, { selected: e.target.checked })}
                            />
                          </td>
                          <td>
                            <span className="zn-importer-cell-video">
                              {video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" loading="lazy" width={46} height={46} /> : null}
                              <span>
                                <strong>{video.title}</strong>
                                <small>{video.identification?.matchedAnime?.name || video.identification?.animeTitle || 'Anime not matched'} {video.duplicate ? '· already in Zenova' : ''}</small>
                              </span>
                            </span>
                          </td>
                          <td>
                            <input className="zn-input zn-importer-num" aria-label="Season number" type="number" min="1" disabled={bulkBusy} value={edit.seasonNumber ?? ''} onChange={(e) => updateRowEdit(video.externalVideoId, { seasonNumber: e.target.value })} />
                          </td>
                          <td>
                            <input className="zn-input zn-importer-num" aria-label="Episode number" type="number" min="1" disabled={bulkBusy} value={edit.episodeNumber ?? ''} onChange={(e) => updateRowEdit(video.externalVideoId, { episodeNumber: e.target.value })} />
                          </td>
                          <td>
                            <select className="zn-input zn-importer-lang" aria-label="Language" disabled={bulkBusy} value={edit.language || 'hi'} onChange={(e) => updateRowEdit(video.externalVideoId, { language: e.target.value })}>
                              {LANGUAGE_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                            </select>
                          </td>
                          <td>{formatDuration(video.durationSeconds)}</td>
                          <td>{video.channelTitle || '—'}</td>
                          <td>
                            {video.playbackStatus === 'available'
                              ? <span className="zn-badge zn-badge-soft zn-importer-status-success">Confirmed</span>
                              : video.playbackStatus === 'unknown'
                                ? <span className="zn-badge zn-badge-soft zn-importer-status-warn">Not verified</span>
                                : <span className="zn-badge zn-badge-soft zn-importer-status-danger">Unavailable</span>}
                          </td>
                          <td>
                            {video.duplicate ? (
                              <span className="zn-badge zn-badge-soft zn-importer-status-warn">DUPLICATE</span>
                            ) : result ? (
                              <span className="zn-importer-row-result">
                                <StatusChip status={result.status} />
                                {result.watchPath ? <Link to={result.watchPath}>Watch</Link> : <small>{result.message}</small>}
                              </span>
                            ) : (
                              <span className="zn-badge zn-badge-soft">PENDING</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {tab === 'imported' ? (
        <section className="zn-panel">
          <div className="zn-panel-head">
            <div>
              <p className="zn-eyebrow">Library</p>
              <h2><CheckCircle2 size={18} aria-hidden="true" /> Imported Videos</h2>
            </div>
          </div>
          <AttemptList
            fixedStatus="SUCCESS"
            canRemove={isSuperadmin}
            emptyNote="successful imports only"
          />
        </section>
      ) : null}

      {tab === 'history' ? (
        <section className="zn-panel">
          <div className="zn-panel-head">
            <div>
              <p className="zn-eyebrow">Audit log</p>
              <h2><History size={18} aria-hidden="true" /> Import History</h2>
            </div>
            <span className="zn-badge zn-badge-soft">{isSuperadmin ? 'All administrators' : 'Your imports'}</span>
          </div>
          <AttemptList />
        </section>
      ) : null}

      {tab === 'failed' ? (
        <section className="zn-panel">
          <div className="zn-panel-head">
            <div>
              <p className="zn-eyebrow">Needs attention</p>
              <h2><XCircle size={18} aria-hidden="true" /> Failed Imports</h2>
            </div>
          </div>
          <AttemptList fixedStatus="FAILED-ONLY" showRetry emptyNote="failed and unavailable attempts" />
        </section>
      ) : null}

      {isSuperadmin ? <SourcesPanel /> : null}

      <p className="zn-content-note">
        <Shield size={15} aria-hidden="true" />
        Imports are verified server-side against the provider before saving. Only import videos your source is authorized to distribute on Zenova.
      </p>
    </div>
  );
}

export default VideoImporterPage;
