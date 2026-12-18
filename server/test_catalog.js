const test = require('node:test');
const assert = require('node:assert/strict');
const {
  summarizeAnime,
  isPublicEpisode,
  getApprovedEpisodeFilter,
  normalizeDirectVideoUrl,
} = require('./services/publicCatalog');

const AUTHORIZED_CHANNEL = 'authorized-channel';

function episode(overrides = {}) {
  return {
    episodeNumber: 1,
    title: 'Episode',
    youtubeVideoId: 'video-id',
    approved: true,
    approvalStatus: 'approved',
    verificationStatus: 'verified',
    publicationStatus: 'published',
    channelId: AUTHORIZED_CHANNEL,
    ...overrides,
  };
}

test('summarizeAnime groups episodes by season, filters private episodes and sorts everything', () => {
  const anime = {
    animeId: 'attack-on-titan',
    name: 'Attack on Titan',
    posterUrl: 'poster.jpg',
    bannerUrl: 'banner.jpg',
    availableLanguages: ['hi', 'ja'],
    genres: ['Action', 'Drama'],
    seasons: [
      {
        seasonNumber: 2,
        episodes: [
          episode({ episodeNumber: 3, title: 'S2 E3' }),
          episode({ episodeNumber: 1, title: 'S2 E1' }),
          episode({ episodeNumber: 2, title: 'Private', verificationStatus: 'pending' }),
        ],
      },
      {
        seasonNumber: 1,
        episodes: [
          episode({ episodeNumber: 2, title: 'S1 E2' }),
          episode({ episodeNumber: 1, title: 'S1 E1' }),
          episode({ episodeNumber: 3, title: 'Wrong channel', channelId: 'other-channel' }),
        ],
      },
    ],
  };

  const summary = summarizeAnime(anime, new Set([AUTHORIZED_CHANNEL]));

  assert.equal(summary.animeId, 'attack-on-titan');
  assert.equal(summary.seasonCount, 2);
  assert.equal(summary.episodeCount, 4);
  assert.deepEqual(
    summary.firstEpisode,
    {
      episodeNumber: 1,
      title: 'S1 E1',
      youtubeVideoId: 'video-id',
      provider: 'youtube',
      externalVideoId: 'video-id',
      sourceUrl: '',
      embedReference: '',
      language: '',
      thumbnailUrl: '',
      publishedAt: null,
      seasonNumber: 1,
    }
  );
  assert.equal(summary.episodeCount, 4, 'episode count counts only public episodes once');
});

test('summarizeAnime never produces duplicate collections for one anime document', () => {
  const anime = {
    animeId: 'classroom-of-the-elite',
    name: 'Classroom of the Elite',
    availableLanguages: ['hi'],
    genres: ['Drama'],
    seasons: [
      {
        seasonNumber: 4,
        episodes: [
          episode({ episodeNumber: 14, title: 'S4 E14' }),
          episode({ episodeNumber: 13, title: 'S4 E13' }),
        ],
      },
    ],
  };

  const summary = summarizeAnime(anime, new Set([AUTHORIZED_CHANNEL]));

  assert.equal(summary.animeId, 'classroom-of-the-elite');
  assert.equal(summary.episodeCount, 2);
  assert.equal(summary.seasonCount, 1);
  assert.equal(summary.firstEpisode.episodeNumber, 13);
});

test('Facebook playback is unverified unless an admin explicitly confirmed it', () => {
  const summary = summarizeAnime({
    animeId: 'facebook-playback',
    name: 'Facebook Playback',
    seasons: [{
      seasonNumber: 1,
      episodes: [
        episode({
          provider: 'facebook',
          externalVideoId: 'legacy-video',
          playbackStatus: 'available',
          playbackConfirmed: false,
          authorizationConfirmed: true,
          importedBy: 'admin-id',
        }),
        episode({
          episodeNumber: 2,
          provider: 'facebook',
          externalVideoId: 'confirmed-video',
          playbackStatus: 'available',
          playbackConfirmed: true,
          authorizationConfirmed: true,
          importedBy: 'admin-id',
        }),
      ],
    }],
  }, new Set());

  assert.equal(summary.firstEpisode.playbackStatus, 'unknown');
  assert.equal(summary.firstEpisode.playbackConfirmed, false);
  assert.equal(summary.latestEpisode.playbackStatus, 'available');
  assert.equal(summary.latestEpisode.playbackConfirmed, true);
});

test('summarizeAnime omits budget fields while keeping collection metadata', () => {
  const summary = summarizeAnime({
    animeId: 'test-anime',
    name: 'Test Anime',
    posterUrl: 'poster.jpg',
    bannerUrl: 'banner.jpg',
    availableLanguages: ['hi'],
    genres: ['Comedy'],
    seasons: [{ seasonNumber: 1, episodes: [episode()] }],
  }, new Set([AUTHORIZED_CHANNEL]));

  assert.deepEqual(Object.keys(summary).sort(), [
    'animeId',
    'availableLanguages',
    'bannerUrl',
    'createdAt',
    'description',
    'episodeCount',
    'firstEpisode',
    'genres',
    'japaneseTitle',
    'latestEpisodeAt',
    'name',
    'popularity',
    'posterUrl',
    'releaseYear',
    'seasonCount',
    'status',
    'updatedAt',
    'views',
  ]);
  assert.equal(summary.seasons, undefined, 'full episode arrays are not sent to the homepage');
});

test('direct-stream episodes are public only when authorized and use a validated HTTPS media URL', () => {
  const base = {
    approved: true,
    approvalStatus: 'approved',
    verificationStatus: 'verified',
    publicationStatus: 'published',
    provider: 'direct',
    sourceUrl: 'https://media.example.com/videos/episode-1.mp4',
  };
  assert.equal(isPublicEpisode({ ...base, authorizationConfirmed: true, importedBy: 'admin-id' }, new Set()), true);
  assert.equal(isPublicEpisode(base, new Set()), false);
  assert.equal(isPublicEpisode({ ...base, authorizationConfirmed: true, importedBy: 'admin-id', sourceUrl: 'http://media.example.com/ep1.mp4' }, new Set()), false);
  assert.equal(isPublicEpisode({ ...base, authorizationConfirmed: true, importedBy: 'admin-id', sourceUrl: 'https://www.youtube.com/watch?v=abc' }, new Set()), false);

  const filter = getApprovedEpisodeFilter([]);
  const importerBranch = filter.$or.find((branch) => branch.authorizationConfirmed === true);
  assert.ok(importerBranch.$or.some((branch) => branch.provider === 'direct'));

  assert.equal(normalizeDirectVideoUrl('https://media.example.com/ep1.mp4'), 'https://media.example.com/ep1.mp4');
  assert.equal(normalizeDirectVideoUrl('https://media.example.com/ep1.m3u8'), 'https://media.example.com/ep1.m3u8');
  assert.equal(normalizeDirectVideoUrl('https://media.example.com/ep1.html'), '');
  assert.equal(normalizeDirectVideoUrl('http://media.example.com/ep1.mp4'), '');

  const summary = summarizeAnime({
    animeId: 'direct-anime',
    name: 'Direct Anime',
    seasons: [{
      seasonNumber: 1,
      episodes: [{ ...base, episodeNumber: 1, videoUrl: base.sourceUrl, authorizationConfirmed: true, importedBy: 'admin-id' }],
    }],
  }, new Set());
  assert.equal(summary.episodeCount, 1);
  assert.equal(summary.firstEpisode.provider, 'direct');
  assert.equal(summary.firstEpisode.sourceUrl, base.sourceUrl);
});
