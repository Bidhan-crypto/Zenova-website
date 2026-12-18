import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Clapperboard,
  Image as ImageIcon,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PageLoader } from '../components/ui/Feedback.jsx';

const quietButtonStyle = {
  border: '1px solid rgba(255, 255, 255, 0.14)',
  borderRadius: '10px',
  padding: '9px 13px',
  background: 'rgba(255, 255, 255, 0.06)',
  color: '#eee',
  fontWeight: 650,
  cursor: 'pointer',
};

const primaryButtonStyle = {
  ...quietButtonStyle,
  border: 0,
  background: 'linear-gradient(135deg, #ffb340, #ff783b)',
  color: '#151014',
};

const AdminDashboard = () => {
  const { user } = useAuth();
  const role = user?.role || 'USER';
  const isAdmin = role === 'ADMIN' || role === 'SUPERADMIN';
  const isSuperadmin = role === 'SUPERADMIN';

  const [stats, setStats] = useState(null);
  const [animeList, setAnimeList] = useState([]);
  const [animeTotal, setAnimeTotal] = useState(0);
  const [animeSearch, setAnimeSearch] = useState('');
  const [animeSearchResults, setAnimeSearchResults] = useState(null);
  const [animeSearchLoading, setAnimeSearchLoading] = useState(false);
  const [animeSearchError, setAnimeSearchError] = useState('');
  const [selectedAnime, setSelectedAnime] = useState(null);
  const [animeForm, setAnimeForm] = useState({ name: '', description: '', posterUrl: '', seasonNumber: 1, episodeNumber: 1 });
  const [resetTrigger, setResetTrigger] = useState(0);
  const [formDirty, setFormDirty] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState({ type: '', target: null, confirmed: false });
  const [deletingAnime, setDeletingAnime] = useState(false);
  const [editSeasonForm, setEditSeasonForm] = useState({ animeId: '', seasonNumber: '', episodeCount: '' });
  const [editEpisodeForm, setEditEpisodeForm] = useState({
    animeId: '', seasonNumber: '', episodeNumber: '', title: '', description: '',
    videoUrl: '', sourceUrl: '', provider: 'youtube', externalVideoId: '',
  });
  const [discovered, setDiscovered] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [publishedVideos, setPublishedVideos] = useState([]);
  const [users, setUsers] = useState([]);
  const [verification, setVerification] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [posterImageError, setPosterImageError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const [dashboard, catalogue, , discoveryCandidates, published, discoveredResult] = await Promise.all([
        apiGet('/api/admin/dashboard'),
        apiGet('/api/anime/admin/catalogue?limit=1000'),
        apiGet('/api/videos/pending'),
        apiGet('/api/discovery/candidates?status=all&limit=100'),
        apiGet('/api/videos/approved'),
        apiGet('/api/anime/admin/discovered?limit=100'),
      ]);
      const nextAnimeList = Array.isArray(catalogue?.anime) ? catalogue.anime : [];
      setStats(dashboard);
      setAnimeList(nextAnimeList);
      setAnimeTotal(Number(catalogue?.collectionTotal ?? catalogue?.total) || 0);
      setDiscovered(Array.isArray(discoveredResult?.external) ? discoveredResult.external : []);
      setCandidates(Array.isArray(discoveryCandidates?.videos) ? discoveryCandidates.videos : []);
      setPublishedVideos(Array.isArray(published?.videos) ? published.videos : []);
      if (isSuperadmin) {
        const usersResult = await apiGet('/api/admin/users');
        setUsers(Array.isArray(usersResult?.users) ? usersResult.users : []);
      } else {
        setUsers([]);
      }
      setSelectedAnime((current) => current
        ? nextAnimeList.find((anime) => anime.animeId === current.animeId) || null
        : null);
    } catch (loadError) {
      setError(loadError.message || 'Could not load the admin dashboard.');
    } finally {
      setLoading(false);
    }
  }, [isSuperadmin]);

  useEffect(() => {
    if (isAdmin) loadDashboard();
  }, [isAdmin, loadDashboard]);

  useEffect(() => {
    const query = animeSearch.trim();
    if (!query) {
      setAnimeSearchResults(null);
      setAnimeSearchLoading(false);
      setAnimeSearchError('');
      return undefined;
    }

    let active = true;
    setAnimeSearchResults([]);
    setAnimeSearchLoading(true);
    setAnimeSearchError('');
    const timeout = setTimeout(async () => {
      try {
        const result = await apiGet(`/api/anime/admin/catalogue?limit=1000&q=${encodeURIComponent(query)}`);
        if (active) setAnimeSearchResults(Array.isArray(result?.anime) ? result.anime : []);
      } catch (searchError) {
        if (active) {
          setAnimeSearchResults([]);
          setAnimeSearchError(searchError.message || 'Could not search the anime collection.');
        }
      } finally {
        if (active) setAnimeSearchLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [animeSearch]);

  // Track form dirtiness when selected anime changes
  useEffect(() => {
    const checkDirty = () => {
      if (selectedAnime) {
        const current = animeList.find((a) => a.animeId === selectedAnime.animeId);
        if (current) {
          const fieldsMatch =
            animeForm.name === current.name &&
            animeForm.description === (current.description || '') &&
            animeForm.posterUrl === (current.posterUrl || '');
          if (!fieldsMatch) {
            setFormDirty(true);
            return;
          }
        }
      }
      setFormDirty(false);
    };
    checkDirty();
  }, [selectedAnime, animeForm, animeList]);

  const openEditAnimeForm = (anime) => {
    if (formDirty && selectedAnime?.animeId !== anime.animeId) {
      const confirmed = window.confirm('You have unsaved changes. Are you sure you want to switch anime?');
      if (!confirmed) return;
    }
    const firstSeason = Array.isArray(anime.seasons) ? anime.seasons[0] : null;
    setAnimeForm({
      name: anime.name || '',
      description: anime.description || '',
      posterUrl: anime.posterUrl || '',
      seasonNumber: firstSeason ? firstSeason.seasonNumber : '',
      episodeNumber: firstSeason?.episodes?.[0]?.episodeNumber || '',
    });
    setSelectedAnime(anime);
    setFormDirty(false);
    setPosterImageError('');
  };

  const resetAnimeForm = () => {
    const anime = animeList.find((a) => a.animeId === selectedAnime?.animeId);
    if (anime) {
      setAnimeForm({
        name: anime.name || '',
        description: anime.description || '',
        posterUrl: anime.posterUrl || '',
        seasonNumber: anime.seasons?.[0]?.seasonNumber ?? '',
        episodeNumber: anime.seasons?.[0]?.episodes?.[0]?.episodeNumber ?? '',
      });
      setSelectedAnime(anime);
      setPosterImageError('');
    } else {
      setAnimeForm({ name: '', description: '', posterUrl: '', seasonNumber: '', episodeNumber: '' });
    }
    setFormDirty(false);
  };

  const saveEditAnimeForm = async () => {
    if (!animeForm.name.trim()) {
      setError('Anime name is required.');
      return;
    }
    setError('');
    setNotice('');
    try {
      const result = await apiPut(`/api/anime/${encodeURIComponent(selectedAnime?.animeId || '')}`, {
        name: animeForm.name.trim(),
        description: animeForm.description,
        posterUrl: animeForm.posterUrl.trim(),
      });
      setNotice(result?.message || 'Anime updated.');
      setAnimeForm({
        name: result?.anime?.name || animeForm.name.trim(),
        description: result?.anime?.description || animeForm.description,
        posterUrl: result?.anime?.posterUrl || animeForm.posterUrl.trim(),
        seasonNumber: animeForm.seasonNumber,
        episodeNumber: animeForm.episodeNumber,
      });
      setFormDirty(false);
      await loadDashboard();
      setResetTrigger(prev => prev + 1);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const confirmDeleteAnime = (anime) => {
    setDeleteConfirm({
      type: 'anime',
      target: { anime },
      confirmed: false,
    });
  };

  const handleDeleteAnimeConfirm = async () => {
    const { anime } = deleteConfirm.target;
    setDeletingAnime(true);
    setError('');
    try {
      await apiDelete(`/api/anime/${encodeURIComponent(anime.animeId)}`);
      setDeleteConfirm({ type: '', target: null, confirmed: true });
      setNotice(`Anime "${anime.name}" deleted.`);
      await loadDashboard();
      setSelectedAnime(null);
      setAnimeForm({ name: '', description: '', posterUrl: '', seasonNumber: '', episodeNumber: '' });
      setResetTrigger(prev => prev + 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDeletingAnime(false);
    }
  };

  const cancelDeleteAnime = () => {
    setDeleteConfirm({ type: '', target: null, confirmed: false });
  };

  const openEditSeasonForm = (anime, season) => {
    setEditSeasonForm({
      animeId: anime.animeId || '',
      seasonNumber: season.seasonNumber,
      episodeCount: season.episodeCount,
    });
  };

  const saveEditSeasonForm = async () => {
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
    }
  };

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

  const saveEditEpisodeForm = async () => {
    setError('');
    setNotice('');
    try {
      const { animeId, seasonNumber, episodeNumber, title, description } = editEpisodeForm;
      await apiPatch(`/api/anime/${animeId}/seasons/${seasonNumber}/episodes/${episodeNumber}`, {
        title,
        description,
      });
      setNotice('Episode updated.');
      setEditEpisodeForm({
        animeId: '', seasonNumber: '', episodeNumber: '', title: '', description: '',
        videoUrl: '', sourceUrl: '', provider: 'youtube', externalVideoId: '',
      });
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const confirmDeleteEpisode = (anime, season, episode) => {
    setDeleteConfirm({
      type: 'episode',
      target: { anime, season, episode },
      confirmed: false,
    });
  };

  const handleDeleteEpisodeConfirm = async () => {
    const { anime, season, episode } = deleteConfirm.target;
    setDeleteConfirm({ type: '', target: null, confirmed: true });
    try {
      await apiDelete(`/api/anime/${anime.animeId}/seasons/${season.seasonNumber}/episodes/${episode.episodeNumber}`);
      setNotice(`Episode S${season.seasonNumber}E${episode.episodeNumber} deleted.`);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const cancelDeleteEpisode = () => {
    setDeleteConfirm({ type: '', target: null, confirmed: false });
  };

  const openEditEpisodeVideoForm = (anime, season, episode) => {
    openEditEpisodeForm(anime, season, episode);
  };

  const saveEditEpisodeVideoForm = async () => {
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
      setEditEpisodeForm({
        animeId: '', seasonNumber: '', episodeNumber: '', title: '', description: '',
        videoUrl: '', sourceUrl: '', provider: 'youtube', externalVideoId: '',
      });
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const openActivityLog = (animeId) => {
    setNotice(`Loading activity log for anime ${animeId}...`);
  };

  const canDeleteAnime = () => isSuperadmin && selectedAnime !== null;

  const getPosterStyle = () => {
    if (window.innerWidth < 640) return { minHeight: '100px', marginBottom: '12px' };
    if (window.innerWidth < 1024) return { minHeight: '120px', marginBottom: '16px' };
    return { minHeight: '120px', marginBottom: '16px' };
  };

  if (!isAdmin) return null;
  if (loading) return <div className="zn-page"><PageLoader label="Loading admin dashboard" /></div>;

  const pendingVideos = candidates.filter((video) => video.approvalStatus === 'pending' && !video.approved);
  const collectionRows = animeSearchResults === null ? animeList : animeSearchResults;
  const selectedSeason = selectedAnime?.seasons?.find(
    (season) => String(season.seasonNumber) === String(animeForm.seasonNumber),
  );
  const selectedEpisodes = Array.isArray(selectedSeason?.episodes) ? selectedSeason.episodes : [];

  const performAction = async (action, successMessage) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await action();
      setNotice(result?.message || successMessage);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message || 'The action could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const importAnime = (anime) => {
    if (!window.confirm(`Add “${anime.title}” to Zenova's anime collection?`)) return;
    performAction(
      () => apiPost(`/api/anime/import/${encodeURIComponent(`${anime.provider}-${anime.externalId}`)}`, {}),
      'Anime added to the collection.',
    );
  };

  const dismissAnime = (anime) => {
    if (!window.confirm(`Dismiss “${anime.title}” from external discovery?`)) return;
    performAction(
      () => apiDelete(`/api/anime/admin/discovered/${encodeURIComponent(`${anime.provider}-${anime.externalId}`)}`),
      'Discovery candidate dismissed.',
    );
  };

  const reviewVideo = (video, action) => {
    if (action === 'reject' && !window.confirm(`Reject “${video.title}”? This will not delete its anime or video record.`)) return;
    const checks = verification[video.videoId] || {};
    performAction(
      () => apiPost(`/api/videos/${encodeURIComponent(video.videoId)}/review`, {
        action,
        animeId: video.animeId?.animeId,
        seasonNumber: video.seasonNumber,
        episodeNumber: video.episodeNumber,
        language: ['hi', 'ja', 'en'].includes(video.audioLanguage) ? video.audioLanguage : video.language,
        authorizationConfirmed: checks.authorization === true,
        identityConfirmed: checks.identity === true,
        contentReviewed: checks.content === true,
      }),
      action === 'approve' ? 'Video candidate approved.' : 'Video candidate rejected.',
    );
  };

  const updateUserRole = (target, roleName) => {
    if (!window.confirm(`Change ${target.username}'s role to ${roleName}?`)) return;
    performAction(
      () => apiPatch(`/api/admin/users/${encodeURIComponent(target._id)}/role`, { role: roleName }),
      'User role updated.',
    );
  };

  return (
    <main className="zn-page" style={{ maxWidth: 1280, margin: '0 auto', padding: '28px 20px 60px', color: '#f5f5f7' }}>
      <header className="zn-panel" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <p className="zn-eyebrow">ZENOVA CONTENT MANAGEMENT</p>
          <h1 style={{ margin: '6px 0', fontSize: 'clamp(1.7rem, 4vw, 2.4rem)' }}>Admin Dashboard</h1>
          <p className="zn-muted" style={{ margin: 0 }}>Manage the catalogue and review discovered content.</p>
        </div>
        <button type="button" className="zn-btn" disabled={busy || loading} onClick={loadDashboard} style={quietButtonStyle}>
          <RefreshCw size={16} aria-hidden="true" /> Refresh
        </button>
      </header>

      {error && <p className="discovery-message discovery-error" role="alert">{error}</p>}
      {notice && <p className="discovery-message discovery-success" role="status">{notice}</p>}

      <section className="zn-admin-stats" aria-label="Dashboard statistics">
        {[
          ['Anime', stats?.totalAnime ?? animeTotal],
          ['Videos', stats?.totalVideos ?? 0],
          ['Pending review', stats?.pendingVideos ?? pendingVideos.length],
          ['Published', stats?.publishedVideos ?? publishedVideos.length],
          ...(isSuperadmin ? [['Users', stats?.totalUsers ?? users.length]] : []),
        ].map(([label, value]) => <div className="zn-admin-stat" key={label}><strong>{value}</strong><span>{label}</span></div>)}
      </section>

      <section className="zn-panel zn-admin-panel">
        <div className="zn-panel-head">
          <h2>Anime Collection <span className="discovery-count">{animeTotal || animeList.length}</span></h2>
          <Link className="zn-btn" to="/admin/discovery">YouTube Discovery</Link>
        </div>
        <label className="zn-admin-anime-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={animeSearch}
            onChange={(event) => setAnimeSearch(event.target.value)}
            placeholder="Search anime to edit..."
            aria-label="Search anime to edit"
          />
          {animeSearch && <button type="button" aria-label="Clear search" onClick={() => setAnimeSearch('')}><X size={17} /></button>}
        </label>
        {animeSearchError && <p className="discovery-message discovery-error" role="alert">{animeSearchError}</p>}
        {animeSearchLoading && <p className="discovery-empty" role="status">Searching anime collection...</p>}
        {!animeSearchLoading && collectionRows.length > 0 && <div className="zn-admin-anime-list">
          {collectionRows.map((anime) => {
            const episodeCount = Array.isArray(anime.seasons) && anime.seasons.length
              ? anime.seasons.reduce((total, season) => total + (Array.isArray(season.episodes) ? season.episodes.length : 0), 0)
              : Array.isArray(anime.episodes) ? anime.episodes.length : Number(anime.totalEpisodes) || 0;
            const isSelected = anime.animeId === selectedAnime?.animeId;
            return <button
              type="button"
              className={`zn-admin-anime-card${isSelected ? ' is-selected' : ''}`}
              key={anime._id || anime.animeId}
              onClick={() => openEditAnimeForm(anime)}
              aria-pressed={isSelected}
            >
              <span className="zn-admin-anime-poster">
                {anime.posterUrl ? <img src={anime.posterUrl} alt="" loading="lazy" /> : <Clapperboard size={20} aria-hidden="true" />}
              </span>
              <span className="zn-admin-anime-details">
                <strong>{anime.name || 'Untitled anime'}</strong>
                <span>{episodeCount} {episodeCount === 1 ? 'episode' : 'episodes'}</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>;
          })}
        </div>}
        {!animeSearchLoading && !animeSearchError && !collectionRows.length && (
          <p className="discovery-empty">{animeSearch.trim() ? 'No anime match this search.' : 'No anime records in the collection yet.'}</p>
        )}

        {selectedAnime && <section className="zn-admin-anime-editor" aria-label={`Edit ${selectedAnime.name}`}>
          <div className="zn-admin-anime-editor-top">
            <button type="button" style={quietButtonStyle} onClick={() => setSelectedAnime(null)}>
              <ArrowLeft size={16} aria-hidden="true" /> Back to Anime Collection
            </button>
            <button type="button" style={quietButtonStyle} onClick={resetAnimeForm} disabled={busy || deletingAnime}>
              <RotateCcw size={15} aria-hidden="true" /> Reset
            </button>
          </div>
          <form onSubmit={(event) => { event.preventDefault(); saveEditAnimeForm(); }}>
            <div className="zn-admin-anime-editor-grid">
              <div className="zn-admin-anime-poster-editor">
                <div className="zn-admin-anime-poster-preview">
                  {animeForm.posterUrl.trim() && posterImageError !== animeForm.posterUrl.trim()
                    ? <img src={animeForm.posterUrl.trim()} alt={`${animeForm.name || selectedAnime.name} poster`} onError={() => setPosterImageError(animeForm.posterUrl.trim())} />
                    : <div><ImageIcon size={28} aria-hidden="true" /><span>Poster unavailable</span></div>}
                </div>
                <label className="zn-admin-anime-field">
                  <span>Poster URL</span>
                  <input className="zn-input" type="url" value={animeForm.posterUrl} onChange={(event) => { setAnimeForm((form) => ({ ...form, posterUrl: event.target.value })); setPosterImageError(''); }} placeholder="https://..." />
                </label>
              </div>
              <div className="zn-admin-anime-fields">
                <label className="zn-admin-anime-field">
                  <span>Anime Name</span>
                  <input className="zn-input" required value={animeForm.name} onChange={(event) => setAnimeForm((form) => ({ ...form, name: event.target.value }))} />
                </label>
                <label className="zn-admin-anime-field">
                  <span>Anime Description</span>
                  <textarea className="zn-input" rows="5" value={animeForm.description} onChange={(event) => setAnimeForm((form) => ({ ...form, description: event.target.value }))} placeholder="No description available." />
                </label>
                <div className="zn-admin-anime-select-grid">
                  <label className="zn-admin-anime-field">
                    <span>Season Number</span>
                    <select
                      className="zn-input"
                      value={animeForm.seasonNumber}
                      disabled={!selectedAnime.seasons?.length}
                      onChange={(event) => {
                        const nextSeason = selectedAnime.seasons.find((season) => String(season.seasonNumber) === event.target.value);
                        setAnimeForm((form) => ({
                          ...form,
                          seasonNumber: nextSeason ? nextSeason.seasonNumber : '',
                          episodeNumber: nextSeason?.episodes?.[0]?.episodeNumber || '',
                        }));
                      }}
                    >
                      {!selectedAnime.seasons?.length && <option value="">No seasons available</option>}
                      {(selectedAnime.seasons || []).map((season) => <option key={season.seasonNumber} value={season.seasonNumber}>Season {season.seasonNumber}</option>)}
                    </select>
                  </label>
                  <label className="zn-admin-anime-field">
                    <span>Episode Number</span>
                    <select
                      className="zn-input"
                      value={animeForm.episodeNumber}
                      disabled={!selectedEpisodes.length}
                      onChange={(event) => setAnimeForm((form) => ({ ...form, episodeNumber: Number(event.target.value) }))}
                    >
                      {!selectedEpisodes.length && <option value="">No episodes available</option>}
                      {selectedEpisodes.map((episode) => <option key={episode._id || episode.episodeNumber} value={episode.episodeNumber}>Episode {episode.episodeNumber}{episode.title ? ` · ${episode.title}` : ''}</option>)}
                    </select>
                  </label>
                </div>
              </div>
            </div>
            <div className="zn-admin-anime-actions">
              <button type="submit" disabled={busy || deletingAnime} style={primaryButtonStyle}>
                {busy ? 'Saving...' : 'Apply Changes'}
              </button>
              {canDeleteAnime() && <button
                type="button"
                className="zn-admin-anime-delete"
                disabled={busy || deletingAnime}
                onClick={() => confirmDeleteAnime(selectedAnime)}
              >
                <Trash2 size={16} aria-hidden="true" /> Delete Anime
              </button>}
            </div>
          </form>
        </section>}
      </section>

      {deleteConfirm.type === 'anime' && deleteConfirm.target?.anime && <div className="zn-admin-delete-backdrop">
        <section className="zn-admin-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="zn-delete-anime-title">
          <h2 id="zn-delete-anime-title">Delete Anime</h2>
          <p>Are you sure you want to permanently delete this anime? All associated seasons, episodes and videos will also be deleted. This action cannot be undone.</p>
          <div className="zn-admin-anime-actions">
            <button type="button" style={quietButtonStyle} disabled={deletingAnime} onClick={cancelDeleteAnime}>Cancel</button>
            <button type="button" className="zn-admin-anime-delete" disabled={deletingAnime} onClick={handleDeleteAnimeConfirm}>
              <Trash2 size={16} aria-hidden="true" /> {deletingAnime ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </section>
      </div>}

      <section className="zn-panel zn-admin-panel">
        <details open>
          <summary className="zn-panel-head" style={{ cursor: 'pointer' }}><h2>External Discovery <span className="discovery-count">{discovered.length}</span></h2></summary>
          <p className="zn-muted">Anime metadata discovered from AniList and Jikan. Existing collection matches are linked rather than duplicated.</p>
          {!discovered.length ? <p className="discovery-empty">No external anime candidates are available.</p> : <div className="zn-admin-scroll">
            {discovered.map((anime) => <article className="zn-admin-candidate" key={`${anime.provider}:${anime.externalId}`}>
              <div className="zn-admin-candidate-media">{anime.coverUrl ? <img src={anime.coverUrl} alt={`${anime.title} poster`} loading="lazy" /> : <div className="candidate-thumbnail-empty"><Clapperboard size={28} /></div>}</div>
              <div className="zn-admin-candidate-body">
                <h3>{anime.title}</h3>
                <p>{anime.description || 'No description available.'}</p>
                <p className="zn-muted">{String(anime.provider || 'unknown').toUpperCase()} · {anime.releaseYear || anime.seasonInfo || 'Release year unavailable'}{anime.totalEpisodes ? ` · ${anime.totalEpisodes} episodes` : ''}</p>
                <div className="zn-admin-candidate-actions">
                  <button type="button" disabled={busy} style={primaryButtonStyle} onClick={() => importAnime(anime)}>Add to Collection</button>
                  <button type="button" disabled={busy} style={quietButtonStyle} onClick={() => dismissAnime(anime)}>Dismiss</button>
                </div>
              </div>
            </article>)}
          </div>}
        </details>
      </section>

      <section className="zn-panel zn-admin-panel">
        <details open>
          <summary className="zn-panel-head" style={{ cursor: 'pointer' }}>
            <h2>YouTube Discovery <span className="discovery-count">{candidates.length}</span></h2>
            <Link className="zn-btn" to="/admin/discovery">Open Discovery Tools</Link>
          </summary>
          <p className="zn-muted">Candidate records are processed through existing rights verification and video review checks.</p>
          {!candidates.length ? <p className="discovery-empty">No YouTube candidates found.</p> : <div className="zn-admin-scroll">
            {candidates.map((video) => {
              const checks = verification[video.videoId] || {};
              const canApprove = video.approvalStatus === 'pending' && !video.approved
                && video.discoveryStatus === 'organized' && video.animeId?.animeId
                && Number(video.seasonNumber) > 0 && Number(video.episodeNumber) > 0
                && ['hi', 'ja', 'en'].includes(['hi', 'ja', 'en'].includes(video.audioLanguage) ? video.audioLanguage : video.language);
              return <article className="zn-admin-candidate" key={video.videoId}>
                <div className="zn-admin-candidate-media">{video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" loading="lazy" /> : <div className="candidate-thumbnail-empty"><Clapperboard size={28} /></div>}</div>
                <div className="zn-admin-candidate-body">
                  <h3><a href={video.videoUrl || `https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}`} target="_blank" rel="noreferrer">{video.title}</a></h3>
                  <p>{video.channelTitle || 'Unknown channel'} · {video.animeId?.name || video.animeTitle || 'Anime not identified'} · Season {video.seasonNumber || '?'} Episode {video.episodeNumber || '?'}</p>
                  <p className="zn-muted">Source: YouTube · Review: {video.approvalStatus || 'pending'} · Discovery: {video.discoveryStatus || 'pending_review'}</p>
                  {video.approvalStatus === 'pending' && !video.approved && <>
                    {canApprove && <div className="zn-admin-checks">
                      {[
                        ['authorization', 'I verified permission for this channel and territory.'],
                        ['identity', 'I verified anime, season, episode, and language.'],
                        ['content', 'I reviewed the video itself and confirmed it is eligible.'],
                      ].map(([field, label]) => <label key={field}><input type="checkbox" checked={checks[field] === true} onChange={(event) => setVerification((current) => ({ ...current, [video.videoId]: { ...current[video.videoId], [field]: event.target.checked } }))} />{label}</label>)}
                    </div>}
                    <div className="zn-admin-candidate-actions">
                      {canApprove && <button type="button" disabled={busy || !checks.authorization || !checks.identity || !checks.content} style={primaryButtonStyle} onClick={() => reviewVideo(video, 'approve')}>Approve / Import</button>}
                      <button type="button" disabled={busy} style={quietButtonStyle} onClick={() => reviewVideo(video, 'reject')}>Reject</button>
                    </div>
                  </>}
                </div>
              </article>;
            })}
          </div>}
        </details>
      </section>

      <section className="zn-panel zn-admin-panel">
        <details open>
          <summary className="zn-panel-head" style={{ cursor: 'pointer' }}><h2>Review Queue <span className="discovery-count">{pendingVideos.length}</span></h2></summary>
          <p className="zn-muted">Pending anime and video records awaiting administrative review. Rejecting changes review status only; it does not delete records.</p>
          {!pendingVideos.length ? <p className="discovery-empty">No candidates are waiting for review.</p> : <div className="zn-admin-scroll">
            {pendingVideos.map((video) => <article className="zn-admin-candidate" key={video.videoId}>
              <div className="zn-admin-candidate-media">{video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" loading="lazy" /> : <div className="candidate-thumbnail-empty"><Clapperboard size={28} /></div>}</div>
              <div className="zn-admin-candidate-body">
                <h3>{video.animeId?.name || video.animeTitle || 'Anime not identified'}</h3>
                <p>{video.title}</p>
                <p className="zn-muted">Season {video.seasonNumber || '?'} · Episode {video.episodeNumber || '?'} · {video.provider || 'YouTube'} · {video.channelTitle || 'Unknown source'} · Status: {video.approvalStatus}</p>
                <div className="zn-admin-candidate-actions">
                  <button type="button" disabled={busy} style={primaryButtonStyle} onClick={() => reviewVideo(video, 'approve')}>Approve</button>
                  <button type="button" disabled={busy} style={quietButtonStyle} onClick={() => reviewVideo(video, 'reject')}>Reject</button>
                </div>
              </div>
            </article>)}
          </div>}
        </details>
      </section>

      {isSuperadmin && <section className="zn-panel zn-admin-panel">
        <details>
          <summary className="zn-panel-head" style={{ cursor: 'pointer' }}><h2>User Management <span className="discovery-count">{users.length}</span></h2></summary>
          {!users.length ? <p className="discovery-empty">No users found.</p> : users.map((target) => <div className="zn-admin-user-row" key={target._id}>
            <span>{target.username}</span><span>{target.email}</span>
            <select className="zn-input" aria-label={`Role for ${target.username}`} value={target.role} disabled={busy || target.role === 'SUPERADMIN'} onChange={(event) => updateUserRole(target, event.target.value)}>
              <option value="USER">User</option><option value="ADMIN">Admin</option>
            </select>
          </div>)}
        </details>
      </section>}

      <p className="zn-content-note"><ShieldCheck size={15} aria-hidden="true" /> Video approval remains subject to authorized-source, identity, and content review requirements.</p>
    </main>
  );
};

export default AdminDashboard;