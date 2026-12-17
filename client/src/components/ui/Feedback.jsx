import React from 'react';
import BrandLogo from '../branding/BrandLogo.jsx';

export const PageLoader = ({ label = 'Loading anime...' }) => (
  <div className="zn-loader" role="status" aria-live="polite">
    <BrandLogo className="zn-loader-logo" />
    <span className="zn-loader-text">{label}</span>
    <span className="zn-loader-bar" aria-hidden="true"><span /></span>
  </div>
);

export const EmptyState = ({ icon: Icon, title, description, children }) => (
  <div className="zn-empty">
    {Icon ? <span className="zn-empty-icon"><Icon size={25} aria-hidden="true" /></span> : null}
    <h2>{title}</h2>
    {description ? <p>{description}</p> : null}
    {children ? <div className="zn-empty-actions">{children}</div> : null}
  </div>
);

export const ErrorState = ({ title = 'Something went wrong', message, onRetry }) => (
  <div className="zn-error-panel" role="alert">
    <h2>{title}</h2>
    {message ? <p>{message}</p> : null}
    {onRetry ? (
      <button type="button" className="zn-btn zn-btn-secondary" onClick={onRetry}>
        Try again
      </button>
    ) : null}
  </div>
);

export const SkeletonCard = () => (
  <div className="zn-skeleton-card" aria-hidden="true">
    <div className="zn-skeleton zn-skeleton-poster" />
    <div className="zn-skeleton zn-skeleton-line" />
    <div className="zn-skeleton zn-skeleton-line zn-skeleton-line-short" />
  </div>
);

export const CardGridSkeleton = ({ count = 10 }) => (
  <div className="zn-grid" aria-hidden="true">
    {Array.from({ length: count }, (_, index) => <SkeletonCard key={index} />)}
  </div>
);
