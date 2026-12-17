const path = require('path');
try {
  const app = require(path.join(process.cwd(), 'server', 'index.js'));
  console.log('APP LOADED OK');
} catch (e) {
  console.error('LOAD FAIL:', e.message);
  console.error(e.stack);
  process.exit(1);
}
