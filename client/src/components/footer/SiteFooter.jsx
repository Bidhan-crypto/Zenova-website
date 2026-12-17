import React from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from '../branding/BrandLogo.jsx';

const BrowseLinks = [
  { to: '/', label: 'Home' },
  { to: '/anime', label: 'Anime catalogue' },
  { to: '/genres', label: 'Genres' },
  { to: '/search', label: 'Search' },
];

const AccountLinks = [
  { to: '/my-list', label: 'My List' },
  { to: '/history', label: 'Watch history' },
  { to: '/profile', label: 'Profile' },
];

const SiteFooter = () => (
  <footer className="zenova-site-footer">
    <div className="zenova-site-footer-inner">
      <div className="zenova-site-footer-top">
        <div className="zenova-site-footer-brand-col">
          <Link to="/" aria-label="Zenova home" className="zenova-site-footer-brand">
            <BrandLogo className="zenova-site-footer-logo" />
          </Link>
          <p className="zenova-site-footer-description">
            A focused anime discovery and streaming experience built for fans — with curated
            collections, clean episode tracking and playback through authorised sources.
          </p>
        </div>

        <nav className="zenova-site-footer-nav" aria-label="Footer navigation">
          <div>
            <p className="zenova-site-footer-label">Browse</p>
            {BrowseLinks.map((link) => (
              <Link key={link.to} to={link.to}>{link.label}</Link>
            ))}
          </div>
          <div>
            <p className="zenova-site-footer-label">Your account</p>
            {AccountLinks.map((link) => (
              <Link key={link.to} to={link.to}>{link.label}</Link>
            ))}
          </div>
        </nav>
      </div>

      <div className="zenova-site-footer-bottom">
        <p className="zenova-site-footer-copyright">© 2024 Zenova. All rights reserved.</p>
        <p className="zenova-site-footer-note">
          Playback is provided by YouTube from authorised channels.
        </p>
      </div>
    </div>
  </footer>
);

export default SiteFooter;
