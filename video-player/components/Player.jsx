import React, { useRef, useState, useEffect, useCallback } from 'react';
import { PlayCircle, PauseCircle, VolumeUp, VolumeDown, Search, Filter, ChevronLeft, ChevronRight, Fullscreen, Resize, VolumeMute, Note, Trash } from 'lucide-react';

// Player state types
type PlayerState = 'idle' | 'playing' | 'paused' | 'buffering' | 'ended';

interface VideoSource {
  src: string;
  type: 'mp4' | 'hls' | 'youtube' | 'facebook';
  quality?: string;
  title?: string;
}

interface PlayerControls {
  onPlay: () => void;
  onPause: () => void;
  onToggle: () => void;
  onVolumeChange: (value: number) => void;
  onSeek: (percent: number) => void;
  onFullscreenToggle: () => void;
  onQualityChange: (quality: string | null) => void;
  onSpeedChange: (speed: number) => void;
  onLanguageChange: (language: string | null) => void;
  onSubtitleChange: (subtitle: string | null) => void;
  onMetadataLoad: () => void;
}

const DEFAULT_PLAYER_WIDTH = 640;
const DEFAULT_PLAYER_HEIGHT = 360;

const MIN_VOLUME = 0;
const MAX_VOLUME = 1;
const DEFAULT_VOLUME = 0.8;

const MIN_SPEED = 0.5;
const MAX_SPEED = 2;
const SPEED_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const FULLSCREEN_EXIT_KEY = 'Escape';

