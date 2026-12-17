import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Clapperboard, Play, Trash2 } from 'lucide-react';
import { CardGridSkeleton, EmptyState, ErrorState } from '../components/ui/Feedback.jsx';
import { apiGet, apiPost } from '../services/api.js';
import {
  formatWatchDate,
  getEpisodeCount,
  getPosterUrl,
  languageLabel,
} from '../utils/anime.js';

const MyListPage = () => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const signedIn = Boolean(localStorage.getItem('zenova_token'));

  const loadUserData = async () => {
    if (!localStorage.getItem('zenova_token')) {
      setUser(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const response = await apiGet('/api/users/me');
      setUser(response.user);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUserData();
  }, []);

  const removeFromList = async (animeId) => {
    setBusyId(animeId);
    try {
      await apiPost('/api/users/my-list', { animeId });
      setUser((current) => current
        ? {
            ...current,
            myList: (current.myList || []).filter((entry) => entry.animeId?.animeId !== animeId),
          }
        : current);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyId('');
    }
  };

  const seen = new Set();
  const items = (user?.myList || []).filter((entry) => {
    const id = entry.animeId?.animeId;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const history = (user?.watchHistory || []).filter((entry) => entry.animeId).slice(0, 6);

  return (
    <div className="zn-page">
      <header className="zn-page-header">
        <div>
          <p className="zn-eyebrow">Your library</p>
          <h1 className="zn-page-title">My List</h1>
          <p className="zn-page-description">
            {items.length > 0
              ? `${items.length} anime saved to your account, ready whenever you are.`
              : 'Save anime to keep track of everything you want to watch.'}
          </p>
        </div>
        {items.length > 0 ? (
          <span className="zn-count-pill"><Bookmark size={15} aria-hidden="true" /> {items.length} saved</span>
        ) : null}
      </header>

      {!signedIn ? (
        <EmptyState
          icon={Bookmark}
          title="Sign in to build your list"
          description="Your saved anime follows your account across devices."
        >
          <Link to="/login" className="zn-btn zn-btn-primary">Sign in</Link>
          <Link to="/register" className="zn-btn zn-btn-secondary">Create account</Link>
        </EmptyState>
      ) : loading ? (
        <CardGridSkeleton count={6} />
      ) : error && !items.length ? (
        <ErrorState title="Could not load your list" message={error} onRetry={loadUserData} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Clapperboard}
          title="Your list is empty"
          description="Open any anime and choose “Add to My List” to save it here."
        >
          <Link to="/anime" className="zn-btn zn-btn-primary">Browse catalogue</Link>
        </EmptyState>
      ) : (
        <>
          {error ? <p className="zn-inline-alert" role="alert">{error}</p> : null}
          <div className="zn-grid zn-list-grid">
            {items.map(({ animeId: anime }) => (
              <article key={anime._id || anime.animeId} className="zn-list-card">
                <Link to={`/anime/${anime.animeId}`} className="zn-list-link">
                  <div className="zn-list-media">
                    {getPosterUrl(anime) ? (
                      <img src={getPosterUrl(anime)} alt="" loading="lazy" decoding="async" width={96} height={144} />
                    ) : (
                      <span className="zn-card-placeholder"><Clapperboard size={26} /></span>
                    )}
                    <span className="zn-list-play" aria-hidden="true"><Play size={17} fill="currentColor" /></span>
                    <span className="zn-list-badge">{getEpisodeCount(anime)} EP</span>
                  </div>
                  <div className="zn-list-copy">
                    <h2>{anime.name}</h2>
                    <p>
                      {languageLabel(anime.availableLanguages?.[0]) || 'Anime'}
                      {anime.releaseYear ? ` · ${anime.releaseYear}` : ''}
                    </p>
                  </div>
                </Link>
                <button
                  type="button"
                  className="zn-list-remove"
                  aria-label={`Remove ${anime.name} from My List`}
                  onClick={() => removeFromList(anime.animeId)}
                  disabled={busyId === anime.animeId}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  {busyId === anime.animeId ? 'Removing…' : 'Remove'}
                </button>
              </article>
            ))}
          </div>
        </>
      )}

      {signedIn && !loading && history.length > 0 ? (
        <section className="zn-section zn-list-activity">
          <div className="zn-section-head">
            <div className="zn-section-heading">
              <p className="zn-eyebrow">Recently watched</p>
              <h2 className="zn-section-title">Pick up the story</h2>
            </div>
            <Link to="/history" className="zn-view-all">Full history</Link>
          </div>
          <div className="zn-activity-list">
            {history.map((entry) => (
              <Link
                key={entry._id}
                to={`/watch/${entry.animeId.animeId}/${entry.seasonNumber}/${entry.episodeNumber}`}
                className="zn-activity-item"
              >
                <span className="zn-activity-thumb">
                  {getPosterUrl(entry.animeId) ? <img src={getPosterUrl(entry.animeId)} alt="" loading="lazy" width={46} height={46} /> : null}
                </span>
                <span className="zn-activity-copy">
                  <strong>{entry.animeId.name}</strong>
                  <small>Season {entry.seasonNumber} · Episode {entry.episodeNumber}</small>
                </span>
                <span className="zn-activity-time">{formatWatchDate(entry.watchedAt)}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};

export default MyListPage;
