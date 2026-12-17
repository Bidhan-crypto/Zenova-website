import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Search, Sparkles } from 'lucide-react';
import AnimeCard from '../components/anime/AnimeCard.jsx';
import { CardGridSkeleton, EmptyState, ErrorState } from '../components/ui/Feedback.jsx';
import { apiGet } from '../services/api.js';

const SearchPage = () => {
  const { query: routeQuery } = useParams();
  const [searchParams] = useSearchParams();
  const activeQuery = routeQuery || searchParams.get('q') || '';
  const [searchQuery, setSearchQuery] = useState(activeQuery);
  const [results, setResults] = useState([]);
  const [externalResults, setExternalResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    setSearchQuery(activeQuery);
    setError('');
    setExternalResults([]);

    if (!activeQuery.trim()) {
      setResults([]);
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    apiGet(`/api/anime/search/${encodeURIComponent(activeQuery.trim())}`)
      .then((data) => {
        if (cancelled) return;
        // data.anime = database results, data.external = external discoveries
        setResults(data.anime || []);
        setExternalResults(data.external || []);
      })
      .catch((requestError) => {
        if (cancelled) return;
        setResults([]);
        setExternalResults([]);
        setError(requestError.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeQuery, reloadKey]);

  const submitSearch = (event) => {
    event.preventDefault();
    const query = searchQuery.trim();
    if (query) navigate(`/search/${encodeURIComponent(query)}`);
  };

  return (
    <div className="zn-page zn-search-page">
      <section className="zn-search-hero">
        <span className="zn-search-glow" aria-hidden="true" />
        <p className="zn-eyebrow"><Sparkles size={14} aria-hidden="true" /> Search Zenova</p>
        <h1>Find your next story.</h1>
        <p>Search every published anime collection by title.</p>

        <form className="zn-search-form" role="search" onSubmit={submitSearch}>
          <Search size={20} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search anime catalogue"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Try an anime title..."
            autoComplete="off"
          />
          <button type="submit" className="zn-btn zn-btn-primary" disabled={!searchQuery.trim()}>
            Search
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </form>
      </section>

      {!activeQuery ? (
        <section className="zn-search-idle">
          <div className="zn-search-idle-card">
            <span className="zn-empty-icon" aria-hidden="true"><Search size={24} /></span>
            <h2>Search the whole catalogue</h2>
            <p>Enter a title above, or browse the library by genre and popularity.</p>
            <div className="zn-search-shortcuts">
              <Link to="/anime" className="zn-btn zn-btn-secondary">Browse anime</Link>
              <Link to="/genres" className="zn-btn zn-btn-secondary">Browse genres</Link>
            </div>
          </div>
        </section>
      ) : null}

      {activeQuery ? (
        <div className="zn-search-results-head">
          <div>
            <p className="zn-eyebrow">Search results</p>
            <h2>
              {loading ? 'Searching…' : `${results.length} result${results.length === 1 ? '' : 's'} for “${activeQuery}”`}
            </h2>
          </div>
          <Link to="/anime" className="zn-view-all">Browse all <ArrowRight size={15} /></Link>
        </div>
      ) : null}

      {loading ? <CardGridSkeleton count={6} /> : null}

      {error && !loading ? (
        <ErrorState
          title="Search failed"
          message={error}
          onRetry={() => setReloadKey((key) => key + 1)}
        />
      ) : null}

      {!loading && !error && activeQuery && results.length === 0 && externalResults.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No results found"
          description={`No published anime matched “${activeQuery}”. Check the spelling or browse the catalogue instead.`}
        >
          <Link to="/anime" className="zn-btn zn-btn-primary">Browse catalogue</Link>
        </EmptyState>
      ) : null}

      {!loading && !error && results.length > 0 ? (
        <div className="zn-grid zn-catalogue-grid">
          {results.map((anime) => (
            <AnimeCard key={anime.animeId} anime={anime} />
          ))}
        </div>
      ) : null}

      {!loading && !error && externalResults.length > 0 ? (
        <section className="zn-section" aria-label="External discoveries">
          <div className="zn-section-head">
            <div className="zn-section-heading">
              <p className="zn-eyebrow">External discovery</p>
              <h2 className="zn-section-title">Found on AniList / Jikan</h2>
            </div>
            <p className="zn-muted">
              These anime are not part of Zenova&apos;s own catalogue. Open the details page to view metadata; import them from the admin dashboard.
            </p>
          </div>
          <div className="zn-grid zn-catalogue-grid">
            {externalResults.map((anime) => (
              <AnimeCard key={anime.animeId} anime={anime} isExternal />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};

export default SearchPage;
