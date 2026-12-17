import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Clapperboard, Compass, Heart } from 'lucide-react';
import BrandLogo from '../branding/BrandLogo.jsx';

const FEATURES = [
  { icon: Clapperboard, text: 'Curated anime collections with clean season and episode lists.' },
  { icon: Compass, text: 'Discover new series by genre, popularity and recent additions.' },
  { icon: Heart, text: 'Keep your My List and watch history synced to your account.' },
];

const AuthLayout = ({ title, subtitle, children, footer }) => (
  <div className="zn-auth">
    <div className="zn-auth-glow zn-auth-glow-one" aria-hidden="true" />
    <div className="zn-auth-glow zn-auth-glow-two" aria-hidden="true" />

    <section className="zn-auth-story" aria-label="About Zenova">
      <Link to="/" className="zn-auth-back">
        <ArrowLeft size={16} aria-hidden="true" /> Back to Zenova
      </Link>
      <div className="zn-auth-story-copy">
        <p className="zn-eyebrow">Welcome to Zenova</p>
        <h1>Anime, without the noise.</h1>
        <p>
          A focused streaming library built for anime fans — clean discovery, real collections,
          and playback through authorised sources.
        </p>
      </div>
      <ul className="zn-auth-features">
        {FEATURES.map(({ icon: Icon, text }) => (
          <li key={text}>
            <span aria-hidden="true"><Icon size={17} /></span>
            {text}
          </li>
        ))}
      </ul>
      <span className="zn-auth-orbit" aria-hidden="true" />
    </section>

    <section className="zn-auth-panel">
      <div className="zn-auth-card">
        <Link to="/" aria-label="Zenova home" className="zn-auth-brand">
          <BrandLogo imageSize={38} />
        </Link>
        <h2>{title}</h2>
        <p className="zn-auth-subtitle">{subtitle}</p>
        {children}
        {footer ? <div className="zn-auth-footer">{footer}</div> : null}
      </div>
    </section>
  </div>
);

export default AuthLayout;
