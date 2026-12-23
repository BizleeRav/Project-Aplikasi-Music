const fs = require('fs');
const path = require('path');

function getUnifiedDataDir() {
  if (process.env.AURASOUND_DATA_DIR && fs.existsSync(process.env.AURASOUND_DATA_DIR)) {
    return process.env.AURASOUND_DATA_DIR;
  }
  if (process.env.APPDATA) {
    const mainDir = path.join(process.env.APPDATA, 'AuraSound', 'data');
    if (!fs.existsSync(mainDir)) {
      try { fs.mkdirSync(mainDir, { recursive: true }); } catch (e) {}
    }
    return mainDir;
  }
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT || process.env.NOW_REGION);
  return (isServerless ? path.join('/tmp', 'data') : path.join(__dirname, 'data'));
}
const DATA_DIR = getUnifiedDataDir();
const DB_FILE = path.join(DATA_DIR, 'users.json');
const SESSION_FILE = path.join(DATA_DIR, 'session.json');

// Ensure data directory exists
try {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE) && fs.existsSync(path.join(__dirname, 'data', 'users.json'))) {
    fs.copyFileSync(path.join(__dirname, 'data', 'users.json'), DB_FILE);
  } else if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, '{}', 'utf8');
  }
} catch (e) {}

function getActiveSession() {
  if (!fs.existsSync(SESSION_FILE)) return null;
  try {
    const raw = fs.readFileSync(SESSION_FILE, 'utf8');
    const sess = JSON.parse(raw);
    if (sess && sess.email) {
      return getUser(sess.email);
    }
  } catch (e) {
    console.error('Error reading session file:', e);
  }
  return null;
}

function setActiveSession(user) {
  if (!user || !user.email) return;
  try {
    fs.writeFileSync(SESSION_FILE, JSON.stringify({ email: user.email, savedAt: Date.now() }, null, 2), 'utf8');
  } catch (e) {
    console.error('Error writing session file:', e);
  }
}

function clearActiveSession() {
  try {
    if (fs.existsSync(SESSION_FILE)) fs.unlinkSync(SESSION_FILE);
  } catch (e) {}
}


// In-Memory Cache for 0ms ultra-fast response
let usersCache = null;

function normalizeUserKey(key) {
  if (!key) return null;
  return String(key).trim().toLowerCase().replace(/[^a-zA-Z0-9@._-]/g, '_');
}

function loadFromDisk() {
  if (!fs.existsSync(DB_FILE)) return {};
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    return JSON.parse(raw.replace(/^\uFEFF/, '')) || {};
  } catch (err) {
    console.error('Error reading users DB from disk:', err);
    return {};
  }
}

function persistToDisk() {
  if (!usersCache) return;
  // Non-blocking asynchronous write to avoid locking event loop
  fs.writeFile(DB_FILE, JSON.stringify(usersCache, null, 2), 'utf8', (err) => {
    if (err) console.error('Error persisting users DB to disk:', err);
  });
}

function getAllUsers() {
  if (usersCache === null) {
    usersCache = loadFromDisk();
  }
  return usersCache;
}

function getUser(rawKey) {
  const all = getAllUsers();
  if (!rawKey) return null;
  const key = normalizeUserKey(rawKey);
  if (!key) return null;

  // Direct match by email or key
  if (all[key]) return all[key];
  if (all[rawKey]) return all[rawKey];

  // Lookup by email or id inside values
  for (const u of Object.values(all)) {
    if (!u) continue;
    if (u.email && (normalizeUserKey(u.email) === key || u.email.toLowerCase() === String(rawKey).toLowerCase())) return u;
    if (u.id && (normalizeUserKey(u.id) === key || u.id === rawKey)) return u;
    if (u.email) {
      const emailUnderscored = 'usr_' + u.email.toLowerCase().replace(/[^a-zA-Z0-9]/g, '_');
      if (emailUnderscored === key || emailUnderscored === rawKey) return u;
    }
  }
  return null;
}

