const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const {
  parseVideoUrl,
  identifyAnime,
  computeMissingEpisodes,
  facebookEmbedReference,
  videoKeyFor,
  fetchYouTubePlaylist,
  fetchFacebookVideo,
} = require('./services/videoImport');
const {
  isPublicEpisode,
  getApprovedEpisodeFilter,
} = require('./services/publicCatalog');

test('external watch URLs require an administrator-authorized embed domain', () => {
  const previous = process.env.ZENOVA_EXTERNAL_EMBED_DOMINS;
  delete process.env.ZENOVA_EXTERNAL_EMBED_DOMINS;
  assert.throws(
    () => parseVideoUrl('https://whiteanime.cc/watch/1odl-rent-a-girlfriend?ep=1'),
    (error) => error.code === 'EXTERNAL_SOURCE_NOT_AUTHORIZED'
  );

  process.env.ZENOVA_EXTERNAL_EMBED_DOMINS = 'whiteanime.cc';
  const parsed = parseVideoUrl('https://whiteanime.cc/watch/1odl-rent-a-girlfriend?ep=1');
  assert.equal(parsed.provider, 'external');
  assert.equal(parsed.sourceDomain, 'whiteanime.cc');
  assert.equal(parsed.kind, 'watch');
  if (previous === undefined) delete process.env.ZENOVA_EXTERNAL_EMBED_DOMINS;
  else process.env.ZENOVA_EXTERNAL_EMBED_DOMINS = previous;
});

test('parses all supported YouTube URL forms and keeps playlist ids separate', () => {
  assert.equal(parseVideoUrl('https://www.youtube.com/watch?v=0sOvKASEtPo&si=abc').externalVideoId, '0sOvKASEtPo');
  assert.equal(parseVideoUrl('https://youtu.be/0sOvKASEtPo?si=PBn-TY6J85_9aLuv').externalVideoId, '0sOvKASEtPo');
  assert.equal(parseVideoUrl('https://www.youtube.com/embed/0sOvKASEtPo').externalVideoId, '0sOvKASEtPo');
  assert.equal(parseVideoUrl('https://www.youtube.com/shorts/0sOvKASEtPo').externalVideoId, '0sOvKASEtPo');
  assert.equal(parseVideoUrl('https://www.youtube.com/live/0sOvKASEtPo').externalVideoId, '0sOvKASEtPo');
  assert.equal(parseVideoUrl('https://m.youtube.com/watch?v=0sOvKASEtPo').externalVideoId, '0sOvKASEtPo');

  const withList = parseVideoUrl('https://www.youtube.com/watch?v=0sOvKASEtPo&list=PLexample123');
  assert.equal(withList.externalVideoId, '0sOvKASEtPo');
  assert.equal(withList.playlistId, 'PLexample123');

  const playlist = parseVideoUrl('https://www.youtube.com/playlist?list=PLexample123');
  assert.equal(playlist.kind, 'playlist');
  assert.equal(playlist.playlistId, 'PLexample123');
});

test('parses supported Facebook URL forms', () => {
  const watch = parseVideoUrl('https://www.facebook.com/watch/?v=4811801012477628');
  assert.equal(watch.provider, 'facebook');
  assert.equal(watch.externalVideoId, '4811801012477628');
  assert.equal(watch.sourceUrl, 'https://www.facebook.com/watch/?v=4811801012477628');

  const byUser = parseVideoUrl('https://www.facebook.com/SomePage/videos/1234567890/');
  assert.equal(byUser.externalVideoId, '1234567890');
  assert.equal(byUser.pageUsername, 'SomePage');

  const reel = parseVideoUrl('https://www.facebook.com/reel/987654321');
  assert.equal(reel.externalVideoId, '987654321');

  const short = parseVideoUrl('https://fb.watch/aBcDeFgHi/');
  assert.equal(short.externalVideoId, 'aBcDeFgHi');
  assert.equal(short.shortCode, true);
});

