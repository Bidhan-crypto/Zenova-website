import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clapperboard, History, Play, Search } from 'lucide-react';
import { EmptyState, ErrorState, SkeletonCard } from '../components/ui/Feedback.jsx';
import { apiGet } from '../services/api.js';
import { formatWatchDate, getPosterUrl } from '../utils/anime.js';

const FILTERS = [
  { id: 'all', label: 'All activity' },
  { id: 'watched-today', label: 'Today' },
  { id: 'watched-this-week', label: 'This week' },
  { id: 'completed', label: 'Completed' },
];

const HistoryPage = () => {
  const [watchHistory, setWatchHistory] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const signedIn = Boolean(localStorage.getItem('zenova_token'));

  const loadHistory = async () => {
    if (!localStorage.getItem('zenova_token')) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const { user } = await apiGet('/api/users/me');
      setWatchHistory(user.watchHistory || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const filteredHistory = useMemo(() => watchHistory.filter((entry) => {
    if (!entry.animeId) return false;
    const watchedAt = new Date(entry.watchedAt);
    if (filter === 'watched-today') return watchedAt.toDateString() === new Date().toDateString();
    if (filter === 'watched-this-week') return Date.now() - watchedAt.getTime() <= 7 * 24 * 60 * 60 * 1000;
    if (filter === 'completed') {
      return entry.episodeNumber >= entry.animeId.totalEpisodes && entry.animeId.totalEpisodes > 0;
    }
    return true;
  }), [filter, watchHistory]);

  return (
    <div className="zn-page">
      <header className="zn-page-header">
        <div>
          <p className="zn-eyebrow">Your library</p>
          <h1 className="zn-page-title">Watch history</h1>
          <p className="zn-page-description">
            {signedIn
              ? `${watchHistory.length} episode${watchHistory.length === 1 ? '' : 's'} saved to your account.`
              : 'Sign in to keep track of every episode you watch.'}
          </p>
        </div>
        {signedIn ? (
          <span className="zn-count-pill"><History size={15} aria-hidden="true" /> {watchHistory.length} entries</span>
        ) : null}
      </header>

      {signedIn ? (
        <div className="zn-filter-bar" role="group" aria-label="Filter watch history">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`zn-filter${filter === item.id ? ' is-active' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {!signedIn ? (
        <EmptyState
          icon={History}
          title="Sign in to view your history"
          description="Your watch history is private to your account and syncs across devices."
        >
          <Link to="/login" className="zn-btn zn-btn-primary">Sign in</Link>
          <Link to="/register" className="zn-btn zn-btn-secondary">Create account</Link>
        </EmptyState>
      ) : loading ? (
        <div className="zn-grid zn-catalogue-grid">
          {Array.from({ length: 6 }, (_, index) => <SkeletonCard key={index} />)}
        </div>
      ) : error ? (
        <ErrorState title="Could not load watch history" message={error} onRetry={loadHistory} />
      ) : filteredHistory.length === 0 ? (
        <EmptyState
          icon={watchHistory.length ? Search : Clapperboard}
          title={watchHistory.length ? 'No activity in this period' : 'No watch history yet'}
          description={
            watchHistory.length
              ? 'Try a different filter to see more of your activity.'
              : 'Episodes you watch while signed in will appear here.'
          }
        >
          <Link to="/anime" className="zn-btn zn-btn-primary">Find something to watch</Link>
        </EmptyState>
      ) : (
        <div className="zn-history-grid">
          {filteredHistory.map((entry) => (
            <Link
              key={entry._id}
              to={`/watch/${entry.animeId.animeId}/${entry.seasonNumber}/${entry.episodeNumber}`}
              className="zn-history-card"
            >
              <div className="zn-history-media">
                {getPosterUrl(entry.animeId) ? (
                  <img src={getPosterUrl(entry.animeId)} alt="" loading="lazy" decoding="async" width={118} height={118} />
                ) : (
                  <span className="zn-continue-placeholder"><Clapperboard size={22} /></span>
                )}
                <span className="zn-history-play" aria-hidden="true"><Play size={16} fill="currentColor" /></span>
                <span className="zn-history-episode">S{entry.seasonNumber} E{entry.episodeNumber}</span>
              </div>
              <div className="zn-history-copy">
                <h2>{entry.animeId.name}</h2>
                <p>Season {entry.seasonNumber} · Episode {entry.episodeNumber}</p>
                <small>{formatWatchDate(entry.watchedAt)}</small>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

export default HistoryPage;