function loginOrRegisterUser({ email, name, avatar, provider = 'google', googleId = null }) {
  const all = getAllUsers();
  const cleanEmail = email ? email.trim().toLowerCase() : null;
  const userKey = cleanEmail || (googleId ? `gid_${googleId}` : `usr_${Date.now()}`);
  const normKey = normalizeUserKey(userKey);

  let user = getUser(normKey);
  const now = Date.now();

  if (user) {
    // Existing user: update last login & info without overwriting custom profile photo/name with generic defaults
    user.lastLoginAt = now;
    if (name && name.trim() && (!user.name || user.name === 'User')) {
      user.name = name.trim();
    }
    if (avatar && avatar.trim()) {
      const hasCustomAvatar = typeof user.avatar === 'string' && user.avatar.startsWith('/api/user/avatar');
      const isGenericFallback = avatar.includes('unavatar.io') || avatar === '/images/avatar.jpg';
      if (!hasCustomAvatar && !(user.avatar && isGenericFallback)) {
        user.avatar = avatar.trim();
      }
    }
    if (googleId) user.googleId = googleId;
    const storeKey = user.id || normKey;
    user.id = storeKey;
    all[storeKey] = user;
  } else {
    // New user registration
    const defaultName = cleanEmail ? (cleanEmail.split('@')[0].charAt(0).toUpperCase() + cleanEmail.split('@')[0].slice(1)) : 'User';
    user = {
      id: normKey,
      email: cleanEmail || '',
      name: name && name.trim() ? name.trim() : defaultName,
      avatar: avatar || (cleanEmail ? `https://unavatar.io/google/${cleanEmail}` : '/images/avatar.jpg'),
      lang: 'id',
      provider: provider || 'google',
      googleId: googleId || null,
      createdAt: now,
      lastLoginAt: now,
      favorites: [],
      playHistory: [],
      tasteProfile: null
    };
    all[normKey] = user;
  }

  persistToDisk();
  setActiveSession(user);
  return user;
}

function updateUserProfile(rawKey, updates = {}) {
  const all = getAllUsers();
  let user = getUser(rawKey);
  const normKey = normalizeUserKey(rawKey);
  if (!user) {
    if (!normKey) return null;
    const now = Date.now();
    const isEmail = String(rawKey).includes('@');
    user = {
      id: normKey,
      email: isEmail ? String(rawKey).trim().toLowerCase() : '',
      name: 'User',
      avatar: '/images/avatar.jpg',
      lang: 'id',
      provider: isEmail ? 'google' : 'device',
      googleId: null,
      createdAt: now,
      lastLoginAt: now,
      favorites: [],
      playHistory: [],
      tasteProfile: null
    };
  }

  if (typeof updates.name === 'string' && updates.name.trim()) {
    user.name = updates.name.trim();
  }
  if (typeof updates.avatar === 'string' && updates.avatar.trim()) {
    user.avatar = updates.avatar.trim();
  }
  if (typeof updates.lang === 'string' && updates.lang.trim()) {
    user.lang = updates.lang.trim();
  }
  if (updates.tasteProfile !== undefined) {
    user.tasteProfile = updates.tasteProfile;
  }
  if (typeof updates.suno_token === 'string') {
    user.suno_token = updates.suno_token;
  }

  user.updatedAt = Date.now();
  const storeKey = user.id || normKey;
  user.id = storeKey;
  all[storeKey] = user;
  persistToDisk();
  if (user.email) {
    setActiveSession(user);
  }
  return user;
}

function getUserFavorites(rawKey) {
  const user = getUser(rawKey);
  return user ? (user.favorites || []) : [];
}

function toggleUserFavorite(rawKey, track) {
  if (!track || !track.id) return { favorites: [], isFavorited: false };
  const all = getAllUsers();
  let user = getUser(rawKey);

  if (!user) {
    // Create guest / shadow user if not yet logged in
    user = loginOrRegisterUser({ email: rawKey.includes('@') ? rawKey : `${rawKey}@guest.aurasound` });
  }

  if (!Array.isArray(user.favorites)) user.favorites = [];

  const idx = user.favorites.findIndex(f => f.id === track.id);
  let isFavorited = false;

  if (idx !== -1) {
    user.favorites.splice(idx, 1);
    isFavorited = false;
  } else {
    user.favorites.unshift({
      id: track.id,
      title: track.title || 'Untitled',
      artist: track.artist || 'Unknown Artist',
      duration: track.duration || '0:00',
      thumbnail: track.thumbnail || '/icons/icon.svg',
      type: track.type || 'youtube',
      addedAt: Date.now()
    });
    isFavorited = true;
  }

  all[user.id] = user;
  persistToDisk();
  return { favorites: user.favorites, isFavorited };
}

