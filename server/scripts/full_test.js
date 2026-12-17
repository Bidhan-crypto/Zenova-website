const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const User = require('../models/userModel');
const Video = require('../models/videoModel');
const Anime = require('../models/animeModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');
const { runDiscoveryScan } = require('../services/discovery');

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
  console.log('Connected to MongoDB');

  // Clear everything
  await Video.deleteMany({});
  await Anime.deleteMany({});
  console.log('Cleared videos and anime');

  // Ensure admin user exists
  let admin = await User.findOne({ email: 'admin@zenova.local' });
  if (!admin) {
    admin = await User.create({
      username: 'zenova-admin',
      email: 'admin@zenova.local',
      password: 'ZenovaAdmin2026!',
      role: 'ADMIN',
    });
    console.log('Created admin user');
  }

  // Run discovery scan
  const scan = await runDiscoveryScan({ initiatedBy: admin._id });
  console.log('\n=== SCAN RESULT ===');
  console.log('Status:', scan.status);
  console.log('Channels scanned:', scan.scannedChannelCount);
  console.log('Raw videos:', scan.rawVideoCount);
  console.log('New videos:', scan.newVideoCount);
  console.log('Organized:', scan.organizedCount);
  console.log('Rejected:', scan.rejectedCount);
  if (scan.errors) {
    console.log('Errors:', scan.errors.length);
    for (const e of scan.errors) console.log('  -', e.channelId, ':', e.message);
  }

  // Check anime
  const animeList = await Anime.find({}).lean();
  console.log('\n=== ANIME CATALOGUE ===');
  console.log('Total anime:', animeList.length);
  let totalEps = 0;
  for (const a of animeList) {
    const seasonCount = (a.seasons || []).length;
    const epCount = (a.seasons || []).reduce((t, s) => t + (s.episodes || []).length, 0);
    totalEps += epCount;
    console.log(`  ${a.animeId} | ${a.name} | ${seasonCount} season(s) | ${epCount} episode(s) | poster: ${a.posterUrl ? 'yes' : 'no'}`);
  }
  console.log('Total episodes organized:', totalEps);

  // Login and approve all pending videos
  console.log('\n=== APPROVING ALL VIDEOS ===');
  const login = await apiRequest('/api/users/login', 'POST', {
    username: 'zenova-admin',
    password: 'ZenovaAdmin2026!',
  });
  const token = login.body.token;

  const pending = await apiRequest('/api/videos/pending', 'GET', null, token);
  const videos = pending.body.videos || [];
  console.log('Pending videos to approve:', videos.length);

  let approved = 0;
  let failed = 0;
  for (const v of videos) {
    const res = await apiRequest(`/api/videos/${v.videoId}/review`, 'POST', {
      action: 'approve',
      animeId: v.animeId ? String(v.animeId) : undefined,
      seasonNumber: v.seasonNumber,
      episodeNumber: v.episodeNumber,
      language: v.audioLanguage || 'ja',
      authorizationConfirmed: true,
      identityConfirmed: true,
      contentReviewed: true,
    }, token);
    if (res.status === 200) approved++;
    else failed++;
  }
  console.log(`Approved: ${approved}, Failed: ${failed}`);

  // Test homepage
  console.log('\n=== HOMEPAGE TEST ===');
  const homepage = await apiRequest('/api/anime', 'GET');
  const animeOnHome = homepage.body.anime || [];
  console.log('Anime on homepage:', animeOnHome.length);
  for (const a of animeOnHome.slice(0, 10)) {
    console.log(`  ${a.animeId} | ${a.name} | ${a.totalEpisodes || 0} episodes | poster: ${a.posterUrl ? 'yes' : 'no'}`);
  }

  // Test anime detail
  if (animeOnHome.length > 0) {
    const detail = await apiRequest(`/api/anime/${animeOnHome[0].animeId}`, 'GET');
    console.log('\n=== ANIME DETAIL TEST ===');
    console.log('Status:', detail.status);
    if (detail.status === 200) {
      const a = detail.body;
      console.log('Name:', a.name);
      console.log('Description:', (a.description || '(none)').substring(0, 100));
      console.log('Poster:', a.posterUrl ? 'yes' : 'no');
      console.log('Seasons:', (a.seasons || []).length);
      const pubEps = (a.seasons || []).reduce((t, s) => t + (s.episodes || []).filter(e => e.approved && e.youtubeVideoId).length, 0);
      console.log('Published episodes:', pubEps);
      for (const s of (a.seasons || []).slice(0, 3)) {
        console.log(`  Season ${s.seasonNumber}: ${s.episodes.filter(e => e.approved && e.youtubeVideoId).length}/${s.episodes.length} published`);
      }
    }
  }

  // Final counts
  const finalAnime = await Anime.countDocuments();
  const finalVideos = await Video.countDocuments();
  const publishedVideos = await Video.countDocuments({ approved: true, publicationStatus: 'published' });
  const totalPublishedEps = await Anime.aggregate([
    { $unwind: '$seasons' },
    { $unwind: '$seasons.episodes' },
    { $match: { 'seasons.episodes.approved': true, 'seasons.episodes.youtubeVideoId': { $exists: true, $ne: null } } },
    { $count: 'total' }
  ]);

  console.log('\n=== FINAL SUMMARY ===');
  console.log('Total anime:', finalAnime);
  console.log('Total videos:', finalVideos);
  console.log('Published videos:', publishedVideos);
  console.log('Published episodes:', totalPublishedEps.length > 0 ? totalPublishedEps[0].total : 0);

  mongoose.connection.close();
}

main().catch(err => {
  console.error('ERROR:', err.message);
  process.exitCode = 1;
});
