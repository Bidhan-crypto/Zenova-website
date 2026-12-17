const crypto = require('crypto');
const Anime = require('../models/animeModel');
const Video = require('../models/videoModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');
const DiscoveryRun = require('../models/discoveryRunModel');
const {
  fetchChannelUploads,
  extractAnimeMetadata,
  normalizeAudioLanguage,
  getContentRejectionReason,
  MIN_DURATION_SECONDS,
  MAX_DURATION_SECONDS,
} = require('./youtube');

let activeScan;

function getScanLimit() {
  const configured = Number.parseInt(process.env.YOUTUBE_SCAN_MAX_VIDEOS_PER_CHANNEL, 10);
  return Number.isInteger(configured) ? Math.min(Math.max(configured, 1), 50) : 50;
}

function normalizeAnimeTitle(title) {
  return String(title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(?:full\s+)?complete\s+series\b.*$/g, ' ')
    .replace(/\b(?:full\s+)?series\b.*$/g, ' ')
    .replace(/\bseason\s*\d{1,2}\b.*$/g, ' ')
    .replace(/\b(?:complete|full)\s+(?:story|series)\b.*$/g, ' ')
    .replace(/\b(?:hindi|english|japanese)\s*dub(?:bed)?\b.*$/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/\b(?:the|a|an)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

function isNoisyAnimeTitle(title) {
  return /[|•#\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(String(title || ''))
    || /\b(?:explained|recap|review|reaction|versus|vs\.?|shorts?|meme|edit|complete|full\s+series)\b/i.test(title || '');
}

function compareAnimeCanonical(left, right) {
  const leftNoise = isNoisyAnimeTitle(left.name) ? 1 : 0;
  const rightNoise = isNoisyAnimeTitle(right.name) ? 1 : 0;
  if (leftNoise !== rightNoise) return leftNoise - rightNoise;
  if (left.name.length !== right.name.length) return right.name.length - left.name.length;
  const leftCreated = new Date(left.createdAt || 0).getTime();
  const rightCreated = new Date(right.createdAt || 0).getTime();
  return leftCreated - rightCreated
    || String(left._id || '').localeCompare(String(right._id || ''));
}

function makeAnimeId(name) {
  const normalizedTitle = normalizeAnimeTitle(name);
  const slug = String(name || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug || !normalizedTitle) return '';
  return `${slug}-${crypto.createHash('sha1').update(normalizedTitle).digest('hex').slice(0, 6)}`;
}

function getTitleSimilarity(left, right) {
  const rows = Array.from({ length: left.length + 1 }, (_, index) => [index]);
  rows[0] = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      rows[leftIndex][rightIndex] = Math.min(
        rows[leftIndex - 1][rightIndex] + 1,
        rows[leftIndex][rightIndex - 1] + 1,
        rows[leftIndex - 1][rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1)
      );
    }
  }
  return 1 - rows[left.length][right.length] / Math.max(left.length, right.length, 1);
}

function hasSingleAdjacentTransposition(left, right) {
  if (left.length !== right.length || left.length < 6) return false;
  for (let index = 0; index < left.length - 1; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] === right[index + 1]
        && left[index + 1] === right[index]
        && left.slice(index + 2) === right.slice(index + 2);
    }
  }
  return false;
}

function matchAnimeTitle(title, animeList) {
  const normalized = normalizeAnimeTitle(title);
  if (!normalized) return { anime: null, fuzzyMatch: false };
  const exact = animeList
    .filter((anime) => normalizeAnimeTitle(anime.name) === normalized)
    .sort(compareAnimeCanonical)[0];
  if (exact) return { anime: exact, fuzzyMatch: false };

  const similar = animeList
    .map((anime) => ({
      anime,
      similarity: getTitleSimilarity(normalized, normalizeAnimeTitle(anime.name)),
    }))
    .filter((match) => normalized.length >= 7 && match.similarity >= 0.92)
    .sort((left, right) => right.similarity - left.similarity);
  if (similar.length) return { anime: similar[0].anime, fuzzyMatch: true };

  const transposed = animeList.filter((anime) =>
    hasSingleAdjacentTransposition(normalized, normalizeAnimeTitle(anime.name))
  );
  return transposed.length === 1
    ? { anime: transposed[0], fuzzyMatch: true }
    : { anime: null, fuzzyMatch: false };
}

