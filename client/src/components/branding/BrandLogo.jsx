import React from 'react';
import titleLogo from '../../assets/Zenova-title.png';
import markLogo from '../../assets/Zenova-logo.png';

/**
 * Zenova brand artwork.
 * - variant="title" (default): the full ZENOVA wordmark for navigation, auth,
 *   footer and loading screens.
 * - variant="mark": the standalone Z mark, kept for compact placements.
 */
const BrandLogo = ({
  className = '',
  imageSize = 30,
  variant = 'title',
  alt = '',
}) => {
  const isMark = variant === 'mark';

  return (
    <span className={`zenova-brand zenova-brand--${variant}${className ? ` ${className}` : ''}`}>
      <img
        src={isMark ? markLogo : titleLogo}
        alt={alt}
        aria-hidden={alt ? undefined : 'true'}
        className="zenova-brand-image"
        style={
          isMark
            ? {
                width: `var(--zenova-logo-size, ${imageSize}px)`,
                height: `var(--zenova-logo-size, ${imageSize}px)`,
                objectFit: 'contain',
              }
            : {
                height: `var(--zenova-logo-height, ${imageSize}px)`,
                width: 'auto',
                objectFit: 'contain',
              }
        }
      />
    </span>
  );
};

export default BrandLogo;
