import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Clapperboard, Search } from 'lucide-react';
import AnimeCard from '../components/anime/AnimeCard.jsx';
import { CardGridSkeleton, EmptyState, ErrorState, PageLoader } from '../components/ui/Feedback.jsx';
import { apiGet } from '../services/api.js';

const PAGE_SIZE = 18;

const AnimePage = () => {
  const [page, setPage] = useState(1);
  const [catalogue, setCatalogue] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    const loadCatalogue = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await apiGet(`/api/anime?limit=${PAGE_SIZE}&page=${page}&summary=1`);
        if (!cancelled) setCatalogue(data);
      } catch (requestError) {
        if (!cancelled) setError(requestError.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadCatalogue();
    return () => {
      cancelled = true;
    };
  }, [page]);

  const changePage = (nextPage) => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  const anime = catalogue?.anime || [];
  const pages = Math.max(catalogue?.pages || 1, 1);
  const total = catalogue?.total || 0;

  return (
    <div className="zn-page">
      <header className="zn-page-header">
        <div>
          <p className="zn-eyebrow">Catalogue</p>
          <h1 className="zn-page-title">Every anime, one place.</h1>
          <p className="zn-page-description">
            {total > 0
              ? `${total} published anime collections, each with its complete season and episode list.`
              : 'Published anime collections will appear here.'}
          </p>
        </div>
        <Link to="/search" className="zn-btn zn-btn-glass">
          <Search size={16} aria-hidden="true" />
          Search catalogue
        </Link>
      </header>

      {loading && !catalogue ? (
        <PageLoader label="Loading the catalogue..." />
      ) : error ? (
        <ErrorState
          title="Could not load the catalogue"
          message={error}
          onRetry={() => setPage((current) => current)}
        />
      ) : anime.length === 0 ? (
        <EmptyState
          icon={Clapperboard}
          title="No anime published yet"
          description="Anime added and approved by an administrator will appear in this catalogue."
        >
          <Link to="/" className="zn-btn zn-btn-secondary">Back to home</Link>
        </EmptyState>
      ) : (
        <>
          <div className="zn-toolbar">
            <p className="zn-toolbar-count">
              Showing <strong>{anime.length}</strong> of <strong>{total}</strong> anime
            </p>
            <p className="zn-toolbar-page">Page {page} of {pages}</p>
          </div>

          {loading ? (
            <CardGridSkeleton count={PAGE_SIZE} />
          ) : (
            <div className="zn-grid zn-catalogue-grid">
              {anime.map((item, index) => (
                <AnimeCard key={item.animeId} anime={item} index={index} />
              ))}
            </div>
          )}

          {pages > 1 ? (
            <nav className="zn-pagination" aria-label="Catalogue pages">
              <button
                type="button"
                className="zn-btn zn-btn-secondary"
                onClick={() => changePage(page - 1)}
                disabled={page <= 1 || loading}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                Previous
              </button>
              <span className="zn-pagination-status">{page} / {pages}</span>
              <button
                type="button"
                className="zn-btn zn-btn-secondary"
                onClick={() => changePage(page + 1)}
                disabled={page >= pages || loading}
              >
                Next
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
};

export default AnimePage;