function matchAnimeMentionedInMetadata(candidate, animeList) {
  const sourceText = [
    candidate.title,
    candidate.description,
    candidate.playlistTitle,
    candidate.playlistDescription,
  ].map(normalizeAnimeTitle).filter(Boolean);

  return animeList
    .filter((anime) => {
      const normalizedName = normalizeAnimeTitle(anime.name);
      return normalizedName.length >= 7
        && !isNoisyAnimeTitle(anime.name)
        && sourceText.some((source) => source.includes(normalizedName));
    })
    .sort((left, right) =>
      normalizeAnimeTitle(right.name).length - normalizeAnimeTitle(left.name).length
      || compareAnimeCanonical(left, right)
    )[0] || null;
}

async function findOrCreateAnime(title, candidate, existingAnime) {
  const animeList = existingAnime || await Anime.find({});
  const match = matchAnimeTitle(title, animeList);
  if (match.anime) return { ...match, created: false };

  const animeId = makeAnimeId(title);
  if (!animeId) return { anime: null, fuzzyMatch: false, created: false };
  const language = ['hi', 'ja', 'en'].includes(candidate.audioLanguage)
    ? candidate.audioLanguage
    : ['hi', 'ja', 'en'].includes(candidate.language)
      ? candidate.language
      : '';

  try {
    const anime = await Anime.create({
      animeId,
      name: title.trim(),
      description: candidate.description || '',
      posterUrl: candidate.thumbnailUrl,
      bannerUrl: candidate.thumbnailUrl,
      thumbnailUrl: candidate.thumbnailUrl,
      channelId: candidate.channelId || '',
      channelTitle: candidate.channelTitle || '',
      discoveryStatus: 'pending_review',
      verificationStatus: 'pending',
      publicationStatus: 'pending',
      availableLanguages: language ? [language] : [],
    });
    return { anime, fuzzyMatch: false, created: true };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const refreshedAnimeList = await Anime.find({});
    const duplicate = matchAnimeTitle(title, refreshedAnimeList);
    if (duplicate.anime) return { ...duplicate, created: false };
    throw error;
  }
}

const LANGUAGE_LABELS = {
  hi: 'Hindi',
  ja: 'Japanese',
  en: 'English',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  bn: 'Bengali',
  kn: 'Kannada',
  mr: 'Marathi',
};

function isChannelAuthorized(source) {
  return Boolean(source)
    && source.rightsVerificationStatus === 'verified'
    && source.active !== false
    && (!source.permissionExpiresAt || new Date(source.permissionExpiresAt) > new Date());
}

function getEpisodeLanguage(episode, languagesByVideoId) {
  if (languagesByVideoId && episode.youtubeVideoId && languagesByVideoId.has(episode.youtubeVideoId)) {
    return languagesByVideoId.get(episode.youtubeVideoId);
  }
  if (episode.language === 'Hindi' || episode.language === 'hi') return 'hi';
  return '';
}

function isPublishableCandidate(candidate, { authorized, resolved, conflict } = {}) {
  const seasonNumber = Number(candidate.seasonNumber);
  const episodeNumber = Number(candidate.episodeNumber);
  return Boolean(
    authorized
    && resolved
    && !conflict
    && candidate.durationPasses === true
    && !candidate.contentRejectionReason
    && !candidate.rejectionReason
    && candidate.embeddable !== false
    && candidate.territoryBlocked !== true
    && candidate.metadataConfidence === 'high'
    && Number.isInteger(seasonNumber)
    && seasonNumber >= 1
    && Number.isInteger(episodeNumber)
    && episodeNumber >= 1
  );
}

function setEpisodeFields(episode, video) {
  let changed = false;
  const fields = {
    title: video.episodeTitle || (isUninformativeEpisodeTitle(episode.title) ? '' : episode.title) || '',
    youtubeVideoId: video.videoId,
    publishedAt: video.publishedAt,
    durationSeconds: video.durationSeconds,
    thumbnailUrl: video.thumbnailUrl,
    channelId: video.channelId,
    channelTitle: video.channelTitle,
    language: LANGUAGE_LABELS[video.audioLanguage] || episode.language || 'Japanese',
    description: video.description,
  };
  for (const [field, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && episode[field] !== value) {
      episode[field] = value;
      changed = true;
    }
  }
  return changed;
}

