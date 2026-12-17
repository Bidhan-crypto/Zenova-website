const app = require('./server/index.js');

if (require.main === module) {
  app.startServer().catch((error) => {
    console.error(`Zenova startup failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = app;
