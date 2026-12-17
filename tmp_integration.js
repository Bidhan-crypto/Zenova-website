const path = require('path');
const fs = require('fs');

process.env.PORT = '5599';

async function waitFor(predicate, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

async function main() {
  const app = require(path.join(process.cwd(), 'server', 'index.js'));
  await app.startServer();

  const base = 'http://localhost:5599';
  const results = [];
  function check(name, condition, extra) {
    const pass = Boolean(condition);
    results.push({ name, pass });
    console.log((pass ? 'PASS' : 'FAIL') + ' - ' + name + (extra === undefined ? '' : ' :: ' + extra));
  }

  const jsonFetch = async (url, options) => {
    const res = await fetch(url, options || {});
    let body = null;
    try { body = await res.json(); } catch (e) { /* no json */ }
    return { status: res.status, body };
  };

  // wait for the server to accept requests
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(base + '/api/health');
      if (r.ok) break;
    } catch (e) { /* retry */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  const health = await jsonFetch(base + '/api/health');
  check('health endpoint', health.status === 200 && health.body && health.body.status === 'ok', JSON.stringify(health.body));

  // models (connection established by server start)
  const BASE = path.join(process.cwd(), 'server');
  const Anime = require(path.join(BASE, 'models', 'animeModel'));
  const ExternalAnime = require(path.join(BASE, 'models', 'externalAnimeModel'));
  const User = require(path.join(BASE, 'models', 'userModel'));
  const { getAuthorizedChannelIds } = require(path.join(BASE, 'services', 'publicCatalog'));

  // cleanup leftover test anime
  await Anime.deleteMany({ animeId: 'test-no-ep' });

  // wait for the background metadata backfill (it throttles AniList)
  const cacheReady = await waitFor(async () => (await ExternalAnime.countDocuments()) > 0, 60000);
  check('external metadata cache populated', cacheReady, 'count=' + (await ExternalAnime.countDocuments()));

  // admin login
  let adminUser = await User.findOne({ username: 'admintest' });
  if (!adminUser) {
    adminUser = await User.create({ username: 'admintest', email: 'admintest@example.com', password: 'Passw0rd!', role: 'ADMIN' });
  }
  const loginRes = await jsonFetch(base + '/api/users/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admintest', password: 'Passw0rd!' }),
  });
  check('admin login', loginRes.status === 200 && loginRes.body && typeof loginRes.body.token === 'string', JSON.stringify(loginRes.body).slice(0, 150));
  const token = loginRes.body && loginRes.body.token;
  const authHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };

  // 1. local search for an existing available anime
  const localSearch = await jsonFetch(base + '/api/anime/search/MY%20HERO%20ACADEMIA?summary=1');
  const localAnimeList = (localSearch.body && localSearch.body.anime) || [];
  check('local search finds existing anime', localAnimeList.length > 0, 'found ' + localAnimeList.length);
  const localAnime = localAnimeList[0] || null;

  if (localAnime && localAnime.animeId) {
    const detailRes = await jsonFetch(base + '/api/anime/' + encodeURIComponent(localAnime.animeId));
    const d = detailRes.body;
    check('available anime detail resolves', detailRes.status === 200 && d && d.availability && d.availability.status === 'AVAILABLE', JSON.stringify(d && d.availability));
    check('available anime detail has episodes', d && Array.isArray(d.seasons) && d.seasons.some(function (s) { return s && Array.isArray(s.episodes) && s.episodes.length > 0; }), JSON.stringify(d && (d.seasons || []).map(function (s) { return s && s.episodes ? s.episodes.length : 0; })));
    const vLocal = await jsonFetch(base + '/api/videos/' + encodeURIComponent(localAnime.animeId) + '/episodes');
    check('video episodes for available local anime', vLocal.body && Array.isArray(vLocal.body.episodes) && vLocal.body.episodes.length > 0, JSON.stringify(vLocal.body).slice(0, 200));
  } else {
    check('available anime detail resolves', false, 'no local anime id');
    check('available anime detail has episodes', false, 'no local anime id');
  }

  // create a not-available local anime (published but without episodes)
  await Anime.create({ animeId: 'test-no-ep', name: 'Test No Ep Anime', publicationStatus: 'published' });

  // search for it
  const searchNoEp = await jsonFetch(base + '/api/anime/search/Test%20No%20Ep%20Anime');
  const noEpFound = (searchNoEp.body && searchNoEp.body.anime) || [];
  check('search finds not-available anime', noEpFound.some(function (a) { return a && a.animeId === 'test-no-ep'; }), JSON.stringify(searchNoEp.body).slice(0, 200));

  // detail: UNAVAILABLE, no seasons/episodes
  const noEpDetail = await jsonFetch(base + '/api/anime/test-no-ep');
  const nd = noEpDetail.body;
  check('not-available anime is UNAVAILABLE', noEpDetail.status === 200 && nd && nd.availability && nd.availability.status === 'UNAVAILABLE', JSON.stringify(nd && nd.availability));
  check('not-available anime has no seasons/episodes', nd && Array.isArray(nd.seasons) && nd.seasons.length === 0 && Array.isArray(nd.episodes) && nd.episodes.length === 0, JSON.stringify(nd && { seasons: nd.seasons, episodes: nd.episodes }));

  // availability PATCH rules
  const patchAvailNoEp = await jsonFetch(base + '/api/anime/test-no-ep/availability', { method: 'PATCH', headers: authHeaders, body: JSON.stringify({ availabilityStatus: 'AVAILABLE' }) });
  check('AVAILABLE without episodes rejected (409)', patchAvailNoEp.status === 409, String(patchAvailNoEp.status));
  const patchComingNoEp = await jsonFetch(base + '/api/anime/test-no-ep/availability', { method: 'PATCH', headers: authHeaders, body: JSON.stringify({ availabilityStatus: 'COMING_SOON' }) });
  check('COMING_SOON allowed', patchComingNoEp.status === 200 && patchComingNoEp.body && patchComingNoEp.body.anime && patchComingNoEp.body.anime.availabilityStatus === 'COMING_SOON', JSON.stringify(patchComingNoEp.body).slice(0, 200));

  // external search (term deliberately absent from the local DB)
  const extSearch = await jsonFetch(base + '/api/anime/search/Attack%20on%20Titan?summary=1');
  const extList = (extSearch.body && extSearch.body.external) || [];
  check('external search returns results', extList.length > 0, JSON.stringify(extSearch.body).slice(0, 250));
  check('external result has identifier and poster', extList.length > 0 && /^anilist-\d+$/.test(extList[0].animeId || '') && Boolean(extList[0].posterUrl), JSON.stringify(extList[0]));

  if (extList.length > 0) {
    const extId = extList[0].animeId;
    const extDetail = await jsonFetch(base + '/api/anime/' + encodeURIComponent(extId));
    const ed = extDetail.body;
    check('external detail resolves', extDetail.status === 200 && ed && ed.sourceScope === 'external', JSON.stringify(ed).slice(0, 250));
    check('external detail is COMING_SOON without episodes', ed && ed.availability && ed.availability.status === 'COMING_SOON' && Array.isArray(ed.seasons) && ed.seasons.length === 0 && Array.isArray(ed.episodes) && ed.episodes.length === 0, JSON.stringify(ed && ed.availability));
    check('external detail has poster/banner', ed && Boolean(ed.posterUrl || ed.coverUrl), JSON.stringify(ed && { posterUrl: ed.posterUrl, bannerUrl: ed.bannerUrl }));
  }

  // admin discovered list
  const disc = await jsonFetch(base + '/api/anime/admin/discovered?limit=100', { headers: authHeaders });
  const discList = (disc.body && disc.body.external) || [];
  check('admin discovered list', discList.some(function (e) { return e && e.provider === 'anilist' && Boolean(e.coverUrl); }), JSON.stringify(discList).slice(0, 200));

  // import external anime
  if (extList.length > 0) {
    const importRes = await jsonFetch(base + '/api/anime/import/' + encodeURIComponent(extList[0].animeId), { method: 'POST', headers: authHeaders });
    check('import external anime', importRes.status === 201 && importRes.body && importRes.body.message && String(importRes.body.message).includes('imported'), JSON.stringify(importRes.body).slice(0, 250));
    const importedAnime = importRes.body && importRes.body.anime;
    check('imported anime has provider link', importedAnime && importedAnime.anilistId === 20, JSON.stringify(importedAnime && { anilistId: importedAnime.anilistId, animeId: importedAnime.animeId }));
  }

  // find imported anime and add a verified episode
  const importedAnimeDoc = extList.length > 0
    ? await Anime.findOne({ anilistId: Number(String(extList[0].animeId || '').replace(/^anilist-/, '')) })
    : null;
  check('imported anime exists in local DB', Boolean(importedAnimeDoc), JSON.stringify(importedAnimeDoc && { animeId: importedAnimeDoc.animeId }));
  if (importedAnimeDoc) {
    const channelIds = await getAuthorizedChannelIds();
    if (channelIds.length > 0) {
      const fakeVideoId = 'testvid-' + Date.now();
      importedAnimeDoc.seasons.push({
        seasonNumber: 1,
        episodes: [{
          episodeNumber: 1,
          title: 'Naruto Episode 1',
          youtubeVideoId: fakeVideoId,
          channelId: channelIds[0],
          approved: true,
          approvalStatus: 'approved',
          verificationStatus: 'verified',
          publicationStatus: 'published',
          language: 'Hindi'
        }]
      });
      importedAnimeDoc.totalSeasons = importedAnimeDoc.seasons.length;
      importedAnimeDoc.totalEpisodes = importedAnimeDoc.seasons.reduce(function (sum, s) { return sum + (s.episodes ? s.episodes.length : 0); }, 0);
      importedAnimeDoc.publicationStatus = 'published';
      await importedAnimeDoc.save();
      check('verified episode added', true, fakeVideoId);
    } else {
      check('verified episode added', false, 'no authorized channel ids');
    }
    // set availability to AVAILABLE (now allowed because a playable episode exists)
    const patchAvail = await jsonFetch(base + '/api/anime/' + encodeURIComponent(importedAnimeDoc.animeId) + '/availability', { method: 'PATCH', headers: authHeaders, body: JSON.stringify({ availabilityStatus: 'AVAILABLE' }) });
    check('set AVAILABLE after adding episode', patchAvail.status === 200 && patchAvail.body && patchAvail.body.anime && patchAvail.body.anime.availabilityStatus === 'AVAILABLE', JSON.stringify(patchAvail.body).slice(0, 200));
    const impDetail = await jsonFetch(base + '/api/anime/' + encodeURIComponent(importedAnimeDoc.animeId));
    const idd = impDetail.body;
    check('imported anime detail is AVAILABLE', impDetail.status === 200 && idd && idd.availability && idd.availability.status === 'AVAILABLE', JSON.stringify(idd && idd.availability));
    check('imported anime detail has the added episode', idd && Array.isArray(idd.seasons) && idd.seasons.some(function (s) { return s && Array.isArray(s.episodes) && s.episodes.length >= 1; }), JSON.stringify(idd && (idd.seasons || []).map(function (s) { return s && s.episodes ? s.episodes.length : 0; })));
    const vEp = await jsonFetch(base + '/api/videos/' + encodeURIComponent(importedAnimeDoc.animeId) + '/episodes');
    check('video episodes for AVAILABLE imported anime', vEp.body && Array.isArray(vEp.body.episodes) && vEp.body.episodes.length >= 1, JSON.stringify(vEp.body).slice(0, 200));
  }

  // not-available / external must not expose a player
  const vNoEp = await jsonFetch(base + '/api/videos/test-no-ep/episodes');
  check('not-available anime has no playable episodes endpoint', vNoEp.status === 404, String(vNoEp.status));
  const vExt = await jsonFetch(base + '/api/videos/' + encodeURIComponent(extList.length > 0 ? extList[0].animeId : 'anilist-20') + '/episodes');
  check('external (not imported) anime has no playable episodes endpoint', vExt.status === 404, String(vExt.status));

  // summary
  const failed = results.filter(function (r) { return !r.pass; });
  console.log('');
  console.log((results.length - failed.length) + '/' + results.length + ' checks passed');
  fs.writeFileSync(path.join(process.cwd(), 'tmp_results.json'), JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error('SCRIPT ERROR', error);
  process.exit(1);
});