function setEpisodePublished(episode) {
  let changed = false;
  const fields = {
    approved: true,
    approvalStatus: 'approved',
    verificationStatus: 'verified',
    publicationStatus: 'published',
    status: 'approved',
    copyrightPermission: 'authorized',
  };
  for (const [field, value] of Object.entries(fields)) {
    if (episode[field] !== value) {
      episode[field] = value;
      changed = true;
    }
  }
  return changed;
}

function refreshAnimeCounts(anime) {
  for (const season of anime.seasons) season.episodeCount = season.episodes.length;
  anime.totalSeasons = anime.seasons.length;
  anime.totalEpisodes = anime.seasons.reduce((total, season) => total + season.episodes.length, 0);
  anime.updatedAt = new Date();
}

function linkCandidateEpisode(video, anime, { publish = false, languagesByVideoId } = {}) {
  const seasonNumber = Number(video.seasonNumber);
  const episodeNumber = Number(video.episodeNumber);
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1
    || !Number.isInteger(episodeNumber) || episodeNumber < 1) {
    return { changed: false, conflict: false, created: false, replacedVideoId: '' };
  }

  const existingLink = anime.seasons
    .flatMap((season) => season.episodes.map((episode) => ({ season, episode })))
    .find(({ episode }) => episode.youtubeVideoId === video.videoId);
  if (existingLink) {
    let changed = setEpisodeFields(existingLink.episode, video);
    if (publish) changed = setEpisodePublished(existingLink.episode) || changed;
    if (changed) refreshAnimeCounts(anime);
    return { changed, conflict: false, created: false, replacedVideoId: '' };
  }

  let season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
  let changed = false;
  if (!season) {
    anime.seasons.push({ seasonNumber, episodeCount: 0, episodes: [] });
    season = anime.seasons.find((item) => item.seasonNumber === seasonNumber);
    changed = true;
  }

  const newLanguage = video.audioLanguage || 'unknown';
  let replacedVideoId = '';
  let episode = season.episodes.find((item) => item.episodeNumber === episodeNumber);
  if (episode?.youtubeVideoId && episode.youtubeVideoId !== video.videoId) {
    const existingLanguage = getEpisodeLanguage(episode, languagesByVideoId);
    const preferHindi = publish && newLanguage === 'hi' && existingLanguage && existingLanguage !== 'hi';
    if (!preferHindi) {
      return { changed, conflict: true, created: false, replacedVideoId: '' };
    }
    // Replace a non-Hindi upload with the Hindi dub for the same episode slot.
    replacedVideoId = episode.youtubeVideoId;
    episode.youtubeId = undefined;
    episode.approved = false;
    episode.approvalStatus = 'pending';
    episode.verificationStatus = 'pending';
    episode.publicationStatus = 'unpublished';
    episode.channelId = '';
    changed = true;
  }

  let created = false;
  if (!episode || !episode.youtubeVideoId || episode.youtubeVideoId !== video.videoId) {
    if (!episode) {
      season.episodes.push({
        episodeNumber,
        youtubeVideoId: video.videoId,
        approved: false,
        approvalStatus: 'pending',
        verificationStatus: 'pending',
        publicationStatus: 'unpublished',
      });
      episode = season.episodes.find((item) => item.episodeNumber === episodeNumber);
      created = true;
      changed = true;
    }
    changed = setEpisodeFields(episode, video) || changed;
    if (publish) changed = setEpisodePublished(episode) || changed;
  }

  if (changed) {
    season.episodeCount = season.episodes.length;
    anime.totalSeasons = anime.seasons.length;
    anime.totalEpisodes = anime.seasons.reduce((total, item) => total + item.episodes.length, 0);
    const language = ['hi', 'ja', 'en', 'ta', 'te'].includes(video.audioLanguage) ? video.audioLanguage : '';
    if (language && !anime.availableLanguages.includes(language)) anime.availableLanguages.push(language);
    anime.updatedAt = new Date();
  }

  return { changed, conflict: false, created, replacedVideoId };
}

function updateMissingAnimeMetadata(anime, candidate) {
  let changed = false;
  const fields = {
    posterUrl: candidate.thumbnailUrl,
    bannerUrl: candidate.thumbnailUrl,
    thumbnailUrl: candidate.thumbnailUrl,
    description: candidate.description,
    channelId: candidate.channelId,
    channelTitle: candidate.channelTitle,
  };
  for (const [field, value] of Object.entries(fields)) {
    if (!anime[field] && value) {
      anime[field] = value;
      changed = true;
    }
  }
  const language = ['hi', 'ja', 'en'].includes(candidate.audioLanguage)
    ? candidate.audioLanguage
    : '';
  if (language && !anime.availableLanguages.includes(language)) {
    anime.availableLanguages.push(language);
    changed = true;
  }
  if (changed) anime.updatedAt = new Date();
  return changed;
}

