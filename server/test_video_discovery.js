const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const {
  MIN_DURATION_SECONDS,
  MAX_DURATION_SECONDS,
  parseYouTubeDuration,
  parseAnimeEpisodeMetadata,
  extractAnimeMetadata,
  normalizeAudioLanguage,
  getContentReviewFlags,
  getContentRejectionReason,
  discoverVideoCandidates,
  fetchChannelUploads,
} = require('./services/youtube');
const {
  runDiscoveryScan,
  scheduleDiscoveryScans,
  saveCandidate,
  findOrCreateAnime,
  reconcileDuplicateAnimeDrafts,
  reprocessExistingVideo,
} = require('./services/discovery');
const Anime = require('./models/animeModel');
const Episode = require('./models/episodeModel');
const Video = require('./models/videoModel');
const User = require('./models/userModel');
const AuthorizedChannel = require('./models/authorizedChannelModel');
const DiscoveryRun = require('./models/discoveryRunModel');
const app = require('./index');
const videoRoutes = require('./routes/video');
const {
  getApprovedEpisodeFilter,
  getPublishedAnimeFilter,
  isPublicEpisode,
} = require('./services/publicCatalog');
const {
  getChannelPermissionBlockers,
  getCandidateReviewBlockers,
  synchronizeReviewState,
} = require('./services/videoReview');

test('parses YouTube ISO 8601 durations, including hours and days', () => {
  assert.equal(parseYouTubeDuration('PT18M30S'), 1110);
  assert.equal(parseYouTubeDuration('PT1H44M18S'), 6258);
  assert.equal(parseYouTubeDuration('P1DT2H3M4S'), 93784);
  assert.equal(parseYouTubeDuration('PT24S'), 24);
  assert.equal(parseYouTubeDuration('invalid'), 0);
});

test('preserves inclusive 20-to-31-minute limits', () => {
  assert.equal(19 * 60 + 59 < MIN_DURATION_SECONDS, true);
  assert.equal(parseYouTubeDuration('PT20M'), MIN_DURATION_SECONDS);
  assert.equal(23 * 60 >= MIN_DURATION_SECONDS && 23 * 60 <= MAX_DURATION_SECONDS, true);
  assert.equal(parseYouTubeDuration('PT31M'), MAX_DURATION_SECONDS);
  assert.equal(parseYouTubeDuration('PT31M1S') > MAX_DURATION_SECONDS, true);
});

test('rejects non-episode content without treating a matching title as proof', () => {
  assert.equal(getContentRejectionReason('Naruto Episode 1 Hindi Dub'), '');
  assert.match(getContentRejectionReason('Naruto AMV'), /AMV/);
  assert.match(getContentRejectionReason('Naruto season trailer'), /Trailer/);
  assert.match(getContentRejectionReason('Naruto edited episode'), /Edited/);
  assert.match(getContentRejectionReason('Naruto episode clip'), /clip/i);
});

test('organizes the real Muse and Ani-One title formats', () => {
  assert.deepEqual(
    parseAnimeEpisodeMetadata('One Piece - S03E01 - Romance Dawn'),
    {
      animeTitle: 'One Piece',
      seasonNumber: 3,
      episodeNumber: 1,
      episodeTitle: 'Romance Dawn',
    }
  );
  assert.deepEqual(
    parseAnimeEpisodeMetadata('[Hindi Dub] Classroom of the Elite 4th Season - Episode 01 | Muse IN'),
    {
      animeTitle: 'Classroom of the Elite',
      seasonNumber: 4,
      episodeNumber: 1,
      episodeTitle: '',
    }
  );
  assert.deepEqual(
    parseAnimeEpisodeMetadata('⟪HINDI DUB⟫ ⟪MY HERO ACADEMIA⟫ Episode-58【Ani-One India】'),
    {
      animeTitle: 'MY HERO ACADEMIA',
      seasonNumber: 1,
      episodeNumber: 58,
      episodeTitle: '',
    }
  );
  assert.deepEqual(
    parseAnimeEpisodeMetadata('[Hindi Dub] Re:ZERO -Starting Life in Another World- | Episode 75 (S4E09) | Muse IN'),
    {
      animeTitle: 'Re:ZERO -Starting Life in Another World',
      seasonNumber: 4,
      episodeNumber: 9,
      episodeTitle: '',
    }
  );
  assert.equal(parseAnimeEpisodeMetadata('One Piece S01E01 - Full').episodeTitle, '');
  assert.equal(parseAnimeEpisodeMetadata('Naruto Episode 1').seasonNumber, 1);
  assert.equal(parseAnimeEpisodeMetadata('Naruto Episode 1').episodeNumber, 1);
});

test('extracts explicit anime labels while leaving absent episode data unknown', () => {
  const metadata = extractAnimeMetadata({
    title: 'Featured anime upload',
    description: 'Anime Title: [Classroom of the Elite]',
    playlistTitle: 'Recent uploads',
    channelTitle: 'Authorized Channel',
  });

  assert.equal(metadata.animeTitle, 'Classroom of the Elite');
  assert.equal(metadata.seasonNumber, undefined);
  assert.equal(metadata.episodeNumber, undefined);
  assert.equal(metadata.metadataConfidence, 'high');

  const channelOnlyMetadata = extractAnimeMetadata({
    title: 'Unrelated upload',
    channelDescription: 'Anime Title: [Classroom of the Elite]',
  });
  assert.equal(channelOnlyMetadata.animeTitle, 'Classroom of the Elite');
  assert.equal(channelOnlyMetadata.animeTitleSource, 'channelDescription');
  assert.equal(channelOnlyMetadata.metadataConfidence, 'low');

  const episodeMetadata = extractAnimeMetadata({
    title: 'Classroom of the Elite 2nd Season Episode 03 | Official',
  });
  assert.equal(episodeMetadata.animeTitle, 'Classroom of the Elite');
  assert.equal(episodeMetadata.seasonNumber, 2);
  assert.equal(episodeMetadata.episodeNumber, 3);
});

test('matches capitalization and spelling variants to one existing anime record', async () => {
  const canonicalAnime = {
    _id: 'canonical-anime',
    name: 'Classroom of the Elite',
    createdAt: new Date('2024-01-01T00:00:00Z'),
  };
  const duplicateAnime = {
    _id: 'duplicate-anime',
    name: 'Class Room Of Elite',
    createdAt: new Date('2025-01-01T00:00:00Z'),
  };

  const match = await findOrCreateAnime('CLASSROOM OF ELITE', {}, [duplicateAnime, canonicalAnime]);
  assert.equal(match.anime, canonicalAnime);
  assert.equal(match.created, false);

  const soloLeveling = { _id: 'solo-leveling', name: 'Solo leveling' };
  const marketedVariant = {
    _id: 'marketed-solo',
    name: 'Solo Leveling Full Complete Series',
  };
  const marketedMatch = await findOrCreateAnime('Solo Leveling Season 3 Complete', {}, [
    marketedVariant,
    soloLeveling,
  ]);
  assert.equal(marketedMatch.anime, soloLeveling);
  assert.equal(marketedMatch.created, false);
});

