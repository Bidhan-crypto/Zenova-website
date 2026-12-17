import React, { useEffect, useState, useRef, useCallback } from 'react';
import { PlayCircle, PauseCircle, Clapperboard, ExternalLink, Facebook, ChevronLeft, ChevronRight } from 'lucide-react';
import { getEpisodeProvider, getEmbedReference, getSourceUrl, languageLabel, canPlay } from '../../utils';

function facebookWatchUrl(episode) {
  if (episode?.sourceUrl) return episode.sourceUrl;
  if (episode?.externalVideoId) return `https://www.facebook.com/watch/?v=${encodeURIComponent(episode.externalVideoId)}`;
  return '';
}

function facebookEmbedUrl(episode) {
  const reference = episode?.embedReference || '';
  if (reference.startsWith('https://www.facebook.com/plugins/video.php')) {
    return reference;
  }
  const source = facebookWatchUrl(episode);
  if (!source) return '';
  return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(source)}&show_text=false&width=560&height=315`;
}

const shouldUseCustomPlayer = (episode) => {
  const provider = getEpisodeProvider(episode);
  const sourceUrl = getSourceUrl(episode);
  
  if (sourceUrl) {
    const url = sourceUrl.toLowerCase();
    if (url.endsWith('.mp4') || url.match(/\.m3u8/i) || url.includes('stream') || url.includes('video')) {
      return true;
    }
  }
  
  if (provider !== 'youtube' && provider !== 'facebook') {
    return true;
  }
  
  return false;
};

const AnimePlayer = ({ episode, animeTitle, seasonNumber, episodeNumber, onPrevEpisode, onNextEpisode }) => {
  const provider = getEpisodeProvider(episode);
  const isFacebook = provider === 'facebook';
  const isYouTube = provider === 'youtube';
  const externalVideoId = episode.externalVideoId || '';
  const embedRef = episode.embedReference || '';
  const embedUrl = facebookEmbedUrl(externalVideoId);
  const externalUrl = facebookWatchUrl(episode);
  
  const useCustomPlayer = shouldUseCustomPlayer(episode);

  const [directSource, setDirectSource] = useState('');
  const [directType, setDirectType] = useState('direct');

  useEffect(() => {
    if (!episode) return;
    const directVid = episode.directVideoUrl || episode.videoUrl;
    if (directVid) {
      setDirectSource(directVid);
      const lower = directVid.toLowerCase();
      if (lower.endsWith('.mp4') || lower.match(/\.m3u8/i)) {
        setDirectType('mp4');
      } else if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
        setDirectType('youtube');
      } else if (lower.includes('facebook.com') || lower.includes('fb.watch')) {
        setDirectType('facebook');
      } else {
        setDirectType('direct');
      }
    } else {
      setDirectSource('');
      setDirectType('direct');
    }
  }, [episode]);

  if (useCustomPlayer && directSource) {
    return (
      <div className="zn-video-player-container">
        Custom player would be integrated here - using iframe fallback for now
      </div>
    );
  }

  return (
    <div className="zn-player">
      <div className={`zn-player-frame${isYouTube || isFacebook ? ' is-loaded' : ''}`} aria-busy={!isYouTube && !isFacebook}>
        <iframe
          className="zn-player-iframe"
          key={embedUrl}
          src={isFacebook ? embedUrl : `https://www.youtube.com/embed/${encodeURIComponent(externalVideoId)}?rel=0&modestbranding=1&playsinline=1&color=white`}
          title={`${animeTitle || 'Anime'} season ${seasonNumber} episode ${episodeNumber}`}
          loading="lazy"
          onLoad={() => {}}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
        {(!isYouTube && !isFacebook) && (
          <div className="zn-player-loading" aria-hidden="true">
            <span className="zn-spinner" />
            <p>Preparing the player…</p>
          </div>
        )}
      </div>

      <div className="zn-player-bar">
        <div className="zn-player-now">
          <span className="zn-player-live" aria-hidden="true" />
          <div>
            <p>Now playing</p>
            <strong>{animeTitle}</strong>
            <span>Season {seasonNumber} · Episode {episodeNumber}</span>
          </div>
        </div>

        <div className="zn-player-actions">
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
        If the video does not start, it may be private, removed, or restricted from embedding by the rights holder.
      </p>
    </div>
  );
};

export default AnimePlayer;