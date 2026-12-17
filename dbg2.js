const path = require('path');
process.env.PORT = '5597';

async function main() {
  const app = require(path.join(process.cwd(), 'server', 'index.js'));
  await app.startServer();
  const BASE = path.join(process.cwd(), 'server');
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch('http://localhost:5597/api/health'); if (r.ok) break; } catch (e) { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const s = await fetch('http://localhost:5597/api/anime/search/Naruto?summary=1');
  const sj = await s.json();
  console.log('SEARCH NARUTO STATUS: ' + s.status);
  console.log('SEARCH NARUTO BODY: ' + JSON.stringify(sj));

  const Anime = require(path.join(BASE, 'models', 'animeModel'));
  const anime = await Anime.findOne({ anilistId: 20 }).lean();
  if (anime) {
    console.log('ANIME: ' + JSON.stringify({ animeId: anime.animeId, availabilityStatus: anime.availabilityStatus, seasons: (anime.seasons || []).map((x) => ({ sn: x.seasonNumber, eps: (x.episodes || []).map((e) => ({ n: e.episodeNumber, yt: e.youtubeVideoId, ch: e.channelId, ap: e.approved, aps: e.approvalStatus, vs: e.verificationStatus, ps: e.publicationStatus })) })) }));
    const v = await fetch('http://localhost:5597/api/videos/' + encodeURIComponent(anime.animeId) + '/episodes');
    console.log('VIDEO EPISODES STATUS: ' + v.status);
    console.log('VIDEO EPISODES BODY: ' + JSON.stringify(await v.json()));
  } else {
    console.log('NO ANIME WITH anilistId 20');
  }
  process.exit(0);
}
main().catch((e) => { console.error('ERR', e); process.exit(1); });