test('marks only unreferenced duplicate drafts rejected without deleting their data', async () => {
  const previousAnimeFind = Anime.find;
  const previousVideoDistinct = Video.distinct;
  const canonicalAnime = {
    _id: 'canonical-anime',
    name: 'Classroom of the Elite',
    publicationStatus: 'pending',
    discoveryStatus: 'organized',
    verificationStatus: 'pending',
    seasons: [],
    async save() {},
  };
  const duplicateAnime = {
    _id: 'duplicate-anime',
    name: 'Class Room of Elite',
    publicationStatus: 'pending',
    discoveryStatus: 'organized',
    verificationStatus: 'pending',
    seasons: [{ episodes: [{ approved: false, publicationStatus: 'unpublished' }] }],
    async save() { this.saved = true; },
  };
  Anime.find = async () => [duplicateAnime, canonicalAnime];
  Video.distinct = async () => [];

  try {
    const rejectedCount = await reconcileDuplicateAnimeDrafts();
    assert.equal(rejectedCount, 1);
    assert.equal(duplicateAnime.publicationStatus, 'rejected');
    assert.equal(duplicateAnime.discoveryStatus, 'rejected');
    assert.equal(duplicateAnime.saved, true);
    assert.equal(duplicateAnime.seasons[0].episodes.length, 1);
    assert.equal(canonicalAnime.publicationStatus, 'pending');
  } finally {
    Anime.find = previousAnimeFind;
    Video.distinct = previousVideoDistinct;
  }
});

test('reprocessing links and auto-publishes full-length authorized episodes', async () => {
  const previousVideoFindOne = Video.findOne;
  const previousVideoFindOneAndUpdate = Video.findOneAndUpdate;
  const previousVideoFind = Video.find;
  const previousVideoUpdateOne = Video.updateOne;
  const previousAnimeFind = Anime.find;
  const previousAnimeCreate = Anime.create;
  let storedVideo = null;
  const anime = {
    _id: 'anime-cote-id',
    animeId: 'classroom-of-the-elite-test',
    name: 'Classroom of the Elite',
    seasons: [],
    availableLanguages: [],
    totalSeasons: 0,
    totalEpisodes: 0,
    publicationStatus: 'pending',
    verificationStatus: 'pending',
    discoveryStatus: 'pending',
    saveCount: 0,
    async save() { this.saveCount += 1; },
  };
  const video = {
    _id: 'video-document-id',
    videoId: 'classroom-video-1',
    title: 'Classroom of the Elite 2nd Season Episode 03 | Official',
    description: 'Anime Title: [Classroom of the Elite]',
    channelId: 'channel-test',
    channelTitle: 'Test Channel',
    audioLanguage: 'hi',
    language: 'hi',
    durationSeconds: 23 * 60,
    reviewFlags: [],
    approved: false,
    approvalStatus: 'pending',
    publicationStatus: 'unpublished',
    status: 'pending_review',
  };
  const channel = {
    channelId: 'channel-test',
    channelName: 'Test Channel',
    rightsVerificationStatus: 'verified',
    active: true,
    permissionExpiresAt: null,
  };

  Video.findOne = async () => storedVideo;
  Video.findOneAndUpdate = async (_filter, update) => {
    storedVideo = {
      ...(storedVideo || {}),
      ...(update.$setOnInsert || {}),
      ...update.$set,
    };
    return storedVideo;
  };
  Video.find = async () => [];
  Video.updateOne = async () => ({ modifiedCount: 1 });
  Anime.find = async () => (anime.seasons.length ? [anime] : []);
  Anime.create = async (record) => {
    Object.assign(anime, record);
    anime.seasons = anime.seasons || [];
    anime.availableLanguages = record.availableLanguages || anime.availableLanguages || [];
    return anime;
  };

  try {
    const first = await reprocessExistingVideo(video, channel);
    const second = await reprocessExistingVideo(storedVideo, channel);

    assert.equal(first.published, true);
    assert.equal(anime.seasons[0].episodes.length, 1);
    assert.equal(anime.seasons[0].episodes[0].youtubeVideoId, video.videoId);
    assert.equal(anime.seasons[0].episodes[0].approved, true);
    assert.equal(anime.seasons[0].episodes[0].publicationStatus, 'published');
    assert.equal(anime.seasons[0].episodes[0].channelId, 'channel-test');
    assert.equal(anime.publicationStatus, 'published');
    assert.equal(storedVideo.animeTitle, 'Classroom of the Elite');
    assert.equal(storedVideo.seasonNumber, 2);
    assert.equal(storedVideo.episodeNumber, 3);
    assert.deepEqual(
      [storedVideo.approved, storedVideo.approvalStatus, storedVideo.publicationStatus, storedVideo.status],
      [true, 'approved', 'published', 'available']
    );
    assert.equal(second.published, true);
    assert.equal(anime.seasons[0].episodes.length, 1);
  } finally {
    Video.findOne = previousVideoFindOne;
    Video.findOneAndUpdate = previousVideoFindOneAndUpdate;
    Video.find = previousVideoFind;
    Video.updateOne = previousVideoUpdateOne;
    Anime.find = previousAnimeFind;
    Anime.create = previousAnimeCreate;
  }
});

test('public catalogue requires approved published episodes from authorized channels', () => {
  const episodeFilter = getApprovedEpisodeFilter(['authorized-channel']);
  const publishedAnimeFilter = getPublishedAnimeFilter(['authorized-channel']);

  assert.equal(episodeFilter.approved, true);
  assert.equal(episodeFilter.approvalStatus, 'approved');
  assert.equal(episodeFilter.verificationStatus, 'verified');
  assert.equal(episodeFilter.publicationStatus, 'published');
  // Discovery branch: authorized channel + YouTube id. Importer branch:
  // admin-confirmed authorization with a recorded importer.
  assert.ok(Array.isArray(episodeFilter.$or));
  const discoveryBranch = episodeFilter.$or.find((branch) => branch.channelId?.$in);
  assert.equal(discoveryBranch.channelId.$in[0], 'authorized-channel');
  assert.equal(discoveryBranch.youtubeVideoId.$exists, true);
  assert.ok(episodeFilter.$or.some((branch) => branch.authorizationConfirmed === true && branch.importedBy));
  assert.equal(publishedAnimeFilter.$and[1].seasons.$elemMatch.episodes.$elemMatch.approved, true);
  assert.equal(isPublicEpisode({
    approved: true,
    approvalStatus: 'approved',
    verificationStatus: 'verified',
    publicationStatus: 'published',
    youtubeVideoId: 'published-video',
    channelId: 'authorized-channel',
  }, new Set(['authorized-channel'])), true);
  assert.equal(isPublicEpisode({
    approved: false,
    approvalStatus: 'pending',
    publicationStatus: 'unpublished',
    youtubeVideoId: 'pending-video',
    channelId: 'authorized-channel',
  }, new Set(['authorized-channel'])), false);
});