export const VideoPlayer = ({
  src,
  type,
  title,
  width = DEFAULT_PLAYER_WIDTH,
  height = DEFAULT_PLAYER_HEIGHT,
  onPlaybackEnd,
  controls = true,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<div>(null);

  const [state, setState] = useState<PlayerState>('idle');
  const [volume, setVolume] = useState(DEFAULT_VOLUME);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [progressPercent, setProgressPercent] = useState(0);

  // Quality, speed, language, subtitle state
  const [availableQualities, setAvailableQualities] = useState<string[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<string | null>(null);
  const [availableSpeeds, setAvailableSpeeds] = useState<SPEED_STEPS>(SPEED_STEPS);
  const [selectedSpeedIndex, setSelectedSpeedIndex] = useState(2); // 1x
  const [availableLanguages, setAvailableLanguages] = useState<string[]>([]);
  const [selectedLanguage, setSelectedLanguage] = useState<string | null>(null);
  const [availableSubtitles, setAvailableSubtitles] = useState<string[]>([]);
  const [selectedSubtitle, setSelectedSubtitle] = useState<string | null>(null);

  // Control visibility
  const [isControlsVisible, setIsControlsVisible] = useState(true);
  const [hideTimeout, setHideTimeout] = useState<number | null>(null);

  // Auto-hide controls
  const hideControls = useCallback(() => {
    setIsControlsVisible(false);
  }, []);

  const showControls = useCallback(() => {
    setIsControlsVisible(true);
    clearTimeout(hideTimeout);
    setHideTimeout(window.setTimeout(hideControls, 3000));
  }, [hideControls]);

  useEffect(() => {
    // Update player state from video element
    if (!videoRef.current) return;

    const video = videoRef.current;

    const updateState = () => {
      if (paused) {
        setState('paused');
      } else if (ended) {
        setState('ended');
        onPlaybackEnd?.();
      } else if (buffered) {
        setState('buffering');
      } else {
        setState('playing');
      }
    };

    video.addEventListener('play', updateState);
    video.addEventListener('pause', updateState);
    video.addEventListener('ended', updateState);
    video.addEventListener('timeupdate', () => {
      if (video) {
        setCurrentTime(video.currentTime);
        setProgressPercent((video.currentTime / video.duration) * 100);
      }
    });
    video.addEventListener('durationchange', () => {
      if (video) {
        setDuration(video.duration);
      }
    });
    video.addEventListener('volumechange', () => {
      setVolume(video.volume);
      setIsMuted(video.volume === 0);
    });

    return () => {
      video.removeEventListener('play', updateState);
      video.removeEventListener('pause', updateState);
      video.removeEventListener('ended', updateState);
      video.removeEventListener('timeupdate', () => {});
      video.removeEventListener('durationchange', () => {});
      video.removeEventListener('volumechange', () => {});
    };
  }, [paused, ended, buffered, onPlaybackEnd]);

  useEffect(() => {
    // Sync video element properties
    if (!videoRef.current) return;

    const video = videoRef.current;
    video.volume = volume;
    video.muted = isMuted;

    // Sync current time from seek bar changes
    // (handled via the seek bar onSeek callback)

    return () => {
      video.volume = volume;
      video.muted = isMuted;
    };
  }, [volume, isMuted]);

  // Determine playback state
  const paused = state !== 'playing' && state !== 'buffering';
  const ended = state === 'ended';
  const buffered = state === 'buffering';

  // Calculate playback percent
  const percent = duration > 0 ? Math.min((currentTime / duration) * 100, 100) : 0;

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Escape key for fullscreen exit
      if (e.key === FULLSCREEN_EXIT_KEY) {
        e.preventDefault();
        setIsFullscreen(false);
        // Try to exit fullscreen
        if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        return;
      }

      // Space key for play/pause (if player is focused)
      if (e.key === ' ' && !e.target || (e.target as HTMLElement).tagName === 'VIDEO') {
        e.preventDefault();
        togglePlayPause();
        return;
      }

      // Arrow keys for seeking (optional)
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekForward();
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBackward();
      }

      // Number keys for speed (1, 2, etc.)
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        const speed = parseInt(e.key, 10);
        if (speed === 1) setSelectedSpeedIndex(2); // 1x
        if (speed === 2) setSelectedSpeedIndex(5); // 2x
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Seek forward by 10 seconds
  const seekForward = useCallback(() => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    video.currentTime = Math.min(video.currentTime + 10, duration);
  }, [duration]);

  // Seek backward by 10 seconds
  const seekBackward = useCallback(() => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    video.currentTime = Math.max(video.currentTime - 10, 0);
  }, [duration]);

  // Toggle play/pause
  const togglePlayPause = useCallback(() => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    if (paused || state === 'idle' || state === 'buffering') {
      video.play();
    } else {
      video.pause();
    }
  }, [paused, duration]);

  // Format time in MM:SS
  const formatTime = useCallback((seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }, []);

  // Get quality label
  const qualityLabel = useCallback((quality: string | null) => {
    if (!quality) return 'Auto';
    return quality;
  }, []);

  // Render quality badge
  const renderQualityBadge = useCallback((quality: string | null) => {
    if (!quality) return <span className="zn-quality-badge">Auto</span>;
    return <span className="zn-quality-badge">{quality}</span>;
  }, []);

  // Render speed badge
  const renderSpeedBadge = useCallback((index: number) => {
    const speed = SPEED_STEPS[index];
    return <span className="zn-speed-badge">{speed}x</span>;
  }, []);

  // Render language badge
  const renderLanguageBadge = useCallback((language: string | null) => {
    if (!language) return <span className="zn-language-badge">Auto</span>;
    return <span className="zn-language-badge">{language}</span>;
  }, []);

  // Render subtitle badge
  const renderSubtitleBadge = useCallback((subtitle: string | null) => {
    if (!subtitle) return <span className="zn-subtitle-badge">Off</span>;
    return <span className="zn-subtitle-badge">{subtitle}</span>;
  }, []);

  return (
    <div className="zn-video-player" style={{ width: `${width}px`, height: `${height}px` }}>
      {/* Video element - hidden, we use iframe for YouTube/Facebook or direct source */}
      <video
        ref={videoRef}
        className="zn-video-element"
        style={{ display: 'none' }}
        preload="metadata"
        onTimeUpdate={() => setCurrentTime(videoRef.current?.currentTime ?? 0)}
        onDurationChange={() => setDuration(videoRef.current?.duration ?? 0)}
        onProgress={(e) => setProgressPercent((e.target.currentTime / e.target.duration) * 100)}
      >
        <source src={src} type={type === 'mp4' ? 'video/mp4' : type === 'hls' ? 'application/x-mpegURL' : undefined} />
      </video>

      {/* Player overlay */}
      <div className="zn-player-overlay" ref={overlayRef} role="region" aria-label="Video player">
        <div className="zn-player-wrapper">
          {/* Video frame with rounded corners */}
          <div className="zn-player-frame" role="group" aria-label="Video player controls">
            {/* Video area - will contain iframe for external players or be empty for direct video */}
            <div className="zn-video-area">
              {/* iframe for YouTube/Facebook when no direct source */}
              {type !== 'direct' && type !== 'mp4' && type !== 'hls' && (
                <iframe
                  className="zn-iframe"
                  src={src}
                  title={title || 'Video player'}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  style={{ width: '100%', height: '100%', border: 'none' }}
                />
              )}

              {/* Direct video area - shown when we have an MP4/HLS source */}
              {type === 'mp4' || type === 'hls' && (
                <video
                  className="zn-direct-video"
                  ref={videoRef}
                  playsInline
                  controls={false}
                  onTimeUpdate={() => setCurrentTime(videoRef.current?.currentTime ?? 0)}
                  onDurationChange={() => setDuration(videoRef.current?.duration ?? 0)}
                  onProgress={(e) => setProgressPercent((e.target.currentTime / e.target.duration) * 100)}
                />
              )}
            </div>

            {/* Controls */}
            <div className="zn-controls">
              {/* Play/Pause button */}
              <button
                className="zn-play-btn"
                type="button"
                aria-label={state === 'playing' ? 'Pause' : 'Play'}
                onClick={togglePlayPause}
              >
                {state === 'playing' ? <PauseCircle size={20} /> : <PlayCircle size={20} />}
              </button>

              {/* Progress bar */}
              <div className="zn-progress-bar">
                <div
                  className="zn-progress-fill"
                  style={{ width: `${progressPercent}%` }}
                  onClick={e => {
                    const rect = e.target.getBoundingClientRect();
                    const percent = ((e.clientX - rect.left) / rect.width) * 100;
                    setProgressPercent(percent);
                    onSeek?.(percent);
                  }}
                />
                <div
                  className="zn-progress-current"
                  style={{ left: `${progressPercent}%` }}
                />
              </div>
              <div className="zn-progress-time">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration - currentTime)}</span>
              </div>

              {/* Quality selection */}
              {availableQualities.length > 0 && (
                <div className="zn-quality-selector">
                  <span className="zn-quality-label">Quality:</span>
                  <div className="zn-quality-options">
                    {availableQualities.map((q, i) => (
                      <button
                        key={q}
                        className={`zn-quality-option${selectedQuality === q ? ' zn-active' : ''}`}
                        onClick={() => setSelectedQuality(q)}
                      >
                        {renderQualityBadge(q)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Speed selection */}
              <div className="zn-speed-selector">
                <span className="zn-speed-label">Speed:</span>
                <div className="zn-speed-options">
                  {SPEED_STEPS.map((speed, i) => (
                    <button
                      key={speed}
                      className={`zn-speed-option${selectedSpeedIndex === i ? ' zn-active' : ''}`}
                      onClick={() => {
                        setSelectedSpeedIndex(i);
                        if (videoRef.current) {
                          videoRef.current.playbackRate = speed;
                        }
                      }}
                    >
                      {renderSpeedBadge(i)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Audio language selection */}
              {availableLanguages.length > 0 && (
                <div className="zn-language-selector">
                  <span className="zn-language-label">Audio:</span>
                  <div className="zn-language-options">
                    {availableLanguages.map((lang, i) => (
                      <button
                        key={lang}
                        className={`zn-language-option${selectedLanguage === lang ? ' zn-active' : ''}`}
                        onClick={() => setSelectedLanguage(lang)}
                      >
                        {renderLanguageBadge(lang)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Subtitle selection */}
              {availableSubtitles.length > 0 && (
                <div className="zn-subtitle-selector">
                  <span className="zn-subtitle-label">Subtitles:</span>
                  <div className="zn-subtitle-options">
                    {availableSubtitles.map((sub, i) => (
                      <button
                        key={sub}
                        className={`zn-subtitle-option${selectedSubtitle === sub ? ' zn-active' : ''}`}
                        onClick={() => setSelectedSubtitle(sub)}
                      >
                        {renderSubtitleBadge(sub)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Volume control */}
              <div className="zn-volume-control">
                <button
                  className="zn-volume-btn"
                  type="button"
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  onClick={() => setIsMuted(prev => !prev)}
                >
                  {isMuted ? <VolumeMute size={16} /> : <VolumeUp size={16} />}
                </button>
                <input
                  type="range"
                  min={MIN_VOLUME}
                  max={MAX_VOLUME}
                  step={0.1}
                  value={volume}
                  onChange={e => setVolume(parseFloat(e.target.value))}
                  aria-label="Volume"
                />
              </div>

              {/* Fullscreen button */}
              <button
                className="zn-fullscreen-btn"
                type="button"
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                onClick={() => {
                  setIsFullscreen(!isFullscreen);
                  if (isFullscreen) {
        if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      } else {
        const videoElem = videoRef.current || document.querySelector('.zn-direct-video');
        if (videoElem && videoElem.requestFullscreen) {
          videoElem.requestFullscreen().catch(() => {});
        }
      }
                }}
              >
                {isFullscreen ? <Resize size={16} /> : <Fullscreen size={16} />}
              </button>

              {/* Previous/Next buttons for episode navigation */}
              {controls && (
                <div className="zn-episode-nav">
                  <button
                    className="zn-prev-episode"
                    type="button"
                    aria-label="Previous episode"
                    onClick={() => onPrevEpisode?.()}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    className="zn-next-episode"
                    type="button"
                    aria-label="Next episode"
                    onClick={() => onNextEpisode?.()}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VideoPlayer;