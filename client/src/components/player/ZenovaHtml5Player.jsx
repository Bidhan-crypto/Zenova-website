import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const VOLUME_STORAGE_KEY = 'zenova_player_volume';
const HIDE_CONTROLS_DELAY_MS = 2800;

function readStoredVolume() {
  try {
    const stored = Number(window.localStorage.getItem(VOLUME_STORAGE_KEY));
    if (Number.isFinite(stored) && stored >= 0 && stored <= 1) return stored;
  } catch {
    // Storage may be unavailable (private mode); fall back to full volume.
  }
  return 1;
}

function formatTime(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function mediaErrorMessage(video) {
  const code = video?.error?.code;
  if (code === 1) return 'Playback was interrupted. Press retry to load the video again.';
  if (code === 2) return 'A network error interrupted this video stream. Check your connection and try again.';
  if (code === 3) return 'This video could not be decoded. The file may be damaged or use an unsupported codec.';
  if (code === 4) return 'This video format or stream is not supported by your browser.';
  return 'The video could not be played. The source may be offline or unavailable.';
}

function supportsNativeHls() {
  if (typeof document === 'undefined') return false;
  const probe = document.createElement('video');
  if (!probe || typeof probe.canPlayType !== 'function') return false;
  return Boolean(
    probe.canPlayType('application/vnd.apple.mpegurl')
    || probe.canPlayType('application/x-mpegURL')
  );
}

const ZenovaHtml5Player = ({
  src,
  mediaType = 'progressive',
  poster = '',
  title = 'Video',
  onError,
}) => {
  const containerRef = useRef(null);
  const videoRef = useRef(null);
  const hideTimerRef = useRef(null);

  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [ready, setReady] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [volume, setVolume] = useState(readStoredVolume);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [error, setError] = useState('');

  const hlsSupported = useMemo(
    () => (mediaType === 'hls' ? supportsNativeHls() : true),
    [mediaType]
  );
  const unsupportedHlsMessage = mediaType === 'hls' && !hlsSupported
    ? 'This HLS (.m3u8) stream needs native HLS support. Try Safari or iOS, or use a browser that supports HLS playback.'
    : '';
  const activeError = error || unsupportedHlsMessage;

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      const container = containerRef.current;
      const focusedInside = container && document.activeElement && container.contains(document.activeElement);
      const video = videoRef.current;
      if (video && !video.paused && !video.ended && !focusedInside) {
        setControlsVisible(false);
      }
    }, HIDE_CONTROLS_DELAY_MS);
  }, [clearHideTimer]);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    const video = videoRef.current;
    if (video && !video.paused && !video.ended && !activeError) {
      scheduleHideControls();
    }
  }, [activeError, scheduleHideControls]);

  useEffect(() => {
    clearHideTimer();
    if (playing && !activeError) scheduleHideControls();
    else setControlsVisible(true);
    return clearHideTimer;
  }, [playing, activeError, clearHideTimer, scheduleHideControls]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
    } catch {
      // Ignore storage errors.
    }
  }, [volume]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const container = containerRef.current;
      const active = document.fullscreenElement || document.webkitFullscreenElement || null;
      setFullscreen(Boolean(container && active === container));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!activeError) return;
    setPlaying(false);
    setWaiting(false);
    setControlsVisible(true);
    if (typeof onError === 'function') onError(activeError);
  }, [activeError, onError]);

  const reportError = useCallback((message) => {
    setError(message || 'The video could not be played.');
    setWaiting(false);
    setReady(false);
  }, []);

  const togglePlay = useCallback(async () => {
    const video = videoRef.current;
    if (!video || activeError) return;
    showControls();
    if (video.paused || video.ended) {
      try {
        await video.play();
      } catch (playError) {
        if (playError?.name === 'AbortError') return;
        if (playError?.name === 'NotAllowedError') return;
        reportError('Playback could not start. Press play once more or try reloading the video.');
      }
    } else {
      video.pause();
    }
  }, [activeError, reportError, showControls]);

  const seekTo = useCallback((nextTime) => {
    const video = videoRef.current;
    if (!video) return;
    const limit = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (!limit) return;
    const clamped = Math.min(Math.max(nextTime, 0), limit);
    video.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const handleSeekChange = useCallback((event) => {
    seekTo(Number(event.target.value));
  }, [seekTo]);

  const adjustVolume = useCallback((nextVolume) => {
    const clamped = Math.min(Math.max(nextVolume, 0), 1);
    setVolume(clamped);
    if (clamped > 0) setMuted(false);
    if (clamped === 0) setMuted(true);
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((current) => {
      const next = !current;
      if (!next && volume === 0) setVolume(0.5);
      return next;
    });
  }, [volume]);

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current;
    if (!container) return;
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else if (container.requestFullscreen) {
        await container.requestFullscreen();
      } else if (container.webkitRequestFullscreen) {
        container.webkitRequestFullscreen();
      }
    } catch {
      // Fullscreen can be blocked by browser or embedding policies.
    }
  }, []);

  const retry = useCallback(() => {
    if (unsupportedHlsMessage) return;
    const video = videoRef.current;
    if (!video) return;
    setError('');
    setReady(false);
    setWaiting(true);
    setCurrentTime(0);
    setBufferedPercent(0);
    try {
      video.load();
    } catch {
      reportError('The video could not be reloaded.');
    }
  }, [reportError, unsupportedHlsMessage]);

  const handleVideoClick = useCallback(() => {
    if (!controlsVisible && playing) {
      showControls();
      return;
    }
    togglePlay();
  }, [controlsVisible, playing, showControls, togglePlay]);

  const handleKeyDown = useCallback((event) => {
    const tag = event.target?.tagName;
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A'].includes(tag)) return;
    const video = videoRef.current;
    if (!video) return;
    switch (event.key) {
      case ' ':
      case 'k':
      case 'K':
        event.preventDefault();
        togglePlay();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        seekTo(video.currentTime - 5);
        break;
      case 'ArrowRight':
        event.preventDefault();
        seekTo(video.currentTime + 5);
        break;
      case 'ArrowUp':
        event.preventDefault();
        adjustVolume(volume + 0.05);
        break;
      case 'ArrowDown':
        event.preventDefault();
        adjustVolume(volume - 0.05);
        break;
      case 'm':
      case 'M':
        event.preventDefault();
        toggleMute();
        break;
      case 'f':
      case 'F':
        event.preventDefault();
        toggleFullscreen();
        break;
      default:
        break;
    }
    showControls();
  }, [adjustVolume, seekTo, showControls, toggleFullscreen, toggleMute, togglePlay, volume]);

  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setDuration(Number.isFinite(video.duration) ? video.duration : (video.duration === Infinity ? Infinity : 0));
    setReady(true);
    setWaiting(false);
  }, []);

  const handleProgress = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const total = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (!total || !video.buffered || !video.buffered.length) {
      setBufferedPercent(0);
      return;
    }
    const bufferedEnd = video.buffered.end(video.buffered.length - 1);
    setBufferedPercent(Math.min(100, Math.max(0, (bufferedEnd / total) * 100)));
  }, []);

  const handleError = useCallback(() => {
    reportError(mediaErrorMessage(videoRef.current));
  }, [reportError]);

  const seekableDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const progressPercent = seekableDuration > 0
    ? Math.min(100, Math.max(0, (currentTime / seekableDuration) * 100))
    : 0;
  const isLive = duration === Infinity;
  const controlsHidden = playing && !controlsVisible && !activeError;
  const rangeStyle = {
    background: `linear-gradient(to right, var(--zn-amber, #ff9a3d) 0%, var(--zn-amber, #ff9a3d) ${progressPercent}%, rgba(255, 255, 255, 0.24) ${progressPercent}%, rgba(255, 255, 255, 0.24) ${bufferedPercent}%, rgba(255, 255, 255, 0.14) ${bufferedPercent}%)`,
  };

  return (
    <div
      ref={containerRef}
      className={`zn-html5-player${fullscreen ? ' is-fullscreen' : ''}${controlsHidden ? ' is-controls-hidden' : ''}`}
      tabIndex={0}
      role="region"
      aria-label={`${title} video player`}
      onKeyDown={handleKeyDown}
      onMouseMove={showControls}
      onMouseLeave={() => {
        if (playing && !activeError) {
          const container = containerRef.current;
          const focusedInside = container && document.activeElement && container.contains(document.activeElement);
          if (!focusedInside) {
            clearHideTimer();
            setControlsVisible(false);
          }
        }
      }}
      onTouchStart={showControls}
      onFocus={showControls}
      onBlur={showControls}
      aria-busy={waiting && !activeError}
    >
      {unsupportedHlsMessage ? (
        <div className="zn-html5-error-overlay" role="alert">
          <AlertTriangle size={30} aria-hidden="true" />
          <strong>Playback not supported</strong>
          <p>{unsupportedHlsMessage}</p>
        </div>
      ) : (
        <>
          <video
            ref={videoRef}
            className="zn-html5-video"
            src={src}
            poster={poster || undefined}
            playsInline
            preload="metadata"
            controls={false}
            aria-label={title}
            onClick={handleVideoClick}
            onDoubleClick={toggleFullscreen}
            onLoadStart={() => {
              if (!activeError) setWaiting(true);
            }}
            onLoadedMetadata={handleLoadedMetadata}
            onLoadedData={() => {
              setReady(true);
              setWaiting(false);
            }}
            onDurationChange={handleLoadedMetadata}
            onCanPlay={() => {
              setReady(true);
              setWaiting(false);
            }}
            onWaiting={() => {
              if (!activeError) setWaiting(true);
            }}
            onPlaying={() => {
              setWaiting(false);
              setError('');
            }}
            onPlay={() => {
              setPlaying(true);
              setError('');
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setControlsVisible(true);
            }}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime || 0)}
            onProgress={handleProgress}
            onError={handleError}
            onVolumeChange={(event) => {
              setVolume(event.currentTarget.volume);
              setMuted(event.currentTarget.muted);
            }}
            onRateChange={(event) => setPlaybackRate(event.currentTarget.playbackRate)}
          />

          {activeError ? (
            <div className="zn-html5-error-overlay" role="alert">
              <AlertTriangle size={30} aria-hidden="true" />
              <strong>Video unavailable</strong>
              <p>{activeError}</p>
              {!unsupportedHlsMessage ? (
                <button type="button" className="zn-btn zn-btn-secondary zn-btn-sm" onClick={retry}>
                  <RotateCcw size={14} aria-hidden="true" /> Retry
                </button>
              ) : null}
            </div>
          ) : null}

          {!activeError && (waiting || !ready) ? (
            <div className="zn-html5-loading" aria-hidden="true">
              <span className="zn-spinner" />
              <p>Loading video…</p>
            </div>
          ) : null}

          {!activeError && ready && !playing && !waiting ? (
            <button
              type="button"
              className="zn-html5-big-play"
              onClick={togglePlay}
              aria-label="Play video"
            >
              <Play size={30} fill="currentColor" aria-hidden="true" />
            </button>
          ) : null}

          {!activeError ? (
            <div className={`zn-html5-controls${controlsHidden ? ' is-hidden' : ''}`}>
              <div className="zn-html5-progress-row">
                <span className="zn-html5-time" aria-hidden="true">{formatTime(currentTime)}</span>
                <input
                  type="range"
                  className="zn-html5-seek"
                  aria-label="Seek video"
                  min="0"
                  max={seekableDuration || 0}
                  step="0.1"
                  value={seekableDuration > 0 ? Math.min(currentTime, seekableDuration) : 0}
                  disabled={!seekableDuration}
                  onChange={handleSeekChange}
                  style={rangeStyle}
                />
                <span className="zn-html5-time" aria-hidden="true">{isLive ? 'LIVE' : formatTime(seekableDuration)}</span>
              </div>
              <div className="zn-html5-button-row">
                <div className="zn-html5-button-group">
                  <button
                    type="button"
                    className="zn-html5-icon-btn"
                    onClick={togglePlay}
                    aria-label={playing ? 'Pause video' : 'Play video'}
                    title={playing ? 'Pause (k)' : 'Play (k)'}
                  >
                    {playing ? <Pause size={19} fill="currentColor" aria-hidden="true" /> : <Play size={19} fill="currentColor" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    className="zn-html5-icon-btn"
                    onClick={toggleMute}
                    aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                    title={muted || volume === 0 ? 'Unmute (m)' : 'Mute (m)'}
                  >
                    {muted || volume === 0 ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
                  </button>
                  <input
                    type="range"
                    className="zn-html5-volume"
                    aria-label="Volume"
                    min="0"
                    max="1"
                    step="0.05"
                    value={muted ? 0 : volume}
                    onChange={(event) => adjustVolume(Number(event.target.value))}
                    style={{
                      '--zn-volume-fill': `${Math.round((muted ? 0 : volume) * 100)}%`,
                    }}
                  />
                </div>
                <div className="zn-html5-button-group">
                  <select
                    className="zn-html5-speed"
                    aria-label="Playback speed"
                    value={playbackRate}
                    onChange={(event) => setPlaybackRate(Number(event.target.value))}
                  >
                    {SPEED_OPTIONS.map((rate) => (
                      <option key={rate} value={rate}>{rate}x</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="zn-html5-icon-btn"
                    onClick={toggleFullscreen}
                    aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                    title={fullscreen ? 'Exit fullscreen (f)' : 'Fullscreen (f)'}
                  >
                    {fullscreen ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};

export default ZenovaHtml5Player;
