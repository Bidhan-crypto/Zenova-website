import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canPlay,
  formatWatchDate,
  getAnimeDescription,
  getBackdropUrl,
  getContinueWatching,
  getEpisodeCount,
  getEpisodeLabel,
  getFirstEpisode,
  getFlatEpisodes,
  getPosterUrl,
  getPublicSeasons,
  getSeasonCount,
  getWatchPath,
  hasPlayableEpisodeRef,
  languageLabel,
  languageLabels,
  resolvePlaybackSource,
} from './anime.js';

const sampleAnime = {
  animeId: 'sample-anime',
  name: 'Sample Anime',
  description: '',
  availableLanguages: ['hi', 'ja'],
  seasons: [
    {
      seasonNumber: 2,
      episodes: [
        { episodeNumber: 2, youtubeVideoId: 'v22' },
        { episodeNumber: 1, youtubeVideoId: 'v21' },
        { episodeNumber: 3, youtubeVideoId: '' },
      ],
    },
    {
      seasonNumber: 1,
      episodes: [
        { episodeNumber: 2, youtubeVideoId: 'v12' },
        { episodeNumber: 1, youtubeVideoId: 'v11' },
      ],
    },
    {
      seasonNumber: 3,
      episodes: [{ episodeNumber: 1, youtubeVideoId: '' }],
    },
  ],
};

test('language helpers normalize known codes and deduplicate labels', () => {
  assert.equal(languageLabel('hi'), 'Hindi');
  assert.equal(languageLabel('JA'), 'Japanese');
  assert.equal(languageLabel('unknown'), '');
  assert.equal(languageLabel(''), '');
  assert.equal(languageLabel('custom'), 'custom');
  assert.deepEqual(languageLabels(['hi', 'HI', 'ja', 'xx', 'en']), ['Hindi', 'Japanese', 'xx', 'English']);
  assert.deepEqual(languageLabels(null), []);
});

test('getPublicSeasons sorts seasons, sorts episodes and drops episodes without a video', () => {
  const seasons = getPublicSeasons(sampleAnime);
  assert.deepEqual(seasons.map((season) => season.seasonNumber), [1, 2]);
  assert.deepEqual(seasons[0].episodes.map((episode) => episode.episodeNumber), [1, 2]);
  assert.deepEqual(seasons[1].episodes.map((episode) => episode.episodeNumber), [1, 2]);
  assert.ok(seasons.every((season) => season.episodes.every((episode) => episode.youtubeVideoId)));
});

test('getFlatEpisodes annotates episodes with their season and preserves order', () => {
  const flat = getFlatEpisodes(getPublicSeasons(sampleAnime));
  assert.deepEqual(
    flat.map((episode) => `${episode.seasonNumber}-${episode.episodeNumber}`),
    ['1-1', '1-2', '2-1', '2-2']
  );
  assert.deepEqual(getFirstEpisode(sampleAnime), flat[0]);
  assert.equal(getFirstEpisode({ seasons: [] }), null);
});

test('episode and season counts prefer summary fields and fall back to public episodes', () => {
  assert.equal(getEpisodeCount({ episodeCount: 12, totalEpisodes: 99, seasons: sampleAnime.seasons }), 12);
  assert.equal(getEpisodeCount({ totalEpisodes: 24, seasons: sampleAnime.seasons }), 24);
  assert.equal(getEpisodeCount(sampleAnime), 4);
  assert.equal(getSeasonCount({ seasonCount: 3, totalSeasons: 9, seasons: sampleAnime.seasons }), 3);
  assert.equal(getSeasonCount({ totalSeasons: 2, seasons: sampleAnime.seasons }), 2);
  assert.equal(getSeasonCount(sampleAnime), 2);
});

test('getAnimeDescription keeps real copy and builds a factual fallback otherwise', () => {
  assert.equal(getAnimeDescription({ ...sampleAnime, description: '  Real synopsis.  ' }), 'Real synopsis.');
  const fallback = getAnimeDescription(sampleAnime);
  assert.match(fallback, /Sample Anime/);
  assert.match(fallback, /Hindi and Japanese/);
  assert.match(fallback, /4 episodes available now/);
  const empty = getAnimeDescription({ name: 'Empty Show', availableLanguages: [], seasons: [] });
  assert.match(empty, /Episodes are added as they are approved/);
});

test('episode labels use real titles, fall back to numbers and truncate long titles', () => {
  assert.equal(getEpisodeLabel({ episodeNumber: 4, title: '' }), 'Episode 4');
  assert.equal(getEpisodeLabel({ episodeNumber: 4, title: '  The Beginning  ' }), 'The Beginning');
  const longTitle = 'A'.repeat(120);
  const label = getEpisodeLabel({ episodeNumber: 1, title: longTitle });
  assert.equal(label.length, 82);
  assert.ok(label.endsWith('...'));
});

