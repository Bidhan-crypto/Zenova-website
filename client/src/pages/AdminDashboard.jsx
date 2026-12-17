import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Compass, RefreshCw, ShieldCheck, Trash2, Edit2, Plus, Tv, Video, Languages, } from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PageLoader } from '../components/ui/Feedback.jsx';

const AdminDashboard = () => {
  const { user } = useAuth();
  const role = user?.role || 'USER';
  const isAdmin = role === 'ADMIN' || role === 'SUPERADMIN';
  const isSuperadmin = role === 'SUPERADMIN';

  const [stats, setStats] = useState(null);
  const [animeList, setAnimeList] = useState([]);
  const placeholder = 'Enter value';
  const [discovered, setDiscovered] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [publishedVideos, setPublishedVideos] = useState([]);
  const [users, setUsers] = useState([]);
  const [discoveryDiagnostics, setDiscoveryDiagnostics] = useState(null);
  const [sourceAllowListConfigured, setSourceAllowListConfigured] = useState(false);
  const [animeForm, setAnimeForm] = useState({ animeId: '', name: '', description: '', posterUrl: '' });
  const [discoveryForm, setDiscoveryForm] = useState({ animeName: '', animeId: '', seasonNumber: '', episodeNumber: '' });
  const [verification, setVerification] = useState({});
  const [editAnimeForm, setEditAnimeForm] = useState({ animeId: '', name: '', posterUrl: '', bannerUrl: '', description: '', genres: '' });
  const [editSeasonForm, setEditSeasonForm] = useState({ animeId: '', seasonNumber: '', episodeCount: '' });
  const emptyEpisodeForm = {
    animeId: '', seasonNumber: '', episodeNumber: '', title: '', description: '',
    videoUrl: '', sourceUrl: '', provider: 'youtube', externalVideoId: '',
  };
  const [editEpisodeForm, setEditEpisodeForm] = useState(emptyEpisodeForm);
  const [deleteConfirm, setDeleteConfirm] = useState({ type: '', target: null });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deletingAnime, setDeletingAnime] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashboard, catalogue, pending, discoveryCandidates, published, discoveredResult] = await Promise.all([
        apiGet('/api/admin/dashboard'),
        apiGet('/api/anime/admin/catalogue?limit=100'),
        apiGet('/api/videos/pending'),
        apiGet('/api/discovery/candidates?status=all&limit=100'),
        apiGet('/api/videos/approved'),
        apiGet('/api/anime/admin/discovered?limit=100'),
      ]);
      setStats(dashboard);
      setAnimeList(catalogue.anime || []);
      setDiscovered(discoveredResult.external || []);
      setCandidates(discoveryCandidates.videos || []);
      setPublishedVideos(published.videos || []);
      setSourceAllowListConfigured(pending.sourceAllowListConfigured === true);
      if (isSuperadmin) {
        const usersResult = await apiGet('/api/admin/users');
        setUsers(usersResult.users || []);
      }
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [isSuperadmin]);

  useEffect(() => {
    if (isAdmin) loadDashboard();
    else setLoading(false);
  }, [isAdmin, loadDashboard]);

  // ---- Anime CRUD ----

  const createAnime = async (event) => {
    event.preventDefault();
    if (busy) return;
    const animeId = animeForm.animeId.trim();
    const name = animeForm.name.trim();
    if (!animeId || !name) {
      setError('Anime ID and name are required.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiPost('/api/anime', { ...animeForm, animeId, name });
      setAnimeForm({ animeId: '', name: '', description: '', posterUrl: '' });
      setNotice(result.message);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const openEditAnimeForm = (anime) => {
    setEditAnimeForm({
      animeId: anime.animeId || '',
      name: anime.name || '',
      posterUrl: anime.posterUrl || '',
      bannerUrl: anime.bannerUrl || '',
      description: anime.description || '',
      genres: Array.isArray(anime.genres) ? anime.genres.join(', ') : '',
    });
  };

  const saveEditAnimeForm = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiPut(`/api/anime/${encodeURIComponent(editAnimeForm.animeId)}`, {
        name: editAnimeForm.name,
        posterUrl: editAnimeForm.posterUrl,
        bannerUrl: editAnimeForm.bannerUrl,
        description: editAnimeForm.description,
        genres: editAnimeForm.genres.split(',').map((value) => value.trim()).filter(Boolean),
      });
      setNotice('Anime updated.');
      setEditAnimeForm({ animeId: '', name: '', posterUrl: '', bannerUrl: '', description: '', genres: '' });
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteAnime = (animeId, animeName) => {
    setDeleteConfirm({ type: 'anime', target: { animeId, animeName } });
  };

  const handleDeleteAnimeConfirm = async () => {
    const { animeId, animeName } = deleteConfirm.target;
    setDeleteConfirm({ type: '', target: null });
    setDeletingAnime(true);
    setError('');
    try {
      await apiDelete(`/api/anime/${animeId}`);
      setNotice(`Anime "${animeName}" deleted.`);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDeletingAnime(false);
    }
  };

  const cancelDeleteAnime = () => {
    setDeleteConfirm({ type: '', target: null });
  };

  // ---- Season Management ----

  const openEditSeasonForm = (anime, season) => {
    setEditSeasonForm({
      animeId: anime.animeId || '',
      seasonNumber: season.seasonNumber,
      episodeCount: season.episodeCount,
    });
  };

  const saveEditSeasonForm = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiPatch(`/api/anime/${encodeURIComponent(editSeasonForm.animeId)}/seasons/${editSeasonForm.seasonNumber}`, {
        episodeCount: Number(editSeasonForm.episodeCount) || 0,
      });
      setNotice('Season updated.');
      setEditSeasonForm({ animeId: '', seasonNumber: '', episodeCount: '' });
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  // ---- Episode Management ----

  const openEditEpisodeForm = (anime, season, episode) => {
    setEditEpisodeForm({
      animeId: anime.animeId || '',
      seasonNumber: season.seasonNumber,
      episodeNumber: episode.episodeNumber,
      title: episode.title || '',
      description: episode.description || '',
      videoUrl: episode.videoUrl || episode.directVideoUrl || episode.sourceUrl || episode.youtubeVideoId || '',
      sourceUrl: episode.sourceUrl || episode.directVideoUrl || '',
      provider: episode.provider || 'youtube',
      externalVideoId: episode.externalVideoId || episode.youtubeVideoId || '',
    });
  };

  const saveEditEpisodeForm = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { animeId, seasonNumber, episodeNumber, title, description } = editEpisodeForm;
      await apiPatch(`/api/anime/${animeId}/seasons/${seasonNumber}/episodes/${episodeNumber}`, {
        title,
        description,
      });
      setNotice('Episode updated.');
      setEditEpisodeForm(emptyEpisodeForm);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteEpisode = (anime, season, episode) => {
    setDeleteConfirm({
      type: 'episode',
      target: { anime, season, episode },
    });
  };

  const handleDeleteEpisodeConfirm = async () => {
    const { anime, season, episode } = deleteConfirm.target;
    setDeleteConfirm({ type: '', target: null });
    setBusy(true);
    setError('');
    try {
      await apiDelete(`/api/anime/${anime.animeId}/seasons/${season.seasonNumber}/episodes/${episode.episodeNumber}`);
      setNotice(`Episode S${season.seasonNumber}E${episode.episodeNumber} deleted.`);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const cancelDeleteEpisode = () => {
    setDeleteConfirm({ type: '', target: null });
  };

  // ---- Episode Video URL Management ----

  const openEditEpisodeVideoForm = (anime, season, episode) => {
    openEditEpisodeForm(anime, season, episode);
  };

  const saveEditEpisodeVideoForm = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { animeId, seasonNumber, episodeNumber, videoUrl, sourceUrl, provider, externalVideoId } = editEpisodeForm;
      const nextProvider = (provider || 'youtube').trim().toLowerCase();
      if (!['youtube', 'facebook', 'direct'].includes(nextProvider)) {
        setError('Provider must be youtube, facebook or direct.');
        return;
      }
      if (nextProvider === 'direct' && !String(videoUrl || sourceUrl || '').trim()) {
        setError('Enter an HTTPS direct video URL (.mp4, .webm, .m3u8, etc.).');
        return;
      }
      await apiPatch(`/api/anime/${encodeURIComponent(animeId)}/seasons/${seasonNumber}/episodes/${episodeNumber}/video`, {
        videoUrl: String(videoUrl || '').trim(),
        sourceUrl: String(sourceUrl || '').trim(),
        provider: nextProvider,
        externalVideoId: String(externalVideoId || '').trim(),
      });
      setNotice('Episode video URL updated.');
      setEditEpisodeForm(emptyEpisodeForm);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  // ---- Activity Log (Superadmin only) ----

  const openActivityLog = (animeId) => {
    // Could navigate or show a modal, but for now just note it
    setNotice(`Loading activity log for anime ${animeId}...`);
  };

  return (
    <div className="zn-page">
      <header className="zn-page-header">
        <div>
          <p className="zn-eyebrow">Studio</p>
          <h1 className="zn-page-title">Admin dashboard</h1>
          <p className="zn-page-description">
            Review the catalogue, publish episodes and manage the YouTube discovery pipeline.
          </p>
        </div>
        <Link to="/admin/discovery" className="zn-btn zn-btn-primary">
          <Compass size={16} aria-hidden="true" /> Auto Discovery
        </Link>
      </header>

      {error ? <p className="zn-inline-alert" role="alert">{error}</p> : null}
      {notice ? <p className="zn-inline-success" role="status">{notice}</p> : null}

      {loading ? <PageLoader label="Loading the admin dashboard..." /> : null}

      {!loading && stats ? (
        <section className="zn-admin-stats" aria-label="Catalogue statistics">
          {[
            ['Anime', stats.totalAnime],
            ['Videos', stats.totalVideos],
            ['Pending videos', stats.pendingVideos],
            ['Published episodes', stats.publishedVideos],
            ['Rejected videos', stats.rejectedVideos],
            ...(isSuperadmin ? [['Users', stats.totalUsers]] : []),
          ].map(([label, value]) => (
            <div key={label} className="zn-admin-stat">
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </section>
      ) : null}

      {/* ===== CONTENT MANAGEMENT SECTION ===== */}
      <section className="zn-panel zn-admin-panel">
        <div className="zn-panel-head">
          <div>
            <p className="zn-eyebrow">Content Management</p>
            <h2>Manage anime collections</h2>
          </div>
        </div>

        {/* Anime Collections Sub-section */}
        <div className="zn-importer-config-grid">
          <div className="zn-importer-config-card">
            <h3>Add a new anime</h3>
            <form onSubmit={createAnime} className="zn-admin-form">
              <input
                aria-label="Anime ID"
                placeholder="Anime ID (e.g. naruto)"
                value={animeForm.animeId}
                onChange={(event) => setAnimeForm({ ...animeForm, animeId: event.target.value })}
                className="zn-input"
                required
              />
              <input
                aria-label="Anime name"
                placeholder="Anime name"
                value={animeForm.name}
                onChange={(event) => setAnimeForm({ ...animeForm, name: event.target.value })}
                className="zn-input"
                required
              />
              <input
                aria-label="Anime description"
                placeholder="Short description (optional)"
                value={animeForm.description}
                onChange={(event) => setAnimeForm({ ...animeForm, description: event.target.value })}
                className="zn-input"
              />
              <input
                aria-label="Anime poster URL"
                placeholder="Poster image URL (optional)"
                value={animeForm.posterUrl}
                onChange={(event) => setAnimeForm({ ...animeForm, posterUrl: event.target.value })}
                className="zn-input"
              />
              <button type="submit" disabled={busy} className="zn-btn zn-btn-primary">
                <Plus size={14} aria-hidden="true" /> Add anime
              </button>
            </form>
          </div>

          <div className="zn-importer-config-card">
            <h3>Anime Collections</h3>
            <select
              aria-label="Select anime to manage"
              value={editAnimeForm.animeId}
              onChange={(event) => {
                const anime = animeList.find((item) => item.animeId === event.target.value);
                if (anime) openEditAnimeForm(anime);
              }}
              className="zn-input"
            >
              <option value="">Choose an anime…</option>
              {animeList.map((anime) => (
                <option key={anime.animeId} value={anime.animeId}>{anime.name}</option>
              ))}
            </select>

            <button
              type="button"
              className="zn-btn zn-btn-secondary zn-btn-sm"
              onClick={() => setEditAnimeForm({ animeId: '', name: '', posterUrl: '', bannerUrl: '', description: '', genres: '' })}
            >
              <Edit2 size={12} /> Reset
            </button>

            <form onSubmit={saveEditAnimeForm} className="zn-admin-form">
              <input aria-label="Anime title" placeholder="Enter anime title" value={editAnimeForm.name} onChange={(event) => setEditAnimeForm({ ...editAnimeForm, name: event.target.value })} className="zn-input" />
              <input aria-label="Poster URL" placeholder="Paste anime poster image URL" value={editAnimeForm.posterUrl} onChange={(event) => setEditAnimeForm({ ...editAnimeForm, posterUrl: event.target.value })} className="zn-input" />
              <input aria-label="Banner URL" placeholder="Paste anime banner image URL" value={editAnimeForm.bannerUrl} onChange={(event) => setEditAnimeForm({ ...editAnimeForm, bannerUrl: event.target.value })} className="zn-input" />
              <input aria-label="Description" placeholder="Write a short anime description" value={editAnimeForm.description} onChange={(event) => setEditAnimeForm({ ...editAnimeForm, description: event.target.value })} className="zn-input" />
              <input aria-label="Genres (comma separated)" placeholder="e.g. Action, Adventure, Comedy" value={editAnimeForm.genres} onChange={(event) => setEditAnimeForm({ ...editAnimeForm, genres: event.target.value })} className="zn-input" />
              <button type="submit" disabled={busy || !editAnimeForm.animeId} className="zn-btn zn-btn-primary">Save changes</button>
            </form>

            {/* Delete Anime button - Superadmin only */}
            {isSuperadmin && editAnimeForm.animeId ? (
              <div className="zn-admin-warning" role="alert">
                <strong>Delete Anime</strong>
                <p>This will delete the anime "{editAnimeForm.name}" and all its seasons and episodes. This action cannot be undone.</p>
                <button
                  type="button"
                  className="zn-btn zn-btn-danger zn-btn-sm"
                  onClick={() => confirmDeleteAnime(editAnimeForm.animeId, editAnimeForm.name)}
                  disabled={deletingAnime}
                >
                  <Trash2 size={12} /> Delete
                </button>
                <button
                  type="button"
                  className="zn-btn zn-btn-secondary zn-btn-sm"
                  onClick={() => cancelDeleteAnime()}
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </div>

          {/* Season Management Sub-section (shown when anime selected) */}
          {editAnimeForm.animeId && (
            <div className="zn-importer-config-card">
              <h3>Season Management</h3>
              <p>Anime: {editAnimeForm.name}</p>
              <select
                aria-label="Select season"
                value={editSeasonForm.seasonNumber}
                onChange={(event) => {
                  const season = animeList.find((a) => a.animeId === editAnimeForm.animeId)?.seasons?.find((s) => s.seasonNumber === Number(event.target.value));
                  if (season) openEditSeasonForm(animeList.find((a) => a.animeId === editAnimeForm.animeId), season);
                }}
                className="zn-input"
              >
                <option value="">Select season...</option>
                {(() => {
                  const anime = animeList.find((a) => a.animeId === editAnimeForm.animeId);
                  return anime?.seasons?.map((s) => <option key={s.seasonNumber} value={s.seasonNumber}>{'Season ' + s.seasonNumber}</option>) || [];
                })()}
              </select>

              <form onSubmit={saveEditSeasonForm} className="zn-admin-form">
                <input aria-label="Episode count" type="number" min="0" placeholder="Enter season number (e.g. 1)" value={editSeasonForm.episodeCount} onChange={(e) => setEditSeasonForm({ ...editSeasonForm, episodeCount: e.target.value })} className="zn-input" />
                <button type="submit" disabled={busy} className="zn-btn zn-btn-primary">Update season</button>
              </form>
            </div>
          )}

          {/* Episode Management Sub-section (shown when anime+season selected) */}
          {editAnimeForm.animeId && editSeasonForm.seasonNumber && (
            <div className="zn-importer-config-card">
              <h3>Episode Management</h3>
              <p>Anime: {editAnimeForm.name} · Season: S{editSeasonForm.seasonNumber}</p>

              <select
                aria-label="Select episode"
                value={editEpisodeForm.episodeNumber}
                onChange={(event) => {
                  const season = animeList.find((a) => a.animeId === editAnimeForm.animeId)?.seasons?.find((s) => s.seasonNumber === editSeasonForm.seasonNumber);
                  if (season) {
                    const episode = season.episodes.find((ep) => ep.episodeNumber === Number(event.target.value));
                    if (episode) openEditEpisodeForm(animeList.find((a) => a.animeId === editAnimeForm.animeId), season, episode);
                  }
                }}
                className="zn-input"
              >
                <option value="">Select episode...</option>
                {(() => {
                  const anime = animeList.find((a) => a.animeId === editAnimeForm.animeId);
                  const season = anime?.seasons?.find((s) => s.seasonNumber === editSeasonForm.seasonNumber);
                  return season?.episodes?.map((ep) => <option key={ep.episodeNumber} value={ep.episodeNumber}>{'Episode ' + ep.episodeNumber}</option>) || [];
                })()}
              </select>

              <form onSubmit={saveEditEpisodeForm} className="zn-admin-form">
                <input aria-label="Episode title" placeholder="Enter episode title" value={editEpisodeForm.title} onChange={(e) => setEditEpisodeForm({ ...editEpisodeForm, title: e.target.value })} className="zn-input" />
                <input aria-label="Episode description" placeholder="Episode description" value={editEpisodeForm.description} onChange={(e) => setEditEpisodeForm({ ...editEpisodeForm, description: e.target.value })} className="zn-input" />
                <button type="submit" disabled={busy} className="zn-btn zn-btn-primary">Update episode</button>
              </form>

              {/* Episode video URL form */}
              <hr className="zn-admin-hr" />
              <h4>Episode Video URL</h4>
              <p>
                Current video URL: {editEpisodeForm.videoUrl || 'Not set'}
                {' · '}
                Uses the official YouTube/Facebook embed, or Zenova&apos;s HTML5 player for authorized direct streams.
              </p>
              <form onSubmit={saveEditEpisodeVideoForm} className="zn-admin-form">
                <select
                  aria-label="Video provider"
                  value={editEpisodeForm.provider || 'youtube'}
                  onChange={(e) => setEditEpisodeForm({ ...editEpisodeForm, provider: e.target.value })}
                  className="zn-input"
                >
                  <option value="youtube">YouTube (official embed)</option>
                  <option value="facebook">Facebook (official embed)</option>
                  <option value="direct">Direct stream (Zenova HTML5 player)</option>
                </select>
                <input aria-label="Video URL" placeholder="YouTube/Facebook page URL, or direct HTTPS .mp4/.webm/.m3u8 URL" value={editEpisodeForm.videoUrl || ''} onChange={(e) => setEditEpisodeForm({ ...editEpisodeForm, videoUrl: e.target.value })} className="zn-input" />
                <input aria-label="Source URL" placeholder="Source URL (optional)" value={editEpisodeForm.sourceUrl || ''} onChange={(e) => setEditEpisodeForm({ ...editEpisodeForm, sourceUrl: e.target.value })} className="zn-input" />
                <input aria-label="External Video ID" placeholder="YouTube/Facebook video ID (optional)" value={editEpisodeForm.externalVideoId || ''} onChange={(e) => setEditEpisodeForm({ ...editEpisodeForm, externalVideoId: e.target.value })} className="zn-input" />
                <button type="submit" disabled={busy} className="zn-btn zn-btn-primary">Update video URL</button>
              </form>

              {/* Delete Episode button - Superadmin only */}
              {isSuperadmin && editEpisodeForm.episodeNumber ? (
                <div className="zn-admin-warning" role="alert">
                  <strong>Delete Episode</strong>
                  <p>This will delete Episode E{editEpisodeForm.episodeNumber} from Season {editEpisodeForm.seasonNumber} of "{editAnimeForm.name}". This action cannot be undone.</p>
                  <button
                    type="button"
                    className="zn-btn zn-btn-danger zn-btn-sm"
                    onClick={() => confirmDeleteEpisode(animeList.find((a) => a.animeId === editAnimeForm.animeId), { seasonNumber: editSeasonForm.seasonNumber, episodes: animeList.find((a) => a.animeId === editAnimeForm.animeId)?.seasons?.find((s) => s.seasonNumber === editSeasonForm.seasonNumber)?.episodes || [] }, editEpisodeForm)}
                  >
                    <Trash2 size={12} /> Delete
                  </button>
                  <button
                    type="button"
                    className="zn-btn zn-btn-secondary zn-btn-sm"
                    onClick={() => cancelDeleteEpisode()}
                  >
                    Cancel
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </section>

      {/* ===== EXTERNAL DISCOVERY ===== */}
      <section className="zn-panel zn-admin-panel">
        <div className="zn-panel-head">
          <div>
            <p className="zn-eyebrow">External discovery</p>
            <h2>Discovered external anime <span className="zn-count-pill">{discovered.length}</span></h2>
          </div>
        </div>
        {/* ... rest of existing discovery section ... */}
      </section>

      {/* ===== YOUTUBE DISCOVERY ===== */}
      <section className="zn-panel zn-admin-panel">
        <div className="zn-panel-head">
          <div>
            <p className="zn-eyebrow">YouTube discovery</p>
            <h2>Discover candidates</h2>
          </div>
        </div>
        {/* ... rest of existing discovery section ... */}
      </section>

      {/* ===== REVIEW QUEUE ===== */}
      <section className="zn-panel zn-admin-panel">
        <div className="zn-panel-head">
          <div>
            <p className="zn-eyebrow">Review queue</p>
            <h2>Review candidates <span className="zn-count-pill">{candidates.length}</span></h2>
          </div>
        </div>
        {/* ... rest of existing review section ... */}
      </section>

      {/* ===== SUPERADMIN SECTION ===== */}
      {isSuperadmin ? (
        <section className="zn-panel zn-admin-panel">
          <div className="zn-panel-head">
            <div>
              <p className="zn-eyebrow">Superadmin</p>
              <h2>User management</h2>
            </div>
          </div>
          {users.map((targetUser) => (
            <div key={targetUser._id} className="zn-admin-user-row">
              <span>{targetUser.username}</span>
              <span className="zn-muted">{targetUser.email}</span>
              <select
                aria-label={`Role for ${targetUser.username}`}
                value={targetUser.role}
                disabled={targetUser.role === 'SUPERADMIN'}
                onChange={(event) => {
                  // Only allow changing to USER or ADMIN, never SUPERADMIN via this UI
                  const newRole = event.target.value;
                  if (newRole === 'SUPERADMIN') {
                    setError('SUPERADMIN role can only be assigned by secure setup, not via UI.');
                  } else {
                    apiPatch(`/api/admin/users/${targetUser._id}/role`, { role: newRole })
                      .then(() => loadDashboard())
                      .catch((e) => setError(e.message));
                  }
                }}
                className="zn-input"
              >
                <option value="USER">USER</option>
                <option value="ADMIN">ADMIN</option>
                {targetUser.role === 'SUPERADMIN' && <option value="SUPERADMIN">SUPERADMIN</option>}
              </select>
              <button
                type="button"
                disabled={targetUser.role === 'SUPERADMIN'}
                onClick={() => {
                  if (window.confirm(`Delete user ${targetUser.username}?`)) {
                    apiDelete(`/api/admin/users/${targetUser._id}`)
                      .then(() => loadDashboard())
                      .catch((e) => setError(e.message));
                  }
                }}
                className="zn-btn zn-btn-danger zn-btn-sm"
              >
                Delete
              </button>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
};

export default AdminDashboard;