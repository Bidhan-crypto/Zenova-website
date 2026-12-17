const fs = require('fs');
const t = fs.readFileSync('tmp_integration_out.txt', 'utf8');
console.log(t);
