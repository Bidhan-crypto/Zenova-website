const path = require('path');
process.env.PORT = '5598';

async function main() {
  const app = require(path.join(process.cwd(), 'server', 'index.js'));
  await app.startServer();
  const BASE = path.join(process.cwd(), 'server');
  const Anime = require(path.join(BASE, 'models', 'animeModel'));
  const { getAuthorizedChannelIds } = require(path.join(BASE, 'services', 'publicCatalog'));
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch('http://localhost:5598/api/health'); if (r.ok) break; } catch (e) { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const anime = await Anime.findOne({ anilistId: 20 }).lean();
  console.log('ANIME: ' + JSON.stringify(anime && { animeId: anime.animeId, name: anime.name, totalEpisodes: anime.totalEpisodes, totalSeasons: anime.totalSeasons, seasons: (anime.seasons || []).map((s) => ({ sn: s.seasonNumber, eps: (s.episodes || []).map((e) => ({ n: e.episodeNumber, yt: e.youtubeVideoId, ch: e.channelId, ap: e.approved, aps: e.approvalStatus, vs: e.verificationStatus, ps: e.publicationStatus })) })) }, null, 1));
  const channelIds = await getAuthorizedChannelIds();
  console.log('CHANNEL IDS: ' + JSON.stringify(channelIds));
  process.exit(0);
}
main().catch((e) => { console.error('ERR', e); process.exit(1); });
