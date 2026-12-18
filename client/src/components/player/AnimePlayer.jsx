import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  ExternalLink,
  Facebook,
  Maximize,
} from 'lucide-react';
import CustomZenovaPlayer from '../../../../video-player/components/CustomZenovaPlayer.jsx';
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
  const frameRef = useRef(null);

  useEffect(() => {
    setFrameLoaded(false);
    setSlowLoad(false);
    if (!embedUrl) return undefined;
    const timer = window.setTimeout(() => setSlowLoad(true), 10000);
    return () => window.clearTimeout(timer);
  }, [embedUrl]);

  const title = `${animeTitle || 'Anime'} season ${seasonNumber} episode ${episodeNumber}`;
  const facebookPlaybackConfirmed = source.kind === 'facebook'
    && episode?.playbackStatus === 'available'
    && episode?.playbackConfirmed === true;
  const facebookPlaybackUnavailable = source.kind === 'facebook' && episode?.playbackStatus === 'unavailable';
  const isEmbed = source.kind === 'youtube'
    || (source.kind === 'facebook' && !facebookPlaybackUnavailable)
    || source.kind === 'external';
  const externalLabel = source.kind === 'youtube'
    ? 'Watch on YouTube'
    : source.kind === 'facebook'
      ? 'Watch on Facebook'
      : source.kind === 'external'
        ? 'Open external watch page'
        : 'Open video source';

  const toggleFrameFullscreen = async () => {
    const frame = frameRef.current;
    if (!frame) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (frame.requestFullscreen) await frame.requestFullscreen();
      else if (frame.webkitRequestFullscreen) frame.webkitRequestFullscreen();
    } catch {
      // Fullscreen may be blocked by browser embedding policies.
    }
  };

  return (
    <div className="zn-player">
      <div
        ref={frameRef}
        className={`zn-player-frame${isEmbed ? ' is-embed' : ''}${isEmbed && frameLoaded ? ' is-loaded' : ''}`}
        aria-busy={isEmbed && !frameLoaded}
      >
        <button
          type="button"
          className="zn-player-fullscreen"
          onClick={toggleFrameFullscreen}
          aria-label="Toggle fullscreen"
          title="Fullscreen"
        >
          <Maximize size={17} aria-hidden="true" />
        </button>
        {source.kind === 'html5' || isEmbed ? (
          <CustomZenovaPlayer
            episode={episode}
            animeTitle={animeTitle}
            seasonNumber={seasonNumber}
            episodeNumber={episodeNumber}
            onPrevEpisode={onPrevEpisode}
            onNextEpisode={onNextEpisode}
          />
        ) : null}

        {!isEmbed && source.kind !== 'html5' ? (
          <div className="zn-player-empty">
            <span className="zn-player-empty-icon" aria-hidden="true">
              <Clapperboard size={26} />
            </span>
            <h3>{facebookPlaybackUnavailable ? 'Facebook refused playback' : source.kind === 'unsupported' ? 'Playback source not supported' : 'Playback unavailable'}</h3>
            <p>{facebookPlaybackUnavailable
              ? episode.playbackReason || 'This video cannot be played in Zenova’s Facebook embed.'
              : source.reason || 'This episode does not have a playable video source yet.'}</p>
          </div>
        ) : null}
      </div>

      <div className="zn-player-bar">
        <div className="zn-player-now">
          <span className="zn-player-live" aria-hidden="true" />
          <div>
            <p>{facebookPlaybackUnavailable ? 'Playback unavailable' : isEmbed ? 'Now playing' : source.kind === 'html5' ? 'Zenova HTML5 player' : 'Now playing'}</p>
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
        {source.kind === 'facebook' ? (
          <>
            {facebookPlaybackUnavailable
              ? 'Facebook refused playback in Zenova.'
              : facebookPlaybackConfirmed
                ? 'An administrator confirmed that this Facebook preview played during import.'
                : 'Metadata retrieved — playback not verified. If Facebook refuses this embed, playback is unavailable in Zenova.'}
            {source.watchUrl ? (
              <>
                {' '}
                <a href={source.watchUrl} target="_blank" rel="noreferrer">Watch original video on Facebook</a>.
              </>
            ) : null}
          </>
        ) : isEmbed
          ? source.kind === 'external'
            ? 'Playback uses an administrator-authorized external watch page. Zenova does not extract or bypass protected media streams.'
            : `Playback uses the official YouTube embedded player. If the video does not start, it may be private, removed, or restricted from embedding by the rights holder.`
          : source.kind === 'html5'
            ? "Direct stream playback uses Zenova's HTML5 player with play/pause, seeking, volume, speed and fullscreen controls."
            : 'Choose another episode or check back later when a supported playback source is available.'}
      </p>
    </div>
  );
};

export default AnimePlayer;
