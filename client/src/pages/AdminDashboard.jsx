import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clapperboard, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PageLoader } from '../components/ui/Feedback.jsx';

const panelStyle = {
  background: 'linear-gradient(145deg, rgba(27, 29, 38, 0.88), rgba(15, 16, 22, 0.94))',
  border: '1px solid rgba(255, 255, 255, 0.09)',
  borderRadius: '18px',
  padding: '20px',
  marginBottom: '16px',
};

const buttonStyle = {
  border: '1px solid rgba(255, 255, 255, 0.14)',
  borderRadius: '10px',
  padding: '9px 13px',
  fontWeight: 650,
  cursor: 'pointer',
};

const primaryButtonStyle = {
  ...buttonStyle,
  background: 'linear-gradient(135deg, #ffb340, #ff783b)',
  color: '#151014',
};

const quietButtonStyle = {
  ...buttonStyle,
  background: 'rgba(255, 255, 255, 0.06)',
  color: '#eee',
};

const AdminDashboard = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const isSuperadmin = user?.role === 'SUPERADMIN';
  const [stats, setStats] = useState(null);
  const [animeList, setAnimeList] = useState([]);
  const [discovered, setDiscovered] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [publishedVideos, setPublishedVideos] = useState([]);
  const [users, setUsers] = useState([]);
  const [verification, setVerification] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const [dashboard, catalogue, , discoveryCandidates, published, discoveredResult] = await Promise.all([
        apiGet('/api/admin/dashboard'),
        apiGet('/api/anime/admin/catalogue?limit=100'),
        apiGet('/api/videos/pending'),
        apiGet('/api/discovery/candidates?status=all&limit=100'),
        apiGet('/api/videos/approved'),
        apiGet('/api/anime/admin/discovered?limit=100'),
      ]);
      setStats(dashboard);
      setAnimeList(Array.isArray(catalogue?.anime) ? catalogue.anime : []);
      setDiscovered(Array.isArray(discoveredResult?.external) ? discoveredResult.external : []);
      setCandidates(Array.isArray(discoveryCandidates?.videos) ? discoveryCandidates.videos : []);
      setPublishedVideos(Array.isArray(published?.videos) ? published.videos : []);
      if (isSuperadmin) {
        const usersResult = await apiGet('/api/admin/users');
        setUsers(Array.isArray(usersResult?.users) ? usersResult.users : []);
      } else {
        setUsers([]);
      }
    } catch (loadError) {
      setError(loadError.message || 'Could not load the admin dashboard.');
    } finally {
      setLoading(false);
    }
  }, [isSuperadmin]);

  useEffect(() => {
    if (isAdmin) loadDashboard();
  }, [isAdmin, loadDashboard]);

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
    const identifier = `${anime.provider}-${anime.externalId}`;
    performAction(
      () => apiPost(`/api/anime/import/${encodeURIComponent(identifier)}`, {}),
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

  const updateUserRole = (target, role) => {
    if (!window.confirm(`Change ${target.username}'s role to ${role}?`)) return;
    performAction(
      () => apiPatch(`/api/admin/users/${encodeURIComponent(target._id)}/role`, { role }),
      'User role updated.',
    );
  };


  if (!isAdmin) return null;
  if (loading) return <div className="zn-page"><PageLoader label="Loading admin dashboard" /></div>;

  const pendingVideos = candidates.filter((video) => video.approvalStatus === 'pending' && !video.approved);
  const reviewCount = pendingVideos.length;

  return (
    <main className="zn-page" style={{ maxWidth: 1280, margin: '0 auto', padding: '28px 20px 60px', color: '#f5f5f7' }}>
      <header style={{ ...panelStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <p className="zn-eyebrow">ZENOVA CONTENT MANAGEMENT</p>
          <h1 style={{ margin: '6px 0', fontSize: 'clamp(1.7rem, 4vw, 2.4rem)' }}>Admin Dashboard</h1>
          <p className="zn-muted" style={{ margin: 0 }}>Manage the catalogue and review discovered content.</p>
        </div>
        <button type="button" className="zn-btn" disabled={busy || loading} onClick={() => loadDashboard()} style={quietButtonStyle}>
          <RefreshCw size={16} aria-hidden="true" /> Refresh
        </button>
      </header>

      {error && <p className="discovery-message discovery-error" role="alert">{error}</p>}
      {notice && <p className="discovery-message discovery-success" role="status">{notice}</p>}

      <section className="zn-admin-stats" aria-label="Dashboard statistics">
        {[
          ['Anime', stats?.totalAnime ?? animeList.length],
          ['Videos', stats?.totalVideos ?? 0],
          ['Pending review', stats?.pendingVideos ?? reviewCount],
          ['Published', stats?.publishedVideos ?? publishedVideos.length],
          ...(isSuperadmin ? [['Users', stats?.totalUsers ?? users.length]] : []),
        ].map(([label, value]) => <div className="zn-admin-stat" key={label}><strong>{value}</strong><span>{label}</span></div>)}
      </section>

      <section className="zn-panel zn-admin-panel">
        <div className="zn-panel-head">
          <h2>Anime Collection <span className="discovery-count">{animeList.length}</span></h2>
          <Link className="zn-btn" to="/admin/discovery">YouTube Discovery</Link>
        </div>
        {animeList.length ? <div className="zn-admin-scroll">{animeList.map((anime) => (
          <div className="zn-admin-row" key={anime._id || anime.animeId}><Clapperboard size={16} /><span>{anime.name} {anime.releaseYear ? `· ${anime.releaseYear}` : ''}</span><span>{anime.totalEpisodes || 0} episodes</span></div>
        ))}</div> : <p className="discovery-empty">No anime records in the collection yet.</p>}
      </section>

      <section className="zn-panel zn-admin-panel">
        <details open>
          <summary className="zn-panel-head" style={{ cursor: 'pointer' }}>
            <h2>External Discovery <span className="discovery-count">{discovered.length}</span></h2>
          </summary>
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
          <summary className="zn-panel-head" style={{ cursor: 'pointer' }}>
            <h2>Review Queue <span className="discovery-count">{reviewCount}</span></h2>
          </summary>
          <p className="zn-muted">Pending anime and video records awaiting administrative review. Rejecting changes review status only; it does not delete records.</p>
          {!reviewCount ? <p className="discovery-empty">No candidates are waiting for review.</p> : <div className="zn-admin-scroll">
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
