import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  ExternalLink,
  Facebook,
} from 'lucide-react';
import ZenovaHtml5Player from './ZenovaHtml5Player.jsx';
import { resolvePlaybackSource } from '../../utils';

const AnimePlayer = ({
  episode,
  animeTitle,
  seasonNumber,
  episodeNumber,
  onPrevEpisode,
  onNextEpisode,
}) => {
  const source = useMemo(() => resolvePlaybackSource(episode), [episode]);
  const embedUrl = source.embedUrl || '';
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);

  useEffect(() => {
    setFrameLoaded(false);
    setSlowLoad(false);
    if (!embedUrl) return undefined;
    const timer = window.setTimeout(() => setSlowLoad(true), 10000);
    return () => window.clearTimeout(timer);
  }, [embedUrl]);

  const title = `${animeTitle || 'Anime'} season ${seasonNumber} episode ${episodeNumber}`;
  const isEmbed = source.kind === 'youtube' || source.kind === 'facebook';
  const externalLabel = source.kind === 'youtube'
    ? 'Watch on YouTube'
    : source.kind === 'facebook'
      ? 'Watch on Facebook'
      : 'Open video source';

  return (
    <div className="zn-player">
      <div
        className={`zn-player-frame${isEmbed ? ' is-embed' : ''}${isEmbed && frameLoaded ? ' is-loaded' : ''}`}
        aria-busy={isEmbed && !frameLoaded}
      >
        {isEmbed ? (
          <>
            <iframe
              className="zn-player-iframe"
              key={embedUrl}
              src={embedUrl}
              title={title}
              loading="lazy"
              onLoad={() => setFrameLoaded(true)}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
            {!frameLoaded ? (
              <div className="zn-player-loading" aria-hidden="true">
                <span className="zn-spinner" />
                <p>{slowLoad ? 'Still waiting for the official player… It may be restricted or blocked.' : 'Preparing the official player…'}</p>
              </div>
            ) : null}
          </>
        ) : null}

        {source.kind === 'html5' ? (
          <ZenovaHtml5Player
            key={`${source.url}:${source.mediaType}`}
            src={source.url}
            mediaType={source.mediaType}
            poster={episode?.thumbnailUrl || ''}
            title={title}
          />
        ) : null}

        {!isEmbed && source.kind !== 'html5' ? (
          <div className="zn-player-empty">
            <span className="zn-player-empty-icon" aria-hidden="true">
              <Clapperboard size={26} />
            </span>
            <h3>{source.kind === 'unsupported' ? 'Playback source not supported' : 'Playback unavailable'}</h3>
            <p>{source.reason || 'This episode does not have a playable video source yet.'}</p>
          </div>
        ) : null}
      </div>

      <div className="zn-player-bar">
        <div className="zn-player-now">
          <span className="zn-player-live" aria-hidden="true" />
          <div>
            <p>{isEmbed ? 'Now playing' : source.kind === 'html5' ? 'Zenova HTML5 player' : 'Now playing'}</p>
            <strong>{animeTitle}</strong>
            <span>Season {seasonNumber} · Episode {episodeNumber}</span>
          </div>
        </div>

        <div className="zn-player-actions">
          {source.watchUrl ? (
            <a
              className="zn-player-youtube"
              href={source.watchUrl}
              target="_blank"
              rel="noreferrer"
              title={externalLabel}
            >
              {source.kind === 'facebook' ? <Facebook size={14} aria-hidden="true" /> : <ExternalLink size={14} aria-hidden="true" />}
              {source.kind === 'youtube' ? 'YouTube' : source.kind === 'facebook' ? 'Facebook' : 'Source'}
            </a>
          ) : null}
          <button
            type="button"
            className="zn-player-skip"
            onClick={onPrevEpisode}
            disabled={!onPrevEpisode}
            aria-label="Previous episode"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="zn-player-skip"
            onClick={onNextEpisode}
            disabled={!onNextEpisode}
            aria-label="Next episode"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <p className="zn-player-hint">
        {isEmbed
          ? `Playback uses the official ${source.kind === 'youtube' ? 'YouTube' : 'Facebook'} embedded player. If the video does not start, it may be private, removed, or restricted from embedding by the rights holder.`
          : source.kind === 'html5'
            ? "Direct stream playback uses Zenova's HTML5 player with play/pause, seeking, volume, speed and fullscreen controls."
            : 'Choose another episode or check back later when a supported playback source is available.'}
      </p>
    </div>
  );
};

export default AnimePlayer;