function setUserFavorites(rawKey, favorites) {
  const all = getAllUsers();
  let user = getUser(rawKey);
  if (!user) return [];
  user.favorites = Array.isArray(favorites) ? favorites : [];
  all[user.id] = user;
  persistToDisk();
  return user.favorites;
}

function getUserHistory(rawKey) {
  const user = getUser(rawKey);
  return user ? (user.playHistory || []) : [];
}

function addTrackToHistory(rawKey, track) {
  if (!track || !track.id) return [];
  const all = getAllUsers();
  let user = getUser(rawKey);
  if (!user) return [];

  if (!Array.isArray(user.playHistory)) user.playHistory = [];

  // Remove existing occurrence to avoid duplicates and bring to top
  user.playHistory = user.playHistory.filter(h => h.id !== track.id);
  user.playHistory.unshift({
    id: track.id,
    title: track.title || 'Untitled',
    artist: track.artist || 'Unknown Artist',
    duration: track.duration || '0:00',
    thumbnail: track.thumbnail || '/icons/icon.svg',
    type: track.type || 'youtube',
    playedAt: Date.now()
  });

  // Cap history at 100 recent songs to keep it super lightweight
  if (user.playHistory.length > 100) {
    user.playHistory = user.playHistory.slice(0, 100);
  }

  all[user.id] = user;
  persistToDisk();
  return user.playHistory;
}

function getUserTaste(rawKey) {
  const user = getUser(rawKey);
  return user ? user.tasteProfile : null;
}

function saveUserTaste(rawKey, tasteProfile) {
  return updateUserProfile(rawKey, { tasteProfile });
}

// ==========================================
// AURA REWIND (Compact Monthly Aggregated Storage)
// ==========================================
const MAX_REWIND_TRACKS_PER_MONTH = 150;
const MAX_REWIND_ARTISTS_PER_MONTH = 80;
const MAX_REWIND_SNAPSHOTS = 24;
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const SNAPSHOT_KEY_RE = /^(?:year:\d{4}|month:\d{4}-(0[1-9]|1[0-2]))$/;

function ensureUserForRewind(rawKey) {
  const all = getAllUsers();
  let user = getUser(rawKey);
  const normKey = normalizeUserKey(rawKey);
  if (!user) {
    if (!normKey) return null;
    const now = Date.now();
    const isEmail = String(rawKey).includes('@');
    user = {
      id: normKey,
      email: isEmail ? String(rawKey).trim().toLowerCase() : '',
      name: 'User',
      avatar: '/images/avatar.jpg',
      lang: 'id',
      provider: isEmail ? 'google' : 'device',
      googleId: null,
      createdAt: now,
      lastLoginAt: now,
      favorites: [],
      playHistory: [],
      tasteProfile: null,
      rewindStats: {},
      rewindSnapshots: {}
    };
    all[normKey] = user;
  }
  if (!user.rewindStats || typeof user.rewindStats !== 'object' || Array.isArray(user.rewindStats)) {
    user.rewindStats = {};
  }
  if (!user.rewindSnapshots || typeof user.rewindSnapshots !== 'object' || Array.isArray(user.rewindSnapshots)) {
    user.rewindSnapshots = {};
  }
  return user;
}