test('poster and backdrop helpers pick real artwork fields in priority order', () => {
  const anime = { posterUrl: 'poster.jpg', thumbnailUrl: 'thumb.jpg', bannerUrl: 'banner.jpg' };
  assert.equal(getPosterUrl(anime), 'poster.jpg');
  assert.equal(getPosterUrl({ thumbnailUrl: 'thumb.jpg' }), 'thumb.jpg');
  assert.equal(getPosterUrl({}), '');
  assert.equal(getBackdropUrl(anime), 'banner.jpg');
  assert.equal(getBackdropUrl({ thumbnailUrl: 'thumb.jpg' }), 'thumb.jpg');
  assert.equal(getBackdropUrl({ posterUrl: 'poster.jpg' }), 'poster.jpg');
  assert.equal(getBackdropUrl(null), '');
});

test('getWatchPath builds episode URLs and rejects incomplete input', () => {
  assert.equal(getWatchPath('sample-anime', { seasonNumber: 2, episodeNumber: 5 }), '/watch/sample-anime/2/5');
  assert.equal(getWatchPath('sample-anime', { season: 1, episodeNumber: 3 }), '/watch/sample-anime/1/3');
  assert.equal(getWatchPath('anime with spaces', { seasonNumber: '02', episodeNumber: '05' }), '/watch/anime%20with%20spaces/2/5');
  assert.equal(getWatchPath('sample-anime', { episodeNumber: 3 }), null);
  assert.equal(getWatchPath('sample-anime', { seasonNumber: 1, episodeNumber: 0 }), null);
  assert.equal(getWatchPath('', { seasonNumber: 1, episodeNumber: 1 }), null);
  assert.equal(getWatchPath('sample-anime', null), null);
});

test('formatWatchDate returns friendly recent labels and ignores invalid values', () => {
  assert.equal(formatWatchDate(''), '');
  assert.equal(formatWatchDate('not-a-date'), '');
  assert.equal(formatWatchDate(new Date().toISOString()), 'Just now');
  assert.equal(formatWatchDate(new Date(Date.now() - 5 * 60 * 1000).toISOString()), '5m ago');
  assert.equal(formatWatchDate(new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()), '3h ago');
  assert.equal(formatWatchDate(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()), '2d ago');
});

test('getContinueWatching keeps one entry per anime using the most recent episode', () => {
  const olderSameAnime = {
    animeId: { animeId: 'a', name: 'Anime A' },
    seasonNumber: 1,
    episodeNumber: 1,
    watchedAt: '2026-12-10T10:00:00.000Z',
  };
  const newerSameAnime = {
    animeId: { animeId: 'a', name: 'Anime A' },
    seasonNumber: 1,
    episodeNumber: 3,
    watchedAt: '2026-12-12T10:00:00.000Z',
  };
  const olderAnimeB = {
    animeId: { animeId: 'b', name: 'Anime B' },
    seasonNumber: 2,
    episodeNumber: 4,
    watchedAt: '2026-12-11T10:00:00.000Z',
  };
  const newerAnimeB = {
    animeId: { animeId: 'b', name: 'Anime B' },
    seasonNumber: 2,
    episodeNumber: 5,
    watchedAt: '2026-12-13T10:00:00.000Z',
  };
  const invalidEntries = [
    null,
    {},
    { seasonNumber: 1, episodeNumber: 1 },
    { animeId: 'not-an-object', seasonNumber: 1, episodeNumber: 1 },
    { animeId: { name: 'Missing ID' }, seasonNumber: 1, episodeNumber: 1 },
  ];

  const result = getContinueWatching([
    olderSameAnime,
    invalidEntries[0],
    olderAnimeB,
    newerSameAnime,
    invalidEntries[1],
    invalidEntries[2],
    invalidEntries[3],
    invalidEntries[4],
    newerAnimeB,
  ]);

  assert.equal(result.length, 2);
  assert.deepEqual(result.map((entry) => entry.anime.animeId), ['b', 'a']);
  assert.equal(result[0].episodeNumber, 5);
  assert.equal(result[1].episodeNumber, 3);
  assert.deepEqual(getContinueWatching([]), []);
  assert.deepEqual(getContinueWatching(undefined), []);
});

test('getPublicSeasons keeps Facebook imports and drops reference-less episodes', () => {
  const anime = {
    seasons: [
      {
        seasonNumber: 1,
        episodes: [
          { episodeNumber: 2, provider: 'facebook', externalVideoId: '123456789' },
          { episodeNumber: 1, provider: 'facebook', externalVideoId: '' },
          { episodeNumber: 3, provider: 'youtube', youtubeVideoId: 'abc123XYZ_-' },
          { episodeNumber: 4, provider: 'facebook' },
        ],
      },
    ],
  };
  const seasons = getPublicSeasons(anime);
  assert.equal(seasons.length, 1);
  assert.deepEqual(seasons[0].episodes.map((episode) => episode.episodeNumber), [2, 3]);
});

