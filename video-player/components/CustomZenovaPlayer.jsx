import React, { useEffect, useState, useRef, useCallback } from 'react';
import { VideoPlayer } from './Player';
import {
  getAvailableQualities,
  parsePlaybackSpeed,
  formatTime,
  isYouTubeUrl,
  isFacebookUrl,
  extractVideoId,
  getEpisodeProvider,
  canPlay,
  getEmbedReference,
  getSourceUrl,
  languageLabel,
} from '@/video-player/utils';
import { useParams } from 'react-router-dom';

/**
 * CustomZenovaPlayer - A custom video player that integrates with Zenova's
 * existing video data and supports YouTube, Facebook, and direct MP4/HLS sources.
 *
 * This component:
 * - Renders a custom-styled video player matching Zenova's design language
 * - Supports direct MP4 and HLS video sources
 * - Wraps YouTube and Facebook embedded players when direct sources aren't available
 * - Provides custom controls (play/pause, volume, progress, quality, speed, languages, subtitles)
 * - Is fully responsive and accessible
 * - Preserves existing episode navigation and metadata
 */
export const CustomZenovaPlayer = ({
  episode,
  animeTitle,
  seasonNumber,
  episodeNumber,
  onPrevEpisode,
  onNextEpisode,
  // Optional: provide direct video source overrides
  directSource,
  directType,
}) => {
  const { animeId } = useParams();

  const [playerState, setPlayerState] = useState('idle');
  const [videoSrc, setVideoSrc] = useState('');
  const [videoType, setVideoType] = useState('direct');
  const [isPlaying, setIsPlaying] = useState(false);

  // Player controls state
  const [volume, setVolume] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Quality, speed, language, subtitle state
  const [availableQualities, setAvailableQualities] = useState<string[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<string | null>(null);
  const [availableSpeeds, setAvailableSpeeds] = useState([0.5, 0.75, 1, 1.25, 1.5, 2]);
  const [selectedSpeedIndex, setSelectedSpeedIndex] = useState(2); // 1x
  const [availableLanguages, setAvailableLanguages] = useState<string[]>([]);
  const [selectedLanguage, setSelectedLanguage] = useState<string | null>(null);
  const [availableSubtitles, setAvailableSubtitles] = useState<string[]>([]);
  const [selectedSubtitle, setSelectedSubtitle] = useState<string | null>(null);

  // Effect to determine video source and set up player
  useEffect(() => {
    if (!episode) return;

    const provider = getEpisodeProvider(episode);
    const isFacebook = provider === 'facebook';
    const isYouTube = provider === 'youtube';

    // Determine the video source
    let src = '';
    let type = 'direct';

    // If direct source is provided via props, use it
    if (directSource) {
      setVideoSrc(directSource);
      setVideoType('mp4');
      return;
    }

    // Otherwise, use the episode's embed reference or external video ID
    const embedRef = episode.embedReference || '';
    const externalId = episode.externalVideoId || '';

    // Check if we have a direct MP4/HLS source in the episode data
    const directVid = episode.directVideoUrl || episode.videoUrl;
    if (directVid) {
      // Determine type from URL
      if (directVid.includes('.mp4') || directVid.match(/\.m3u8/i)) {
        setVideoSrc(directVid);
        setVideoType('mp4');
      } else if (directVid.includes('youtube.com') || directVid.includes('youtu.be')) {
        setVideoSrc(directVid);
        setVideoType('youtube');
      } else if (directVid.includes('facebook.com') || directVid.includes('fb.watch')) {
        setVideoSrc(directVid);
        setVideoType('facebook');
      } else {
        setVideoSrc(directVid);
        setVideoType('direct');
      }
      return;
    }

    // For YouTube videos
    if (isYouTube || youtubeVideoId) {
      const ytId = externalId || youtubeVideoId || '';
      setVideoSrc(`https://www.youtube.com/embed/${encodeURIComponent(ytId)}?rel=0&modestbranding=1&playsinline=1&color=white`);
      setVideoType('youtube');
      return;
    }

    // For Facebook videos
    if (isFacebook || embedRef) {
      const fbRef = embedRef || facebookEmbedUrl(externalId);
      setVideoSrc(fbRef);
      setVideoType('facebook');
      return;
    }

    // Fallback - no playable source
    setVideoSrc('');
    setVideoType('direct');
  }, [episode, animeId]);

  // Effect to set up player when source changes
  useEffect(() => {
    if (!videoSrc || !videoType) return;

    // Fetch available qualities for the source
    if (videoType === 'direct' && videoSrc) {
      getAvailableQualities(videoSrc).then(setAvailableQualities).catch(() =>
        setAvailableQualities([])
      );
    }

    // For YouTube, we use the iframe player
    // For Facebook, we use the embedded player
    // For direct MP4/HLS, we use the native video element

    // Initialize current time tracking
    const setupTimeTracking = () => {
      const video = document.querySelector('.zn-direct-video');
      if (video) {
        video.addEventListener('timeupdate', () => {
          setCurrentTime(video.currentTime);
          if (duration > 0) {
            setProgressPercent((video.currentTime / video.duration) * 100);
          }
        });
        video.addEventListener('durationchange', () => {
          setDuration(video.duration);
        });
      }
    };

    setupTimeTracking();
  }, [videoSrc, videoType, availableQualities]);

  // Effect to track video state changes
  useEffect(() => {
    const video = document.querySelector('.zn-direct-video');
    if (!video) return;

    const updateState = () => {
      setCurrentTime(video.currentTime);
      if (video.duration > 0) {
        setDuration(video.duration);
        setProgressPercent((video.currentTime / video.duration) * 100);
      }
    };

    video.addEventListener('timeupdate', updateState);
    video.addEventListener('play', () => setPlayerState('playing'));
    video.addEventListener('pause', () => setPlayerState('paused'));
    video.addEventListener('ended', () => {
      setPlayerState('ended');
      onPlaybackEnd?.();
    });
    video.addEventListener('volumechange', () => {
      setVolume(video.volume);
      setIsMuted(video.volume === 0);
    });

    return () => {
      video.removeEventListener('timeupdate', updateState);
      video.removeEventListener('play', () => {});
      video.removeEventListener('pause', () => {});
      video.removeEventListener('ended', () => {});
      video.removeEventListener('volumechange', () => {});
    };
  }, [onPlaybackEnd]);

  // Format time helper
  const fmt = (s) => formatTime(s);

  // Seek function
  const seek = (percent) => {
    const video = document.querySelector('.zn-direct-video');
    if (video && duration > 0) {
      video.currentTime = (percent / 100) * duration;
    }
  };

  // Toggle play/pause
  const togglePlay = () => {
    const video = document.querySelector('.zn-direct-video');
    if (!video) return;
    if (playerState === 'playing' || playerState === 'buffering') {
      video.pause();
      setPlayerState('paused');
      setIsPlaying(false);
    } else {
      video.play();
      setPlayerState('playing');
      setIsPlaying(true);
    }
  };

  // Volume change
  const setVolumeValue = (val) => {
    setVolume(Math.max(MIN_VOLUME, Math.min(MAX_VOLUME, val)));
    const video = document.querySelector('.zn-direct-video');
    if (video) {
      video.volume = volume;
      setIsMuted(volume === 0);
    }
  };

  // Speed change
  const setSpeed = (index) => {
    setSelectedSpeedIndex(index);
    const speed = availableSpeeds[index];
    const video = document.querySelector('.zn-direct-video');
    if (video) {
      video.playbackRate = speed;
    }
  };

  // Language change
  const setLanguage = (lang) => {
    setSelectedLanguage(lang);
    // Would trigger API call to change audio track
    // For now, just update state
  };

  // Subtitle change
  const setSubtitle = (sub) => {
    setSelectedSubtitle(sub);
    // Would trigger API call to change subtitle track
    // For now, just update state
  };

  return (
    <div className="zn-video-player-container">
      {/* The custom VideoPlayer component */}
      <VideoPlayer
        ref={playerRef}
        src={videoSrc}
        type={videoType}
        title={animeTitle || 'Episode'}
        onPlaybackEnd={() => setPlayerState('ended')}
        onSeek={seek}
        onPlay={togglePlay}
        onVolumeChange={setVolumeValue}
        onToggle={togglePlay}
        availableQualities={availableQualities}
        selectedQuality={selectedQuality}
        availableSpeeds={availableSpeeds}
        selectedSpeedIndex={selectedSpeedIndex}
        availableLanguages={availableLanguages}
        selectedLanguage={selectedLanguage}
        availableSubtitles={availableSubtitles}
        selectedSubtitle={selectedSubtitle}
        // Callbacks for quality, language, subtitle changes
        onQualityChange={(q) => setSelectedQuality(q)}
        onLanguageChange={(l) => setLanguage(l)}
        onSubtitleChange={(s) => setSubtitle(s)}
        // Player state callbacks
        onPlayStateChange={(state) => setPlayerState(state)}
        onPlaying={() => setIsPlaying(true)}
        onPauseState={() => setIsPlaying(false)}
      />
    </div>
  );
};

/**
 * Helper function to get the Facebook embed URL
 * @param {string} externalId - Facebook video external ID
 * @returns {string} Embed URL
 */
const facebookEmbedUrl = (externalId) => {
  if (!externalId) return '';
  return `https://www.facebook.com/plugins/video.php?href=https://www.facebook.com/watch/?v=${encodeURIComponent(
    externalId
  )}&show_text=false&width=560&height=315`;
};