function isUninformativeEpisodeTitle(title) {
  const value = String(title || '').trim();
  return !/[a-z0-9]{2}/i.test(value)
    || /^(?:full|full\s+episode|episode\s*(?:summary|\d*)?|ep\.?\s*\d*|summary|synopsis|description|explained(?:\s+in\b.*)?|#.*)$/i.test(value);
}

async function reconcileDuplicateAnimeDrafts() {
  const animeList = await Anime.find({});
  const groups = new Map();
  for (const anime of animeList) {
    const normalized = normalizeAnimeTitle(anime.name);
    if (!normalized) continue;
    groups.set(normalized, [...(groups.get(normalized) || []), anime]);
  }

  const duplicateIds = new Set();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [canonical, ...duplicates] = group.sort(compareAnimeCanonical);
    for (const duplicate of duplicates) duplicateIds.add(String(duplicate._id));
  }

  const pendingDrafts = animeList.filter((anime) =>
    anime.publicationStatus === 'pending'
    && !anime.seasons.some((season) =>
      season.episodes.some((episode) =>
        episode.approved
        || episode.approvalStatus === 'approved'
        || episode.publicationStatus === 'published'
      )
    )
    && (duplicateIds.has(String(anime._id))
      || (isNoisyAnimeTitle(anime.name)
        && anime.seasons.some((season) => season.episodes.length > 0)))
  );
  if (!pendingDrafts.length) return 0;

  const referencedAnimeIds = new Set(
    (await Video.distinct('animeId', {
      animeId: { $in: pendingDrafts.map((anime) => anime._id) },
    })).map(String)
  );
  let rejectedCount = 0;
  for (const anime of pendingDrafts) {
    if (referencedAnimeIds.has(String(anime._id))) continue;
    anime.publicationStatus = 'rejected';
    anime.discoveryStatus = 'rejected';
    anime.verificationStatus = 'rejected';
    anime.updatedAt = new Date();
    await anime.save();
    rejectedCount += 1;
  }
  return rejectedCount;
}

async function resolveCandidateAnime(candidate, knownAnime) {
  const animeList = knownAnime || await Anime.find({});
  const metadata = extractAnimeMetadata(candidate);
  let title = String(metadata.animeTitle || candidate.animeTitle || '').trim();
  if (!title) {
    const existingMention = matchAnimeMentionedInMetadata(candidate, animeList);
    if (existingMention) return { anime: existingMention, fuzzyMatch: false, created: false, metadata };
    return { anime: null, fuzzyMatch: false, created: false, metadata };
  }

  const mentionedAnime = matchAnimeMentionedInMetadata(candidate, animeList);
  if (metadata.animeTitleSource?.startsWith('channel') && !mentionedAnime) {
    return { anime: null, fuzzyMatch: false, created: false, metadata };
  }
  if (isNoisyAnimeTitle(title) && mentionedAnime) {
    return { anime: mentionedAnime, fuzzyMatch: false, created: false, metadata };
  }

  const existingMatch = matchAnimeTitle(title, animeList);
  if (existingMatch.anime) return { ...existingMatch, created: false, metadata };
  if (mentionedAnime) {
    return { anime: mentionedAnime, fuzzyMatch: false, created: false, metadata };
  }
  if (metadata.metadataConfidence !== 'high') {
    return { anime: null, fuzzyMatch: false, created: false, metadata };
  }

  const result = await findOrCreateAnime(title, { ...candidate, ...metadata }, animeList);
  return { ...result, metadata };
}

async function getAnimeVideoLanguages(anime) {
  const ids = anime.seasons
    .flatMap((season) => season.episodes.map((episode) => episode.youtubeVideoId))
    .filter(Boolean);
  if (!ids.length) return new Map();
  const videos = await Video.find(
    { videoId: { $in: ids } },
    { videoId: 1, audioLanguage: 1, language: 1 }
  );
  return new Map(videos.map((video) => [
    video.videoId,
    video.audioLanguage === 'hi' ? 'hi' : (video.audioLanguage || video.language || ''),
  ]));
}

