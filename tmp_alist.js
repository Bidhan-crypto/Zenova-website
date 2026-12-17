const path = require('path');
async function main() {
  const anilist = require(path.join(process.cwd(), 'server', 'services', 'anilistClient.js'));
  const media = await anilist.getById(20);
  console.log('keys:', Object.keys(media || {}));
  console.log('cover:', media?.coverImage);
  console.log('banner:', media?.bannerImage);
  console.log('genres:', media?.genres);
  console.log('score:', media?.averageScore, media?.meanScore, media?.popularity, media?.episodes, media?.seasonYear, media?.status, media?.format, media?.synonyms);
}
main();