test('rejects unsupported, malformed and SSRF-style URLs', () => {
  const rejected = [
    'https://vimeo.com/123456',
    'http://localhost:5000/watch?v=0sOvKASEtPo',
    'http://127.0.0.1/watch?v=0sOvKASEtPo',
    'http://192.168.1.10/watch?v=0sOvKASEtPo',
    'ftp://www.youtube.com/watch?v=0sOvKASEtPo',
    'https://user:pass@www.youtube.com/watch?v=0sOvKASEtPo',
    'https://www.youtube.com:8443/watch?v=0sOvKASEtPo',
    'https://www.youtube.com/watch',
    'not-a-url',
    '',
    'https://www.facebook.com/SomePage/posts/123456',
  ];
  for (const value of rejected) {
    assert.throws(() => parseVideoUrl(value), (error) => [400, 409].includes(error.status), `expected rejection: ${value}`);
  }
});

test('identifies anime, season, episode and language without inventing data', async () => {
  const animeDocs = [
    { _id: 'naruto-id', animeId: 'naruto-abc', name: 'Naruto', seasons: [{ seasonNumber: 1 }] },
    { _id: 'bl-id', animeId: 'blue-lock-def', name: 'Blue Lock', seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }] },
    { _id: 'blue-box-id', animeId: 'blue-box', name: 'Blue Box', seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }] },
  ];

  const naruto = await identifyAnime({ title: 'Naruto Episode 15 Hindi Dubbed', description: '', channelTitle: '' }, animeDocs);
  assert.equal(naruto.matchedAnime.animeId, 'naruto-abc');
  assert.equal(naruto.seasonNumber, 1);
  assert.equal(naruto.episodeNumber, 15);
  assert.equal(naruto.language, 'hi');

  const blueLock = await identifyAnime({ title: 'Blue Lock Episode 10 Hindi', description: '', channelTitle: '' }, animeDocs);
  assert.equal(blueLock.matchedAnime.animeId, 'blue-lock-def');
  assert.equal(blueLock.episodeNumber, 10);
  assert.equal(blueLock.language, 'hi');

  const uncertain = await identifyAnime({ title: 'Some Random Video 2024 Highlights', description: '', channelTitle: '' }, animeDocs);
  assert.equal(uncertain.matchedAnime, null);
  assert.equal(uncertain.episodeNumber, null);

  const facebookCaption = await identifyAnime({
    title: '# bule box # season 2 episode 10 in hindi dubbed #Aniuniverse# Anime edit #',
    description: '',
    channelTitle: 'Aniuniverse',
  }, animeDocs, { allowDefaultSeason: false, allowExternalAnimeLookup: false });
  assert.equal(facebookCaption.matchedAnime.animeId, 'blue-box');
  assert.equal(facebookCaption.seasonNumber, 2);
  assert.equal(facebookCaption.episodeNumber, 10);
  assert.equal(facebookCaption.language, 'hi');
});

test('computes missing episode numbers per season without inventing episodes', () => {
  assert.deepEqual(computeMissingEpisodes([
    { seasonNumber: 1, episodeNumber: 1 },
    { seasonNumber: 1, episodeNumber: 2 },
    { seasonNumber: 1, episodeNumber: 4 },
    { seasonNumber: 1, episodeNumber: 7 },
    { seasonNumber: 2, episodeNumber: 3 },
  ]), [3, 5, 6]);
  assert.deepEqual(computeMissingEpisodes([{ seasonNumber: 1, episodeNumber: 9 }]), []);
});

