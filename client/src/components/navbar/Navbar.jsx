import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  ChevronDown,
  Download,
  History,
  LogOut,
  Menu,
  Search,
  Share,
  Shield,
  User,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { clearAuthSession } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import BrandLogo from '../branding/BrandLogo.jsx';

const Navbar = ({ onOpenMenu }) => {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);
  const [isIos, setIsIos] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showIosInstructions, setShowIosInstructions] = useState(false);
  const [installError, setInstallError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const profileRef = useRef(null);
  const notificationsRef = useRef(null);

  const isAuthenticated = Boolean(user);
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const initial = (user?.username || '?').charAt(0).toUpperCase();
  const canOfferInstall = !isStandalone && (isIos || deferredInstallPrompt);

  useEffect(() => {
    const displayMode = window.matchMedia('(display-mode: standalone)');
    const updateStandalone = () => {
      setIsStandalone(displayMode.matches || navigator.standalone === true);
    };
    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event);
    };
    const handleInstalled = () => {
      setDeferredInstallPrompt(null);
      setIsStandalone(true);
      setShowIosInstructions(false);
    };
    const platform = navigator.userAgent || navigator.platform || '';
    setIsIos(/iPad|iPhone|iPod/i.test(platform)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    updateStandalone();
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    displayMode.addEventListener?.('change', updateStandalone);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
      displayMode.removeEventListener?.('change', updateStandalone);
    };
  }, []);

  useEffect(() => {
    if (!showIosInstructions) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setShowIosInstructions(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [showIosInstructions]);

  useEffect(() => {
    setProfileOpen(false);
    setNotificationsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) setProfileOpen(false);
      if (notificationsRef.current && !notificationsRef.current.contains(event.target)) {
        setNotificationsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setProfileOpen(false);
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const submitSearch = (event) => {
    event.preventDefault();
    const searchTerm = query.trim();
    if (searchTerm) {
      navigate(`/search/${encodeURIComponent(searchTerm)}`);
      setQuery('');
    }
  };

  const handleLogout = () => {
    clearAuthSession();
    setProfileOpen(false);
    navigate('/');
  };

  const handleInstall = async () => {
    setInstallError('');
    if (isIos) {
      setShowIosInstructions(true);
      return;
    }
    if (!deferredInstallPrompt) return;

    const installPrompt = deferredInstallPrompt;
    setDeferredInstallPrompt(null);
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch (error) {
      console.error('Zenova installation prompt failed:', error);
      setInstallError('Installation could not be started. Please use your browser menu.');
    }
  };

  return (
    <header className="zn-navbar">
      <div className="zn-navbar-left">
        <button
          type="button"
          className="zn-menu-btn"
          aria-label="Open navigation menu"
          onClick={onOpenMenu}
        >
          <Menu size={21} />
        </button>

        <Link to="/" aria-label="Zenova home" className="zn-navbar-brand">
          <BrandLogo className="zn-navbar-wordmark" imageSize={30} />
          <BrandLogo variant="mark" imageSize={30} className="zn-navbar-mark" />
        </Link>
      </div>

      <form className="zn-search" role="search" onSubmit={submitSearch}>
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search anime"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search anime..."
          autoComplete="off"
        />
      </form>

      <div className="zn-navbar-right">
        {canOfferInstall ? (
          <button
            type="button"
            className="zn-install-btn"
            aria-label="Install Zenova"
            onClick={handleInstall}
          >
            <Download size={17} aria-hidden="true" />
            <span>Install Zenova</span>
          </button>
        ) : null}

        <div className="zn-popover-wrap" ref={notificationsRef}>
          <button
            type="button"
            className="zn-icon-btn"
            aria-label="Notifications"
            aria-expanded={notificationsOpen}
            aria-haspopup="dialog"
            onClick={() => {
              setNotificationsOpen((open) => !open);
              setProfileOpen(false);
            }}
          >
            <Bell size={19} />
          </button>
          {notificationsOpen ? (
            <div className="zn-popover zn-notifications" role="dialog" aria-label="Notifications">
              <p className="zn-popover-eyebrow">Notifications</p>
              <h3 className="zn-popover-title">You&apos;re all caught up</h3>
              <p className="zn-popover-text">
                Episode alerts and release reminders will appear here when notification delivery is enabled.
              </p>
              <Link to="/anime" className="zn-popover-action" onClick={() => setNotificationsOpen(false)}>
                Browse the latest anime
              </Link>
            </div>
          ) : null}
        </div>

        {isAuthenticated ? (
          <div className="zn-popover-wrap zn-profile-wrap" ref={profileRef}>
            <button
              type="button"
              className="zn-profile-btn"
              aria-label={`Account menu for ${user?.username || 'your profile'}`}
              aria-expanded={profileOpen}
              aria-haspopup="menu"
              onClick={() => {
                setProfileOpen((open) => !open);
                setNotificationsOpen(false);
              }}
            >
              <span className="zn-avatar" aria-hidden="true">{initial}</span>
              <span className="zn-profile-name">{user?.username || 'Profile'}</span>
              <ChevronDown size={15} aria-hidden="true" className="zn-profile-chevron" />
            </button>

            {profileOpen ? (
              <div className="zn-popover zn-profile-menu" role="menu" aria-label="Account menu">
                <div className="zn-profile-summary">
                  <span className="zn-avatar zn-avatar-lg" aria-hidden="true">{initial}</span>
                  <div>
                    <p className="zn-profile-summary-name">{user?.username}</p>
                    <p className="zn-profile-summary-email">{user?.email}</p>
                  </div>
                </div>
                <div className="zn-popover-divider" />
                <Link to="/profile" role="menuitem" className="zn-popover-item" onClick={() => setProfileOpen(false)}>
                  <User size={17} aria-hidden="true" /> Profile
                </Link>
                <Link to="/my-list" role="menuitem" className="zn-popover-item" onClick={() => setProfileOpen(false)}>
                  <Bookmark size={17} aria-hidden="true" /> My List
                </Link>
                <Link to="/history" role="menuitem" className="zn-popover-item" onClick={() => setProfileOpen(false)}>
                  <History size={17} aria-hidden="true" /> Watch history
                </Link>
                {isAdmin ? (
                  <Link to="/admin" role="menuitem" className="zn-popover-item" onClick={() => setProfileOpen(false)}>
                    <Shield size={17} aria-hidden="true" /> Admin dashboard
                  </Link>
                ) : null}
                <div className="zn-popover-divider" />
                <button type="button" role="menuitem" className="zn-popover-item zn-popover-danger" onClick={handleLogout}>
                  <LogOut size={17} aria-hidden="true" /> Sign out
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <Link to="/login" className="zn-signin-btn" aria-label="Sign in">
            <User size={17} aria-hidden="true" />
            <span>Sign in</span>
          </Link>
        )}
      </div>

      {installError ? <p className="zn-install-error" role="alert">{installError}</p> : null}

      {showIosInstructions ? (
        <div
          className="zn-install-scrim"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowIosInstructions(false);
          }}
        >
          <section
            className="zn-install-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="zn-install-title"
          >
            <button
              type="button"
              className="zn-install-close"
              aria-label="Close installation instructions"
              onClick={() => setShowIosInstructions(false)}
            >
              ×
            </button>
            <p className="zn-popover-eyebrow">Install Zenova</p>
            <h2 id="zn-install-title">Add Zenova to your Home Screen</h2>
            <ol>
              <li>Tap the <Share size={16} aria-label="Share" /> Share button in your browser.</li>
              <li>Choose <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong>Add</strong> to finish.</li>
            </ol>
            <p>Streaming still needs an internet connection.</p>
          </section>
        </div>
      ) : null}
    </header>
  );
};

export default Navbar;