test('review state synchronization never leaves rejected episodes published', () => {
  const video = {
    animeId: 'anime-id',
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const episode = {};

  synchronizeReviewState(video, episode, 'rejected');
  assert.equal(video.approvalStatus, 'rejected');
  assert.equal(video.approved, false);
  assert.equal(video.publicationStatus, 'unpublished');
  assert.equal(video.discoveryStatus, 'rejected');
  assert.equal(episode.approvalStatus, 'rejected');
  assert.equal(episode.approved, false);
  assert.equal(episode.publicationStatus, 'unpublished');

  synchronizeReviewState(video, episode, 'pending');
  assert.equal(video.approvalStatus, 'pending');
  assert.equal(video.publicationStatus, 'unpublished');
  assert.equal(video.authorizationConfirmed, false);
  assert.equal(episode.approvalStatus, 'pending');
  assert.equal(episode.publicationStatus, 'unpublished');
});

test('channel permissions must explicitly include episode distribution', () => {
  const candidate = { channelId: 'channel-1' };
  const channel = {
    channelId: 'channel-1',
    active: true,
    rightsVerificationStatus: 'verified',
    territory: 'India',
    permittedContent: 'Full episodes',
    permissionExpiresAt: null,
  };

  assert.deepEqual(getChannelPermissionBlockers(candidate, channel), []);
  assert.ok(getChannelPermissionBlockers(candidate, {
    ...channel,
    permittedContent: 'Trailers and clips',
  }).some((blocker) => blocker.includes('does not explicitly permit episodes')));

  const completeCandidate = {
    ...candidate,
    animeTitle: 'Classroom of the Elite',
    seasonNumber: 1,
    episodeNumber: 1,
    audioLanguage: 'hi',
    durationSeconds: 23 * 60,
  };
  assert.deepEqual(getCandidateReviewBlockers(completeCandidate, channel), []);
  assert.ok(getCandidateReviewBlockers({
    ...completeCandidate,
    episodeNumber: undefined,
  }, channel).some((blocker) => blocker.includes('episode number')));
});

test('admin anime catalogue is mounted, paginated, and inaccessible to USER accounts', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousUserFindById = User.findById;
  const previousAnimeFind = Anime.find;
  const previousAnimeCount = Anime.countDocuments;
  let selectedUser = {
    _id: 'normal-user-id',
    username: 'test-user',
    email: 'user@example.com',
    role: 'USER',
  };
  const animeRows = [
    { animeId: 'draft-anime', name: 'Naruto Shippuden', publicationStatus: 'pending' },
    { animeId: 'pending-anime', name: 'One Piece', publicationStatus: 'pending' },
    { animeId: 'published-anime', name: 'Bleach', publicationStatus: 'published' },
  ];
  let skipValue = 0;
  let limitValue = 100;
  let findFilter = {};
  process.env.JWT_SECRET = 'test-jwt-secret';
  User.findById = () => ({ select: async () => selectedUser });
  Anime.find = (filter = {}) => {
    findFilter = filter;
    const matchingRows = filter.name?.$regex
      ? animeRows.filter((anime) => new RegExp(filter.name.$regex, filter.name.$options).test(anime.name))
      : animeRows;
    return {
    sort() { return this; },
    skip(value) { skipValue = value; return this; },
    limit(value) { limitValue = value; return this; },
    lean: async () => matchingRows.slice(skipValue, skipValue + limitValue),
    };
  };
  Anime.countDocuments = async (filter = {}) => (
    filter.name?.$regex
      ? animeRows.filter((anime) => new RegExp(filter.name.$regex, filter.name.$options).test(anime.name)).length
      : animeRows.length
  );

  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/anime/admin/catalogue?limit=100`;
    const userToken = jwt.sign({ id: 'normal-user-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const denied = await fetch(url, { headers: { Authorization: `Bearer ${userToken}` } });
    assert.equal(denied.status, 403);

    selectedUser = {
      _id: 'admin-id',
      username: 'test-admin',
      email: 'admin@example.com',
      role: 'ADMIN',
    };
    const adminToken = jwt.sign({ id: 'admin-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const response = await fetch(url, { headers: { Authorization: `Bearer ${adminToken}` } });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.anime.map((anime) => anime.publicationStatus), ['pending', 'pending', 'published']);
    assert.equal(body.total, 3);
    assert.equal(body.collectionTotal, 3);
    assert.equal(body.page, 1);
    assert.equal(body.pages, 1);

    const searchResponse = await fetch(
      `http://127.0.0.1:${server.address().port}/api/anime/admin/catalogue?limit=9000&q=ShIpP`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    const searchBody = await searchResponse.json();
    assert.equal(searchResponse.status, 200);
    assert.deepEqual(searchBody.anime.map((anime) => anime.name), ['Naruto Shippuden']);
    assert.equal(searchBody.total, 1);
    assert.equal(searchBody.collectionTotal, 3);
    assert.deepEqual(findFilter, { name: { $regex: 'ShIpP', $options: 'i' } });
    assert.equal(limitValue, 1000);
  } finally {
    User.findById = previousUserFindById;
    Anime.find = previousAnimeFind;
    Anime.countDocuments = previousAnimeCount;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('only Superadmin can delete anime and its related episode and video records', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousUserFindById = User.findById;
  const previousAnimeFindOne = Anime.findOne;
  const previousAnimeDeleteOne = Anime.deleteOne;
  const previousEpisodeFind = Episode.find;
  const previousEpisodeDeleteMany = Episode.deleteMany;
  const previousVideoDeleteMany = Video.deleteMany;
  const previousStartSession = mongoose.startSession;
  let selectedUser = {
    _id: 'admin-id',
    username: 'test-admin',
    email: 'admin@example.com',
    role: 'ADMIN',
  };
  const anime = { _id: 'anime-object-id', animeId: 'test-anime' };
  const episodeIds = ['episode-object-id'];
  let videoFilter;
  let episodeDeleteFilter;
  let animeDeleteFilter;
  let transactionOptions;
  process.env.JWT_SECRET = 'test-jwt-secret';
  User.findById = () => ({ select: async () => selectedUser });
  Anime.findOne = () => ({
    session: async () => anime,
  });
  Episode.find = () => ({
    select() { return this; },
    session() { return this; },
    lean: async () => episodeIds.map((_id) => ({ _id })),
  });
  Video.deleteMany = async (filter, options) => {
    videoFilter = filter;
    transactionOptions = options;
    return { deletedCount: 2 };
  };
  Episode.deleteMany = async (filter, options) => {
    episodeDeleteFilter = filter;
    assert.equal(options.session, transactionOptions.session);
    return { deletedCount: 1 };
  };
  Anime.deleteOne = async (filter, options) => {
    animeDeleteFilter = filter;
    assert.equal(options.session, transactionOptions.session);
    return { deletedCount: 1 };
  };
  mongoose.startSession = async () => ({
    withTransaction: async (callback) => callback(),
    endSession: async () => {},
  });

  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/anime/test-anime`;
    const adminToken = jwt.sign({ id: 'admin-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const denied = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(denied.status, 403);

    selectedUser = {
      _id: 'superadmin-id',
      username: 'test-superadmin',
      email: 'hellobidhan3@gmail.com',
      role: 'SUPERADMIN',
    };
    const superadminToken = jwt.sign({ id: 'superadmin-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const response = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${superadminToken}` } });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, 'Anime deleted successfully.');
    assert.deepEqual(videoFilter, {
      $or: [
        { animeId: anime._id },
        { episodeId: { $in: episodeIds } },
      ],
    });
    assert.deepEqual(episodeDeleteFilter, { animeId: anime._id });
    assert.deepEqual(animeDeleteFilter, { _id: anime._id });
    assert.ok(transactionOptions);
  } finally {
    User.findById = previousUserFindById;
    Anime.findOne = previousAnimeFindOne;
    Anime.deleteOne = previousAnimeDeleteOne;
    Episode.find = previousEpisodeFind;
    Episode.deleteMany = previousEpisodeDeleteMany;
    Video.deleteMany = previousVideoDeleteMany;
    mongoose.startSession = previousStartSession;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('normalizes YouTube audio languages and flags suspicious content for human review', () => {
  assert.equal(normalizeAudioLanguage('hi-IN'), 'hi');
  assert.equal(normalizeAudioLanguage('ja'), 'ja');
  assert.equal(normalizeAudioLanguage('fr'), 'unknown');
  assert.ok(getContentReviewFlags('Official Episode 1', 'Watch this AMV edit')
    .some((flag) => flag.includes('AMV')));
});

test('scans a channel uploads playlist and retrieves publication and duration metadata', async () => {
  const originalApiKey = process.env.YOUTUBE_API_KEY;
  const originalFetch = global.fetch;
  const requestedUrls = [];
  process.env.YOUTUBE_API_KEY = 'test-key';
  global.fetch = async (url) => {
    const parsedUrl = new URL(url);
    requestedUrls.push(parsedUrl);
    const endpoint = parsedUrl.pathname.split('/').pop();
    const responses = {
      channels: {
        items: [{
          snippet: { title: 'Authorized Channel' },
          contentDetails: { relatedPlaylists: { uploads: 'uploads-1' } },
        }],
      },
      playlists: {
        items: [{
          snippet: {
            title: 'Classroom of the Elite Episodes',
            description: 'Anime Title: [Classroom of the Elite]',
          },
        }],
      },
      playlistItems: {
        items: ['video-1', 'video-2', 'video-3', 'video-4'].map((videoId) => ({
          contentDetails: { videoId, videoPublishedAt: '2026-01-02T03:04:05Z' },
          snippet: { resourceId: { videoId } },
        })),
      },
      videos: {
        items: [
          {
            id: 'video-1',
            snippet: {
              title: 'Classroom of the Elite 4th Season - Episode 01 | Muse IN',
              description: 'Episode description',
              channelTitle: 'Authorized Channel',
              channelId: 'channel-1',
              publishedAt: '2026-01-02T03:04:05Z',
              defaultAudioLanguage: 'hi-IN',
              thumbnails: { high: { url: 'https://example.test/thumb.jpg' } },
            },
            contentDetails: { duration: 'PT23M10S' },
            status: { privacyStatus: 'public', uploadStatus: 'processed' },
          },
          {
            id: 'video-2',
            snippet: { title: 'Private upload' },
            contentDetails: { duration: 'PT23M' },
            status: { privacyStatus: 'private', uploadStatus: 'processed' },
          },
          {
            id: 'video-4',
            snippet: { title: 'Too short' },
            contentDetails: { duration: 'PT17M59S' },
            status: { privacyStatus: 'public', uploadStatus: 'processed' },
          },
        ],
      },
    };

    return { ok: true, status: 200, json: async () => responses[endpoint] };
  };

  try {
    const result = await fetchChannelUploads({ channelId: 'channel-1', maxResults: 50 });
    assert.deepEqual(requestedUrls.map((url) => url.pathname.split('/').pop()), [
      'channels',
      'playlists',
      'playlistItems',
      'videos',
    ]);
    assert.equal(requestedUrls[2].searchParams.get('maxResults'), '50');
    assert.equal(result.channelName, 'Authorized Channel');
    assert.equal(result.uploadsPlaylistId, 'uploads-1');
    assert.equal(result.playlistTitle, 'Classroom of the Elite Episodes');
    assert.equal(result.diagnostics.rawResultCount, 4);
    assert.equal(result.diagnostics.detailsCount, 3);
    assert.equal(result.diagnostics.durationPassCount, 1);
    assert.equal(result.diagnostics.durationRejectedCount, 1);
    assert.deepEqual(result.unavailableIds, ['video-2', 'video-3']);
    assert.equal(result.videos[0].videoId, 'video-1');
    assert.equal(result.videos[0].seasonNumber, 4);
    assert.equal(result.videos[0].episodeNumber, 1);
    assert.equal(result.videos[0].audioLanguage, 'hi');
    assert.equal(result.videos[0].durationSeconds, 1390);
    assert.equal(result.videos[0].publishedAt.toISOString(), '2026-01-02T03:04:05.000Z');
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = originalApiKey;
  }
});

test('searches enough YouTube candidates to survive episode filtering', async () => {
  const originalApiKey = process.env.YOUTUBE_API_KEY;
  const originalFetch = global.fetch;
  const requestedUrls = [];
  process.env.YOUTUBE_API_KEY = 'test-key';
  global.fetch = async (url) => {
    requestedUrls.push(new URL(url));
    if (url.includes('/search?')) {
      return {
        ok: true,
        json: async () => ({ items: [{ id: { videoId: 'video-1' }, snippet: {} }] }),
      };
    }

    return {
      ok: true,
      json: async () => ({
        items: [{
          id: 'video-1',
          contentDetails: { duration: 'PT23M' },
          snippet: {
            title: 'Classroom of the Elite 4th Season - Episode 01 | Muse IN',
            defaultAudioLanguage: 'hi-IN',
            publishedAt: '2026-01-02T03:04:05Z',
          },
        }],
      }),
    };
  };

  try {
    const result = await discoverVideoCandidates({ query: 'anime Hindi Dub' });

    assert.equal(requestedUrls[0].searchParams.get('maxResults'), '25');
    assert.equal(result.videos.length, 1);
    assert.equal(result.videos[0].videoId, 'video-1');
    assert.equal(result.videos[0].rejectionReason, '');
    assert.equal(result.videos[0].animeTitle, 'Classroom of the Elite');
    assert.equal(result.videos[0].seasonNumber, 4);
    assert.equal(result.videos[0].episodeNumber, 1);
    assert.equal(result.videos[0].audioLanguage, 'hi');
    assert.equal(result.diagnostics.rawResultCount, 1);
    assert.equal(result.diagnostics.detailsCount, 1);
    assert.equal(result.diagnostics.durationPassCount, 1);
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = originalApiKey;
  }
});

test('YouTube search results are upserted as pending video candidates', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousApiKey = process.env.YOUTUBE_API_KEY;
  const previousFetch = global.fetch;
  const previousUserFindById = User.findById;
  const previousVideoFindOne = Video.findOne;
  const previousVideoUpsert = Video.findOneAndUpdate;
  const previousChannelFind = AuthorizedChannel.find;
  const previousAnimeFind = Anime.find;
  const previousAnimeCreate = Anime.create;
  let savedFilter;
  let savedUpdate;
  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.YOUTUBE_API_KEY = 'test-youtube-key';
  User.findById = () => ({
    select: async () => ({
      _id: { toString: () => 'admin-id' },
      username: 'test-admin',
      email: 'admin@example.com',
      role: 'ADMIN',
    }),
  });
  Video.findOne = async () => null;
  Video.findOneAndUpdate = async (filter, update) => {
    savedFilter = filter;
    savedUpdate = update;
    return { ...update.$setOnInsert, ...update.$set };
  };
  AuthorizedChannel.find = async () => [];
  Anime.find = async () => [];
  Anime.create = async (record) => ({
    ...record,
    _id: 'draft-anime-id',
    seasons: [],
    availableLanguages: record.availableLanguages || [],
    save: async () => {},
  });
  global.fetch = async (url) => {
    const endpoint = new URL(url).pathname.split('/').pop();
    const responses = {
      search: {
        items: [{ id: { videoId: 'discovered-video' }, snippet: {} }],
      },
      videos: {
        items: [{
          id: 'discovered-video',
          contentDetails: { duration: 'PT23M' },
          snippet: {
            title: 'Anime episode',
            channelId: 'unverified-channel',
            channelTitle: 'Unverified channel',
          },
        }],
      },
    };
    return { ok: true, status: 200, json: async () => responses[endpoint] };
  };

  const app = express();
  app.use(express.json());
  app.use('/api/videos', videoRoutes);
  const server = app.listen(0);

  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const token = jwt.sign({ id: 'admin-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const response = await previousFetch(`http://127.0.0.1:${server.address().port}/api/videos/discover`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ animeName: 'Anime' }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.videos.length, 1);
    assert.equal(body.videos[0].videoId, 'discovered-video');
    assert.equal(body.sourceAllowListConfigured, false);
    assert.deepEqual(savedFilter, { videoId: 'discovered-video' });
    assert.equal(savedUpdate.$set.approved, false);
    assert.equal(savedUpdate.$set.approvalStatus, 'pending');
    assert.equal(savedUpdate.$set.status, 'pending_review');
  } finally {
    User.findById = previousUserFindById;
    Video.findOne = previousVideoFindOne;
    Video.findOneAndUpdate = previousVideoUpsert;
    AuthorizedChannel.find = previousChannelFind;
    Anime.find = previousAnimeFind;
    Anime.create = previousAnimeCreate;
    global.fetch = previousFetch;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    if (previousApiKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = previousApiKey;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('authorized administrators can correct metadata through the mounted PATCH route', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousUserFindById = User.findById;
  const previousVideoFindOne = Video.findOne;
  const previousAnimeFind = Anime.find;
  const previousAnimeCreate = Anime.create;
  let selectedUser = {
    _id: 'user-id',
    username: 'test-user',
    email: 'user@example.com',
    role: 'USER',
  };
  const video = {
    videoId: 'classroom-candidate',
    title: 'Untitled episode',
    description: 'Anime Title: [Classroom of the Elite]',
    thumbnailUrl: '',
    channelId: 'channel-1',
    channelTitle: 'Authorized Channel',
    audioLanguage: 'unknown',
    language: 'unknown',
    approved: false,
    approvalStatus: 'pending',
    publicationStatus: 'unpublished',
    status: 'pending_review',
    discoveryStatus: 'pending_review',
    async save() {},
  };
  let createdAnime;

  process.env.JWT_SECRET = 'test-jwt-secret';
  User.findById = () => ({ select: async () => selectedUser });
  Video.findOne = async () => video;
  Anime.find = async () => [];
  Anime.create = async (record) => {
    createdAnime = {
      ...record,
      _id: 'classroom-anime-id',
      seasons: [],
      availableLanguages: record.availableLanguages || [],
      async save() {},
    };
    return createdAnime;
  };

  const server = app.listen(0);

  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/discovery/candidates/classroom-candidate/metadata`;
    const payload = {
      animeTitle: 'Classroom of the Elite',
      seasonNumber: 2,
      episodeNumber: 3,
      language: 'hi',
    };
    const userToken = jwt.sign({ id: 'user-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const denied = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(denied.status, 403);

    selectedUser = {
      _id: 'admin-id',
      username: 'test-admin',
      email: 'admin@example.com',
      role: 'ADMIN',
    };
    const adminToken = jwt.sign({ id: 'admin-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const corrected = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await corrected.json();

    assert.equal(corrected.status, 200);
    assert.equal(video.animeTitle, 'Classroom of the Elite');
    assert.equal(video.seasonNumber, 2);
    assert.equal(video.episodeNumber, 3);
    assert.equal(createdAnime.publicationStatus, 'pending');
    assert.equal(createdAnime.seasons[0].episodes[0].approved, false);
    assert.equal(video.approvalStatus, 'pending');
    assert.equal(video.publicationStatus, 'unpublished');
    assert.equal(body.video.metadataConfidence, 'high');
  } finally {
    User.findById = previousUserFindById;
    Video.findOne = previousVideoFindOne;
    Anime.find = previousAnimeFind;
    Anime.create = previousAnimeCreate;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('video review reports exact channel blockers and approves only fully authorized reviewed candidates', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousStartSession = mongoose.startSession;
  const previousUserFindById = User.findById;
  const previousVideoFindOne = Video.findOne;
  const previousChannelFindOne = AuthorizedChannel.findOne;
  const previousAnimeFindOne = Anime.findOne;
  const previousAnimeFindById = Anime.findById;
  const previousAnimeFind = Anime.find;
  const previousAnimeCreate = Anime.create;
  const video = {
    videoId: 'review-video',
    title: 'Classroom episode',
    description: 'Episode description',
    channelId: 'channel-review',
    channelTitle: 'Review Channel',
    durationSeconds: 23 * 60,
    thumbnailUrl: '',
    audioLanguage: 'hi',
    approvalStatus: 'pending',
    approved: false,
    discoveryStatus: 'organized',
    publicationStatus: 'unpublished',
    status: 'pending_review',
    seasonNumber: 1,
    episodeNumber: 1,
    episodeTitle: 'Episode 1',
    animeTitle: 'Classroom of the Elite',
    async save() {},
  };
  const season = { seasonNumber: 1, episodeCount: 0, episodes: [] };
  const anime = {
    _id: 'review-anime-id',
    animeId: 'classroom-review',
    name: 'Classroom of the Elite',
    seasons: [season],
    availableLanguages: [],
    totalSeasons: 1,
    totalEpisodes: 0,
    publicationStatus: 'pending',
    verificationStatus: 'pending',
    discoveryStatus: 'organized',
    async save() {},
  };
  let selectedUser = {
    _id: 'admin-id',
    username: 'test-admin',
    email: 'admin@example.com',
    role: 'ADMIN',
  };
  let channel = {
    channelId: 'channel-review',
    active: false,
    rightsVerificationStatus: 'pending',
    permissionExpiresAt: new Date(Date.now() - 60_000),
    territory: '',
    permittedContent: '',
  };
  let animeExists = true;

  process.env.JWT_SECRET = 'test-jwt-secret';
  mongoose.startSession = async () => ({
    withTransaction: async (callback) => callback(),
    endSession: async () => {},
  });
  User.findById = () => ({ select: async () => selectedUser });
  Video.findOne = async () => video;
  AuthorizedChannel.findOne = async (filter) => {
    assert.equal(filter.channelId, 'channel-review');
    return channel;
  };
  Anime.findOne = async (filter) => {
    if (filter.animeId || filter['seasons.episodes.youtubeVideoId']) {
      return animeExists ? anime : null;
    }
    return anime;
  };
  Anime.findById = async () => anime;
  Anime.find = async () => [];
  Anime.create = async (record) => {
    anime.name = record.name;
    anime.animeId = record.animeId;
    anime.publicationStatus = record.publicationStatus;
    animeExists = true;
    return anime;
  };

  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/videos/review-video/review`;
    const token = jwt.sign({ id: 'admin-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    const reviewPayload = {
      action: 'approve',
      animeId: anime.animeId,
      seasonNumber: 1,
      episodeNumber: 1,
      language: 'hi',
      authorizationConfirmed: true,
      identityConfirmed: true,
      contentReviewed: true,
    };
    const unauthorized = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(reviewPayload),
    });
    const unauthorizedBody = await unauthorized.json();
    assert.equal(unauthorized.status, 403);
    assert.equal(unauthorizedBody.code, 'SOURCE_NOT_AUTHORIZED');
    assert.ok(unauthorizedBody.missingRequirements.some((item) => /inactive/.test(item)));
    assert.ok(unauthorizedBody.missingRequirements.some((item) => /rights are pending/.test(item)));
    assert.ok(unauthorizedBody.missingRequirements.some((item) => /expired/.test(item)));
    assert.ok(unauthorizedBody.missingRequirements.some((item) => /territory is missing/.test(item)));
    assert.equal(video.approved, false);

    channel = {
      channelId: 'channel-review',
      active: true,
      rightsVerificationStatus: 'verified',
      permissionExpiresAt: null,
      territory: 'India',
        permittedContent: 'Full episodes',
    };
    const unconfirmed = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...reviewPayload, contentReviewed: false }),
    });
    assert.equal(unconfirmed.status, 400);
    assert.equal(video.approved, false);

    animeExists = false;
    const approved = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(reviewPayload),
    });
    const approvedBody = await approved.json();
    assert.equal(approved.status, 200);
    assert.equal(approvedBody.video.approved, true);
    assert.equal(approvedBody.video.approvalStatus, 'approved');
    assert.equal(approvedBody.video.publicationStatus, 'published');
    assert.equal(approvedBody.video.animeTitle, anime.name);
    assert.match(anime.animeId, /^classroom-of-the-elite-/);
    assert.equal(approvedBody.video.authorizationConfirmed, true);
    assert.equal(approvedBody.video.contentReviewed, true);
    assert.equal(season.episodes.length, 1);
    assert.equal(season.episodes[0].youtubeVideoId, video.videoId);
    assert.equal(season.episodes[0].approvalStatus, 'approved');
    assert.equal(season.episodes[0].publicationStatus, 'published');

    const rejected = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'reject', rejectionReason: 'Rights withdrawn.' }),
    });
    const rejectedBody = await rejected.json();
    assert.equal(rejected.status, 200);
    assert.equal(rejectedBody.video.approvalStatus, 'rejected');
    assert.equal(rejectedBody.video.publicationStatus, 'unpublished');
    assert.equal(rejectedBody.video.approved, false);
    assert.equal(season.episodes[0].approvalStatus, 'rejected');
    assert.equal(season.episodes[0].publicationStatus, 'unpublished');
  } finally {
    mongoose.startSession = previousStartSession;
    User.findById = previousUserFindById;
    Video.findOne = previousVideoFindOne;
    AuthorizedChannel.findOne = previousChannelFindOne;
    Anime.findOne = previousAnimeFindOne;
    Anime.findById = previousAnimeFindById;
    Anime.find = previousAnimeFind;
    Anime.create = previousAnimeCreate;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('reports YouTube key errors without treating them as application auth failures', async () => {
  const originalApiKey = process.env.YOUTUBE_API_KEY;
  const originalFetch = global.fetch;
  process.env.YOUTUBE_API_KEY = 'test-key';
  global.fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({
      error: {
        message: 'The API key is invalid.',
        errors: [{ reason: 'keyInvalid' }],
      },
    }),
  });

  try {
    await assert.rejects(
      discoverVideoCandidates({ query: 'anime official episode', maxResults: 5 }),
      (error) => {
        assert.equal(error.reason, 'keyInvalid');
        assert.equal(error.upstreamStatus, 400);
        assert.equal(error.status, 502);
        assert.equal(error.message, 'The API key is invalid.');
        return true;
      }
    );
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = originalApiKey;
  }
});

