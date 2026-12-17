import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  CalendarDays,
  History,
  LogOut,
  Mail,
  Shield,
  Tv,
  User,
} from 'lucide-react';
import { EmptyState, PageLoader } from '../components/ui/Feedback.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiPost, clearAuthSession } from '../services/api.js';

const roleLabel = (role) => {
  if (role === 'SUPERADMIN') return 'Super Admin';
  if (role === 'ADMIN') return 'Administrator';
  return 'Member';
};

const ProfilePage = () => {
  const navigate = useNavigate();
  const { user, loading, error: authError } = useAuth();
  const [signOutError, setSignOutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const stats = useMemo(() => {
    const history = user?.watchHistory || [];
    const animeIds = new Set();
    const uniqueEpisodes = new Set();
    const perAnime = new Map();

    for (const entry of history) {
      const anime = entry?.animeId;
      if (!anime?.animeId) continue;
      animeIds.add(anime.animeId);
      uniqueEpisodes.add(`${anime.animeId}-${entry.seasonNumber}-${entry.episodeNumber}`);
      const existing = perAnime.get(anime.animeId);
      perAnime.set(anime.animeId, {
        name: anime.name,
        count: (existing?.count || 0) + 1,
      });
    }

    const favourite = [...perAnime.values()].sort((a, b) => b.count - a.count)[0];

    return {
      animeCount: animeIds.size,
      episodeCount: uniqueEpisodes.size,
      listCount: user?.myList?.length || 0,
      favourite: favourite?.name || 'Not enough data yet',
    };
  }, [user]);

  const handleLogout = async () => {
    setSigningOut(true);
    setSignOutError('');
    if (localStorage.getItem('zenova_token')) {
      try {
        await apiPost('/api/users/logout', {});
      } catch (requestError) {
        setSignOutError(requestError.message);
      }
    }
    clearAuthSession();
    navigate('/');
  };

  if (loading) {
    return (
      <div className="zn-page">
        <PageLoader label="Loading your profile..." />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="zn-page">
        <EmptyState
          icon={User}
          title="Sign in to view your profile"
          description={authError || 'Your account keeps your list, history and preferences in one place.'}
        >
          <Link to="/login" className="zn-btn zn-btn-primary">Sign in</Link>
          <Link to="/register" className="zn-btn zn-btn-secondary">Create account</Link>
        </EmptyState>
      </div>
    );
  }

  const initial = (user.username || 'U').charAt(0).toUpperCase();
  const joined = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
    : '';

  return (
    <div className="zn-page">
      <header className="zn-page-header">
        <div>
          <p className="zn-eyebrow">Account</p>
          <h1 className="zn-page-title">Your profile</h1>
          <p className="zn-page-description">Your identity, library stats and account controls.</p>
        </div>
      </header>

      <section className="zn-profile-hero">
        <div className="zn-profile-avatar" aria-hidden="true">{initial}</div>
        <div className="zn-profile-hero-copy">
          <p className="zn-eyebrow">{roleLabel(user.role)}</p>
          <h2>{user.displayName || user.username}</h2>
          <p>@{user.username}</p>
          <div className="zn-profile-contact">
            <span><Mail size={14} aria-hidden="true" /> {user.email}</span>
            {joined ? <span><CalendarDays size={14} aria-hidden="true" /> Joined {joined}</span> : null}
          </div>
        </div>
        <div className="zn-profile-hero-actions">
          <Link to="/my-list" className="zn-btn zn-btn-secondary">
            <Bookmark size={16} aria-hidden="true" /> My List
          </Link>
          <Link to="/history" className="zn-btn zn-btn-secondary">
            <History size={16} aria-hidden="true" /> History
          </Link>
          {user.role === 'ADMIN' || user.role === 'SUPERADMIN' ? (
            <Link to="/admin" className="zn-btn zn-btn-glass">
              <Shield size={16} aria-hidden="true" /> Admin
            </Link>
          ) : null}
        </div>
        <span className="zn-profile-hero-ring" aria-hidden="true" />
      </section>

      <section className="zn-profile-stats" aria-label="Profile statistics">
        <div className="zn-stat">
          <span className="zn-stat-icon" aria-hidden="true"><Tv size={18} /></span>
          <strong>{stats.animeCount}</strong>
          <span>Anime watched</span>
        </div>
        <div className="zn-stat">
          <span className="zn-stat-icon" aria-hidden="true"><History size={18} /></span>
          <strong>{stats.episodeCount}</strong>
          <span>Episodes watched</span>
        </div>
        <div className="zn-stat">
          <span className="zn-stat-icon" aria-hidden="true"><Bookmark size={18} /></span>
          <strong>{stats.listCount}</strong>
          <span>Saved to My List</span>
        </div>
        <div className="zn-stat zn-stat-wide">
          <span className="zn-stat-icon" aria-hidden="true"><User size={18} /></span>
          <strong>{stats.favourite}</strong>
          <span>Most watched anime</span>
        </div>
      </section>

      <section className="zn-profile-account">
        <div>
          <p className="zn-eyebrow">Account settings</p>
          <h2>Session and access</h2>
          <p>You are signed in as <strong>{user.username}</strong> with {roleLabel(user.role).toLowerCase()} access.</p>
          {signOutError ? <p className="zn-inline-alert" role="alert">{signOutError}</p> : null}
        </div>
        <button type="button" className="zn-btn zn-btn-danger" onClick={handleLogout} disabled={signingOut}>
          <LogOut size={16} aria-hidden="true" />
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </section>
    </div>
  );
};

export default ProfilePage;
