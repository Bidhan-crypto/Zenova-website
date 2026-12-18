import React from 'react';
import { Bookmark, Compass, House, Search, User } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

const NAV_ITEMS = [
  { path: '/', label: 'Home', Icon: House },
  { path: '/anime', label: 'Browse', Icon: Compass },
  { path: '/search', label: 'Search', Icon: Search },
  { path: '/my-list', label: 'Library', Icon: Bookmark },
  { path: '/profile', label: 'Profile', Icon: User },
];

const isItemActive = (path, pathname) => {
  if (path === '/') return pathname === '/';
  if (path === '/anime') {
    return pathname === '/anime'
      || pathname.startsWith('/anime/')
      || pathname === '/genres'
      || pathname.startsWith('/watch/');
  }
  if (path === '/search') return pathname === '/search' || pathname.startsWith('/search/');
  if (path === '/my-list') return pathname === '/my-list' || pathname === '/history';
  return pathname === path || pathname.startsWith(`${path}/`);
};

const MobileBottomNav = () => {
  const { pathname } = useLocation();

  return (
    <nav className="zn-mobile-bottom-nav" aria-label="Primary navigation">
      {NAV_ITEMS.map(({ path, label, Icon }) => {
        const active = isItemActive(path, pathname);
        return (
          <Link
            key={path}
            to={path}
            className={`zn-mobile-bottom-nav-item${active ? ' is-active' : ''}`}
            aria-current={active ? 'page' : undefined}
          >
            <Icon size={21} strokeWidth={active ? 2.2 : 1.9} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
};

export default MobileBottomNav;
