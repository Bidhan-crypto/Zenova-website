import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import HomePage from './pages/HomePage.jsx';
import Login from './pages/auth/Login.jsx';
import Register from './pages/auth/Register.jsx';
import AppLayout from './components/layout/AppLayout.jsx';
import { PageLoader } from './components/ui/Feedback.jsx';

// Heavy pages are split into their own chunks so the initial load stays small.
// Admin surfaces were already lazy-loaded; the rest of the non-critical pages
// join them here. Auth pages stay in the main bundle because they are on the
// critical path.
const AnimeDetail = lazy(() => import('./pages/AnimeDetail.jsx'));
const AnimePage = lazy(() => import('./pages/AnimePage.jsx'));
const GenresPage = lazy(() => import('./pages/GenresPage.jsx'));
const HistoryPage = lazy(() => import('./pages/HistoryPage.jsx'));
const MyListPage = lazy(() => import('./pages/MyListPage.jsx'));
const ProfilePage = lazy(() => import('./pages/ProfilePage.jsx'));
const SearchPage = lazy(() => import('./pages/SearchPage.jsx'));
const WatchPage = lazy(() => import('./pages/WatchPage.jsx'));

const AdminDashboard = lazy(() => import('./pages/AdminDashboard.jsx'));
const AutoDiscoveryPage = lazy(() => import('./pages/AutoDiscoveryPage.jsx'));
const VideoImporterPage = lazy(() => import('./pages/VideoImporterPage.jsx'));

const LazyPage = ({ component: Component, label }) => (
  <Suspense fallback={<div className="zn-page"><PageLoader label={label} /></div>}>
    <Component />
  </Suspense>
);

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

const App = () => (
  <Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/register" element={<Register />} />

    <Route element={<AppLayout />}>
      <Route path="/" element={<HomePage />} />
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
);

export default App;