test('reports a clear failed scan when no authorized channels are configured', async () => {
  const originalCreate = DiscoveryRun.create;
  const originalFind = AuthorizedChannel.find;
  let savedRun;
  DiscoveryRun.create = async () => ({
    _id: 'run-test',
    updateOne: async (update) => { savedRun = update.$set; },
  });
  AuthorizedChannel.find = () => ({ sort: async () => [] });

  try {
    const result = await runDiscoveryScan();
    assert.equal(result.status, 'failed');
    assert.equal(result.channelCount, 0);
    assert.match(result.message, /No active channels with verified, unexpired rights/);
    assert.match(savedRun.errorReason, /noAuthorizedChannels/);
  } finally {
    DiscoveryRun.create = originalCreate;
    AuthorizedChannel.find = originalFind;
  }
});

test('starts a discovery scan immediately instead of waiting for the scheduled interval', async () => {
  const originalCreate = DiscoveryRun.create;
  const originalFind = AuthorizedChannel.find;
  let resolveScanComplete;
  const scanComplete = new Promise((resolve) => { resolveScanComplete = resolve; });
  DiscoveryRun.create = async () => {
    return {
      _id: 'initial-run',
      updateOne: async () => { resolveScanComplete(); },
    };
  };
  AuthorizedChannel.find = () => ({ sort: async () => [] });

  const interval = scheduleDiscoveryScans();
  try {
    await scanComplete;
  } finally {
    clearInterval(interval);
    DiscoveryRun.create = originalCreate;
    AuthorizedChannel.find = originalFind;
  }
});

