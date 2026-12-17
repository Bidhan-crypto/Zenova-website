import React, { memo } from 'react';
import { Link } from 'react-router-dom';
import { Clapperboard, Play } from 'lucide-react';
import {
  getEpisodeCount,
  getPosterUrl,
  getSeasonCount,
  getPublicSeasons,
  languageLabel,
} from '../../utils/anime.js';

// Poster dimensions keep the layout stable while images load.
// These match the CSS card-media aspect-ratio (2/3) at the smallest rail card size.
const POSTER_WIDTH = 172;
const POSTER_HEIGHT = 258;

const AnimeCard = memo(({ anime, rank, eyebrow, isExternal }) => {
  if (!anime) return null;

  const poster = getPosterUrl(anime);
  const episodeCount = getEpisodeCount(anime);
  const seasonCount = getSeasonCount(anime);
  const publicSeasons = getPublicSeasons(anime);
  const language = languageLabel(anime.availableLanguages?.[0]);
  const genre = Array.isArray(anime.genres) ? anime.genres[0] : '';
  // Show "Season X" if there are multiple seasons, otherwise just the show name
  const seasonMeta = publicSeasons.length > 1
    ? `${publicSeasons[0]?.seasonNumber || 1} season${publicSeasons[0]?.seasonNumber === 1 ? '' : 's'}`
    : '';

  return (
    <Link to={`/anime/${anime.animeId}`} className="zn-card" aria-label={`View ${anime.name}`}>
      <div className="zn-card-media">
        {poster ? (
          <img
            src={poster}
            alt=""
            loading="lazy"
            decoding="async"
            width={POSTER_WIDTH}
            height={POSTER_HEIGHT}
            className="zn-card-image"
          />
        ) : (
          <div className="zn-card-placeholder" aria-hidden="true">
            <Clapperboard size={28} />
          </div>
        )}

        <div className="zn-card-shade" aria-hidden="true" />

        {rank ? <span className="zn-card-rank">{rank}</span> : null}

        <div className="zn-card-badges">
          {isExternal ? <span className="zn-badge zn-badge-soft">External</span> : null}
          {language ? <span className="zn-badge zn-badge-soft">{language}</span> : null}
          {episodeCount > 0 ? <span className="zn-badge">{episodeCount} EP</span> : null}
        </div>

        <span className="zn-card-play" aria-hidden="true">
          <Play size={18} fill="currentColor" />
        </span>
      </div>

      <div className="zn-card-body">
        {eyebrow ? <p className="zn-card-eyebrow">{eyebrow}</p> : null}
        <h3 className="zn-card-title">{anime.name}</h3>
        <p className="zn-card-meta">
          <span>{seasonMeta || genre || 'Series'}</span>
          {seasonCount > 1 ? <span>{seasonCount} seasons</span> : null}
          {episodeCount > 0 ? <span>{episodeCount} episodes</span> : null}
        </p>
      </div>
    </Link>
  );
});

AnimeCard.displayName = 'AnimeCard';

export default AnimeCard;
