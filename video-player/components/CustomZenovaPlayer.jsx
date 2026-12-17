import React, { useEffect, useState } from 'react';
import { resolvePlaybackSource } from '../../client/src/utils/anime.js';
import ZenovaHtml5Player from '../../client/src/components/player/ZenovaHtml5Player.jsx';

export const CustomZenovaPlayer = ({
  episode,
  animeTitle,
  seasonNumber,
  episodeNumber,
  onPrevEpisode,
  onNextEpisode,
}) => {
  const source = resolvePlaybackSource(episode);
  const [frameLoaded, setFrameLoaded] = useState(false);

  useEffect(() => {
    setFrameLoaded(false);
  }, [source.embedUrl, source.url]);

  if (source.kind === 'html5') {
    return (
      <ZenovaHtml5Player
        key={`${source.url}:${source.mediaType}`}
        src={source.url}
        mediaType={source.mediaType}
        poster={episode?.thumbnailUrl || ''}
        title={`${animeTitle || 'Anime'} season ${seasonNumber} episode ${episodeNumber}`}
        audioTracks={episode?.audioTracks || []}
        subtitleTracks={episode?.subtitleTracks || episode?.subtitles || []}
        qualityTracks={episode?.qualityTracks || episode?.qualities || []}
      />
    );
  }

  if (source.kind === 'youtube' || source.kind === 'facebook' || source.kind === 'external') {
    return (
      <iframe
        className="zn-player-iframe"
        key={source.embedUrl}
        src={source.embedUrl}
        title={`${animeTitle || 'Anime'} season ${seasonNumber} episode ${episodeNumber}`}
        loading="lazy"
        onLoad={() => setFrameLoaded(true)}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    );
  }

  return null;
};

export default CustomZenovaPlayer;
