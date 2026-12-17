import React from 'react';
import {
  Bookmark,
  Clapperboard,
  Compass,
  Crown,
  Download,
  Grid,
  History,
  Home,
  Play,
  Shield,
  Sparkles,
  Tag,
  User,
  X,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import BrandLogo from '../branding/BrandLogo.jsx';

const Sidebar = ({ open = false, onClose }) => {
  const { user } = useAuth();
  const location = useLocation();
  const role = user?.role || 'USER';
  const isAdmin = role === 'ADMIN' || role === 'SUPERADMIN';

  const isActive = (path) => {
    if (path === '/') return location.pathname === '/';
    if (path === '/anime') {
      return location.pathname === '/anime'
        || location.pathname.startsWith('/anime/')
        || location.pathname.startsWith('/watch/');
    }
    if (path === '/admin') return location.pathname === '/admin';
    return location.pathname.startsWith(path);
  };

  const discoverItems = [
    { path: '/', icon: Home, label: 'Home' },
    { path: '/anime', icon: Grid, label: 'Anime' },
    { path: '/genres', icon: Tag, label: 'Genres' },
  ];
  const libraryItems = [
    { path: '/my-list', icon: Bookmark, label: 'My List' },
    { path: '/history', icon: History, label: 'History' },
    { path: '/profile', icon: User, label: 'Profile' },
  ];
  const adminItems = isAdmin
    ? [
        { path: '/admin', icon: Shield, label: 'Admin dashboard' },
        { path: '/admin/discovery', icon: Compass, label: 'Auto discovery' },
        { path: '/admin/importer', icon: Download, label: 'Video Importer' },
      ]
    : [];

  const lastWatched = [...(user?.watchHistory || [])]
    .filter((entry) => entry?.animeId?.animeId)
    .sort((a, b) => new Date(b.watchedAt || 0) - new Date(a.watchedAt || 0))[0];

  const renderNav = (items) => (
    <div className="zn-nav-list">
      {items.map((item) => {
        const active = isActive(item.path);
        return (
          <Link
            key={item.path}
            to={item.path}
            className={`zn-nav-item${active ? ' is-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            onClick={onClose}
          >
            <item.icon size={19} aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </div>
  );

  return (
    <>
      <button
        type="button"
        className={`zn-sidebar-scrim${open ? ' is-visible' : ''}`}
        aria-label="Close navigation menu"
        tabIndex={open ? 0 : -1}
        onClick={onClose}
      />
      <aside className={`zn-sidebar${open ? ' is-open' : ''}`} aria-label="Primary navigation">
        <div className="zn-sidebar-mobile-head">
          <span className="zn-sidebar-mobile-brand">
            <BrandLogo variant="mark" imageSize={30} />
            <span>Menu</span>
          </span>
          <button type="button" className="zn-icon-btn" aria-label="Close navigation menu" onClick={onClose}>
            <X size={19} />
          </button>
        </div>

        <div className="zn-sidebar-scroll">
          <p className="zn-sidebar-label">Discover</p>
          {renderNav(discoverItems)}

          <p className="zn-sidebar-label">Your library</p>
          {renderNav(libraryItems)}

          {adminItems.length ? (
            <>
              <p className="zn-sidebar-label">Studio</p>
              {renderNav(adminItems)}
            </>
          ) : null}

          {lastWatched ? (
            <div className="zn-sidebar-watched">
              <p className="zn-sidebar-label">Continue watching</p>
              <Link
                to={`/watch/${lastWatched.animeId.animeId}/${lastWatched.seasonNumber}/${lastWatched.episodeNumber}`}
                className="zn-watched-mini"
                onClick={onClose}
              >
                <span className="zn-watched-thumb">
                  {lastWatched.animeId.posterUrl ? (
                    <img src={lastWatched.animeId.posterUrl} alt="" loading="lazy" width={62} height={44} />
                  ) : (
                    <Clapperboard size={18} aria-hidden="true" />
                  )}
                  <span className="zn-watched-play" aria-hidden="true">
                    <Play size={12} fill="currentColor" />
                  </span>
                </span>
                <span className="zn-watched-copy">
                  <span className="zn-watched-title">{lastWatched.animeId.name}</span>
                  <span className="zn-watched-meta">
                    S{lastWatched.seasonNumber} E{lastWatched.episodeNumber}
                  </span>
                </span>
              </Link>
            </div>
          ) : null}
        </div>

        <div className="zn-sidebar-bottom">
          <div className="zn-premium-card">
            <div className="zn-premium-top">
              <span className="zn-premium-icon" aria-hidden="true"><Crown size={17} /></span>
              <span className="zn-premium-badge">Coming soon</span>
            </div>
            <p className="zn-premium-title">Zenova Premium</p>
            <p className="zn-premium-text">Ad-free viewing and early episode access are on the way.</p>
            <span className="zn-premium-glow" aria-hidden="true">
              <Sparkles size={36} />
            </span>
          </div>
          <p className="zn-sidebar-note">Built for anime fans. Streaming via authorised sources.</p>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
