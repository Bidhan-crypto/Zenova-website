import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, CheckCircle2, Clapperboard, Clock3, RefreshCw, Search, ShieldCheck, XCircle } from 'lucide-react';
import { apiGet, apiPatch, apiPost } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';

const cardStyle = {
  background: 'linear-gradient(145deg, rgba(27, 29, 38, 0.88), rgba(15, 16, 22, 0.94))',
  border: '1px solid rgba(255, 255, 255, 0.09)',
  borderRadius: '18px',
  padding: '22px',
  marginBottom: '18px',
  boxShadow: '0 18px 50px rgba(0, 0, 0, 0.18)',
  backdropFilter: 'blur(18px)',
};

const inputStyle = {
  background: 'rgba(7, 8, 12, 0.72)',
  color: '#fff',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  borderRadius: '10px',
  padding: '11px 13px',
  minWidth: 0,
};

const buttonStyle = {
  background: 'linear-gradient(135deg, #ff9a3d, #ff6b35)',
  color: '#161014',
  border: '1px solid rgba(255, 255, 255, 0.18)',
  borderRadius: '11px',
  padding: '11px 16px',
  fontWeight: 600,
  cursor: 'pointer',
  boxShadow: '0 8px 24px rgba(255, 112, 50, 0.18)',
};

class AutoDiscoveryErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // Surface the real failure in the console instead of hiding it.
    console.error('Auto Discovery failed to render:', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="discovery-shell" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px' }}>
        <div role="alert" style={{ ...cardStyle, textAlign: 'center' }}>
          <h2>Auto Discovery could not be displayed</h2>
          <p style={{ color: '#a5a9b8' }}>
            {this.state.error?.message || 'An unexpected error occurred while rendering this page.'}
          </p>
          <button type="button" onClick={() => window.location.reload()} style={buttonStyle}>
            Reload page
          </button>
        </div>
      </div>
    );
  }
}

const AutoDiscoveryPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const [overview, setOverview] = useState(null);
  const [channels, setChannels] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [channelForm, setChannelForm] = useState({
    channelId: '',
    channelName: '',
    territory: '',
    permittedContent: '',
    permissionExpiresAt: '',
    rightsVerificationStatus: 'pending',
    rightsConfirmed: false,
  });
  const [candidateForms, setCandidateForms] = useState({});
  const [verification, setVerification] = useState({});
  const [candidateQuery, setCandidateQuery] = useState('');
  const [candidateFilter, setCandidateFilter] = useState('all');
  const [debouncedCandidateQuery, setDebouncedCandidateQuery] = useState('');

  // Debounced search query (300ms delay)
  useEffect(() => {
    const timeoutId = setTimeout(() => setDebouncedCandidateQuery(candidateQuery), 300);
    return () => clearTimeout(timeoutId);
  }, [candidateQuery]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    setError('');
    try {
      const [overviewResult, channelResult, candidateResult] = await Promise.all([
        apiGet('/api/discovery/overview'),
        apiGet('/api/discovery/channels'),
        apiGet('/api/discovery/candidates?status=all'),
      ]);
      setOverview(overviewResult);
      setChannels(Array.isArray(channelResult?.channels) ? channelResult.channels : []);
      setCandidates(Array.isArray(candidateResult?.videos) ? candidateResult.videos : []);
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) loadData();
  }, [isAdmin, loadData]);

  const addChannel = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiPost('/api/discovery/channels', {
        ...channelForm,
        permissionExpiresAt: channelForm.permissionExpiresAt || null,
      });
      setNotice(result.message);
      setChannelForm({
        channelId: '',
        channelName: '',
        territory: '',
        permittedContent: '',
        permissionExpiresAt: '',
        rightsVerificationStatus: 'pending',
        rightsConfirmed: false,
      });
      await loadData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const updateChannel = async (channel, changes) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiPatch(
        `/api/discovery/channels/${encodeURIComponent(channel.channelId)}`,
        changes
      );
      setNotice(result.message);
      await loadData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const runScan = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiPost('/api/discovery/scan', {});
      await loadData();
      if (result.status === 'failed') {
        setError(result.message || 'The YouTube discovery scan failed.');
      } else {
        setNotice(
          `Scan ${result.status}: ${result.rawVideoCount} videos checked, `
          + `${result.newVideoCount} new, ${result.organizedCount} organized, `
          + `${result.publishedCount || 0} auto-published, `
          + `${result.pendingReviewCount} pending review, ${result.rejectedCount} rejected.`
        );
      }
    } catch (requestError) {
      await loadData();
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const organizeCandidate = async (video) => {
    const form = candidateForms[video.videoId] || {};
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiPatch(
        `/api/discovery/candidates/${encodeURIComponent(video.videoId)}/metadata`,
        {
          animeTitle: form.animeTitle ?? video.animeId?.name ?? video.animeTitle ?? undefined,
          episodeTitle: form.episodeTitle ?? video.episodeTitle ?? undefined,
          seasonNumber: form.seasonNumber ?? video.seasonNumber ?? undefined,
          episodeNumber: form.episodeNumber ?? video.episodeNumber ?? undefined,
          language: form.language ?? (
            ['hi', 'ja', 'en'].includes(video.audioLanguage)
              ? video.audioLanguage
              : ['hi', 'ja', 'en'].includes(video.language)
                ? video.language
                : undefined
          ),
        }
      );
      setNotice(result.message);
      await loadData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const reviewVideo = async (video, action) => {
    const checks = verification[video.videoId] || {};
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiPost(
        `/api/videos/${encodeURIComponent(video.videoId)}/review`,
        {
          action,
          animeId: video.animeId?.animeId,
          seasonNumber: video.seasonNumber,
          episodeNumber: video.episodeNumber,
          language: ['hi', 'ja', 'en'].includes(video.audioLanguage)
            ? video.audioLanguage
            : video.language,
          authorizationConfirmed: checks.authorization === true,
          identityConfirmed: checks.identity === true,
          contentReviewed: checks.content === true,
        }
      );
      setNotice(result.message);
      await loadData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const setCandidateField = (videoId, field, value) => {
    setCandidateForms((current) => ({
      ...current,
      [videoId]: { ...current[videoId], [field]: value },
    }));
  };

  const setCheck = (videoId, field, checked) => {
    setVerification((current) => ({
      ...current,
      [videoId]: { ...current[videoId], [field]: checked },
    }));
  };

  const metrics = overview ? [
    ['Discovered videos', overview.totalDiscoveredVideos],
    ['New (24 hours)', overview.newVideos],
    ['Matched anime', overview.matchedAnime],
    ['Pending verification', overview.pendingVerification],
    ['Approved episodes', overview.approvedEpisodes],
    ['Rejected', overview.rejectedVideos],
  ] : [];
  const metricIcons = [Clapperboard, Activity, CheckCircle2, Clock3, ShieldCheck, XCircle];
  const filteredCandidates = useMemo(() => {
    const rows = Array.isArray(candidates) ? candidates : [];
    const query = (debouncedCandidateQuery || '').trim().toLowerCase();
    return rows.filter((video) => {
      if (!video) return false;
      const searchText = [
        video.title,
        video.animeId?.name,
        video.animeTitle,
        video.channelTitle,
      ].filter(Boolean).join(' ').toLowerCase();
      const matchesQuery = !query || searchText.includes(query);
      const matchesFilter = candidateFilter === 'all'
        || (candidateFilter === 'organize' && (
          !video.animeId
          || !Number.isInteger(Number(video.seasonNumber))
          || Number(video.seasonNumber) < 1
          || !Number.isInteger(Number(video.episodeNumber))
          || Number(video.episodeNumber) < 1
          || !['hi', 'ja', 'en'].includes(
            ['hi', 'ja', 'en'].includes(video.audioLanguage) ? video.audioLanguage : video.language
          )
        ))
        || (candidateFilter === 'approve'
          && video.approvalStatus === 'pending'
          && video.discoveryStatus === 'organized');
      return matchesQuery && matchesFilter;
    });
  }, [candidates, candidateFilter, debouncedCandidateQuery]);

  const flagLookup = useMemo(
    () => Object.fromEntries(candidates.map((video) => [
      video?.videoId,
      {
        flags: Array.isArray(video?.reviewFlags) ? video.reviewFlags : [],
        blockers: Array.isArray(video?.reviewBlockers) ? video.reviewBlockers : [],
      },
    ])),
    [candidates]
  );

  if (!isAdmin) {
    return (
      <div className="discovery-shell" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px' }}>
        <div role="alert" style={{ ...cardStyle, textAlign: 'center' }}>
          <h2>Administrator access required</h2>
          <p style={{ color: '#a5a9b8' }}>Sign in with an ADMIN or SUPERADMIN account to manage YouTube discovery.</p>
          <Link to="/login" style={{ color: '#FF8A00' }}>Sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="discovery-shell" style={{ minHeight: '100vh', color: '#f5f5f7' }}>
      <main className="discovery-main" style={{ maxWidth: '1320px', margin: '0 auto', padding: '30px 34px 60px' }}>
        <div className="discovery-hero" style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '24px', flexWrap: 'wrap', padding: '30px' }}>
          <div>
            <div className="discovery-eyebrow"><span className="discovery-live-dot" /> ZENOVA STUDIO · CONTENT PIPELINE</div>
            <h1 style={{ fontSize: 'clamp(1.8rem, 4vw, 2.7rem)', letterSpacing: '-0.04em', margin: '12px 0 8px' }}>Auto Discovery</h1>
            <p style={{ color: '#a5a9b8', maxWidth: '660px', lineHeight: 1.65, margin: 0 }}>
              Find new episodes, sort them into the right anime collection, and review everything before it goes live.
            </p>
          </div>
          <div className="discovery-hero-actions">
            <Link to="/admin" className="discovery-quiet-link">Admin dashboard</Link>
            <button type="button" disabled={busy} onClick={runScan} style={buttonStyle}>
              <RefreshCw size={16} className={busy ? 'discovery-spin' : ''} />
              {busy ? 'Scanning…' : 'Scan now'}
            </button>
          </div>
        </div>

        {error && <p className="discovery-message discovery-error" role="alert">{error}</p>}
        {notice && <p className="discovery-message discovery-success" role="status">{notice}</p>}

        <section className="discovery-metrics" aria-label="Discovery metrics">
          {metrics.map(([label, value], index) => {
            const Icon = metricIcons[index];
            return (
            <div key={label} className="discovery-metric">
              <div className="discovery-metric-icon"><Icon size={18} /></div>
              <strong>{value ?? 0}</strong>
              <span>{label}</span>
            </div>
            );
          })}
        </section>

        <section className="discovery-section" style={cardStyle}>
          <div className="discovery-section-heading">
            <div>
              <div className="discovery-eyebrow">AUTOMATION</div>
              <h2>Scan status</h2>
            </div>
            <span className={`discovery-status-pill ${overview?.lastScan?.status === 'succeeded' ? 'is-good' : ''}`}>
              <span className="discovery-status-dot" />
              {overview?.lastScan?.status || 'Waiting for first scan'}
            </span>
          </div>
          <p className="discovery-muted">
            {overview?.lastScan
              ? `Latest scan: ${new Date(overview.lastScan.startedAt).toLocaleString()} — ${overview.lastScan.status}. `
                + `${overview.lastScan.scannedChannelCount}/${overview.lastScan.channelCount} channels, `
                + `${overview.lastScan.rawVideoCount} uploads, ${overview.lastScan.newVideoCount} new.`
              : 'No scan has run yet.'}
          </p>
          {overview?.lastSuccessfulScan && (
            <p className="discovery-muted">
              Last successful scan: {new Date(overview.lastSuccessfulScan.completedAt).toLocaleString()}
            </p>
          )}
          {overview?.lastScan?.errorReason && (
            <p role="alert" className="discovery-error-text">Last scan error: {overview.lastScan.errorReason}</p>
          )}
          <p className="discovery-hint" style={{ marginBottom: 0 }}>
            Scheduled every {overview?.scanIntervalMinutes || 360} minutes; up to {overview?.scanMaxVideosPerChannel || 50} recent uploads per channel. API keys stay on the backend.
          </p>
        </section>

        <section style={cardStyle}>
          <div className="discovery-section-heading">
            <div>
              <div className="discovery-eyebrow">SOURCES</div>
              <h2>Authorised YouTube channels</h2>
            </div>
            <span className="discovery-count">{channels.length} configured</span>
          </div>
          <p className="discovery-muted">Only add channels where Zenova has permission for the listed territory and content. Scans include active channels with verified, unexpired permission; genuine 20–31 minute episodes are auto-organized and published, while uncertain uploads stay as unpublished candidates for review.</p>
          <form onSubmit={addChannel} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
            <input aria-label="YouTube channel ID" required placeholder="YouTube channel ID" value={channelForm.channelId} onChange={(event) => setChannelForm({ ...channelForm, channelId: event.target.value })} style={inputStyle} />
            <input aria-label="Channel name" required placeholder="Channel name" value={channelForm.channelName} onChange={(event) => setChannelForm({ ...channelForm, channelName: event.target.value })} style={inputStyle} />
            <input aria-label="Rights territory" required placeholder="Territory (e.g. India)" value={channelForm.territory} onChange={(event) => setChannelForm({ ...channelForm, territory: event.target.value })} style={inputStyle} />
            <input aria-label="Permitted content" required placeholder="Permitted content" value={channelForm.permittedContent} onChange={(event) => setChannelForm({ ...channelForm, permittedContent: event.target.value })} style={inputStyle} />
            <input aria-label="Permission expiry date" type="date" value={channelForm.permissionExpiresAt} onChange={(event) => setChannelForm({ ...channelForm, permissionExpiresAt: event.target.value })} style={inputStyle} />
            <select aria-label="Rights verification status" value={channelForm.rightsVerificationStatus} onChange={(event) => setChannelForm({ ...channelForm, rightsVerificationStatus: event.target.value })} style={inputStyle}>
              <option value="pending">Pending verification</option>
              <option value="verified">Verified permission</option>
              <option value="rejected">Rejected</option>
            </select>
            {channelForm.rightsVerificationStatus === 'verified' && (
              <label style={{ color: '#ddd' }}>
                <input type="checkbox" checked={channelForm.rightsConfirmed} onChange={(event) => setChannelForm({ ...channelForm, rightsConfirmed: event.target.checked })} />
                {' '}I verified the rights and territory.
              </label>
            )}
            <button type="submit" disabled={busy} style={buttonStyle}>Add channel</button>
          </form>

          <div style={{ marginTop: '20px' }}>
            {channels.map((channel) => (
              <ChannelRow key={channel.channelId} channel={channel} busy={busy} onUpdate={updateChannel} />
            ))}
            {!channels.length && <p className="discovery-empty">No channels configured yet.</p>}
          </div>
        </section>

        <section style={cardStyle}>
          <div className="discovery-section-heading candidate-heading">
            <div>
              <div className="discovery-eyebrow">LIBRARY ORGANIZATION</div>
              <h2>Candidate review <span className="discovery-count">{candidates.length}</span></h2>
            </div>
            <div className="candidate-tools">
              <label className="candidate-search">
                <Search size={17} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search candidates"
                  placeholder="Search title, anime or channel"
                  value={candidateQuery}
                  onChange={(event) => setCandidateQuery(event.target.value)}
                />
              </label>
              <select aria-label="Filter candidates" value={candidateFilter} onChange={(event) => setCandidateFilter(event.target.value)} style={inputStyle}>
                <option value="all">All candidates</option>
                <option value="organize">Needs organizing</option>
                <option value="approve">Ready to review</option>
              </select>
            </div>
          </div>
          {!candidates.length && <p className="discovery-empty">No pending candidates. Run a scan after configuring channels.</p>}
          {candidates.length > 0 && !filteredCandidates.length && <p className="discovery-empty">No candidates match your search or filter.</p>}
          {filteredCandidates.map((video) => {
            const form = candidateForms[video.videoId] || {};
            const checks = verification[video.videoId] || {};
            const detectedLanguage = ['hi', 'ja', 'en'].includes(video.audioLanguage)
              ? video.audioLanguage
              : video.language;
            const canReview = video.approvalStatus === 'pending' && !video.approved;
            const canApprove = canReview
              && video.discoveryStatus === 'organized'
              && video.approvalStatus === 'pending'
              && !video.rejectionReason
              && video.animeId?.animeId
              && Number.isInteger(Number(video.seasonNumber))
              && Number(video.seasonNumber) > 0
              && Number.isInteger(Number(video.episodeNumber))
              && Number(video.episodeNumber) > 0
              && ['hi', 'ja', 'en'].includes(detectedLanguage);
            return (
              <article key={video.videoId} className="candidate-card">
                <div className="candidate-layout">
                  {video.thumbnailUrl
                    ? <img className="candidate-thumbnail" src={video.thumbnailUrl} alt="" loading="lazy" width={120} height={90} />
                    : <div className="candidate-thumbnail candidate-thumbnail-empty"><Clapperboard size={28} /></div>}
                  <div className="candidate-content">
                    <div className="candidate-title-row">
                      <h3>{video.videoUrl
                        ? <a href={video.videoUrl} target="_blank" rel="noreferrer">{video.title}</a>
                        : video.title}</h3>
                      <span className={`discovery-status-pill ${canApprove ? 'is-good' : ''}`}>
                        <span className="discovery-status-dot" />
                        {canApprove ? 'Ready to review' : video.approvalStatus || video.discoveryStatus}
                      </span>
                    </div>
                    <p className="candidate-meta">
                      {video.channelTitle || 'Unknown channel'} · {Math.floor((video.durationSeconds || 0) / 60)}:{String((video.durationSeconds || 0) % 60).padStart(2, '0')} · {detectedLanguage || 'unknown'}
                    </p>
                    <p className="candidate-match">
                      <span>Anime</span> {video.animeId?.name || video.animeTitle || 'Unmatched'}
                      <span className="candidate-separator">/</span>
                      <span>Season {video.seasonNumber || '?'}</span>
                      <span>Episode {video.episodeNumber || '?'}</span>
                      {video.episodeTitle && <span>· {video.episodeTitle}</span>}
                      <span className="candidate-separator">·</span>
                      <span>Review: {video.approvalStatus || 'pending'}</span>
                      <span>Publication: {video.publicationStatus || 'unpublished'}</span>
                    </p>
                    {(flagLookup[video.videoId]?.flags || []).map((flag) => (
                      <p key={flag} className="candidate-flag">{flag}</p>
                    ))}
                    {(flagLookup[video.videoId]?.blockers || []).map((blocker) => (
                      <p key={blocker} className="candidate-flag">{blocker}</p>
                    ))}
                    {video.rejectionReason && <p className="discovery-error-text">{video.rejectionReason}</p>}

                    {isAdmin && !video.approved && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px', marginTop: '10px' }}>
                        <input aria-label={`Anime title for ${video.title}`} placeholder="Verified anime title" value={form.animeTitle ?? video.animeId?.name ?? video.animeTitle ?? ''} onChange={(event) => setCandidateField(video.videoId, 'animeTitle', event.target.value)} style={inputStyle} />
                        <input aria-label={`Episode title for ${video.title}`} placeholder="Episode title (optional)" value={form.episodeTitle ?? video.episodeTitle ?? ''} onChange={(event) => setCandidateField(video.videoId, 'episodeTitle', event.target.value)} style={inputStyle} />
                        <input aria-label={`Season number for ${video.title}`} type="number" min="1" placeholder="Season (verify)" value={form.seasonNumber ?? video.seasonNumber ?? ''} onChange={(event) => setCandidateField(video.videoId, 'seasonNumber', event.target.value)} style={inputStyle} />
                        <input aria-label={`Episode number for ${video.title}`} type="number" min="1" placeholder="Episode (verify)" value={form.episodeNumber ?? video.episodeNumber ?? ''} onChange={(event) => setCandidateField(video.videoId, 'episodeNumber', event.target.value)} style={inputStyle} />
                        <select aria-label={`Language for ${video.title}`} value={form.language ?? (['hi', 'ja', 'en'].includes(detectedLanguage) ? detectedLanguage : 'unknown')} onChange={(event) => setCandidateField(video.videoId, 'language', event.target.value)} style={inputStyle}>
                          <option value="unknown">Language (verify)</option>
                          <option value="hi">Hindi</option>
                          <option value="ja">Japanese</option>
                          <option value="en">English</option>
                        </select>
                        <button type="button" disabled={busy} onClick={() => organizeCandidate(video)} style={buttonStyle}>Save metadata corrections</button>
                      </div>
                    )}

                    {canReview && (
                      <div className="candidate-approval">
                        {canApprove && <>
                        <label>
                          <input type="checkbox" checked={checks.authorization === true} onChange={(event) => setCheck(video.videoId, 'authorization', event.target.checked)} />
                          {' '}I verified permission for this channel and territory.
                        </label>
                        <label>
                          <input type="checkbox" checked={checks.identity === true} onChange={(event) => setCheck(video.videoId, 'identity', event.target.checked)} />
                          {' '}I verified anime, season, episode, and language.
                        </label>
                        <label>
                          <input type="checkbox" checked={checks.content === true} onChange={(event) => setCheck(video.videoId, 'content', event.target.checked)} />
                          {' '}I reviewed the video itself and confirmed it is an eligible episode.
                        </label>
                        </>}
                        <div style={{ display: 'flex', gap: '8px' }}>
                          {canApprove && <button type="button" disabled={busy || !checks.authorization || !checks.identity || !checks.content} onClick={() => reviewVideo(video, 'approve')} style={buttonStyle}>Approve and publish</button>}
                          <button type="button" disabled={busy} onClick={() => reviewVideo(video, 'reject')} className="discovery-reject-button">Reject</button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      </main>
    </div>
  );
};

const ChannelRow = ({ channel, busy, onUpdate }) => {
  const [form, setForm] = useState({
    channelName: channel.channelName,
    territory: channel.territory,
    permittedContent: channel.permittedContent,
    permissionExpiresAt: channel.permissionExpiresAt
      ? new Date(channel.permissionExpiresAt).toISOString().slice(0, 10)
      : '',
  });
  const [confirmRights, setConfirmRights] = useState(false);

  useEffect(() => {
    setForm({
      channelName: channel.channelName,
      territory: channel.territory,
      permittedContent: channel.permittedContent,
      permissionExpiresAt: channel.permissionExpiresAt
        ? new Date(channel.permissionExpiresAt).toISOString().slice(0, 10)
        : '',
    });
  }, [channel]);

  const save = (event) => {
    event.preventDefault();
    onUpdate(channel, {
      ...form,
      permissionExpiresAt: form.permissionExpiresAt || null,
      rightsVerificationStatus: 'verified',
      rightsConfirmed: true,
    });
  };

  return (
    <form onSubmit={save} className="channel-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', alignItems: 'center' }}>
      <strong style={{ color: '#FF8A00', overflowWrap: 'anywhere' }}>{channel.channelId}</strong>
      <input aria-label={`Name for channel ${channel.channelId}`} value={form.channelName} onChange={(event) => setForm({ ...form, channelName: event.target.value })} style={inputStyle} />
      <input aria-label={`Territory for channel ${channel.channelId}`} value={form.territory} onChange={(event) => setForm({ ...form, territory: event.target.value })} style={inputStyle} />
      <input aria-label={`Permitted content for channel ${channel.channelId}`} value={form.permittedContent} onChange={(event) => setForm({ ...form, permittedContent: event.target.value })} style={inputStyle} />
      <input aria-label={`Permission expiry for channel ${channel.channelId}`} type="date" value={form.permissionExpiresAt} onChange={(event) => setForm({ ...form, permissionExpiresAt: event.target.value })} style={inputStyle} />
      <span style={{ color: channel.rightsVerificationStatus === 'verified' ? '#8bd18b' : '#ffb36b' }}>
        {channel.rightsVerificationStatus}
      </span>
      <label style={{ color: '#ddd' }}>
        <input type="checkbox" checked={confirmRights} onChange={(event) => setConfirmRights(event.target.checked)} />
        {' '}Confirm rights
      </label>
      <button type="submit" disabled={busy || !confirmRights} style={buttonStyle}>
        Save and verify
      </button>
      <button type="button" disabled={busy} onClick={() => onUpdate(channel, { active: !channel.active })} style={{ ...buttonStyle, background: channel.active ? '#5d2222' : '#333', color: '#fff' }}>
        {channel.active ? 'Deactivate' : 'Activate'}
      </button>
    </form>
  );
};

const AutoDiscoveryPageWithBoundary = (props) => (
  <AutoDiscoveryErrorBoundary>
    <AutoDiscoveryPage {...props} />
  </AutoDiscoveryErrorBoundary>
);

export default AutoDiscoveryPageWithBoundary;
