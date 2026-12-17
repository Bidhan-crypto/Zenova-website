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

  // Clear
  await Video.deleteMany({});
  await Anime.deleteMany({});
  console.log('Cleared videos and anime');

  // Ensure admin
  let admin = await User.findOne({ email: 'admin@zenova.local' });
  if (!admin) {
    admin = await User.create({
      username: 'zenova-admin',
      email: 'admin@zenova.local',
      password: 'ZenovaAdmin2026!',
      role: 'ADMIN',
    });
  }

  // Run discovery
  console.log('\n=== RUNNING DISCOVERY SCAN ===');
  const scan = await runDiscoveryScan({ initiatedBy: admin._id });
  console.log('Status:', scan.status);
  console.log('Channels:', scan.scannedChannelCount);
  console.log('Raw videos:', scan.rawVideoCount);
  console.log('New videos:', scan.newVideoCount);
  console.log('Organized:', scan.organizedCount);
  console.log('Rejected:', scan.rejectedCount);

  const preAnime = await Anime.countDocuments();
  const preVideo = await Video.countDocuments();
  console.log('Anime after scan:', preAnime);
  console.log('Videos after scan:', preVideo);

  // Approve all pending videos
  console.log('\n=== APPROVING ALL VIDEOS ===');
  const login = await apiRequest('/api/users/login', 'POST', {
    username: 'zenova-admin',
    password: 'ZenovaAdmin2026!',
  });
  const token = login.body.token;

  const pending = await apiRequest('/api/videos/pending', 'GET', null, token);
  const videos = pending.body.videos || [];
  console.log('Pending to approve:', videos.length);

  let approved = 0, failed = 0;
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
  for (const a of animeOnHome.slice(0, 15)) {
    console.log(`  ${a.animeId} | ${a.name} | ${a.totalEpisodes || 0} eps | poster: ${a.posterUrl ? 'yes' : 'no'}`);
  }

  // Test anime detail
  if (animeOnHome.length > 0) {
    const detail = await apiRequest(`/api/anime/${animeOnHome[0].animeId}`, 'GET');
    console.log('\n=== ANIME DETAIL TEST ===');
    console.log('Status:', detail.status);
    if (detail.status === 200) {
      const a = detail.body;
      console.log('Name:', a.name);
      console.log('Description:', (a.description || '(none)').substring(0, 120));
      console.log('Poster:', a.posterUrl ? 'yes' : 'no');
      console.log('Seasons:', (a.seasons || []).length);
      for (const s of (a.seasons || [])) {
        const pub = s.episodes.filter(e => e.approved && e.youtubeVideoId).length;
        console.log(`  Season ${s.seasonNumber}: ${pub}/${s.episodes.length} published`);
      }
    }
  }

  // Test watch page endpoint for an episode
  if (animeOnHome.length > 0) {
    const detail = await apiRequest(`/api/anime/${animeOnHome[0].animeId}`, 'GET');
    if (detail.status === 200) {
      const a = detail.body;
      let firstEp = null;
      for (const s of (a.seasons || [])) {
        const ep = s.episodes.find(e => e.approved && e.youtubeVideoId);
        if (ep) { firstEp = { season: s.seasonNumber, episode: ep.episodeNumber, id: ep.youtubeVideoId }; break; }
      }
      if (firstEp) {
        const watch = await apiRequest(`/api/videos/${animeOnHome[0].animeId}/${firstEp.season}/${firstEp.episode}`, 'POST');
        console.log('\n=== WATCH PAGE TEST ===');
        console.log('Status:', watch.status);
        if (watch.status === 200) {
          console.log('Episode:', firstEp.id, '| Season', firstEp.season, 'Ep', firstEp.episode);
          console.log('Anime name:', watch.body.anime);
        }
      }
    }
  }

  // Final summary
  const finalAnime = await Anime.countDocuments();
  const finalVideo = await Video.countDocuments();
  const publishedVideo = await Video.countDocuments({ approved: true, publicationStatus: 'published' });
  const publishedEps = await Anime.aggregate([
    { $unwind: '$seasons' },
    { $unwind: '$seasons.episodes' },
    { $match: { 'seasons.episodes.approved': true, 'seasons.episodes.youtubeVideoId': { $exists: true, $ne: null } } },
    { $count: 'total' }
  ]);

  console.log('\n=== FINAL SUMMARY ===');
  console.log('Total anime:', finalAnime);
  console.log('Total videos:', finalVideo);
  console.log('Published videos:', publishedVideo);
  console.log('Published episodes:', publishedEps.length > 0 ? publishedEps[0].total : 0);

  // Channels
  const channels = await AuthorizedChannel.find({ active: true, rightsVerificationStatus: 'verified' }).lean();
  console.log('Active verified channels:', channels.length);
  for (const c of channels) console.log('  -', c.channelName, '(', c.channelId, ')');

  mongoose.connection.close();
}

main().catch(err => {
  console.error('ERROR:', err.message);
  process.exitCode = 1;
});
