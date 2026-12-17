/* ==========================================
   Zenova Custom Video Player Module
   ==========================================

   Root-level module at /Zenova/video-player/
   Contains the custom video player implementation integrated with Zenova.

   Structure:
   - components/  - React player components
   - styles/      - CSS styles matching Zenova design language
   - utils/       - Utility functions for video processing
   - CustomZenovaPlayer.jsx - Main integration component

   Integration:
   - Importable from client via @video-player alias
   - Reuses existing backend video data and playback URLs
   - Supports YouTube, Facebook, and direct MP4/HLS sources
   - Preserves all existing Zenova functionality
========================================== */

export * from './components/CustomZenovaPlayer';
export * from './components/Player';
export * from './utils';
export * from './styles/player.css';