test('public catalogue admits discovery episodes and admin-confirmed imports only', () => {
  const channelIds = new Set(['UC-authorized']);
  const base = {
    approved: true, approvalStatus: 'approved', verificationStatus: 'verified', publicationStatus: 'published',
  };
  assert.equal(isPublicEpisode({ ...base, provider: 'youtube', youtubeVideoId: 'abc123', channelId: 'UC-authorized' }, channelIds), true);
  assert.equal(isPublicEpisode({ ...base, provider: 'youtube', youtubeVideoId: 'abc123', channelId: 'UC-other' }, channelIds), false);
  assert.equal(isPublicEpisode({ ...base, provider: 'youtube', youtubeVideoId: 'abc123', channelId: 'UC-other', authorizationConfirmed: true, importedBy: 'user-id' }, channelIds), true);
  assert.equal(isPublicEpisode({ ...base, provider: 'facebook', externalVideoId: '12345', authorizationConfirmed: true, importedBy: 'user-id' }, channelIds), true);
  assert.equal(isPublicEpisode({ ...base, provider: 'facebook', externalVideoId: '12345' }, channelIds), false);
  assert.equal(isPublicEpisode({ ...base, approved: false, provider: 'facebook', externalVideoId: '12345', authorizationConfirmed: true, importedBy: 'user-id' }, channelIds), false);

  const filter = getApprovedEpisodeFilter(['UC-authorized']);
  assert.ok(Array.isArray(filter.$or));
  assert.ok(filter.$or.some((branch) => branch.authorizationConfirmed === true));
  assert.ok(filter.$or.some((branch) => Array.isArray(branch.channelId?.$in)));
});

test('facebook embed reference always uses the official plugins player', () => {
  const reference = facebookEmbedReference('https://www.facebook.com/watch/?v=4811801012477628');
  assert.ok(reference.startsWith('https://www.facebook.com/plugins/video.php?href='));
  assert.equal(videoKeyFor('facebook', '4811801012477628'), 'facebook:4811801012477628');
  assert.equal(videoKeyFor('youtube', '0sOvKASEtPo'), '0sOvKASEtPo');
});