test('skips brand-new out-of-range candidates instead of storing them', async () => {
  const originalFind = Video.findOne;
  const originalFindOneAndUpdate = Video.findOneAndUpdate;
  const originalAnimeFind = Anime.find;
  const originalAnimeCreate = Anime.create;
  let upsertCalled = false;
  Video.findOne = async () => null;
  Anime.find = async () => [];
  Anime.create = async (record) => ({
    ...record,
    _id: 'draft-anime-id',
    seasons: [],
    availableLanguages: record.availableLanguages || [],
    save: async () => {},
  });
  Video.findOneAndUpdate = async () => {
    upsertCalled = true;
    return {};
  };

  try {
    const result = await saveCandidate({
      videoId: 'candidate-1',
      title: 'Anime Episode 1',
      description: '',
      thumbnailUrl: '',
      channelId: 'channel-1',
      channelTitle: 'Channel',
      audioLanguage: 'hi',
      durationSeconds: 5 * 60,
      durationStr: 'PT5M',
      durationPasses: false,
      rejectionReason: 'Duration is below 20 minutes',
      reviewFlags: [],
    }, {
      channelId: 'channel-1',
      channelName: 'Channel',
      rightsVerificationStatus: 'verified',
      active: true,
      permissionExpiresAt: null,
    });

    assert.equal(upsertCalled, false);
    assert.equal(result.skipped, true);
    assert.equal(result.rejected, true);
    assert.equal(result.video, null);
  } finally {
    Video.findOne = originalFind;
    Video.findOneAndUpdate = originalFindOneAndUpdate;
    Anime.find = originalAnimeFind;
    Anime.create = originalAnimeCreate;
  }
});

