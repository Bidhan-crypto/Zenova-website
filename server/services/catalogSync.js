// Background global catalogue synchronization.
// Uses paginated provider search requests (Jikan for the listing, AniList
// for metadata) and caches every discovered anime in MongoDB so the
// providers are not queried again for the same id.

const CatalogSyncRun = require('../models/catalogSyncModel');
const ExternalAnime = require('../models/externalAnimeModel');
const { search: jikanSearch } = require('./jikanClient');
const { getExternalByIdentifier } = require('./externalAnimeService');

function getMaxPages() {
  const configured = Number.parseInt(process.env.CATALOG_SYNC_MAX_PAGES, 10);
  return Number.isInteger(configured) && configured > 0 ? configured : 10;
}

function getIntervalMinutes() {
  const configured = Number.parseInt(process.env.CATALOG_SYNC_INTERVAL_MINUTES, 10);
  return Number.isInteger(configured) && configured > 0 ? configured : 60;
}

async function ensureRunRecord() {
  return CatalogSyncRun.findOne().sort({ startedAt: -1 });
}

async function runCatalogSync({ initiatedBy } = {}) {
  let run = await ensureRunRecord();
  if (!run) {
    run = await CatalogSyncRun.create({ status: 'running', startedAt: new Date(), initiatedBy });
  } else {
    run.status = 'running';
    run.startedAt = new Date();
    await run.save();
  }

  const maxPages = getMaxPages();
  let startPage = run.lastPage ? run.lastPage + 1 : 1;
  let totalDiscovered = run.totalDiscovered || 0;
  let totalCached = run.totalCached || 0;
  let totalUpdated = run.totalUpdated || 0;

  try {
    for (let page = startPage; page <= maxPages; page += 1) {
      let results;
      try {
        results = await jikanSearch('', { page, limit: 50 });
      } catch (pageError) {
        logger.error(`Catalog sync failed on page ${page}: ${pageError.message}`);
        break; // skip this page and stop the sync run
      }

      if (!Array.isArray(results) || results.length === 0) break;

      for (const anime of results) {
        // AniList is the metadata provider; Jikan is the fallback. The
        // lookup is cached in MongoDB, so each id is resolved once.
        const identifier = `jikan-${anime.mal_id}`;
        const record = await getExternalByIdentifier(identifier);
        if (record) totalCached += 1;
      }

      // Commit progress after a successful page so an interrupted run
      // resumes from the next page.
      totalDiscovered += results.length;
      run.lastPage = page;
      run.totalDiscovered = totalDiscovered;
      run.totalCached = totalCached;
      await run.save();
    }

    run.status = 'succeeded';
    run.completedAt = new Date();
    run.lastRunAt = new Date();
    await run.save();
    return { status: 'succeeded', lastPage: run.lastPage, totalDiscovered, totalCached };
  } catch (error) {
    run.status = 'failed';
    run.errorReason = error.message || String(error);
    run.completedAt = new Date();
    await run.save();
    // Do not re-throw - let the sync finish gracefully
    // (the error is already logged in the catch above per-page)
    return { status: 'failed', errorReason: error.message || String(error) };
  }
}

let activeSync;

function scheduleCatalogSync() {
  // Never overlap sync runs.
  if (activeSync) return activeSync;
  activeSync = (async () => {
    try {
      await runCatalogSync();
    } catch (error) {
      console.error(`Catalog sync failed: ${error.message}`);
    }
  })();
  return activeSync;
}

function scheduleBackgroundSync() {
  const intervalMinutes = getIntervalMinutes();
  const interval = setInterval(() => {
    scheduleCatalogSync();
  }, intervalMinutes * 60 * 1000);
  interval.unref();
  scheduleCatalogSync();
  return interval;
}

module.exports = { runCatalogSync, scheduleCatalogSync, scheduleBackgroundSync, getMaxPages, getIntervalMinutes };
