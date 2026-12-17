import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Info,
  PlayCircle,
  Tv,
} from 'lucide-react';
import AnimePlayer from '../components/player/AnimePlayer.jsx';
import { ErrorState, PageLoader } from '../components/ui/Feedback.jsx';
import { apiGet, apiPost } from '../services/api.js';
import {
  getAnimeDescription,
  getEpisodeLabel,
  getFlatEpisodes,
  getPublicSeasons,
  getSeasonCount,
  getWatchPath,
  languageLabel,
} from '../utils/anime.js';

const WatchPage = () => {
  const { animeId, season, episode } = useParams();
  const [anime, setAnime] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    const loadAnime = async () => {
      try {
        const data = await apiGet(`/api/anime/${encodeURIComponent(animeId)}`);
        if (!cancelled) setAnime(data);
      } catch (requestError) {
        if (!cancelled) setError(requestError.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadAnime();
    return () => {
      cancelled = true;
    };
  }, [animeId]);

  const seasons = useMemo(() => getPublicSeasons(anime), [anime]);
  const episodes = useMemo(() => getFlatEpisodes(seasons), [seasons]);
  const selected = useMemo(
    () =>
      episodes.find(
        (item) =>
          item.seasonNumber === Number(season) && item.episodeNumber === Number(episode)
      ) || null,
    [episodes, season, episode]
  );
  const selectedIndex = selected
    ? episodes.findIndex(
        (item) =>
          item.seasonNumber === selected.seasonNumber
          && item.episodeNumber === selected.episodeNumber
      )
    : -1;

  useEffect(() => {
    if (!selected || !localStorage.getItem('zenova_token')) return undefined;
    let cancelled = false;
    setHistoryError('');
    apiPost('/api/users/watch-history', {
      animeId,
      seasonNumber: selected.seasonNumber,
      episodeNumber: selected.episodeNumber,
    }).catch((requestError) => {
      if (!cancelled) setHistoryError(requestError.message);
    });

    return () => {
      cancelled = true;
    };
  }, [animeId, selected]);

  const goToEpisode = (target, replace = true) => {
    if (!target) return;
    const path = getWatchPath(animeId, target);
    if (path) navigate(path, { replace });
  };

  if (loading) {
    return (
      <div className="zn-page">
        <PageLoader label="Loading episode..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="zn-page">
        <ErrorState title="Could not load this anime" message={error} />
        <div className="zn-center">
          <Link to={`/anime/${animeId}`} className="zn-btn zn-btn-secondary">Back to anime</Link>
        </div>
      </div>
    );
  }

  if (!selected) {
    const first = episodes[0];
    return (
      <div className="zn-page">
        <ErrorState
          title="Episode not available"
          message="This episode is not approved or is no longer available in the public catalogue."
        />
        <div className="zn-center">
          {first ? (
            <button
              type="button"
              className="zn-btn zn-btn-primary"
              onClick={() => goToEpisode(first, false)}
            >
              Play season {first.seasonNumber} episode {first.episodeNumber}
            </button>
          ) : null}
          <Link to={`/anime/${animeId}`} className="zn-btn zn-btn-secondary">Back to anime</Link>
        </div>
      </div>
    );
  }

  const currentSeason = seasons.find((item) => item.seasonNumber === selected.seasonNumber);
  const seasonEpisodeCount = currentSeason?.episodes.length || 0;

  return (
    <div className="zn-page zn-watch-page">
      <nav className="zn-breadcrumb" aria-label="Breadcrumb">
        <Link to={`/anime/${animeId}`}><ArrowLeft size={15} aria-hidden="true" /> {anime.name}</Link>
        <span>/</span>
        <span>Season {selected.seasonNumber}</span>
        <span>/</span>
        <span>Episode {selected.episodeNumber}</span>
      </nav>

      <header className="zn-watch-header">
        <div>
          <p className="zn-eyebrow">Now watching</p>
          <h1>{anime.name}</h1>
          <p className="zn-watch-subtitle">
            Season {selected.seasonNumber} · Episode {selected.episodeNumber}
            {selected.language ? ` · ${languageLabel(selected.language)}` : ''}
            {' · '}{getSeasonCount(anime)} season{getSeasonCount(anime) === 1 ? '' : 's'} · {episodes.length} episodes
          </p>
        </div>
        <div className="zn-watch-nav">
          <button
            type="button"
            className="zn-btn zn-btn-secondary zn-btn-sm"
            onClick={() => goToEpisode(episodes[selectedIndex - 1])}
            disabled={selectedIndex <= 0}
          >
            <ChevronLeft size={16} aria-hidden="true" /> Previous
          </button>
          <button
            type="button"
            className="zn-btn zn-btn-secondary zn-btn-sm"
            onClick={() => goToEpisode(episodes[selectedIndex + 1])}
            disabled={selectedIndex < 0 || selectedIndex >= episodes.length - 1}
          >
            Next <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="zn-watch-layout">
        <div className="zn-watch-main">
          <AnimePlayer
            episode={selected}
            animeTitle={anime.name}
            seasonNumber={selected.seasonNumber}
            episodeNumber={selected.episodeNumber}
            onPrevEpisode={selectedIndex > 0 ? () => goToEpisode(episodes[selectedIndex - 1]) : undefined}
            onNextEpisode={
              selectedIndex >= 0 && selectedIndex < episodes.length - 1
                ? () => goToEpisode(episodes[selectedIndex + 1])
                : undefined
            }
          />

          {historyError ? (
            <p className="zn-inline-note" role="status">
              Watch history could not be saved: {historyError}
            </p>
          ) : null}

          <section className="zn-watch-info">
            <p className="zn-eyebrow">Episode details</p>
            <h2>{getEpisodeLabel(selected)}</h2>
            <p className="zn-watch-description">{getAnimeDescription(anime)}</p>
            <div className="zn-watch-tags">
              {selected.language ? <span className="zn-badge zn-badge-soft">{languageLabel(selected.language)}</span> : null}
              {anime.genres?.map((genre) => (
                <Link key={genre} to={`/genres?genre=${encodeURIComponent(genre)}`} className="zn-chip">
                  {genre}
                </Link>
              ))}
            </div>
            <p className="zn-content-note">
              <Info size={15} aria-hidden="true" />
              Major platforms use their official YouTube or Facebook embedded player. Authorized direct streams play in Zenova&apos;s HTML5 player. If a video is restricted by the rights holder, it may not be playable here.
            </p>
          </section>
        </div>

        <aside className="zn-watch-side" aria-label="Episode selector">
          <div className="zn-watch-side-head">
            <h2><Tv size={17} aria-hidden="true" /> Episodes</h2>
            <span>{seasonEpisodeCount} in season {selected.seasonNumber}</span>
          </div>

          <div className="zn-season-tabs zn-season-tabs-compact" role="tablist" aria-label="Seasons">
            {seasons.map((item) => (
              <button
                key={item.seasonNumber}
                type="button"
                role="tab"
                aria-selected={item.seasonNumber === selected.seasonNumber}
                className={`zn-season-tab${item.seasonNumber === selected.seasonNumber ? ' is-active' : ''}`}
                onClick={() => goToEpisode(item.episodes[0])}
              >
                S{item.seasonNumber}
                <span>{item.episodes.length}</span>
              </button>
            ))}
          </div>

          <div className="zn-watch-episode-list">
            {currentSeason?.episodes.map((item) => {
              const active = item.episodeNumber === selected.episodeNumber;
              return (
                <button
                  key={item.episodeNumber}
                  type="button"
                  className={`zn-watch-episode${active ? ' is-active' : ''}`}
                  onClick={() => goToEpisode(item)}
                  aria-current={active ? 'true' : undefined}
                >
                  <span className="zn-watch-episode-num">
                    {active ? <PlayCircle size={15} /> : item.episodeNumber}
                  </span>
                  <span className="zn-watch-episode-copy">
                    <strong>Episode {item.episodeNumber}</strong>
                    <small>{getEpisodeLabel(item)}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
};

export default WatchPage;
