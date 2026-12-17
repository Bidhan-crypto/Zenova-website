const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
require('dotenv').config({
  path: [path.join(__dirname, '.env'), path.join(__dirname, '..', '.env')],
});

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const { reconcileSuperadminRoles } = require('./services/superadmin');
// Register the new models (external metadata cache and catalog sync runs).
require('./models/externalAnimeModel');
require('./models/catalogSyncModel');
const app = express();

// Simple gzip/deflate compression for compressible responses.
// Uses asynchronous zlib so compressing large catalogue responses never
// blocks the Node.js event loop. Keeps payloads small without adding a dependency.
function compress(req, res, next) {
  const send = res.send;
  let compressionPending = false;

  res.send = function (body) {
    if (compressionPending) return this;
    const type = res.get('Content-Type') || '';
    const compressible =
      /^(application\/json|application\/javascript|text\/css|text\/html|text\/plain|image\/svg\+xml)/.test(
        type,
      );
    const hasBody = typeof body === 'string' || Buffer.isBuffer(body);
    const raw = hasBody
      ? (Buffer.isBuffer(body) ? body : Buffer.from(body))
      : null;

    if (
      compressible
      && raw
      && raw.length > 512
      && !res.get('Content-Encoding')
      && req.method !== 'HEAD'
    ) {
      const encoding = (req.headers['accept-encoding'] || '').toLowerCase();
      const method = encoding.includes('br')
        ? 'brotliCompress'
        : encoding.includes('gzip')
          ? 'gzip'
          : encoding.includes('deflate')
            ? 'deflate'
            : null;
      const headerValue = method === 'brotliCompress' ? 'br' : method;
      if (method) {
        compressionPending = true;
        res.set('Content-Encoding', headerValue);
        res.set('Vary', 'Accept-Encoding');
        res.removeHeader('Content-Length');
        zlib[method](raw, (error, compressed) => {
          compressionPending = false;
          if (error) {
            res.removeHeader('Content-Encoding');
            return send.call(res, body);
          }
          return send.call(res, compressed);
        });
        return this;
      }
    }
    return send.call(this, body);
  };
  next();
}

app.use(compress);
app.use(helmet());
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:5173',
  ...(process.env.CLIENT_URL || '').split(','),
].map((origin) => origin.trim()).filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error('Origin is not allowed by CORS'));
  },
}));
// Batch import and catalogue payloads can exceed Express's default 100kb limit.
app.use(express.json({ limit: '1mb' }));

// Request log: method + path only. The query string is omitted on purpose so
// that API keys or other secrets in a URL are never written to the console.
app.use((req, res, next) => {
  res.on('finish', () => {
    console.log(`[req] ${req.method} ${req.path} -> ${res.statusCode}`);
  });
  next();
});

// Cache-control: only unauthenticated public catalogue reads are cacheable by
// shared caches. Admin, importer, discovery and per-user responses (including
// authenticated catalogue requests) must never be stored by proxies or the
// browser's shared HTTP cache.
function isPublicCacheableApiRequest(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (req.headers.authorization) return false;
  const path = req.path;
  if (!path.startsWith('/api/anime')) return false;
  if (path === '/api/anime/admin' || path.startsWith('/api/anime/admin/')) return false;
  return true;
}

app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) return next();
  const originalSend = res.send;
  res.send = function (body) {
    if (!res.get('Cache-Control')) {
      const isPublicSuccess = isPublicCacheableApiRequest(req)
        && res.statusCode >= 200
        && res.statusCode < 400;
      res.set(
        'Cache-Control',
        isPublicSuccess
          ? 'public, max-age=60, stale-while-revalidate=120'
          : 'private, no-store, no-cache, must-revalidate',
      );
    }
    return originalSend.call(this, body);
  };
  next();
});

// Validate required environment variables
const requiredEnvVars = ['MONGODB_URI', 'JWT_SECRET'];
const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);

// ===== API ROUTES =====

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Zenova API is running' });
});

// ===== User Routes =====
const userRoutes = require('./routes/user');
app.use('/api/users', userRoutes);

// ===== Anime Routes =====
const animeRoutes = require('./routes/anime');
app.use('/api/anime', animeRoutes);

// ===== Video Routes =====
const videoRoutes = require('./routes/video');
app.use('/api/videos', videoRoutes);

// ===== YouTube Discovery Routes =====
const discoveryRoutes = require('./routes/discovery');
app.use('/api/discovery', discoveryRoutes);

// ===== Video Importer Routes =====
const videoImportRoutes = require('./routes/videoImport');
app.use('/api/video-import', videoImportRoutes);

// ===== Admin Routes =====
const adminRoutes = require('./routes/admin');
app.use('/api/admin', adminRoutes);

// ===== Frontend (serve the built SPA so direct loads and refreshes work) =====
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist, { index: false }));

// Any non-API GET that is not a static asset resolves to the SPA shell so
// React Router can handle paths such as /admin/discovery. This is a plain
// middleware because Express 5's path-to-regexp rejects the bare '*' route.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path.startsWith('/api/')) return next();
  const indexFile = path.join(clientDist, 'index.html');
  if (!fs.existsSync(indexFile)) {
    return res.status(404).send('Frontend build not found. Run `npm run build` to create client/dist.');
  }
  return res.sendFile(indexFile);
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(`${req.method} ${req.path}: ${err.message}`);
  if (res.headersSent) return next(err);
  if (req.path.startsWith('/api/')) {
    res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request body is too large.' });
  }
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ message: 'Request body contains invalid JSON.' });
  }
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
    ? err.status
    : 500;
  return res.status(status).json({
    message: status === 500 ? 'Something went wrong!' : (err.message || 'Request failed.'),
  });
});

const PORT = process.env.PORT || 5000;

async function startServer() {
  if (missingVars.length > 0) {
    throw new Error(`Missing required environment variables: ${missingVars.join(', ')}`);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log('Connected to MongoDB Atlas');
  const roleChanges = await reconcileSuperadminRoles();
  console.log(`Superadmin roles reconciled (${roleChanges.demotedCount} role record(s) reset).`);

  return app.listen(PORT, () => {
    console.log(`Zenova Backend running on port ${PORT}`);
    require('./services/discovery').scheduleDiscoveryScans();
    require('./services/catalogSync').scheduleBackgroundSync();
    // Metadata backfill is intentionally NOT run on startup: it iterates every
    // anime record and calls external providers. Run it manually via
    // `npm run reprocess:video-metadata` when needed.
    if (!process.env.YOUTUBE_API_KEY) {
      console.warn('YouTube discovery is unavailable: YOUTUBE_API_KEY is not configured');
    }
    if (!process.env.ANILIST_API_KEY) {
      console.warn('AniList is used without an API key (public rate limits apply).');
    }
  });
}

module.exports = app;
module.exports.startServer = startServer;

if (require.main === module) {
  startServer().catch((error) => {
    console.error(`Zenova startup failed: ${error.message}`);
    process.exit(1);
  });
}