async function detachVideoFromOtherAnime(videoId, keepAnimeId) {
  const filter = { 'seasons.episodes.youtubeVideoId': videoId };
  if (keepAnimeId) filter._id = { $ne: keepAnimeId };
  const animeDocuments = await Anime.find(filter);
  for (const anime of animeDocuments) {
    let changed = false;
    for (const season of anime.seasons) {
      const before = season.episodes.length;
      season.episodes = season.episodes.filter((episode) => episode.youtubeVideoId !== videoId);
      if (season.episodes.length !== before) changed = true;
    }
    if (!changed) continue;
    anime.seasons = anime.seasons.filter((season) => season.episodes.length > 0);
    refreshAnimeCounts(anime);
    await anime.save();
  }
}

async function saveCandidate(candidate, source, { forceResolve = false } = {}) {
  const existing = await Video.findOne({ videoId: candidate.videoId });
  const metadata = extractAnimeMetadata(candidate);
  const enrichedCandidate = {
    ...candidate,
    animeTitle: String(candidate.animeTitle || metadata.animeTitle || '').trim(),
    episodeTitle: String(candidate.episodeTitle || metadata.episodeTitle || '').trim(),
    seasonNumber: candidate.seasonNumber ?? metadata.seasonNumber,
    episodeNumber: candidate.episodeNumber ?? metadata.episodeNumber,
    audioLanguage: candidate.audioLanguage || normalizeAudioLanguage(candidate.language),
    videoUrl: candidate.videoUrl || `https://www.youtube.com/watch?v=${candidate.videoId}`,
    metadataConfidence: metadata.metadataConfidence,
  };
  const durationRejected = enrichedCandidate.durationPasses === false;
  const contentRejected = Boolean(
    enrichedCandidate.contentRejectionReason || enrichedCandidate.rejectionReason
  );
  const authorized = isChannelAuthorized(source);

  // Genuine episodes only: never store a brand-new video that failed the gates.
  if (!existing && (contentRejected || durationRejected
    || enrichedCandidate.embeddable === false || enrichedCandidate.territoryBlocked === true)) {
    return {
      isNew: false,
      organized: false,
      createdAnime: false,
      rejected: true,
      skipped: true,
      video: null,
    };
  }

  const reviewFlags = [...(candidate.reviewFlags || []), ...metadata.reviewFlags];
  if (durationRejected) reviewFlags.push('Duration is outside the 20–30 minute episode range; verify manually.');
  const isApproved = existing?.approved === true
    && existing.approvalStatus === 'approved'
    && existing.status === 'available';
  const isRejected = existing?.approvalStatus === 'rejected';
  if (!authorized) reviewFlags.push('Channel rights have not been verified or have expired.');

  let anime = !forceResolve && existing?.animeId
    ? await Anime.findById(existing.animeId)
    : null;
  let fuzzyMatch = false;
  let createdAnime = false;
  if (!anime) {
    const resolution = await resolveCandidateAnime(enrichedCandidate);
    anime = resolution.anime;
    fuzzyMatch = resolution.fuzzyMatch;
    createdAnime = resolution.created;
  }
  if (fuzzyMatch) reviewFlags.push('Anime title closely matched an existing catalogue entry; verify manually.');

  const preEligible = isPublishableCandidate(enrichedCandidate, {
    authorized,
    resolved: Boolean(anime),
  });
  let linkConflict = false;
  let replacedVideoId = '';
  let published = false;
  const invalidCandidate = contentRejected || durationRejected
    || enrichedCandidate.embeddable === false || enrichedCandidate.territoryBlocked === true;
  // Reprocessing (forceResolve) must also relink previously approved videos; an
  // approved video whose anime draft was merged away otherwise stays published
  // while missing from every catalogue episode list.
  if (anime && !isRejected && (!isApproved || forceResolve)) {
    if (invalidCandidate) {
      // Never keep a link for content that is not a genuine full-length episode.
      await detachVideoFromOtherAnime(enrichedCandidate.videoId, null);
    } else {
      await detachVideoFromOtherAnime(enrichedCandidate.videoId, anime._id);
      const languagesByVideoId = await getAnimeVideoLanguages(anime);
      const link = linkCandidateEpisode(enrichedCandidate, anime, {
        publish: preEligible,
        languagesByVideoId,
      });
      linkConflict = link.conflict;
      replacedVideoId = link.replacedVideoId || '';
      published = preEligible && !linkConflict;
      if (linkConflict) reviewFlags.push('This season and episode already link to a different video; verify manually.');
      const animeChanged = updateMissingAnimeMetadata(anime, enrichedCandidate);
      if (published && anime.publicationStatus !== 'published') {
        anime.publicationStatus = 'published';
      }
      if (published && anime.verificationStatus !== 'verified') {
        anime.verificationStatus = 'verified';
      }
      if (published && anime.discoveryStatus !== 'organized') {
        anime.discoveryStatus = 'organized';
      }
      if (link.changed || animeChanged || published) await anime.save();
    }
  }

  if (replacedVideoId) {
    await Video.updateOne(
      { videoId: replacedVideoId },
      {
        $set: {
          publicationStatus: 'unpublished',
          approved: false,
          approvalStatus: 'pending',
          status: 'pending_review',
          discoveryStatus: 'organized',
          updatedAt: new Date(),
        },
        $addToSet: {
          reviewFlags: 'Superseded by the Hindi dub for the same episode slot.',
        },
      }
    );
  }

  const discoveryStatus = invalidCandidate
    ? 'rejected'
    : anime
      ? 'organized'
      : 'pending_review';
  const verificationStatus = isApproved || published
    ? 'verified'
    : authorized && !invalidCandidate
      ? 'pending'
      : 'unverified';

  const update = {
    title: enrichedCandidate.title,
    description: enrichedCandidate.description || '',
    animeTitle: anime?.name || enrichedCandidate.animeTitle,
    episodeTitle: enrichedCandidate.episodeTitle,
    playlistTitle: enrichedCandidate.playlistTitle || '',
    playlistDescription: enrichedCandidate.playlistDescription || '',
    channelDescription: enrichedCandidate.channelDescription || '',
    thumbnailUrl: enrichedCandidate.thumbnailUrl || '',
    channelId: enrichedCandidate.channelId || source.channelId,
    channelTitle: enrichedCandidate.channelTitle || source.channelName,
    publishedAt: enrichedCandidate.publishedAt,
    audioLanguage: enrichedCandidate.audioLanguage || 'unknown',
    language: ['hi', 'ja', 'en'].includes(enrichedCandidate.audioLanguage)
      ? enrichedCandidate.audioLanguage
      : ['hi', 'ja', 'en'].includes(enrichedCandidate.language)
        ? enrichedCandidate.language
        : 'unknown',
    durationSeconds: enrichedCandidate.durationSeconds,
    durationStr: enrichedCandidate.durationStr || '',
    videoUrl: enrichedCandidate.videoUrl,
    sourceUrl: enrichedCandidate.videoUrl,
    metadataConfidence: metadata.metadataConfidence,
    reviewFlags: [...new Set(reviewFlags)],
    updatedAt: new Date(),
  };
  if (anime) update.animeId = anime._id;
  if (Number.isInteger(enrichedCandidate.seasonNumber) && enrichedCandidate.seasonNumber > 0) {
    update.seasonNumber = enrichedCandidate.seasonNumber;
  }
  if (Number.isInteger(enrichedCandidate.episodeNumber) && enrichedCandidate.episodeNumber > 0) {
    update.episodeNumber = enrichedCandidate.episodeNumber;
  }
  const preserveReviewStatus = isRejected || (isApproved && !published);
  const statusFields = preserveReviewStatus ? {} : published ? {
    discoveryStatus: 'organized',
    verificationStatus: 'verified',
    publicationStatus: 'published',
    approved: true,
    approvalStatus: 'approved',
    rejectionReason: '',
    status: 'available',
    approvedAt: new Date(),
  } : {
    discoveryStatus,
    verificationStatus,
    publicationStatus: 'unpublished',
    approved: false,
    approvalStatus: 'pending',
    rejectionReason: contentRejected
      ? (enrichedCandidate.rejectionReason || enrichedCandidate.contentRejectionReason)
      : durationRejected
        ? 'Duration is outside the 20–30 minute episode range.'
        : '',
    status: 'pending_review',
  };
  const video = await Video.findOneAndUpdate(
    { videoId: candidate.videoId },
    {
      $set: { ...update, ...statusFields },
      $setOnInsert: {
        videoId: candidate.videoId,
        createdAt: new Date(),
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  // Invariant: a published video must be linked to a catalogue episode. If the
  // link is missing (merged draft, atomically failed save, manual cleanup) then
  // demote the video instead of leaving invisible "published" content behind.
  if (video.publicationStatus === 'published') {
    const linkedAnime = anime
      || (video.animeId
        ? await Anime.findById(video.animeId).catch(() => null)
        : null);
    const isLinked = Boolean(linkedAnime
      && linkedAnime.seasons.some((season) =>
        season.episodes.some((episode) => episode.youtubeVideoId === video.videoId)
      ));
    if (!isLinked) {
      const demotion = {
        publicationStatus: 'unpublished',
        approved: false,
        approvalStatus: 'pending',
        discoveryStatus: 'organized',
        status: 'pending_review',
        updatedAt: new Date(),
      };
      await Video.updateOne(
        { _id: video._id },
        {
          $set: demotion,
          $addToSet: {
            reviewFlags: 'Published video was not linked to a catalogue episode; unpublished until relinked.',
          },
        }
      );
      Object.assign(video, demotion);
      published = false;
    }
  }

  return {
    isNew: !existing,
    organized: Boolean(anime),
    createdAnime,
    rejected: durationRejected || contentRejected,
    published,
    video,
  };
}

async function reprocessExistingVideo(video, source = null) {
  const metadata = extractAnimeMetadata(video);
  const durationSeconds = Number(video.durationSeconds) || 0;
  const audioLanguage = video.audioLanguage && video.audioLanguage !== 'unknown'
    ? video.audioLanguage
    : normalizeAudioLanguage(video.language);
  const candidate = {
    videoId: video.videoId,
    title: video.title,
    description: video.description,
    animeTitle: metadata.animeTitle || '',
    episodeTitle: metadata.episodeTitle
      || (isUninformativeEpisodeTitle(video.episodeTitle) ? '' : video.episodeTitle || ''),
    playlistTitle: video.playlistTitle,
    playlistDescription: video.playlistDescription,
    channelTitle: video.channelTitle,
    channelDescription: video.channelDescription,
    seasonNumber: metadata.seasonNumber,
    episodeNumber: metadata.episodeNumber,
    thumbnailUrl: video.thumbnailUrl,
    channelId: video.channelId,
    publishedAt: video.publishedAt,
    durationSeconds,
    embeddable: true,
    durationPasses: durationSeconds >= MIN_DURATION_SECONDS
      && durationSeconds <= MAX_DURATION_SECONDS,
    contentRejectionReason: getContentRejectionReason(video.title, video.description),
    audioLanguage,
    language: video.language,
    metadataConfidence: metadata.metadataConfidence,
  };
  const channel = source || await AuthorizedChannel.findOne({ channelId: video.channelId });
  const result = await saveCandidate(candidate, channel || {
    channelId: video.channelId,
    channelName: video.channelTitle,
    rightsVerificationStatus: 'unverified',
    active: false,
  }, { forceResolve: true });

  return {
    metadataUpdated: Boolean(result.video),
    animeLinked: Boolean(result.video?.animeId),
    animeCreated: result.createdAnime,
    episodeCreated: false,
    published: result.published,
    skipped: Boolean(result.skipped),
  };
}

async function markUnavailableVideos(channel, unavailableIds) {
  if (!unavailableIds.length) return;
  await Video.updateMany(
    { videoId: { $in: unavailableIds }, channelId: channel.channelId },
    {
      $set: {
        status: 'removed',
        publicationStatus: 'removed',
        discoveryStatus: 'rejected',
        rejectionReason: 'YouTube video is private, deleted, or unavailable.',
        updatedAt: new Date(),
      },
    }
  );
  await Anime.updateMany(
    { 'seasons.episodes.youtubeVideoId': { $in: unavailableIds } },
    {
      $set: {
        'seasons.$[].episodes.$[episode].approved': false,
        'seasons.$[].episodes.$[episode].approvalStatus': 'rejected',
        'seasons.$[].episodes.$[episode].publicationStatus': 'removed',
        'seasons.$[].episodes.$[episode].verificationStatus': 'rejected',
      },
    },
    { arrayFilters: [{ 'episode.youtubeVideoId': { $in: unavailableIds } }] }
  );
}

async function runDiscoveryScan({ initiatedBy } = {}) {
  if (activeScan) return activeScan;

  activeScan = (async () => {
    const run = await DiscoveryRun.create({
      status: 'running',
      startedAt: new Date(),
      initiatedBy,
    });
    const summary = {
      channelCount: 0,
      scannedChannelCount: 0,
      rawVideoCount: 0,
      newVideoCount: 0,
      organizedCount: 0,
      publishedCount: 0,
      pendingReviewCount: 0,
      rejectedCount: 0,
    };

    try {
      const channels = await AuthorizedChannel.find({
        active: true,
        rightsVerificationStatus: 'verified',
        $or: [
          { permissionExpiresAt: null },
          { permissionExpiresAt: { $gt: new Date() } },
        ],
      }).sort({ createdAt: 1 });
      summary.channelCount = channels.length;
      if (channels.length === 0) {
        summary.errors = [{
          reason: 'noAuthorizedChannels',
          message: 'No active channels with verified, unexpired rights are configured; no scan was performed.',
        }];
      }
      for (const channel of channels) {
        try {
          const discovered = await fetchChannelUploads({
            channelId: channel.channelId,
            uploadsPlaylistId: channel.uploadsPlaylistId,
            maxResults: getScanLimit(),
          });
          channel.uploadsPlaylistId = discovered.uploadsPlaylistId;
          channel.channelName = discovered.channelName || channel.channelName;
          channel.lastScannedAt = new Date();
          channel.updatedAt = new Date();
          await channel.save();
          summary.scannedChannelCount += 1;
          summary.rawVideoCount += discovered.diagnostics.rawResultCount;

          const unavailableIds = discovered.unavailableIds || [];
          await markUnavailableVideos(channel, unavailableIds);

          for (const candidate of discovered.videos) {
            const result = await saveCandidate(candidate, channel);
            if (result.isNew) summary.newVideoCount += 1;
            if (result.organized) summary.organizedCount += 1;
            if (result.published) summary.publishedCount += 1;
            if (result.rejected) summary.rejectedCount += 1;
            else if (!result.published && result.video && !result.video.approved) {
              summary.pendingReviewCount += 1;
            }
          }
        } catch (error) {
          channel.lastScannedAt = new Date();
          await channel.save();
          summary.errors = (summary.errors || []).concat({
            channelId: channel.channelId,
            reason: error.reason || error.name,
            message: error.message,
          });
        }
      }

      const failed = summary.errors?.length > 0;
      const message = failed
        ? summary.errors.map((error) =>
          error.channelId ? `${error.channelId}: ${error.message}` : error.message
        ).join('; ')
        : 'YouTube discovery scan completed.';
      await run.updateOne({
        $set: {
          ...summary,
          status: failed ? 'failed' : 'succeeded',
          completedAt: new Date(),
          errorReason: failed
            ? summary.errors.map((error) =>
              error.channelId ? `${error.channelId}: ${error.reason}` : error.reason
            ).join('; ').slice(0, 1000)
            : '',
        },
      });
      return { runId: run._id, ...summary, status: failed ? 'failed' : 'succeeded', message };
    } catch (error) {
      await run.updateOne({
        $set: {
          ...summary,
          status: 'failed',
          completedAt: new Date(),
          errorReason: error.reason || error.name,
        },
      });
      throw error;
    }
  })().finally(() => {
    activeScan = null;
  });

  return activeScan;
}

function scheduleDiscoveryScans() {
  const configuredMinutes = Number.parseInt(process.env.YOUTUBE_SCAN_INTERVAL_MINUTES, 10);
  const intervalMinutes = Number.isInteger(configuredMinutes)
    ? Math.max(configuredMinutes, 30)
    : 360;
  const interval = setInterval(() => {
    runDiscoveryScan().catch((error) => {
      console.error(`Scheduled YouTube scan failed: ${error.reason || error.name}`);
    });
  }, intervalMinutes * 60 * 1000);
  interval.unref();
  runDiscoveryScan().catch((error) => {
    console.error(`Initial YouTube scan failed: ${error.reason || error.name}`);
  });
  return interval;
}

module.exports = {
  runDiscoveryScan,
  scheduleDiscoveryScans,
  makeAnimeId,
  normalizeAnimeTitle,
  matchAnimeTitle,
  matchAnimeMentionedInMetadata,
  findOrCreateAnime,
  linkCandidateEpisode,
  saveCandidate,
  reconcileDuplicateAnimeDrafts,
  reprocessExistingVideo,
};