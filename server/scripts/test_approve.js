const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const User = require('../models/userModel');
const Video = require('../models/videoModel');
const Anime = require('../models/animeModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');
const { synchronizeReviewState } = require('../services/videoReview');

const API_BASE = 'http://localhost:5000';

async function apiRequest(path, method, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, body: data };
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);

  // Login as admin
  const login = await apiRequest('/api/users/login', 'POST', {
    username: 'zenova-admin',
    password: 'ZenovaAdmin2026!',
  });
  console.log('Login status:', login.status);
  if (login.status !== 200) {
    console.log('Login failed:', login.body);
    process.exitCode = 1;
    return;
  }
  const token = login.body.token;
  console.log('Token obtained');

  // Get pending videos
  const pending = await apiRequest('/api/videos/pending', 'GET', null, token);
  console.log('Pending videos status:', pending.status);
  if (pending.status !== 200) {
    console.log('Pending failed:', pending.body);
    process.exitCode = 1;
    return;
  }
  const videos = pending.body.videos || [];
  console.log('Pending videos count:', videos.length);

  // Show first 5 pending videos
  for (const v of videos.slice(0, 5)) {
    console.log(`  ${v.videoId} | ${v.animeTitle || 'unknown'} | S${v.seasonNumber} E${v.episodeNumber} | ${v.channelTitle}`);
  }

  // Approve the first video
  if (videos.length > 0) {
    const v = videos[0];
    console.log('\nApproving video:', v.videoId);
    const approve = await apiRequest(`/api/videos/${v.videoId}/review`, 'POST', {
      action: 'approve',
      animeId: v.animeId ? String(v.animeId) : undefined,
      seasonNumber: v.seasonNumber,
      episodeNumber: v.episodeNumber,
      language: v.audioLanguage || 'ja',
      authorizationConfirmed: true,
      identityConfirmed: true,
      contentReviewed: true,
    }, token);
    console.log('Approve status:', approve.status);
    console.log('Approve body:', JSON.stringify(approve.body, null, 2));

    if (approve.status === 200) {
      // Check anime
      const anime = await Anime.findOne({ _id: v.animeId }).lean();
      console.log('\nAnime after approval:', anime ? anime.name : 'not found', '| publicationStatus:', anime ? anime.publicationStatus : 'n/a');
      if (anime) {
        const pubEps = (anime.seasons || []).reduce((t, s) => t + (s.episodes || []).filter(e => e.approved && e.youtubeVideoId).length, 0);
        console.log('Published episodes:', pubEps);
      }
    }
  }

  // Test homepage API
  console.log('\n=== HOMEPAGE API TEST ===');
  const homepage = await apiRequest('/api/anime', 'GET');
  console.log('Homepage status:', homepage.status);
  const animeList = homepage.body.anime || [];
  console.log('Anime on homepage:', animeList.length);
  for (const a of animeList.slice(0, 5)) {
    console.log(`  ${a.animeId} | ${a.name} | ${a.totalEpisodes || 0} episodes | poster: ${a.posterUrl ? 'yes' : 'no'}`);
  }

  // Test anime detail
  if (animeList.length > 0) {
    const detail = await apiRequest(`/api/anime/${animeList[0].animeId}`, 'GET');
    console.log('\nAnime detail status:', detail.status);
    if (detail.status === 200) {
      const a = detail.body;
      console.log('Name:', a.name);
      console.log('Seasons:', (a.seasons || []).length);
      console.log('Poster:', a.posterUrl ? 'yes' : 'no');
      console.log('Description:', (a.description || '').substring(0, 80));
    }
  }

  mongoose.connection.close();
}

main().catch(err => {
  console.error('ERROR:', err.message);
  process.exitCode = 1;
});
