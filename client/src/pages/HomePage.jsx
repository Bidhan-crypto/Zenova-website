import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Flame,
  Play,
  Sparkles,
  Tag,
  TrendingUp,
} from 'lucide-react';
import AnimeCard from '../components/anime/AnimeCard.jsx';
import SectionHeader from '../components/ui/SectionHeader.jsx';
import { EmptyState, ErrorState, PageLoader } from '../components/ui/Feedback.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiGet } from '../services/api.js';
import {
  formatWatchDate,
  getContinueWatching,
  getEpisodeCount,
  getFirstEpisode,
  getAnimeDescription,
  getPosterUrl,
  getSeasonCount,
  getWatchPath,
  languageLabels,
} from '../utils/anime.js';

const HERO_INTERVAL = 7000;
const HERO_SLIDE_LIMIT = 3;
const RAIL_LIMIT = 8;
const GENRE_LIMIT = 6;

const SectionRail = React.memo(({ eyebrow, title, items, actionTo, ranked = false }) => {
  const railRef = useRef(null);

  const scrollRail = (direction) => {
    const rail = railRef.current;
    if (!rail) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    rail.scrollBy({
      left: direction * rail.clientWidth * 0.82,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  const visibleItems = useMemo(() => items.slice(0, RAIL_LIMIT), [items]);

  if (!visibleItems.length) return null;

  return (
    <section className="zn-section">
      <SectionHeader eyebrow={eyebrow} title={title} actionTo={actionTo} />
      <div className="zn-rail-wrap">
        <div className="zn-rail" ref={railRef}>
          {visibleItems.map((anime, index) => (
            <AnimeCard key={anime.animeId} anime={anime} rank={ranked ? index + 1 : null} />
          ))}
        </div>
        <div className="zn-rail-controls" aria-hidden="true">
          <button type="button" className="zn-rail-btn" tabIndex={-1} onClick={() => scrollRail(-1)}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" className="zn-rail-btn" tabIndex={-1} onClick={() => scrollRail(1)}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </section>
  );
});

const Hero = ({ slides }) => {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  const limitedSlides = useMemo(() => slides.slice(0, HERO_SLIDE_LIMIT), [slides]);

  useEffect(() => {
    if (active > limitedSlides.length - 1) setActive(0);
  }, [active, limitedSlides.length]);

  useEffect(() => {
    if (paused || limitedSlides.length < 2) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    const timer = window.setTimeout(() => {
      setActive((current) => (current + 1) % limitedSlides.length);
    }, HERO_INTERVAL);

    return () => window.clearTimeout(timer);
  }, [active, paused, limitedSlides.length]);

  if (!limitedSlides.length) return null;

  const slide = limitedSlides[active] || limitedSlides[0];
  const firstEpisode = slide.firstEpisode || getFirstEpisode(slide);
  const watchPath = getWatchPath(slide.animeId, firstEpisode);
  const languages = languageLabels(slide.availableLanguages || []).slice(0, 3);
  const genres = (slide.genres || []).slice(0, 3);
  const backdrop = slide.bannerUrl || slide.posterUrl;
  const poster = getPosterUrl(slide);

  return (
    <section
      className="zn-hero"
      aria-roledescription="carousel"
      aria-label="Trending anime"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="zn-hero-backdrop" key={slide.animeId}>
        {backdrop ? (
          <img
            src={backdrop}
            alt=""
            fetchPriority={active === 0 ? 'high' : 'low'}
            loading={active === 0 ? 'eager' : 'lazy'}
            decoding="async"
          />
        ) : null}
      </div>
      <div className="zn-hero-overlay" aria-hidden="true" />

      <span className="zn-hero-glow" aria-hidden="true" />

      <div className="zn-hero-content">
        <p className="zn-hero-eyebrow">
          <Flame size={15} aria-hidden="true" />
          Trending on Zenova
          <span className="zn-hero-index">
            {String(active + 1).padStart(2, '0')} / {String(limitedSlides.length).padStart(2, '0')}
          </span>
        </p>

        <h1 className="zn-hero-title">{slide.name}</h1>

        <div className="zn-hero-meta">
          {slide.releaseYear ? <span>{slide.releaseYear}</span> : null}
          <span>{getSeasonCount(slide)} season{getSeasonCount(slide) === 1 ? '' : 's'}</span>
          <span>{getEpisodeCount(slide)} episodes</span>
          {languages.length ? <span>{languages.join(' • ')}</span> : null}
        </div>

        <p className="zn-hero-description">{getAnimeDescription(slide)}</p>

        {genres.length ? (
          <div className="zn-hero-genres">
            {genres.map((genre) => (
              <Link key={genre} to={`/genres?genre=${encodeURIComponent(genre)}`} className="zn-chip">
                {genre}
              </Link>
            ))}
          </div>
        ) : null}

        <div className="zn-hero-actions">
          {watchPath ? (
            <Link to={watchPath} className="zn-btn zn-btn-primary zn-btn-lg">
              <Play size={18} fill="currentColor" aria-hidden="true" />
              Watch episode {firstEpisode.episodeNumber}
            </Link>
          ) : null}
          <Link to={`/anime/${slide.animeId}`} className="zn-btn zn-btn-glass zn-btn-lg">
            More info
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="zn-hero-poster" aria-hidden="true">
        {poster ? (
          <img
            src={poster}
            alt=""
            loading="lazy"
            decoding="async"
            width={218}
            height={327}
          />
        ) : null}
        <span className="zn-hero-poster-ring" />
      </div>

      <div className="zn-hero-dots" role="tablist" aria-label="Choose a featured anime">
        {limitedSlides.map((item, index) => (
          <button
            key={item.animeId}
            type="button"
            role="tab"
            aria-selected={index === active}
            aria-label={`Show ${item.name}`}
            className={`zn-hero-dot${index === active ? ' is-active' : ''}`}
            onClick={() => setActive(index)}
          />
        ))}
      </div>
    </section>
  );
};

const ContinueWatching = ({ entries }) => {
  if (!entries.length) return null;

  const visibleEntries = useMemo(() => entries.slice(0, 8), [entries]);

  return (
    <section className="zn-section">
      <SectionHeader
        eyebrow="Pick up where you left off"
        title="Continue watching"
        actionTo="/history"
        actionLabel="Full history"
      />
      <div className="zn-continue-grid">
        {visibleEntries.map(({ anime, seasonNumber, episodeNumber, watchedAt }) => (
          <Link
            key={anime.animeId}
            to={`/watch/${anime.animeId}/${seasonNumber}/${episodeNumber}`}
            className="zn-continue-card"
          >
            <div className="zn-continue-media">
              {getPosterUrl(anime) ? (
                <img src={getPosterUrl(anime)} alt="" loading="lazy" decoding="async" />
              ) : (
                <span className="zn-continue-placeholder"><Clapperboard size={22} /></span>
              )}
              <span className="zn-continue-play" aria-hidden="true">
                <Play size={16} fill="currentColor" />
              </span>
              <span className="zn-continue-time">{formatWatchDate(watchedAt)}</span>
            </div>
            <div className="zn-continue-body">
              <h3>{anime.name}</h3>
              <p>Season {seasonNumber} · Episode {episodeNumber}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
};

const HomePage = () => {
  const { user } = useAuth();
  const [home, setHome] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHome = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiGet('/api/anime/home');
      setHome(data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHome();
  }, []);

  const continueWatching = useMemo(
    () => getContinueWatching(user?.watchHistory || []).slice(0, 8),
    [user]
  );

  const heroSlides = useMemo(() => (home?.hero || []).slice(0, HERO_SLIDE_LIMIT), [home]);
  const trending = useMemo(() => (home?.trending || []).slice(0, RAIL_LIMIT), [home]);
  const recent = useMemo(() => (home?.recent || []).slice(0, RAIL_LIMIT), [home]);
  const popular = useMemo(() => (home?.popular || []).slice(0, RAIL_LIMIT), [home]);
  const genres = useMemo(() => (home?.genres || []).slice(0, GENRE_LIMIT), [home]);

  if (loading) {
    return (
      <div className="zn-page">
        <PageLoader label="Loading your anime universe..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="zn-page">
        <ErrorState title="The catalogue could not be loaded" message={error} onRetry={loadHome} />
      </div>
    );
  }

  if (!home?.total) {
    return (
      <div className="zn-page">
        <EmptyState
          icon={Clapperboard}
          title="No anime is published yet"
          description="Approved anime and episodes added by an administrator will appear here."
        >
          <Link to="/login" className="zn-btn zn-btn-secondary">Administrator sign in</Link>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="zn-page zn-home">
      <Hero slides={heroSlides} />

      {continueWatching.length ? <ContinueWatching entries={continueWatching} /> : null}

      <SectionRail
        eyebrow="Most watched right now"
        title="Trending now"
        items={trending}
        actionTo="/anime"
        ranked
      />

      {genres.length ? (
        <section className="zn-section">
          <SectionHeader
            eyebrow="Find your next favourite"
            title="Browse by genre"
            actionTo="/genres"
            actionLabel="All genres"
          />
          <div className="zn-genre-grid">
            {genres.map((genre) => (
              <Link
                key={genre.name}
                to={`/genres?genre=${encodeURIComponent(genre.name)}`}
                className="zn-genre-tile"
              >
                <span className="zn-genre-icon" aria-hidden="true"><Tag size={17} /></span>
                <span className="zn-genre-copy">
                  <strong>{genre.name}</strong>
                  <small>{genre.count} title{genre.count === 1 ? '' : 's'}</small>
                </span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <SectionRail
        eyebrow="Fresh in the library"
        title="Recently added"
        items={recent}
        actionTo="/anime"
      />

      <SectionRail
        eyebrow="Fan favourites"
        title="Popular anime"
        items={popular}
        actionTo="/anime"
      />

      <section className="zn-home-banner">
        <span className="zn-home-banner-icon" aria-hidden="true"><Sparkles size={22} /></span>
        <div>
          <h2>Your next obsession is one click away.</h2>
          <p>Explore {home.total} curated anime collections with episodes streaming in the languages available in the library.</p>
        </div>
        <Link to="/anime" className="zn-btn zn-btn-primary">
          Explore catalogue
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
        <span className="zn-home-banner-mark" aria-hidden="true"><TrendingUp size={72} /></span>
      </section>

      <section className="zn-home-footnote">
        <CalendarDays size={16} aria-hidden="true" />
        <p>New episodes appear as soon as they are approved and published by the Zenova team.</p>
      </section>
    </div>
  );
};

export default HomePage;