test('auto-publishes authorized episodes and prefers the Hindi dub for an episode slot', async () => {
  const previousVideoFindOne = Video.findOne;
  const previousVideoFindOneAndUpdate = Video.findOneAndUpdate;
  const previousVideoFind = Video.find;
  const previousVideoUpdateOne = Video.updateOne;
  const previousAnimeFind = Anime.find;
  const previousAnimeCreate = Anime.create;
  const anime = {
    _id: 'anime-blue-lock',
    animeId: 'blue-lock-test',
    name: 'BLUE LOCK',
    seasons: [],
    availableLanguages: [],
    totalSeasons: 0,
    totalEpisodes: 0,
    publicationStatus: 'pending',
    verificationStatus: 'pending',
    discoveryStatus: 'pending',
    async save() {},
  };
  const videosById = new Map();
  let replacedVideoUpdate = null;
  const channel = {
    channelId: 'channel-anione',
    channelName: 'Ani-One India',
    rightsVerificationStatus: 'verified',
    active: true,
    permissionExpiresAt: null,
  };
  const baseCandidate = {
    description: '',
    thumbnailUrl: '',
    channelId: 'channel-anione',
    channelTitle: 'Ani-One India',
    durationSeconds: 23.6 * 60,
    durationStr: 'PT23M36S',
    durationPasses: true,
    embeddable: true,
    reviewFlags: [],
  };

  Video.findOne = async (filter) => videosById.get(filter.videoId) || null;
  Video.findOneAndUpdate = async (filter, update) => {
    const next = {
      ...(videosById.get(filter.videoId) || {}),
      ...(update.$setOnInsert || {}),
      ...update.$set,
    };
    videosById.set(filter.videoId, next);
    return next;
  };
  Video.find = async () => [...videosById.values()];
  Video.updateOne = async (filter, update) => {
    replacedVideoUpdate = { filter, update };
    return { modifiedCount: 1 };
  };
  Anime.find = async () => [anime];
  Anime.create = async () => anime;

  try {
    const telugu = await saveCandidate({
      ...baseCandidate,
      videoId: 'telugu-ep15',
      title: '⟪TELUGU DUB⟫ ⟪BLUE LOCK⟫ Episode-15【Ani-One India】',
      audioLanguage: 'te',
    }, channel);
    const hindi = await saveCandidate({
      ...baseCandidate,
      videoId: 'hindi-ep15',
      title: '⟪HINDI DUB⟫ ⟪BLUE LOCK⟫ Episode-15【Ani-One India】',
      audioLanguage: 'hi',
    }, channel);

    assert.equal(telugu.published, true);
    assert.equal(hindi.published, true);
    assert.equal(anime.seasons[0].episodes.length, 1);
    assert.equal(anime.seasons[0].episodes[0].youtubeVideoId, 'hindi-ep15');
    assert.equal(anime.seasons[0].episodes[0].language, 'Hindi');
    assert.equal(anime.seasons[0].episodes[0].approved, true);
    assert.equal(anime.seasons[0].episodes[0].publicationStatus, 'published');
    assert.equal(anime.name, 'BLUE LOCK');
    assert.equal(anime.publicationStatus, 'published');
    assert.equal(videosById.get('hindi-ep15').approved, true);
    assert.equal(videosById.get('hindi-ep15').publicationStatus, 'published');
    assert.equal(videosById.get('hindi-ep15').status, 'available');
    assert.equal(replacedVideoUpdate.filter.videoId, 'telugu-ep15');
    assert.equal(replacedVideoUpdate.update.$set.publicationStatus, 'unpublished');
    assert.equal(replacedVideoUpdate.update.$set.approved, false);
  } finally {
    Video.findOne = previousVideoFindOne;
    Video.findOneAndUpdate = previousVideoFindOneAndUpdate;
    Video.find = previousVideoFind;
    Video.updateOne = previousVideoUpdateOne;
    Anime.find = previousAnimeFind;
    Anime.create = previousAnimeCreate;
  }
});

