const { execFileSync } = require('child_process');
const files = [
  'server/routes/anime.js',
  'server/routes/video.js',
  'server/models/externalAnimeModel.js',
  'server/models/animeModel.js',
  'server/models/catalogSyncModel.js',
  'server/services/availability.js',
  'server/services/providerHttp.js',
  'server/services/anilistClient.js',
  'server/services/jikanClient.js',
  'server/services/externalAnimeService.js',
  'server/services/catalogSync.js',
  'server/services/metadataBackfill.js',
  'server/index.js',
];
for (const file of files) {
  try {
    execFileSync('node', ['--check', file], { stdio: 'pipe' });
    console.log('OK  ', file);
  } catch (e) {
    console.log('FAIL', file, e.stdout && e.stdout.toString(), e.stderr && e.stderr.toString());
  }
}