function normalizeMonthKey(monthKey, ts) {
  if (typeof monthKey === 'string' && MONTH_KEY_RE.test(monthKey.trim())) {
    return monthKey.trim();
  }
  const d = new Date(Number(ts) || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function normalizeDayKey(dayKey, ts) {
  if (typeof dayKey === 'string' && DAY_KEY_RE.test(dayKey.trim())) {
    return dayKey.trim();
  }
  const d = new Date(Number(ts) || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function cleanArtistName(raw) {
  const str = String(raw || 'AuraSound');
  return str.split('•')[0].split(',')[0].trim().slice(0, 80) || 'AuraSound';
}

function isPlaceholderThumb(url) {
  if (!url || typeof url !== 'string') return true;
  const u = url.trim().toLowerCase();
  return !u || u.includes('/icons/icon.svg') || u.includes('/images/supermix.jpg') || u.includes('/images/avatar.jpg');
}

function createEmptyRewindBucket() {
  return {
    totalSeconds: 0,
    totalPlays: 0,
    tracks: {},
    artists: {},
    hours: new Array(24).fill(0),
    activeDays: []
  };
}

function ensureRewindBucketShape(bucket) {
  const b = (bucket && typeof bucket === 'object' && !Array.isArray(bucket)) ? bucket : createEmptyRewindBucket();
  b.totalSeconds = Math.max(0, Math.round(Number(b.totalSeconds) || 0));
  b.totalPlays = Math.max(0, Math.round(Number(b.totalPlays) || 0));
  if (!b.tracks || typeof b.tracks !== 'object' || Array.isArray(b.tracks)) b.tracks = {};
  if (!b.artists || typeof b.artists !== 'object' || Array.isArray(b.artists)) b.artists = {};
  if (!Array.isArray(b.hours) || b.hours.length !== 24) {
    const hrs = new Array(24).fill(0);
    if (Array.isArray(b.hours)) {
      for (let i = 0; i < Math.min(24, b.hours.length); i++) {
        hrs[i] = Math.max(0, Math.round(Number(b.hours[i]) || 0));
      }
    }
    b.hours = hrs;
  }
  if (!Array.isArray(b.activeDays)) b.activeDays = [];
  return b;
}

function pruneRewindBucket(bucket) {
  const trackEntries = Object.entries(bucket.tracks || {});
  if (trackEntries.length > MAX_REWIND_TRACKS_PER_MONTH) {
    trackEntries.sort((a, b) => {
      const scoreA = (Number(a[1]?.plays) || 0) * 180 + (Number(a[1]?.seconds) || 0);
      const scoreB = (Number(b[1]?.plays) || 0) * 180 + (Number(b[1]?.seconds) || 0);
      return scoreB - scoreA;
    });
    const prunedTracks = {};
    for (let i = 0; i < MAX_REWIND_TRACKS_PER_MONTH; i++) {
      prunedTracks[trackEntries[i][0]] = trackEntries[i][1];
    }
    bucket.tracks = prunedTracks;
  }

  const artistEntries = Object.entries(bucket.artists || {});
  if (artistEntries.length > MAX_REWIND_ARTISTS_PER_MONTH) {
    artistEntries.sort((a, b) => {
      const scoreA = (Number(a[1]?.plays) || 0) * 180 + (Number(a[1]?.seconds) || 0);
      const scoreB = (Number(b[1]?.plays) || 0) * 180 + (Number(b[1]?.seconds) || 0);
      return scoreB - scoreA;
    });
    const prunedArtists = {};
    for (let i = 0; i < MAX_REWIND_ARTISTS_PER_MONTH; i++) {
      prunedArtists[artistEntries[i][0]] = artistEntries[i][1];
    }
    bucket.artists = prunedArtists;
  }

  if (Array.isArray(bucket.activeDays) && bucket.activeDays.length > 31) {
    bucket.activeDays = Array.from(new Set(bucket.activeDays.filter(d => DAY_KEY_RE.test(d)))).sort().slice(-31);
  }
  return bucket;
}

function getUserRewindStats(rawKey) {
  const user = getUser(rawKey);
  if (!user || !user.rewindStats || typeof user.rewindStats !== 'object') return {};
  return user.rewindStats;
}

function recordRewindPlay(rawKey, payload = {}) {
  if (!rawKey || !payload || typeof payload !== 'object') return null;
  const { track, completed = false } = payload;
  if (!track || !track.id) return null;

  const rawSeconds = Math.round(Number(payload.playedSeconds) || 0);
  if (!completed && rawSeconds < 30) return null;
  if (completed && rawSeconds < 15) return null;

  const playedSeconds = Math.min(1800, Math.max(15, rawSeconds));
  const playedAt = Number(payload.playedAt) || Date.now();
  const monthKey = normalizeMonthKey(payload.monthKey, playedAt);
  const dayKey = normalizeDayKey(payload.dayKey, playedAt);
  const rawHour = payload.hour !== undefined ? Number(payload.hour) : new Date(playedAt).getHours();
  const hour = Number.isFinite(rawHour) ? Math.min(23, Math.max(0, Math.floor(rawHour))) : 0;

  const all = getAllUsers();
  const user = ensureUserForRewind(rawKey);
  if (!user) return null;

  const bucket = ensureRewindBucketShape(user.rewindStats[monthKey]);
  bucket.totalSeconds += playedSeconds;
  bucket.totalPlays += 1;

  const trackId = String(track.id).slice(0, 128);
  const artistName = cleanArtistName(track.artist);
  const artistKey = artistName.toLowerCase();
  const thumb = typeof track.thumbnail === 'string' ? track.thumbnail.slice(0, 400) : '/icons/icon.svg';

  const existingTrack = bucket.tracks[trackId];
  if (existingTrack && typeof existingTrack === 'object') {
    existingTrack.plays = (Number(existingTrack.plays) || 0) + 1;
    existingTrack.seconds = (Number(existingTrack.seconds) || 0) + playedSeconds;
    existingTrack.lastPlayedAt = playedAt;
    if (track.title) existingTrack.title = String(track.title).slice(0, 160);
    if (track.artist) existingTrack.artist = String(track.artist).slice(0, 120);
    if (!isPlaceholderThumb(thumb)) existingTrack.thumbnail = thumb;
    if (track.duration) existingTrack.duration = String(track.duration).slice(0, 16);
    if (track.type) existingTrack.type = String(track.type).slice(0, 24);
  } else {
    bucket.tracks[trackId] = {
      id: trackId,
      title: String(track.title || 'Untitled').slice(0, 160),
      artist: String(track.artist || 'AuraSound').slice(0, 120),
      thumbnail: thumb || '/icons/icon.svg',
      type: String(track.type || 'youtube').slice(0, 24),
      duration: String(track.duration || '0:00').slice(0, 16),
      plays: 1,
      seconds: playedSeconds,
      lastPlayedAt: playedAt
    };
  }

  const existingArtist = bucket.artists[artistKey];
  if (existingArtist && typeof existingArtist === 'object') {
    existingArtist.plays = (Number(existingArtist.plays) || 0) + 1;
    existingArtist.seconds = (Number(existingArtist.seconds) || 0) + playedSeconds;
    if (isPlaceholderThumb(existingArtist.thumbnail) && !isPlaceholderThumb(thumb)) {
      existingArtist.thumbnail = thumb;
    }
  } else {
    bucket.artists[artistKey] = {
      name: artistName,
      plays: 1,
      seconds: playedSeconds,
      thumbnail: thumb || '/icons/icon.svg'
    };
  }

  bucket.hours[hour] = (Number(bucket.hours[hour]) || 0) + 1;
  if (!bucket.activeDays.includes(dayKey) && bucket.activeDays.length < 31) {
    bucket.activeDays.push(dayKey);
    bucket.activeDays.sort();
  }

  pruneRewindBucket(bucket);
  user.rewindStats[monthKey] = bucket;
  user.updatedAt = Date.now();
  all[user.id] = user;
  persistToDisk();
  return bucket;
}

function mergeUserRewindStats(rawKey, incomingStats) {
  if (!rawKey || !incomingStats || typeof incomingStats !== 'object' || Array.isArray(incomingStats)) {
    return getUserRewindStats(rawKey);
  }

  const all = getAllUsers();
  const user = ensureUserForRewind(rawKey);
  if (!user) return {};

  for (const monthKey of Object.keys(incomingStats)) {
    if (!MONTH_KEY_RE.test(monthKey)) continue;
    const incRaw = incomingStats[monthKey];
    if (!incRaw || typeof incRaw !== 'object' || Array.isArray(incRaw)) continue;

    const target = ensureRewindBucketShape(user.rewindStats[monthKey]);
    const inc = ensureRewindBucketShape(incRaw);

    target.totalSeconds = Math.max(target.totalSeconds, inc.totalSeconds);
    target.totalPlays = Math.max(target.totalPlays, inc.totalPlays);

    for (const [trackId, t] of Object.entries(inc.tracks)) {
      if (!t || typeof t !== 'object') continue;
      const safeId = String(trackId).slice(0, 128);
      const ex = target.tracks[safeId];
      if (ex && typeof ex === 'object') {
        ex.plays = Math.max(Number(ex.plays) || 0, Math.max(0, Math.round(Number(t.plays) || 0)));
        ex.seconds = Math.max(Number(ex.seconds) || 0, Math.max(0, Math.round(Number(t.seconds) || 0)));
        ex.lastPlayedAt = Math.max(Number(ex.lastPlayedAt) || 0, Number(t.lastPlayedAt) || 0);
        if (t.title) ex.title = String(t.title).slice(0, 160);
        if (t.artist) ex.artist = String(t.artist).slice(0, 120);
        if (t.thumbnail && !isPlaceholderThumb(t.thumbnail) && isPlaceholderThumb(ex.thumbnail)) {
          ex.thumbnail = String(t.thumbnail).slice(0, 400);
        }
        if (t.duration) ex.duration = String(t.duration).slice(0, 16);
        if (t.type) ex.type = String(t.type).slice(0, 24);
      } else {
        target.tracks[safeId] = {
          id: safeId,
          title: String(t.title || 'Untitled').slice(0, 160),
          artist: String(t.artist || 'AuraSound').slice(0, 120),
          thumbnail: String(t.thumbnail || '/icons/icon.svg').slice(0, 400),
          type: String(t.type || 'youtube').slice(0, 24),
          duration: String(t.duration || '0:00').slice(0, 16),
          plays: Math.max(0, Math.round(Number(t.plays) || 0)),
          seconds: Math.max(0, Math.round(Number(t.seconds) || 0)),
          lastPlayedAt: Number(t.lastPlayedAt) || 0
        };
      }
    }

    for (const [artistKey, a] of Object.entries(inc.artists)) {
      if (!a || typeof a !== 'object') continue;
      const safeKey = String(artistKey).toLowerCase().slice(0, 80);
      const ex = target.artists[safeKey];
      if (ex && typeof ex === 'object') {
        ex.plays = Math.max(Number(ex.plays) || 0, Math.max(0, Math.round(Number(a.plays) || 0)));
        ex.seconds = Math.max(Number(ex.seconds) || 0, Math.max(0, Math.round(Number(a.seconds) || 0)));
        if (a.name) ex.name = String(a.name).slice(0, 80);
        if (a.thumbnail && !isPlaceholderThumb(a.thumbnail) && isPlaceholderThumb(ex.thumbnail)) {
          ex.thumbnail = String(a.thumbnail).slice(0, 400);
        }
      } else {
        target.artists[safeKey] = {
          name: String(a.name || safeKey).slice(0, 80),
          plays: Math.max(0, Math.round(Number(a.plays) || 0)),
          seconds: Math.max(0, Math.round(Number(a.seconds) || 0)),
          thumbnail: String(a.thumbnail || '/icons/icon.svg').slice(0, 400)
        };
      }
    }

    for (let i = 0; i < 24; i++) {
      target.hours[i] = Math.max(Number(target.hours[i]) || 0, Number(inc.hours[i]) || 0);
    }

    const daySet = new Set(target.activeDays.filter(d => DAY_KEY_RE.test(d)));
    for (const d of inc.activeDays) {
      if (typeof d === 'string' && DAY_KEY_RE.test(d)) daySet.add(d);
    }
    target.activeDays = Array.from(daySet).sort().slice(-31);

    pruneRewindBucket(target);
    user.rewindStats[monthKey] = target;
  }

  user.updatedAt = Date.now();
  all[user.id] = user;
  persistToDisk();
  return user.rewindStats;
}

function sanitizeRewindSnapshot(raw, snapKey) {
  if (!SNAPSHOT_KEY_RE.test(snapKey)) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Array.isArray(raw.topTracks) || raw.topTracks.length === 0) return null;

  const [keyType, keyVal] = snapKey.split(':');
  const periodType = keyType === 'year' ? 'year' : 'month';
  const periodKey = keyVal;

  const topTracks = raw.topTracks
    .filter(t => t && typeof t === 'object' && t.id)
    .slice(0, 20)
    .map(t => ({
      id: String(t.id).slice(0, 128),
      title: String(t.title || 'Untitled').slice(0, 160),
      artist: String(t.artist || 'AuraSound').slice(0, 120),
      thumbnail: String(t.thumbnail || '/icons/icon.svg').slice(0, 400),
      type: String(t.type || 'youtube').slice(0, 24),
      duration: String(t.duration || '0:00').slice(0, 16),
      plays: Math.max(0, Math.round(Number(t.plays) || 0)),
      seconds: Math.max(0, Math.round(Number(t.seconds) || 0))
    }));
  if (topTracks.length === 0) return null;

  const topArtists = Array.isArray(raw.topArtists)
    ? raw.topArtists
        .filter(a => a && typeof a === 'object' && a.name)
        .slice(0, 5)
        .map(a => ({
          name: String(a.name).slice(0, 80),
          plays: Math.max(0, Math.round(Number(a.plays) || 0)),
          seconds: Math.max(0, Math.round(Number(a.seconds) || 0)),
          thumbnail: String(a.thumbnail || '/icons/icon.svg').slice(0, 400)
        }))
    : [];

  const validSlotKeys = ['morning', 'noon', 'evening', 'night', 'latenight'];
  const rawSlots = Array.isArray(raw.timeSlots) ? raw.timeSlots : [];
  const defaultRanges = { morning: '05–11', noon: '11–15', evening: '15–19', night: '19–23', latenight: '23–05' };
  const timeSlots = validSlotKeys.map(sk => {
    const found = rawSlots.find(s => s && s.key === sk);
    return {
      key: sk,
      range: found && typeof found.range === 'string' ? found.range.slice(0, 16) : defaultRanges[sk],
      count: Math.max(0, Math.round(Number(found?.count) || 0))
    };
  });

  const peakSlotKey = validSlotKeys.includes(raw.peakSlotKey) ? raw.peakSlotKey : 'night';

  let peakMonth = null;
  if (raw.peakMonth && typeof raw.peakMonth === 'object' && typeof raw.peakMonth.monthKey === 'string' && MONTH_KEY_RE.test(raw.peakMonth.monthKey)) {
    peakMonth = {
      monthKey: raw.peakMonth.monthKey,
      label: String(raw.peakMonth.label || raw.peakMonth.monthKey).slice(0, 60),
      seconds: Math.max(0, Math.round(Number(raw.peakMonth.seconds) || 0)),
      minutes: Math.max(1, Math.round(Number(raw.peakMonth.minutes) || 1)),
      topTrackTitle: String(raw.peakMonth.topTrackTitle || '').slice(0, 160)
    };
  }

  const personaRaw = (raw.persona && typeof raw.persona === 'object') ? raw.persona : {};
  const persona = {
    key: String(personaRaw.key || '').slice(0, 40),
    icon: String(personaRaw.icon || '✨').slice(0, 12),
    title: String(personaRaw.title || 'Vibe Curator').slice(0, 60),
    desc: String(personaRaw.desc || '').slice(0, 260)
  };

  const totalSeconds = Math.max(0, Math.round(Number(raw.totalSeconds) || 0));
  const totalMinutes = Math.max(0, Math.round(Number(raw.totalMinutes) || (totalSeconds > 0 ? Math.max(1, Math.round(totalSeconds / 60)) : 0)));
  const totalHours = Number.isFinite(Number(raw.totalHours)) ? +(Number(raw.totalHours)).toFixed(1) : +(totalMinutes / 60).toFixed(1);

  return {
    periodType,
    periodKey,
    lockedAt: Number(raw.lockedAt) > 0 ? Math.round(Number(raw.lockedAt)) : Date.now(),
    totalSeconds,
    totalMinutes,
    totalHours,
    totalPlays: Math.max(0, Math.round(Number(raw.totalPlays) || 0)),
    uniqueTracks: Math.max(topTracks.length, Math.round(Number(raw.uniqueTracks) || 0)),
    uniqueArtists: Math.max(topArtists.length, Math.round(Number(raw.uniqueArtists) || 0)),
    activeDaysCount: Math.max(0, Math.round(Number(raw.activeDaysCount) || 0)),
    longestStreak: Math.max(0, Math.round(Number(raw.longestStreak) || 0)),
    topTracks,
    topArtists,
    timeSlots,
    peakSlotKey,
    peakMonth,
    persona,
    isPreviewFromHistory: Boolean(raw.isPreviewFromHistory)
  };
}

function getUserRewindSnapshots(rawKey) {
  const user = getUser(rawKey);
  if (!user || !user.rewindSnapshots || typeof user.rewindSnapshots !== 'object' || Array.isArray(user.rewindSnapshots)) {
    return {};
  }
  return user.rewindSnapshots;
}

function mergeUserRewindSnapshots(rawKey, incomingSnapshots) {
  if (!rawKey || !incomingSnapshots || typeof incomingSnapshots !== 'object' || Array.isArray(incomingSnapshots)) {
    return getUserRewindSnapshots(rawKey);
  }

  const all = getAllUsers();
  const user = ensureUserForRewind(rawKey);
  if (!user) return {};

  let changed = false;
  for (const [snapKey, incRaw] of Object.entries(incomingSnapshots)) {
    if (!SNAPSHOT_KEY_RE.test(snapKey)) continue;
    const sanitized = sanitizeRewindSnapshot(incRaw, snapKey);
    if (!sanitized) continue;

    const existing = user.rewindSnapshots[snapKey];
    if (!existing || typeof existing !== 'object' || !Array.isArray(existing.topTracks) || existing.topTracks.length === 0) {
      user.rewindSnapshots[snapKey] = sanitized;
      changed = true;
    } else {
      // First-locked-wins: only replace if incoming lockedAt is strictly earlier
      const existingLocked = Number(existing.lockedAt) || 0;
      const incomingLocked = Number(sanitized.lockedAt) || 0;
      if (incomingLocked > 0 && (existingLocked === 0 || incomingLocked < existingLocked)) {
        user.rewindSnapshots[snapKey] = sanitized;
        changed = true;
      }
    }
  }

  const keys = Object.keys(user.rewindSnapshots).filter(k => SNAPSHOT_KEY_RE.test(k));
  if (keys.length > MAX_REWIND_SNAPSHOTS) {
    keys.sort((a, b) => {
      const pa = a.split(':')[1] || '';
      const pb = b.split(':')[1] || '';
      return pb.localeCompare(pa);
    });
    const pruned = {};
    for (let i = 0; i < MAX_REWIND_SNAPSHOTS; i++) {
      pruned[keys[i]] = user.rewindSnapshots[keys[i]];
    }
    user.rewindSnapshots = pruned;
    changed = true;
  }

  if (changed) {
    user.updatedAt = Date.now();
    all[user.id] = user;
    persistToDisk();
  }
  return user.rewindSnapshots;
}

module.exports = {
  getUser,
  loginOrRegisterUser,
  updateUserProfile,
  getUserFavorites,
  toggleUserFavorite,
  setUserFavorites,
  getUserHistory,
  addTrackToHistory,
  getUserTaste,
  saveUserTaste,
  getUserRewindStats,
  recordRewindPlay,
  mergeUserRewindStats,
  getUserRewindSnapshots,
  mergeUserRewindSnapshots,
  getActiveSession,
  setActiveSession,
  clearActiveSession,
  normalizeUserKey
};
