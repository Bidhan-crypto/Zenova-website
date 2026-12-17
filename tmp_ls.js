const fs = require('fs');
const path = 'client/node_modules/.bin/';
if (!fs.existsSync(path)) { console.log('no bin dir'); process.exit(0); }
console.log(fs.readdirSync(path).join('\n'));
