import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CalendarDays,
  Check,
  Clapperboard,
  Clock,
  Info,
  Play,
  Star,
  Tv,
} from 'lucide-react';
import AnimePlayer from '../components/player/AnimePlayer.jsx';
import { PageLoader, ErrorState, EmptyState } from '../components/ui/Feedback.jsx';
import { apiGet, apiPost } from '../services/api.js';
import {
  getAnimeDescription,
  getBackdropUrl,
  getEpisodeCount,
  getEpisodeLabel,
  getFlatEpisodes,
  getPosterUrl,
  getPublicSeasons,
  getSeasonCount,
  getWatchPath,
  languageLabels,
} from '../utils/anime.js';

const AnimeDetail = () => {
  const { animeId } = useParams();
  const [anime, setAnime] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isInMyList, setIsInMyList] = useState(false);
  const [listError, setListError] = useState('');
  const [activeSeason, setActiveSeason] = useState(null);
  const [activeEpisode, setActiveEpisode] = useState(null);
  const [activeLanguage, setActiveLanguage] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setAnime(null);
    setIsInMyList(false);
    setListError('');
    setActiveSeason(null);
    setActiveEpisode(null);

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

  useEffect(() => {
    if (!localStorage.getItem('zenova_token')) return undefined;
    let cancelled = false;
    apiGet('/api/users/me')
      .then(({ user }) => {
        const found = (user.myList || []).some((entry) => entry.animeId?.animeId === animeId);
        if (!cancelled) setIsInMyList(found);
      })
      .catch((requestError) => {
        if (!cancelled) setListError(requestError.message);
      });

    return () => {
      cancelled = true;
    };
  }, [animeId]);

  const isExternal = Boolean(anime?.sourceScope === 'external');
  const availability = anime?.availability || null;
  // External anime and non-AVAILABLE anime have no playable Zenova episodes.
  const canPlay = Boolean(availability?.canPlay) && !isExternal;

  // getPublicSeasons already filters to only playable public episodes, so
  // it is safe to always compute seasons. PARTIALLY_AVAILABLE anime still
  // have playable episodes that must remain visible and clickable.
  const seasons = useMemo(() => getPublicSeasons(anime), [anime]);
  const episodes = useMemo(() => getFlatEpisodes(seasons), [seasons]);

  useEffect(() => {
    const firstSeason = seasons[0];
    const firstEpisodes = firstSeason?.episodes || [];
    const firstEpisodeWithLang = firstEpisodes.find((ep) => ep.language) || firstEpisodes[0];
    setActiveSeason(firstSeason?.seasonNumber ?? null);
    setActiveEpisode(firstEpisodeWithLang
      ? { seasonNumber: firstSeason.seasonNumber, episodeNumber: firstEpisodeWithLang.episodeNumber }
      : null);
    setActiveLanguage(firstEpisodeWithLang?.language ?? null);
  }, [seasons]);

  // Get episodes filtered by selected language
  const filteredEpisodes = useMemo(() => {
    if (!activeLanguage) return episodes;
    return episodes.filter(
      (episode) => episode.language === activeLanguage
    );
  }, [episodes, activeLanguage]);

  const currentSeason = seasons.find((season) => season.seasonNumber === activeSeason) || seasons[0] || null;
  const seasonEpisodes = currentSeason
    ? filteredEpisodes.filter((episode) => episode.seasonNumber === currentSeason.seasonNumber)
    : [];
  const selectableSeasonEpisodes = seasonEpisodes.length
    ? seasonEpisodes
    : getFlatEpisodes(currentSeason ? [currentSeason] : []);
  const currentEpisode = selectableSeasonEpisodes.find(
    (episode) =>
      episode.seasonNumber === activeEpisode?.seasonNumber
      && episode.seasonNumber === currentSeason?.seasonNumber
      && episode.episodeNumber === activeEpisode?.episodeNumber
  ) || selectableSeasonEpisodes[0] || null;
  const navigationEpisodes = currentEpisode && !filteredEpisodes.some(
    (episode) =>
      episode.seasonNumber === currentEpisode.seasonNumber
      && episode.episodeNumber === currentEpisode.episodeNumber
  ) ? episodes : filteredEpisodes;
  const currentIndex = currentEpisode
    ? navigationEpisodes.findIndex(
        (episode) =>
          episode.seasonNumber === currentEpisode.seasonNumber
          && episode.episodeNumber === currentEpisode.episodeNumber
      )
    : -1;

  const selectSeason = (seasonNumber) => {
    const season = seasons.find((item) => item.seasonNumber === seasonNumber);
    setActiveSeason(seasonNumber);
    const episode = season?.episodes.find(
      (item) => !activeLanguage || item.language === activeLanguage
    ) || season?.episodes[0];
    setActiveEpisode(episode
      ? { seasonNumber: season.seasonNumber, episodeNumber: episode.episodeNumber }
      : null);
  };

  const stepEpisode = (offset) => {
    const target = navigationEpisodes[currentIndex + offset];
    if (!target) return;
    setActiveSeason(target.seasonNumber);
    setActiveEpisode({ seasonNumber: target.seasonNumber, episodeNumber: target.episodeNumber });
  };

  const selectEpisode = (episode) => {
    setActiveSeason(currentSeason.seasonNumber);
    setActiveEpisode({ seasonNumber: currentSeason.seasonNumber, episodeNumber: episode.episodeNumber });
    if (episode.language) setActiveLanguage(episode.language);
  };

  const toggleMyList = async () => {
    if (!localStorage.getItem('zenova_token')) {
      setListError('Sign in to save anime to My List.');
      return;
    }

    try {
      const result = await apiPost('/api/users/my-list', { animeId });
      setIsInMyList(result.inMyList);
      setListError('');
    } catch (requestError) {
      setListError(requestError.message);
    }
  };

  // Available languages for the anime - derived from season episode languages
  const availableLanguages = useMemo(() => {
    const allLanguages = new Set();
    if (!anime) return Array.from(allLanguages);
    const publicSeasons = getPublicSeasons(anime);
    publicSeasons.forEach((season) => {
      season.episodes.forEach((episode) => {
        if (episode.language) allLanguages.add(episode.language);
      });
    });
    // Also include anime-level language
    if (anime.language) allLanguages.add(anime.language);
    return Array.from(allLanguages);
  }, [anime]);

  const episodeCount = getEpisodeCount(anime);
  const seasonCount = getSeasonCount(anime);
  const watchPath = currentEpisode ? getWatchPath(anime.animeId, currentEpisode) : null;

  if (loading) {
    return (
      <div className="zn-page">
        <PageLoader label="Loading anime details..." />
      </div>
    );
  }

  if (error || !anime) {
    return (
      <div className="zn-page">
        <ErrorState
          title="Anime not found"
          message={error || 'This anime does not exist in the published catalogue.'}
        />
        <div className="zn-center">
          <Link to="/anime" className="zn-btn zn-btn-secondary">
            <ArrowLeft size={16} aria-hidden="true" /> Browse catalogue
          </Link>
        </div>
      </div>
    );
  }

  const scrollToPlayer = () => {
    document.getElementById('zn-watch-player')?.scrollIntoView({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  const availabilityStatus = availability?.status || (isExternal ? 'COMING_SOON' : null);
  const availabilityLabelText = availabilityStatus === 'COMING_SOON'
    ? 'Coming soon'
    : availabilityStatus === 'UNAVAILABLE'
      ? 'Currently unavailable'
      : availabilityStatus === 'PARTIALLY_AVAILABLE'
        ? 'Partially available'
        : 'Available';

  return (
    <div className="zn-page zn-detail">
      <Link to="/anime" className="zn-back-link">
        <ArrowLeft size={16} aria-hidden="true" /> Back to catalogue
      </Link>

      <section className="zn-detail-hero">
        <div className="zn-detail-backdrop" aria-hidden="true">
          {getBackdropUrl(anime) ? <img src={getBackdropUrl(anime)} alt="" decoding="async" /> : null}
          <span className="zn-detail-backdrop-overlay" />
        </div>

        <div className="zn-detail-hero-inner">
          <div className="zn-detail-poster">
            {getPosterUrl(anime) ? (
              <img src={getPosterUrl(anime)} alt={`${anime.name} poster`} decoding="async" width={232} height={348} />
            ) : (
              <span className="zn-detail-poster-placeholder"><Clapperboard size={32} /></span>
            )}
            <span className="zn-detail-poster-edge" aria-hidden="true" />
          </div>

          <div className="zn-detail-info">
            <p className="zn-eyebrow">Anime series</p>
            <h1 className="zn-detail-title">{anime.name}</h1>
            {anime.englishTitle && anime.englishTitle !== anime.name ? (
              <p className="zn-detail-alt-title">{anime.englishTitle}</p>
            ) : null}
            {anime.japaneseTitle ? <p className="zn-detail-alt-title">{anime.japaneseTitle}</p> : null}
            {anime.romajiTitle ? <p className="zn-detail-alt-title">{anime.romajiTitle}</p> : null}
            {Array.isArray(anime.alternativeTitles) && anime.alternativeTitles.length ? (
              <p className="zn-detail-alt-title">
                {anime.alternativeTitles.filter((title) => title && title !== anime.name).join(' · ')}
              </p>
            ) : null}

            <div className="zn-detail-meta">
              {anime.releaseYear ? (
                <span><CalendarDays size={12} aria-hidden="true" /> {anime.releaseYear}</span>
              ) : null}
              {typeof anime.rating === 'number' ? (
                <span><Star size={12} aria-hidden="true" /> {anime.rating.toFixed(1)}</span>
              ) : null}
              {canPlay
                ? <span>{seasonCount} season{seasonCount === 1 ? '' : 's'}</span>
                : <span>Total episodes (metadata): {episodeCount}</span>}
              {canPlay ? <span>{episodeCount} episodes</span> : null}
              {availableLanguages.length ? <span>{availableLanguages.join(' • ')}</span> : null}
              {seasonCount > 1 && (
                <div className="zn-language-selector">
                  <span className="zn-eyebrow">Language</span>
                  <select
                    value={activeLanguage || ''}
                    onChange={(e) => setActiveLanguage(e.target.value)}
                    style={{ marginLeft: '8px', padding: '4px 8px', fontSize: '12px' }}
                  >
                    <option value="">Auto-detect</option>
                    {availableLanguages.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {anime.genres?.length ? (
              <div className="zn-chip-row">
                {anime.genres.map((genre) => (
                  <Link key={genre} to={`/genres?genre=${encodeURIComponent(genre)}`} className="zn-chip">
                    {genre}
                  </Link>
                ))}
              </div>
            ) : null}

            <p className="zn-detail-description">{getAnimeDescription(anime)}</p>

            <div className="zn-detail-actions">
              {canPlay && currentEpisode ? (
                <button type="button" className="zn-btn zn-btn-primary zn-btn-lg" onClick={scrollToPlayer}>
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                  {`Watch S${currentSeason?.seasonNumber} E${currentEpisode.episodeNumber}`}
                </button>
              ) : availabilityStatus === 'COMING_SOON' ? (
                <button type="button" className="zn-btn zn-btn-glass zn-btn-lg" disabled title="No playable episodes yet on Zenova">
                  <Clock size={18} aria-hidden="true" />
                  Coming Soon
                </button>
              ) : availabilityStatus === 'UNAVAILABLE' ? (
                <button type="button" className="zn-btn zn-btn-glass zn-btn-lg" disabled title="This anime is currently unavailable">
                  Currently Unavailable
                </button>
              ) : null}
              <button
                type="button"
                className={`zn-btn zn-btn-lg ${isInMyList ? 'zn-btn-active' : 'zn-btn-glass'}`}
                onClick={toggleMyList}
                aria-pressed={isInMyList}
              >
                {isInMyList ? <BookmarkCheck size={18} aria-hidden="true" /> : <Bookmark size={18} aria-hidden="true" />}
                {isInMyList ? 'In My List' : 'Add to My List'}
              </button>
            </div>

            {listError ? (
              <p className="zn-inline-alert" role="status">
                {listError}
                {listError.includes('Sign in') ? <Link to="/login"> Sign in</Link> : null}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <section className="zn-watch-panel" id="zn-watch-player">
        <div className="zn-watch-panel-head">
          <div>
            <p className="zn-eyebrow">Now playing</p>
            <h2>
              {canPlay && currentEpisode ? (
                <>
                  Season {currentSeason?.seasonNumber} · Episode {currentEpisode.episodeNumber}
                  <span className="zn-watch-episode-title">{getEpisodeLabel(currentEpisode)}</span>
                </>
              ) : (
                availabilityStatus === 'COMING_SOON'
                  ? 'Coming soon'
                  : availabilityStatus === 'UNAVAILABLE'
                    ? 'Currently unavailable'
                    : 'No published episodes'
              )}
            </h2>
          </div>
          {watchPath ? (
            <Link to={watchPath} className="zn-btn zn-btn-secondary zn-btn-sm">
              Episode page
            </Link>
          ) : null}
        </div>

        {canPlay && currentEpisode ? (
          <>
            <AnimePlayer
              episode={currentEpisode}
              animeTitle={anime.name}
              seasonNumber={currentEpisode.seasonNumber}
              episodeNumber={currentEpisode.episodeNumber}
              onPrevEpisode={currentIndex > 0 ? () => stepEpisode(-1) : undefined}
              onNextEpisode={currentIndex >= 0 && currentIndex < navigationEpisodes.length - 1 ? () => stepEpisode(1) : undefined}
            />

            <div className="zn-season-bar">
              <span className="zn-selector-label"><Tv size={16} aria-hidden="true" /> Season</span>
              <div className="zn-season-tabs" role="tablist" aria-label="Seasons">
                {seasons.map((season) => (
                  <button
                    key={season.seasonNumber}
                    type="button"
                    role="tab"
                    aria-selected={season.seasonNumber === currentSeason?.seasonNumber}
                    className={`zn-season-tab${season.seasonNumber === currentSeason?.seasonNumber ? ' is-active' : ''}`}
                    onClick={() => selectSeason(season.seasonNumber)}
                  >
                    Season {season.seasonNumber}
                    <span>{season.episodes.length}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="zn-episode-rail-wrap">
              <p className="zn-selector-label">
                Episodes <span>{currentSeason?.episodes.length || 0} available</span>
              </p>
              <div className="zn-episode-rail">
                {currentSeason?.episodes.map((episode) => {
                  const active = currentSeason.seasonNumber === currentEpisode.seasonNumber
                    && episode.episodeNumber === currentEpisode.episodeNumber;
                  return (
                    <button
                      key={`${currentSeason.seasonNumber}-${episode.episodeNumber}`}
                      type="button"
                      className={`zn-episode-card${active ? ' is-active' : ''}`}
                      onClick={() => selectEpisode(episode)}
                      aria-pressed={active}
                    >
                      <span className="zn-episode-thumb">
                        {episode.thumbnailUrl ? (
                          <img src={episode.thumbnailUrl} alt="" loading="lazy" decoding="async" width={168} height={95} />
                        ) : (
                          <span className="zn-episode-thumb-empty"><Play size={16} /></span>
                        )}
                        <span className="zn-episode-number">EP {episode.episodeNumber}</span>
                        {active ? <span className="zn-episode-check"><Check size={13} /></span> : null}
                      </span>
                      <span className="zn-episode-card-copy">
                        <strong>Episode {episode.episodeNumber}</strong>
                        <small>{getEpisodeLabel(episode)}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            icon={availabilityStatus === 'COMING_SOON' ? Clock : Clapperboard}
            title={availabilityStatus === 'COMING_SOON' ? 'Coming soon' : 'No public episodes yet'}
            description={
              availabilityStatus === 'COMING_SOON'
                ? 'This anime is confirmed for an upcoming release. It will get playable Zenova episodes once they are added.'
                : availabilityStatus === 'UNAVAILABLE'
                  ? 'This anime is currently unavailable and has no playable episodes on Zenova.'
                  : 'This anime does not have any approved, embeddable episodes yet. Check back after the next catalogue update.'
            }
          />
        )}
      </section>

      <section className="zn-detail-about">
        <div className="zn-detail-about-main">
          <p className="zn-eyebrow">Synopsis</p>
          <h2>About this anime</h2>
          <p>{getAnimeDescription(anime)}</p>
        </div>
        <aside className="zn-detail-facts" aria-label="Anime facts">
          <div className="zn-fact">
            <span>Seasons</span>
            <strong>{seasonCount}</strong>
          </div>
          <div className="zn-fact">
            <span>Episodes</span>
            <strong>{episodeCount}</strong>
          </div>
          <div className="zn-fact">
            <span>Languages</span>
            <strong>{availableLanguages.length ? availableLanguages.join(', ') : 'Not listed'}</strong>
          </div>
          <div className="zn-fact">
            <span>Genres</span>
            <strong>{anime.genres?.length ? anime.genres.join(', ') : 'Not listed'}</strong>
          </div>
          {anime.releaseYear ? (
            <div className="zn-fact">
              <span>Release year</span>
              <strong>{anime.releaseYear}</strong>
            </div>
          ) : null}
          <div className="zn-fact">
            <span>Availability</span>
            <strong>{availabilityLabelText}</strong>
          </div>
        </aside>
      </section>

      <p className="zn-content-note">
        <Info size={15} aria-hidden="true" />
        Playback is provided by YouTube. Some episodes may be unavailable if the rights holder restricts embedding.
      </p>
    </div>
  );
};

export default AnimeDetail;
