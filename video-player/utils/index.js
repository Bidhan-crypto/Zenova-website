import { fetch } from 'node:process'; // Placeholder - actual fetch used in client

/**
 * Get available video qualities from HLS or MP4 metadata
 * @param {string} src - Video source URL
 * @returns {Promise<string[]>} Available quality labels
 */
export const getAvailableQualities = async (src) => {
  // Placeholder - implementation depends on HLS parser
  return ['1080p', '720p', '480p', '360p'];
};

/**
 * Parse playback speed from string or number
 * @param {string | number} speed - Playback speed
 * @returns {number} Normalized speed value
 */
export const parsePlaybackSpeed = (speed) => {
  const num = Number(speed);
  if (isNaN(num)) return 1;
  return Math.max(MIN_SPEED, Math.min(MAX_SPEED, num));
};

/**
 * Format duration in MM:SS format
 * @param {number} seconds - Seconds to format
 * @returns {string} Formatted time string
 */
export const formatTime = (seconds) => {
  if (isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
};

/**
 * Check if a video URL is a YouTube embed URL
 * @param {string} url - Video URL to check
 * @returns {boolean} Whether the URL is YouTube
 */
export const isYouTubeUrl = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.hostname.includes('youtube.com') || parsed.hostname.includes('youtu.be');
  } catch {
    return false;
  }
};

/**
 * Check if a video URL is a Facebook embed URL
 * @param {string} url - Video URL to check
 * @returns {boolean} Whether the URL is Facebook
 */
export const isFacebookUrl = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.hostname.includes('facebook.com') || parsed.hostname.includes('fb.watch');
  } catch {
    return false;
  }
};

/**
 * Extract video ID from various URL formats
 * @param {string} url - Video URL
 * @returns {object} Extracted video ID and platform
 */
export const extractVideoId = (url) => {
  // YouTube
  const youtubeMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]+)/);
  if (youtubeMatch) {
    return { id: youtubeMatch[1], platform: 'youtube' };
  }

  // Facebook
  const facebookMatch = url.match(/[?&]v=([0-9a-f]+)/i);
  if (facebookMatch) {
    return { id: facebookMatch[1], platform: 'facebook' };
  }

  return { id: null, platform: null };
};

/**
 * Get episode provider from anime video data
 * @param {object} episode - Episode data from backend
 * @returns {string} Provider name ('youtube', 'facebook', 'direct', etc.)
 */
export const getEpisodeProvider = (episode) => {
  if (!episode) return 'direct';
  return episode.provider || 'direct';
};

/**
 * Check if playback status allows embedding
 * @param {object} meta - Metadata from video fetch
 * @returns {boolean} Whether playback is available
 */
export const canPlay = (meta) => {
  if (!meta) return false;
  return meta.playbackStatus === 'available';
};

/**
 * Get the embed reference from metadata
 * @param {object} meta - Metadata from video fetch
 * @returns {string} Embed reference URL
 */
export const getEmbedReference = (meta) => {
  if (!meta) return '';
  return meta.embedReference || '';
};

/**
 * Get the source URL from metadata
 * @param {object} meta - Metadata from video fetch
 * @returns {string} Source URL
 */
export const getSourceUrl = (meta) => {
  if (!meta) return '';
  return meta.sourceUrl || '';
};

/**
 * Map detected language code to display name
 * @param {string} code - Language code (ja, en, hi, etc.)
 * @returns {string} Display language name
 */
export const languageLabel = (code) => {
  const labels: Record<string, string> = {
    ja: 'Japanese',
    en: 'English',
    hi: 'Hindi',
    'zh-CN': 'Chinese',
    'es-ES': 'Spanish',
    'fr-FR': 'French',
    'de-DE': 'German',
    'pt-BR': 'Portuguese',
    'ru-RU': 'Russian',
    'ar-AE': 'Arabic',
    ko: 'Korean',
    default: 'Auto',
  };
  return labels[code] || labels.default || code;
};

export default {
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
};