test('resolvePlaybackSource keeps YouTube and Facebook on their official embeds', () => {
  const youtube = resolvePlaybackSource({ provider: 'youtube', youtubeVideoId: 'abc123XYZ_-' });
  assert.equal(youtube.kind, 'youtube');
  assert.match(youtube.embedUrl, /^https:\/\/www\.youtube\.com\/embed\/abc123XYZ_-/);
  assert.equal(youtube.watchUrl, 'https://www.youtube.com/watch?v=abc123XYZ_-');

  const fromUrl = resolvePlaybackSource({
    provider: 'youtube',
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  });
  assert.equal(fromUrl.kind, 'youtube');
  assert.equal(fromUrl.videoId, 'dQw4w9WgXcQ');

  const missing = resolvePlaybackSource({ provider: 'youtube', sourceUrl: 'https://cdn.example.com/ep1.mp4' });
  assert.equal(missing.kind, 'unsupported');

  const facebook = resolvePlaybackSource({ provider: 'facebook', externalVideoId: '4811801012477628' });
  assert.equal(facebook.kind, 'facebook');
  assert.ok(facebook.embedUrl.startsWith('https://www.facebook.com/plugins/video.php?href='));
  assert.ok(facebook.embedUrl.includes(encodeURIComponent('https://www.facebook.com/watch/?v=4811801012477628')));

  const pluginReference = 'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Fwatch%2F%3Fv%3D123&show_text=false';
  const fromReference = resolvePlaybackSource({
    provider: 'facebook',
    externalVideoId: '123',
    embedReference: pluginReference,
  });
  assert.equal(fromReference.kind, 'facebook');
  assert.equal(fromReference.embedUrl, pluginReference);

  const invalidFacebook = resolvePlaybackSource({ provider: 'facebook', embedReference: 'https://evil.example/plugins/video.php' });
  assert.equal(invalidFacebook.kind, 'unsupported');
});

test('resolvePlaybackSource supports only authorized HTTPS external watch embeds', () => {
  const external = resolvePlaybackSource({
    provider: 'external',
    sourceUrl: 'https://authorized.example/watch/anime?ep=1',
    embedReference: 'https://authorized.example/watch/anime?ep=1',
  });
  assert.equal(external.kind, 'external');
  assert.equal(external.embedUrl, 'https://authorized.example/watch/anime?ep=1');

  const rejected = resolvePlaybackSource({
    provider: 'external',
    sourceUrl: 'http://authorized.example/watch/anime',
    embedReference: '',
  });
  assert.equal(rejected.kind, 'unsupported');
});

test('resolvePlaybackSource sends only validated direct HTTPS media URLs to the HTML5 player', () => {
  const mp4 = resolvePlaybackSource({
    provider: 'direct',
    videoUrl: 'https://media.example.com/videos/episode-1.mp4',
  });
  assert.deepEqual(mp4, {
    kind: 'html5',
    url: 'https://media.example.com/videos/episode-1.mp4',
    mediaType: 'progressive',
  });

  const hls = resolvePlaybackSource({
    provider: 'direct',
    sourceUrl: 'https://media.example.com/live/playlist.m3u8',
  });
  assert.equal(hls.kind, 'html5');
  assert.equal(hls.mediaType, 'hls');

  const extensionless = resolvePlaybackSource({
    provider: 'direct',
    directVideoUrl: 'https://stream.example.com/stream/abc123',
  });
  assert.equal(extensionless.kind, 'html5');
  assert.equal(extensionless.url, 'https://stream.example.com/stream/abc123');

  const rejected = [
    { provider: 'direct', videoUrl: 'http://media.example.com/episode-1.mp4' },
    { provider: 'direct', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    { provider: 'direct', videoUrl: 'https://vimeo.com/123456' },
    { provider: 'direct', videoUrl: 'https://media.example.com/embed/episode-1' },
    { provider: 'direct', videoUrl: 'https://user:pass@media.example.com/episode-1.mp4' },
    { provider: 'direct', videoUrl: 'https://media.example.com/episode-1.html' },
    { provider: 'direct' },
  ];
  for (const episode of rejected) {
    assert.equal(resolvePlaybackSource(episode).kind, 'unsupported', JSON.stringify(episode));
  }

  const legacy = resolvePlaybackSource({ videoUrl: 'https://media.example.com/legacy.webm' });
  assert.equal(legacy.kind, 'html5');
  assert.equal(legacy.mediaType, 'progressive');

  const directEpisode = {
    episodeNumber: 1,
    provider: 'direct',
    sourceUrl: 'https://media.example.com/episode-1.mp4',
  };
  assert.equal(canPlay(directEpisode), true);
  assert.equal(hasPlayableEpisodeRef(directEpisode), true);
  assert.equal(getPublicSeasons({ seasons: [{ seasonNumber: 1, episodes: [directEpisode] }] }).length, 1);
  assert.equal(canPlay({ provider: 'direct', sourceUrl: 'javascript:alert(1)' }), false);
});