function youtubeVideoItem(id, title) {
  return {
    id,
    snippet: {
      title,
      description: 'Official episode upload.',
      channelId: 'UCtestchannel',
      channelTitle: 'Test Anime Channel',
      publishedAt: '2024-01-15T00:00:00Z',
      thumbnails: { high: { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` } },
    },
    contentDetails: { duration: 'PT23M10S' },
    status: { privacyStatus: 'public', embeddable: true, uploadStatus: 'processed' },
  };
}

test('playlist fetching paginates with nextPageToken and reports missing episodes', async () => {
  const previousKey = process.env.YOUTUBE_API_KEY;
  const realFetch = global.fetch;
  process.env.YOUTUBE_API_KEY = 'test-youtube-key';
  const playlistIds = ['PLVID000001', 'PLVID000002', 'PLVID000004', 'PLVID000005'];
  const titles = {
    PLVID000001: 'Naruto Episode 1 Hindi Dubbed',
    PLVID000002: 'Naruto Episode 2 Hindi Dubbed',
    PLVID000004: 'Naruto Episode 4 Hindi Dubbed',
    PLVID000005: 'Naruto Episode 5 Hindi Dubbed',
  };
  global.fetch = async (url) => {
    const parsed = new URL(String(url));
    const endpoint = parsed.pathname.split('/').pop();
    if (endpoint === 'playlists') {
      return { ok: true, json: async () => ({ items: [{ snippet: { title: 'Naruto Hindi Episodes', channelTitle: 'Test Anime Channel', channelId: 'UCtestchannel' }, contentDetails: { itemCount: 4 } }] }) };
    }
    if (endpoint === 'playlistItems') {
      if (!parsed.searchParams.get('pageToken')) {
        return { ok: true, json: async () => ({ nextPageToken: 'PAGE2', items: playlistIds.slice(0, 2).map((id) => ({ contentDetails: { videoId: id } })) }) };
      }
      return { ok: true, json: async () => ({ items: playlistIds.slice(2).map((id) => ({ contentDetails: { videoId: id } })) }) };
    }
    if (endpoint === 'videos') {
      const ids = (parsed.searchParams.get('id') || '').split(',').filter(Boolean);
      return { ok: true, json: async () => ({ items: ids.map((id) => youtubeVideoItem(id, titles[id] || id)) }) };
    }
    return realFetch(url);
  };

  try {
    const result = await fetchYouTubePlaylist('PLtest123456', { maxItems: 500 });
    assert.equal(result.playlist.title, 'Naruto Hindi Episodes');
    assert.equal(result.videos.length, 4);
    assert.equal(result.pagesFetched, 2);
    assert.deepEqual(result.missingEpisodeNumbers, [3]);
    assert.equal(result.videos[0].identificationEpisode, undefined);
    assert.equal(result.videos[0].episodeNumber, 1);
    assert.equal(result.videos[0].language, 'hi');
  } finally {
    global.fetch = realFetch;
    if (previousKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = previousKey;
  }
});

test('Facebook oEmbed metadata and generated embed do not confirm playback', async () => {
  const realFetch = global.fetch;
  const previousMetaKey = process.env.META_API_KEY;
  delete process.env.META_API_KEY;
  const requests = [];
  global.fetch = async (url) => {
    requests.push(String(url));
    if (String(url).startsWith('https://graph.facebook.com/')) {
      return {
        ok: true,
        json: async () => ({
          html: '<div class="fb-video"><blockquote><p># bule box # season 2 episode 10 in hindi dubbed #Aniuniverse# Anime edit #</p>Posted by <a href="https://www.facebook.com/example"> Ani Universe </a> on Monday, December 14, 2026</blockquote></div>',
        }),
      };
    }
    return {
      ok: true,
      text: async () => `{"video_id":"4811801012477628","video_ids":[["4811801012477628"]]}`,
    };
  };
  try {
    const result = await fetchFacebookVideo({
      provider: 'facebook',
      externalVideoId: '4811801012477628',
      sourceUrl: 'https://www.facebook.com/watch/?v=4811801012477628',
    });
    assert.equal(result.metadataStatus, 'ok');
    assert.equal(result.title, '# bule box # season 2 episode 10 in hindi dubbed #Aniuniverse# Anime edit #');
    assert.equal(result.channelTitle, 'Ani Universe');
    assert.equal(result.publishedAt, '2026-12-14T00:00:00.000Z');
    assert.equal(result.playbackStatus, 'unknown');
    assert.equal(result.embeddable, false);
    assert.equal(result.embedStatus, 'generated');
    assert.match(result.playbackReason, /does not expose playback status/i);
    assert.equal(result.animeTitle, 'bule box');
    assert.equal(result.seasonNumber, 2);
    assert.equal(result.episodeNumber, 10);
    assert.equal(result.language, 'hi');
    assert.equal(result.episodeTitle, '');
    assert.ok(requests.some((url) => url.startsWith('https://graph.facebook.com/v24.0/oembed_video?')));
    assert.ok(requests.every((url) => !url.includes('access_token=')));
    assert.ok(result.embedReference.startsWith('https://www.facebook.com/plugins/video.php'));
  } finally {
    global.fetch = realFetch;
    if (previousMetaKey === undefined) delete process.env.META_API_KEY;
    else process.env.META_API_KEY = previousMetaKey;
  }
});

test('Facebook oEmbed error 100 does not imply the video is deleted or determine playback', async () => {
  const realFetch = global.fetch;
  const previousMetaKey = process.env.META_API_KEY;
  delete process.env.META_API_KEY;
  global.fetch = async (url) => String(url).includes('/oembed_video?')
    ? { ok: false, json: async () => ({ error: { code: 100, message: 'Unsupported get request.' } }) }
    : { ok: true, text: async () => `{"video_id":"4811801012477628"}` };
  try {
    const result = await fetchFacebookVideo({
      provider: 'facebook',
      externalVideoId: '4811801012477628',
      sourceUrl: 'https://www.facebook.com/watch/?v=4811801012477628',
    });
    assert.equal(result.metadataStatus, 'unavailable');
    assert.equal(result.playbackStatus, 'unknown');
    assert.equal(result.unavailableReason, '');
    assert.match(result.metadataReason, /does not confirm whether the video is deleted or playable/i);
  } finally {
    global.fetch = realFetch;
    if (previousMetaKey === undefined) delete process.env.META_API_KEY;
    else process.env.META_API_KEY = previousMetaKey;
  }
});

test('Facebook Graph API error 100 is separate from successful oEmbed metadata', async () => {
  const realFetch = global.fetch;
  const previousMetaKey = process.env.META_API_KEY;
  process.env.META_API_KEY = 'test-meta-token';
  global.fetch = async (url) => {
    const requestUrl = String(url);
    if (requestUrl.includes('/oembed_video?')) {
      return { ok: true, json: async () => ({ title: 'Naruto Episode 1', html: '<div class="fb-video"></div>' }) };
    }
    if (requestUrl.includes('/4811801012477628?fields=')) {
      return { ok: false, json: async () => ({ error: { code: 100, message: 'Unsupported get request.' } }) };
    }
    return { ok: true, text: async () => `{"video_id":"4811801012477628"}` };
  };
  try {
    const result = await fetchFacebookVideo({
      provider: 'facebook',
      externalVideoId: '4811801012477628',
      sourceUrl: 'https://www.facebook.com/watch/?v=4811801012477628',
    });
    assert.equal(result.metadataStatus, 'ok');
    assert.equal(result.playbackStatus, 'unknown');
    assert.ok(result.warnings.some((warning) => /Graph API error 100/.test(warning)));
    assert.ok(result.warnings.some((warning) => /does not establish that the video is deleted/i.test(warning)));
  } finally {
    global.fetch = realFetch;
    if (previousMetaKey === undefined) delete process.env.META_API_KEY;
    else process.env.META_API_KEY = previousMetaKey;
  }
});

test('Facebook playback probe reports the actual embed-refusal message as unavailable', async () => {
  const realFetch = global.fetch;
  const previousMetaKey = process.env.META_API_KEY;
  delete process.env.META_API_KEY;
  global.fetch = async (url) => String(url).includes('/oembed_video?')
    ? { ok: true, json: async () => ({ title: 'Naruto Episode 1', html: '<div class="fb-video"></div>' }) }
    : {
        ok: true,
        text: async () => "This video can't be embedded because it may contain content owned by someone else.",
      };
  try {
    const result = await fetchFacebookVideo({
      provider: 'facebook',
      externalVideoId: '4811801012477628',
      sourceUrl: 'https://www.facebook.com/watch/?v=4811801012477628',
    });
    assert.equal(result.metadataStatus, 'ok');
    assert.equal(result.playbackStatus, 'unavailable');
    assert.equal(result.embedStatus, 'generated');
    assert.match(result.playbackReason, /Facebook refused to play this embed/i);
  } finally {
    global.fetch = realFetch;
    if (previousMetaKey === undefined) delete process.env.META_API_KEY;
    else process.env.META_API_KEY = previousMetaKey;
  }
});

test('importer routes enforce roles and import a confirmed YouTube episode exactly once', async () => {
  const Anime = require('./models/animeModel');
  const Video = require('./models/videoModel');
  const User = require('./models/userModel');
  const AuthorizedChannel = require('./models/authorizedChannelModel');
  const VideoImport = require('./models/videoImportModel');
  const app = require('./index');

  const previous = {
    secret: process.env.JWT_SECRET,
    youtubeKey: process.env.YOUTUBE_API_KEY,
    userFindById: User.findById,
    animeFind: Anime.find,
    animeFindOne: Anime.findOne,
    animeSave: Anime.prototype.save,
    videoFindOne: Video.findOne,
    videoSave: Video.prototype.save,
    channelFindOne: AuthorizedChannel.findOne,
    channelFind: AuthorizedChannel.find,
    importCreate: VideoImport.create,
    startSession: mongoose.startSession,
    fetch: global.fetch,
  };
  const logs = [];
  let selectedUser = { _id: 'user-1', username: 'member', email: 'member@example.com', role: 'USER' };
  const fakeAnime = new Anime({
    animeId: 'naruto-abc123',
    name: 'Naruto',
    publicationStatus: 'published',
    seasons: [{ seasonNumber: 1, episodeCount: 0, episodes: [] }],
  });
  const importedVideoId = 'dQw4w9WgXcQ';

  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.YOUTUBE_API_KEY = 'test-youtube-key';
  User.findById = () => ({ select: async () => selectedUser });
  Anime.prototype.save = async function () { return this; };
  Video.prototype.save = async function () { return this; };
  VideoImport.create = async (doc) => { logs.push(doc); return doc; };
  mongoose.startSession = async () => ({
    withTransaction: async (callback) => callback(),
    endSession: async () => {},
  });
  Anime.find = () => {
    const query = {
      select: () => query,
      sort: () => query,
      lean: async () => [{
        _id: fakeAnime._id, animeId: fakeAnime.animeId, name: fakeAnime.name,
        seasons: [{ seasonNumber: 1 }], availableLanguages: [],
      }],
    };
    return query;
  };
  Anime.findOne = (query = {}) => {
    if (query.animeId) return Promise.resolve(fakeAnime);
    return {
      select: () => ({
        lean: async () => {
          for (const season of fakeAnime.seasons) {
            for (const episode of season.episodes) {
              if (query.$or && episode.youtubeVideoId === importedVideoId) {
                return {
                  animeId: fakeAnime.animeId,
                  name: fakeAnime.name,
                  seasons: [{
                    seasonNumber: season.seasonNumber,
                    episodes: [{ episodeNumber: episode.episodeNumber, youtubeVideoId: episode.youtubeVideoId }],
                  }],
                };
              }
              if (episode.externalVideoId && episode.externalVideoId === query['seasons.episodes.externalVideoId']) {
                return {
                  animeId: fakeAnime.animeId,
                  name: fakeAnime.name,
                  seasons: [{
                    seasonNumber: season.seasonNumber,
                    episodes: [{ episodeNumber: episode.episodeNumber, externalVideoId: episode.externalVideoId }],
                  }],
                };
              }
            }
          }
          return null;
        },
      }),
    };
  };
  Video.findOne = () => {
    const promise = Promise.resolve(null);
    promise.select = () => ({ lean: async () => null });
    return promise;
  };
  AuthorizedChannel.findOne = () => {
    const promise = Promise.resolve(null);
    promise.select = () => ({ lean: async () => null });
    return promise;
  };
  AuthorizedChannel.find = () => ({ sort: () => ({ lean: async () => [] }) });
  global.fetch = async (url, options) => {
    const text = String(url);
    if (text.includes('googleapis.com/youtube/v3/videos')) {
      const requestedId = new URL(text).searchParams.get('id') || importedVideoId;
      const title = requestedId === 'manualTitle1' ? 'Random Highlights Video' : 'Naruto Episode 15 Hindi Dubbed';
      return { ok: true, json: async () => ({ items: [youtubeVideoItem(requestedId, title)] }) };
    }
    if (text.startsWith('https://graph.facebook.com/')) {
      const videoId = /v%3D(\d+)/.exec(text)?.[1];
      return {
        ok: true,
        json: async () => ({
          title: videoId === '4811801012477628' ? 'Naruto Episode 16 Hindi Dubbed' : 'Naruto',
        }),
      };
    }
    if (text.startsWith('https://www.facebook.com/plugins/video.php')) {
      const videoId = /v%3D(\d+)/.exec(text)?.[1];
      return { ok: true, text: async () => `{"video_id":"${videoId}"}` };
    }
    return previous.fetch(url, options);
  };

  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tokenFor = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const headers = (id) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(id)}` });

    const unauthenticated = await fetch(`${base}/api/video-import/fetch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://youtu.be/dQw4w9WgXcQ' }) });
    assert.equal(unauthenticated.status, 401);

    const denied = await fetch(`${base}/api/video-import/fetch`, { method: 'POST', headers: headers('user-1'), body: JSON.stringify({ url: 'https://youtu.be/dQw4w9WgXcQ' }) });
    assert.equal(denied.status, 403);

    selectedUser = { _id: 'admin-1', username: 'test-admin', email: 'admin@example.com', role: 'ADMIN' };

    const badUrl = await fetch(`${base}/api/video-import/fetch`, { method: 'POST', headers: headers('admin-1'), body: JSON.stringify({ url: 'http://127.0.0.1/watch?v=dQw4w9WgXcQ' }) });
    assert.equal(badUrl.status, 400);

    const fetched = await fetch(`${base}/api/video-import/fetch`, { method: 'POST', headers: headers('admin-1'), body: JSON.stringify({ url: 'https://youtu.be/dQw4w9WgXcQ' }) });
    const fetchedBody = await fetched.json();
    assert.equal(fetched.status, 200);
    assert.equal(fetchedBody.video.externalVideoId, importedVideoId);
    assert.equal(fetchedBody.identification.matchedAnime.animeId, 'naruto-abc123');
    assert.equal(fetchedBody.identification.episodeNumber, 15);
    assert.equal(fetchedBody.identification.language, 'hi');
    assert.equal(fetchedBody.duplicate, null);

    const payload = {
      provider: 'youtube',
      externalVideoId: importedVideoId,
      sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      animeId: 'naruto-abc123',
      seasonNumber: 1,
      episodeNumber: 15,
      episodeTitle: '',
      language: 'hi',
      authorizationConfirmed: true,
      identityConfirmed: true,
      contentReviewed: true,
    };
    const imported = await fetch(`${base}/api/video-import/import`, { method: 'POST', headers: headers('admin-1'), body: JSON.stringify(payload) });
    const importBody = await imported.json();
    assert.equal(imported.status, 201);
    assert.equal(importBody.watchPath, '/watch/naruto-abc123/1/15');
    const episode = fakeAnime.seasons[0].episodes[0];
    assert.equal(episode.youtubeVideoId, importedVideoId);
    assert.equal(episode.provider, 'youtube');
    assert.equal(episode.authorizationConfirmed, true);
    assert.ok(logs.some((entry) => entry.status === 'SUCCESS'));

    const duplicate = await fetch(`${base}/api/video-import/import`, { method: 'POST', headers: headers('admin-1'), body: JSON.stringify(payload) });
    const duplicateBody = await duplicate.json();
    assert.equal(duplicate.status, 409);
    assert.equal(duplicateBody.code, 'DUPLICATE');
    assert.equal(duplicateBody.existing.animeId, 'naruto-abc123');

    const incompleteFacebookImport = await fetch(`${base}/api/video-import/import`, {
      method: 'POST',
      headers: headers('admin-1'),
      body: JSON.stringify({
        provider: 'facebook',
        externalVideoId: '9876543210',
        sourceUrl: 'https://www.facebook.com/watch/?v=9876543210',
      }),
    });
    const incompleteFacebookBody = await incompleteFacebookImport.json();
    assert.equal(incompleteFacebookImport.status, 409);
    assert.equal(incompleteFacebookBody.code, 'IDENTITY_INCOMPLETE');
    assert.equal(fakeAnime.seasons[0].episodes.length, 1);

    const facebookPayload = {
      provider: 'facebook',
      externalVideoId: '4811801012477628',
      sourceUrl: 'https://www.facebook.com/watch/?v=4811801012477628',
    };
    const facebookImport = await fetch(`${base}/api/video-import/import`, {
      method: 'POST',
      headers: headers('admin-1'),
      body: JSON.stringify(facebookPayload),
    });
    const facebookImportBody = await facebookImport.json();
    assert.equal(facebookImport.status, 201);
    assert.equal(facebookImportBody.watchPath, '/watch/naruto-abc123/1/16');
    assert.equal(fakeAnime.seasons[0].episodes.length, 2);
    assert.equal(fakeAnime.seasons[0].episodes[1].provider, 'facebook');
    assert.equal(fakeAnime.seasons[0].episodes[1].externalVideoId, '4811801012477628');
    assert.equal(fakeAnime.seasons[0].episodes[1].playbackStatus, 'unknown');
    assert.equal(fakeAnime.seasons[0].episodes[1].playbackConfirmed, false);

    const facebookDuplicate = await fetch(`${base}/api/video-import/import`, {
      method: 'POST',
      headers: headers('admin-1'),
      body: JSON.stringify(facebookPayload),
    });
    const facebookDuplicateBody = await facebookDuplicate.json();
    assert.equal(facebookDuplicate.status, 409);
    assert.equal(facebookDuplicateBody.code, 'DUPLICATE');

    const confirmedFacebookImport = await fetch(`${base}/api/video-import/import`, {
      method: 'POST',
      headers: headers('admin-1'),
      body: JSON.stringify({
        provider: 'facebook',
        externalVideoId: '12345678901',
        sourceUrl: 'https://www.facebook.com/watch/?v=12345678901',
        animeTitle: 'Naruto',
        seasonNumber: 1,
        episodeNumber: 18,
        language: 'hi',
        playbackConfirmed: true,
      }),
    });
    assert.equal(confirmedFacebookImport.status, 201);
    assert.equal(fakeAnime.seasons[0].episodes[2].playbackStatus, 'available');
    assert.equal(fakeAnime.seasons[0].episodes[2].playbackConfirmed, true);

    // Manual anime-title override that resolves to an existing title matched
    // against the lean catalogue list must hydrate the Mongoose document
    // before adding the episode.
    const manualTitleImport = await fetch(`${base}/api/video-import/import`, {
      method: 'POST',
      headers: headers('admin-1'),
      body: JSON.stringify({
        provider: 'youtube',
        externalVideoId: 'manualTitle1',
        sourceUrl: 'https://www.youtube.com/watch?v=manualTitle1',
        animeTitle: 'Naruto',
        seasonNumber: 1,
        episodeNumber: 17,
        language: 'hi',
        authorizationConfirmed: true,
        identityConfirmed: true,
        contentReviewed: true,
      }),
    });
    const manualTitleBody = await manualTitleImport.json();
    assert.equal(manualTitleImport.status, 201);
    assert.equal(manualTitleBody.watchPath, '/watch/naruto-abc123/1/17');
    assert.equal(fakeAnime.seasons[0].episodes.length, 4);
    assert.equal(fakeAnime.seasons[0].episodes[3].youtubeVideoId, 'manualTitle1');

    selectedUser = { _id: 'admin-1', username: 'test-admin', email: 'admin@example.com', role: 'ADMIN' };
    const sourcesDenied = await fetch(`${base}/api/video-import/sources`, { headers: headers('admin-1') });
    assert.equal(sourcesDenied.status, 403);

    selectedUser = { _id: 'root-1', username: 'root', email: 'hellobidhan3@gmail.com', role: 'USER' };
    const sources = await fetch(`${base}/api/video-import/sources`, { headers: headers('root-1') });
    assert.equal(sources.status, 200);
    const sourcesBody = await sources.json();
    assert.equal(sourcesBody.integrations.youtube.configured, true);
  } finally {
    User.findById = previous.userFindById;
    Anime.find = previous.animeFind;
    Anime.findOne = previous.animeFindOne;
    Anime.prototype.save = previous.animeSave;
    Video.findOne = previous.videoFindOne;
    Video.prototype.save = previous.videoSave;
    AuthorizedChannel.findOne = previous.channelFindOne;
    AuthorizedChannel.find = previous.channelFind;
    VideoImport.create = previous.importCreate;
    mongoose.startSession = previous.startSession;
    global.fetch = previous.fetch;
    if (previous.secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous.secret;
    if (previous.youtubeKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = previous.youtubeKey;
    await new Promise((resolve) => server.close(resolve));
  }
});

