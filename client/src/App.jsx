import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import HomePage from './pages/HomePage.jsx';
import Login from './pages/auth/Login.jsx';
import Register from './pages/auth/Register.jsx';
import AppLayout from './components/layout/AppLayout.jsx';
import ErrorBoundary from './components/ui/ErrorBoundary.jsx';
import { PageLoader } from './components/ui/Feedback.jsx';

// Retry a failed chunk request once. If the chunk still fails after a deploy
// replaced the hashed file, reload the current route once so the browser
// fetches the fresh index.html and current asset manifest. This prevents a
// permanently blank screen when navigating to a lazy page during/after deploy.
const isChunkLoadError = (error) => /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed|ChunkLoadError/i
  .test(String(error?.message || error || ''));

const clearChunkReloadMarker = () => {
  try {
    window.sessionStorage.removeItem('zenova_chunk_reload');
  } catch {
    // Storage can be unavailable in private browsing modes.
  }
};

const lazyWithRetry = (importer) => lazy(async () => {
  try {
    const module = await importer();
    clearChunkReloadMarker();
    return module;
  } catch (firstError) {
    try {
      await new Promise((resolve) => {
        setTimeout(resolve, 400);
      });
      const module = await importer();
      clearChunkReloadMarker();
      return module;
    } catch {
      if (isChunkLoadError(firstError) && typeof window !== 'undefined') {
        try {
          const marker = `${window.location.pathname}${window.location.search}`;
          if (window.sessionStorage.getItem('zenova_chunk_reload') !== marker) {
            window.sessionStorage.setItem('zenova_chunk_reload', marker);
            window.location.reload();
            return new Promise(() => {});
          }
        } catch {
          // Fall through to the error boundary below.
        }
      }
      throw firstError;
    }
  }
});

// Heavy pages are split into their own chunks so the initial load stays small.
// Admin surfaces were already lazy-loaded; the rest of the non-critical pages
// join them here. Auth pages stay in the main bundle because they are on the
// critical path.
const AnimeDetail = lazyWithRetry(() => import('./pages/AnimeDetail.jsx'));
const AnimePage = lazyWithRetry(() => import('./pages/AnimePage.jsx'));
const GenresPage = lazyWithRetry(() => import('./pages/GenresPage.jsx'));
const HistoryPage = lazyWithRetry(() => import('./pages/HistoryPage.jsx'));
const MyListPage = lazyWithRetry(() => import('./pages/MyListPage.jsx'));
const ProfilePage = lazyWithRetry(() => import('./pages/ProfilePage.jsx'));
const SearchPage = lazyWithRetry(() => import('./pages/SearchPage.jsx'));
const WatchPage = lazyWithRetry(() => import('./pages/WatchPage.jsx'));

const AdminDashboard = lazyWithRetry(() => import('./pages/AdminDashboard.jsx'));
const AutoDiscoveryPage = lazyWithRetry(() => import('./pages/AutoDiscoveryPage.jsx'));
const VideoImporterPage = lazyWithRetry(() => import('./pages/VideoImporterPage.jsx'));

const LazyPage = ({ component: Component, label }) => {
  const location = useLocation();
  return (
    <ErrorBoundary
      title="This page could not be displayed"
      resetKey={`${location.pathname}${location.search}`}
    >
      <Suspense fallback={<div className="zn-page"><PageLoader label={label} /></div>}>
        <Component />
      </Suspense>
    </ErrorBoundary>
  );
};

function RequireAdmin({ children }) {
  const { user, loading, error } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="zn-page">
        <PageLoader label="Checking administrator access" />
      </div>
    );
  }
  if (!user) {
    if (error && localStorage.getItem('zenova_token')) {
      return (
        <div className="zn-page">
          <div role="alert" className="zn-error-panel">
            <h2>Session could not be verified</h2>
            <p>{error}</p>
          </div>
        </div>
      );
    }
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (user.role !== 'ADMIN' && user.role !== 'SUPERADMIN') return <Navigate to="/" replace />;
  return children;
}

const App = () => {
  const location = useLocation();
  return (
    <ErrorBoundary
      title="Zenova ran into a problem"
      resetKey={`${location.pathname}${location.search}`}
    >
      <Routes>
        <Route path="/login" element={<ErrorBoundary title="Sign in could not be displayed" resetKey={location.pathname}><Login /></ErrorBoundary>} />
        <Route path="/register" element={<ErrorBoundary title="Sign up could not be displayed" resetKey={location.pathname}><Register /></ErrorBoundary>} />

        <Route element={<AppLayout />}>
          <Route path="/" element={<ErrorBoundary title="Homepage could not be displayed" resetKey={location.pathname}><HomePage /></ErrorBoundary>} />
          <Route path="/anime" element={<LazyPage component={AnimePage} label="Loading the catalogue" />} />
          <Route path="/genres" element={<LazyPage component={GenresPage} label="Loading genres" />} />
          <Route path="/search" element={<LazyPage component={SearchPage} label="Searching" />} />
          <Route path="/search/:query" element={<LazyPage component={SearchPage} label="Searching" />} />
          <Route path="/anime/:animeId" element={<LazyPage component={AnimeDetail} label="Loading anime details" />} />
          <Route path="/watch/:animeId/:season/:episode" element={<LazyPage component={WatchPage} label="Loading episode" />} />
          <Route path="/my-list" element={<LazyPage component={MyListPage} label="Loading your list" />} />
          <Route path="/history" element={<LazyPage component={HistoryPage} label="Loading history" />} />
          <Route path="/profile" element={<LazyPage component={ProfilePage} label="Loading your profile" />} />
          <Route path="/admin" element={<RequireAdmin><LazyPage component={AdminDashboard} label="Loading admin tools" /></RequireAdmin>} />
          <Route path="/admin/discovery" element={<RequireAdmin><LazyPage component={AutoDiscoveryPage} label="Loading auto discovery" /></RequireAdmin>} />
          <Route path="/admin/importer" element={<RequireAdmin><LazyPage component={VideoImporterPage} label="Loading video importer" /></RequireAdmin>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
};

export default App;