test('reprocessing relinks an approved video that is missing from its anime', async () => {
  const previousVideoFindOne = Video.findOne;
  const previousVideoFindOneAndUpdate = Video.findOneAndUpdate;
  const previousVideoFind = Video.find;
  const previousVideoUpdateOne = Video.updateOne;
  const previousAnimeFind = Anime.find;
  const previousAnimeFindById = Anime.findById;
  const previousAnimeCreate = Anime.create;

  const anime = {
    _id: 'anime-bleach',
    animeId: 'bleach-test',
    name: 'BLEACH: Thousand-Year Blood War',
    seasons: [{
      seasonNumber: 1,
      episodeCount: 1,
      episodes: [{
        episodeNumber: 49,
        youtubeVideoId: 'bleach-ep49',
        approved: true,
        approvalStatus: 'approved',
        verificationStatus: 'verified',
        publicationStatus: 'published',
        language: 'Japanese',
      }],
    }],
    availableLanguages: ['ja'],
    totalSeasons: 1,
    totalEpisodes: 1,
    publicationStatus: 'published',
    verificationStatus: 'verified',
    discoveryStatus: 'organized',
    async save() {},
  };
  const publishedVideo = {
    _id: 'video-bleach-50',
    videoId: 'bleach-ep50',
    title: '⟪BLEACH: Thousand-Year Blood War⟫ Episode-50 (EN Sub / JP Dub)【Ani-One India】',
    animeId: 'anime-bleach',
    animeTitle: 'BLEACH: Thousand-Year Blood War',
    seasonNumber: 1,
    episodeNumber: 50,
    audioLanguage: 'ja',
    durationSeconds: 23.2 * 60,
    approved: true,
    approvalStatus: 'approved',
    status: 'available',
    publicationStatus: 'published',
    thumbnailUrl: '',
    description: '',
  };
  const videosById = new Map([[publishedVideo.videoId, publishedVideo]]);
  let demotionUpdate = null;

  Video.findOne = async (filter) => videosById.get(filter.videoId) || null;
  Video.findOneAndUpdate = async (filter, update) => {
    const next = {
      ...(videosById.get(filter.videoId) || {}),
      ...(update.$setOnInsert || {}),
      ...update.$set,
    };
    videosById.set(filter.videoId, next);
    return next;
  };
  Video.find = async () => [...videosById.values()];
  Video.updateOne = async (filter, update) => {
    demotionUpdate = { filter, update };
    return { modifiedCount: 1 };
  };
  Anime.find = async () => [anime];
  Anime.findById = async () => anime;
  Anime.create = async () => anime;

  try {
    const result = await reprocessExistingVideo(publishedVideo, {
      channelId: 'channel-anione',
      channelName: 'Ani-One India',
      rightsVerificationStatus: 'verified',
      active: true,
      permissionExpiresAt: null,
    });

    const linkedEpisode = anime.seasons
      .flatMap((season) => season.episodes)
      .find((episode) => episode.episodeNumber === 50);
    assert.equal(result.published, true);
    assert.ok(linkedEpisode, 'episode 50 should be relinked into the anime');
    assert.equal(linkedEpisode.youtubeVideoId, 'bleach-ep50');
    assert.equal(linkedEpisode.approved, true);
    assert.equal(linkedEpisode.publicationStatus, 'published');
    assert.equal(demotionUpdate, null);
  } finally {
    Video.findOne = previousVideoFindOne;
    Video.findOneAndUpdate = previousVideoFindOneAndUpdate;
    Video.find = previousVideoFind;
    Video.updateOne = previousVideoUpdateOne;
    Anime.find = previousAnimeFind;
    Anime.findById = previousAnimeFindById;
    Anime.create = previousAnimeCreate;
  }
});

