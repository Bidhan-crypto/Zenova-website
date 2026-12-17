const path = require('path');
process.env.PORT = '5596';

async function main() {
  const app = require(path.join(process.cwd(), 'server', 'index.js'));
  await app.startServer();
  const BASE = path.join(process.cwd(), 'server');
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch('http://localhost:5596/api/health'); if (r.ok) break; } catch (e) { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const r = await fetch('http://localhost:5596/api/anime?limit=100');
  const body = await r.json();
  const names = (body.anime || []).map((a) => a.name || a.animeId);
  console.log('LOCAL NAMES: ' + JSON.stringify(names));
  process.exit(0);
}
main().catch((e) => { console.error('ERR', e); process.exit(1); });
