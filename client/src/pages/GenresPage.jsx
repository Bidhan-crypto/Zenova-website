import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Clapperboard, Tag } from 'lucide-react';
import AnimeCard from '../components/anime/AnimeCard.jsx';
import { CardGridSkeleton, EmptyState, ErrorState, PageLoader } from '../components/ui/Feedback.jsx';
import { apiGet } from '../services/api.js';

const GenresPage = () => {
  const [animeList, setAnimeList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const activeGenre = searchParams.get('genre') || '';

  const loadCatalogue = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiGet('/api/anime?limit=60&summary=1');
      setAnimeList(data.anime || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalogue();
  }, []);

  const genres = useMemo(() => {
    const grouped = new Map();
    for (const anime of animeList) {
      for (const genre of anime.genres || []) {
        if (!genre) continue;
        if (!grouped.has(genre)) grouped.set(genre, []);
        grouped.get(genre).push(anime);
      }
    }
    return [...grouped.entries()]
      .map(([name, items]) => ({ name, items }))
      .sort((a, b) => (b.items.length - a.items.length) || a.name.localeCompare(b.name));
  }, [animeList]);

  const selectedGenre = genres.find((genre) => genre.name === activeGenre) || null;

  if (loading) {
    return (
      <div className="zn-page">
        <PageLoader label="Loading genres..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="zn-page">
        <ErrorState title="Could not load genres" message={error} onRetry={loadCatalogue} />
      </div>
    );
  }

  if (!genres.length) {
    return (
      <div className="zn-page">
        <EmptyState
          icon={Tag}
          title="No genres yet"
          description="Genres will appear once anime with genre metadata is published."
        >
          <Link to="/anime" className="zn-btn zn-btn-secondary">Browse catalogue</Link>
        </EmptyState>
      </div>
    );
  }

  if (activeGenre && !selectedGenre) {
    return (
      <div className="zn-page">
        <EmptyState
          icon={Tag}
          title={`No anime found in ${activeGenre}`}
          description="This genre is not present in the published catalogue."
        >
          <button type="button" className="zn-btn zn-btn-primary" onClick={() => setSearchParams({})}>
            Browse all genres
          </button>
        </EmptyState>
      </div>
    );
  }

  if (selectedGenre) {
    return (
      <div className="zn-page">
        <Link to="/genres" className="zn-back-link">
          <ArrowLeft size={16} aria-hidden="true" /> All genres
        </Link>

        <header className="zn-page-header">
          <div>
            <p className="zn-eyebrow">Genre collection</p>
            <h1 className="zn-page-title">{selectedGenre.name}</h1>
            <p className="zn-page-description">
              {selectedGenre.items.length} published anime title{selectedGenre.items.length === 1 ? '' : 's'} in {selectedGenre.name}.
            </p>
          </div>
        </header>

        <div className="zn-grid zn-catalogue-grid">
          {selectedGenre.items.map((anime) => (
            <AnimeCard key={anime.animeId} anime={anime} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="zn-page">
      <header className="zn-page-header">
        <div>
          <p className="zn-eyebrow">Browse</p>
          <h1 className="zn-page-title">Find your genre.</h1>
          <p className="zn-page-description">
            Explore the library through {genres.length} real genres, each linked to its published anime collections.
          </p>
        </div>
      </header>

      <div className="zn-genre-grid zn-genre-grid-lg">
        {genres.map((genre) => (
          <Link
            key={genre.name}
            to={`/genres?genre=${encodeURIComponent(genre.name)}`}
            className="zn-genre-tile"
          >
            <span className="zn-genre-icon" aria-hidden="true"><Tag size={17} /></span>
            <span className="zn-genre-copy">
              <strong>{genre.name}</strong>
              <small>{genre.items.length} title{genre.items.length === 1 ? '' : 's'}</small>
            </span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        ))}
      </div>

      <section className="zn-section">
        <div className="zn-section-head">
          <div className="zn-section-heading">
            <p className="zn-eyebrow">Popular in the library</p>
            <h2 className="zn-section-title">Start with these</h2>
          </div>
          <Link to="/anime" className="zn-view-all">View all <ArrowRight size={15} /></Link>
        </div>
        <div className="zn-grid zn-catalogue-grid">
          {animeList.slice(0, 6).map((anime) => (
            <AnimeCard key={anime.animeId} anime={anime} />
          ))}
        </div>
        {!animeList.length ? (
          <EmptyState icon={Clapperboard} title="No anime in this catalogue yet" />
        ) : null}
      </section>
    </div>
  );
};

export default GenresPage;