test('unpublishes a published video that cannot be linked to a catalogue episode', async () => {
  const previousVideoFindOne = Video.findOne;
  const previousVideoFindOneAndUpdate = Video.findOneAndUpdate;
  const previousVideoFind = Video.find;
  const previousVideoUpdateOne = Video.updateOne;
  const previousAnimeFind = Anime.find;
  const previousAnimeFindById = Anime.findById;
  const previousAnimeCreate = Anime.create;

  const anime = {
    _id: 'anime-bleach',
    animeId: 'bleach-test',
    name: 'BLEACH: Thousand-Year Blood War',
    seasons: [{
      seasonNumber: 1,
      episodeCount: 1,
      episodes: [{
        episodeNumber: 50,
        youtubeVideoId: 'other-ep50',
        approved: true,
        approvalStatus: 'approved',
        verificationStatus: 'verified',
        publicationStatus: 'published',
        language: 'Japanese',
      }],
    }],
    availableLanguages: ['ja'],
    totalSeasons: 1,
    totalEpisodes: 1,
    publicationStatus: 'published',
    verificationStatus: 'verified',
    discoveryStatus: 'organized',
    async save() {},
  };
  const publishedVideo = {
    _id: 'video-bleach-50',
    videoId: 'bleach-ep50',
    title: '⟪BLEACH: Thousand-Year Blood War⟫ Episode-50 (EN Sub / JP Dub)【Ani-One India】',
    animeId: 'anime-bleach',
    animeTitle: 'BLEACH: Thousand-Year Blood War',
    seasonNumber: 1,
    episodeNumber: 50,
    audioLanguage: 'ja',
    durationSeconds: 23.2 * 60,
    approved: true,
    approvalStatus: 'approved',
    status: 'available',
    publicationStatus: 'published',
    thumbnailUrl: '',
    description: '',
  };
  const videosById = new Map([[publishedVideo.videoId, publishedVideo]]);
  let demotionUpdate = null;

  Video.findOne = async (filter) => videosById.get(filter.videoId) || null;
  Video.findOneAndUpdate = async (filter, update) => {
    const next = {
      ...(videosById.get(filter.videoId) || {}),
      ...(update.$setOnInsert || {}),
      ...update.$set,
    };
    videosById.set(filter.videoId, next);
    return next;
  };
  Video.find = async () => [...videosById.values()];
  Video.updateOne = async (filter, update) => {
    demotionUpdate = { filter, update };
    return { modifiedCount: 1 };
  };
  Anime.find = async () => [anime];
  Anime.findById = async () => anime;
  Anime.create = async () => anime;

  try {
    const result = await reprocessExistingVideo(publishedVideo, {
      channelId: 'channel-anione',
      channelName: 'Ani-One India',
      rightsVerificationStatus: 'verified',
      active: true,
      permissionExpiresAt: null,
    });

    assert.equal(result.published, false);
    assert.ok(demotionUpdate, 'an unlinked published video must be demoted');
    assert.equal(demotionUpdate.filter._id, 'video-bleach-50');
    assert.equal(demotionUpdate.update.$set.publicationStatus, 'unpublished');
    assert.equal(demotionUpdate.update.$set.approved, false);
  } finally {
    Video.findOne = previousVideoFindOne;
    Video.findOneAndUpdate = previousVideoFindOneAndUpdate;
    Video.find = previousVideoFind;
    Video.updateOne = previousVideoUpdateOne;
    Anime.find = previousAnimeFind;
    Anime.findById = previousAnimeFindById;
    Anime.create = previousAnimeCreate;
  }
});
