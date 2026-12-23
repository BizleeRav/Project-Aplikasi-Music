/**
 * AuraSound — Aura Rewind Engine
 * Monthly + Yearly Music Recap (Spotify Wrapped / YouTube Music Recap style)
 *
 * Designed for ultra-low RAM, storage (<0.5 MB/year), and mobile data usage:
 *  - Compact aggregated monthly buckets (max 150 tracks / 80 artists per month)
 *  - Story DOM & offscreen Canvas created lazily on open() and destroyed on close()
 *  - Data-Saver BGM: auto-plays ONLY when Top #1 is already cached in IndexedDB (0 KB)
 */
(function () {
  'use strict';

  const MAX_TRACKS_PER_MONTH = 150;
  const MAX_ARTISTS_PER_MONTH = 80;
  const TOTAL_SLIDES = 7;
  const SLIDE_DURATION_MS = 6500;
  const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  const DAY_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const SNAPSHOT_KEY_RE = /^(?:year:\d{4}|month:\d{4}-(0[1-9]|1[0-2]))$/;

  const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(n) {
    const num = Math.max(0, Math.round(Number(n) || 0));
    try {
      return num.toLocaleString('id-ID');
    } catch (e) {
      return String(num);
    }
  }

  function cleanArtistName(raw) {
    return String(raw || 'AuraSound').split('•')[0].split(',')[0].trim().slice(0, 80) || 'AuraSound';
  }

  function parseDurToSec(dur) {
    if (typeof dur === 'number' && isFinite(dur) && dur > 0) return Math.round(dur);
    if (!dur || typeof dur !== 'string') return 210;
    const parts = dur.trim().split(':').map(Number);
    if (parts.some(isNaN)) return 210;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 210;
  }

  function isPlaceholderThumb(url) {
    if (!url || typeof url !== 'string') return true;
    const u = url.trim().toLowerCase();
    return !u || u.includes('/icons/icon.svg') || u.includes('/images/supermix.jpg') || u.includes('/images/avatar.jpg');
  }

  function upgradeYtThumb(url) {
    if (!url || typeof url !== 'string') return url;
    // Replace 4:3 hqdefault.jpg (which adds black top/bottom bars) with 16:9 mqdefault.jpg
    if (/i\.ytimg\.com\/vi\/[a-zA-Z0-9_-]{11}\/hqdefault\.jpg/i.test(url)) {
      return url.replace(/\/hqdefault\.jpg/i, '/mqdefault.jpg');
    }
    return url;
  }

  function getBestThumb(track) {
    if (track && !isPlaceholderThumb(track.thumbnail)) {
      return upgradeYtThumb(track.thumbnail.trim());
    }
    if (track && track.id && /^[a-zA-Z0-9_-]{11}$/.test(String(track.id)) && (!track.type || track.type === 'youtube')) {
      return `https://i.ytimg.com/vi/${encodeURIComponent(track.id)}/mqdefault.jpg`;
    }
    return '/images/supermix.jpg';
  }

  const ARTIST_AVATAR_CACHE_KEY = 'aurasound_rewind_artist_avatars_v1';
  const ARTIST_AVATAR_TTL_MS = 14 * 24 * 60 * 60 * 1000;
  const ARTIST_AVATAR_MAX = 60;

  function toMonthKey(date) {
    const d = date instanceof Date ? date : new Date(date || Date.now());
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function toDayKey(date) {
    const d = date instanceof Date ? date : new Date(date || Date.now());
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function createEmptyBucket() {
    return {
      totalSeconds: 0,
      totalPlays: 0,
      tracks: {},
      artists: {},
      hours: new Array(24).fill(0),
      activeDays: []
    };
  }

  function ensureBucket(b) {
    const out = (b && typeof b === 'object' && !Array.isArray(b)) ? b : createEmptyBucket();
    out.totalSeconds = Math.max(0, Math.round(Number(out.totalSeconds) || 0));
    out.totalPlays = Math.max(0, Math.round(Number(out.totalPlays) || 0));
    if (!out.tracks || typeof out.tracks !== 'object' || Array.isArray(out.tracks)) out.tracks = {};
    if (!out.artists || typeof out.artists !== 'object' || Array.isArray(out.artists)) out.artists = {};
    if (!Array.isArray(out.hours) || out.hours.length !== 24) {
      const hrs = new Array(24).fill(0);
      if (Array.isArray(out.hours)) {
        for (let i = 0; i < Math.min(24, out.hours.length); i++) hrs[i] = Math.max(0, Math.round(Number(out.hours[i]) || 0));
      }
      out.hours = hrs;
    }
    if (!Array.isArray(out.activeDays)) out.activeDays = [];
    return out;
  }

  function pruneBucket(bucket) {
    const tEntries = Object.entries(bucket.tracks || {});
    if (tEntries.length > MAX_TRACKS_PER_MONTH) {
      tEntries.sort((a, b) => ((Number(b[1]?.plays) || 0) * 180 + (Number(b[1]?.seconds) || 0)) - ((Number(a[1]?.plays) || 0) * 180 + (Number(a[1]?.seconds) || 0)));
      const next = {};
      for (let i = 0; i < MAX_TRACKS_PER_MONTH; i++) next[tEntries[i][0]] = tEntries[i][1];
      bucket.tracks = next;
    }
    const aEntries = Object.entries(bucket.artists || {});
    if (aEntries.length > MAX_ARTISTS_PER_MONTH) {
      aEntries.sort((a, b) => ((Number(b[1]?.plays) || 0) * 180 + (Number(b[1]?.seconds) || 0)) - ((Number(a[1]?.plays) || 0) * 180 + (Number(a[1]?.seconds) || 0)));
      const next = {};
      for (let i = 0; i < MAX_ARTISTS_PER_MONTH; i++) next[aEntries[i][0]] = aEntries[i][1];
      bucket.artists = next;
    }
    if (bucket.activeDays.length > 31) {
      bucket.activeDays = Array.from(new Set(bucket.activeDays.filter(d => DAY_KEY_RE.test(d)))).sort().slice(-31);
    }
    return bucket;
  }

  function mergeBucketsInto(target, inc) {
    const t = ensureBucket(target);
    const s = ensureBucket(inc);
    let localAhead = false;

    if (t.totalSeconds > s.totalSeconds || t.totalPlays > s.totalPlays) localAhead = true;
    t.totalSeconds = Math.max(t.totalSeconds, s.totalSeconds);
    t.totalPlays = Math.max(t.totalPlays, s.totalPlays);

    for (const [id, tr] of Object.entries(s.tracks)) {
      if (!tr || typeof tr !== 'object') continue;
      const ex = t.tracks[id];
      if (ex && typeof ex === 'object') {
        if ((Number(ex.plays) || 0) > (Number(tr.plays) || 0) || (Number(ex.seconds) || 0) > (Number(tr.seconds) || 0)) localAhead = true;
        ex.plays = Math.max(Number(ex.plays) || 0, Math.max(0, Math.round(Number(tr.plays) || 0)));
        ex.seconds = Math.max(Number(ex.seconds) || 0, Math.max(0, Math.round(Number(tr.seconds) || 0)));
        ex.lastPlayedAt = Math.max(Number(ex.lastPlayedAt) || 0, Number(tr.lastPlayedAt) || 0);
        if (tr.title) ex.title = tr.title;
        if (tr.artist) ex.artist = tr.artist;
        if (tr.thumbnail && (!ex.thumbnail || ex.thumbnail === '/icons/icon.svg')) ex.thumbnail = tr.thumbnail;
        if (tr.duration) ex.duration = tr.duration;
        if (tr.type) ex.type = tr.type;
      } else {
        t.tracks[id] = { ...tr };
      }
    }

    for (const [k, ar] of Object.entries(s.artists)) {
      if (!ar || typeof ar !== 'object') continue;
      const ex = t.artists[k];
      if (ex && typeof ex === 'object') {
        if ((Number(ex.plays) || 0) > (Number(ar.plays) || 0) || (Number(ex.seconds) || 0) > (Number(ar.seconds) || 0)) localAhead = true;
        ex.plays = Math.max(Number(ex.plays) || 0, Math.max(0, Math.round(Number(ar.plays) || 0)));
        ex.seconds = Math.max(Number(ex.seconds) || 0, Math.max(0, Math.round(Number(ar.seconds) || 0)));
        if (ar.name) ex.name = ar.name;
        if (ar.thumbnail && (!ex.thumbnail || ex.thumbnail === '/icons/icon.svg')) ex.thumbnail = ar.thumbnail;
      } else {
        t.artists[k] = { ...ar };
      }
    }

    for (let i = 0; i < 24; i++) {
      if ((Number(t.hours[i]) || 0) > (Number(s.hours[i]) || 0)) localAhead = true;
      t.hours[i] = Math.max(Number(t.hours[i]) || 0, Number(s.hours[i]) || 0);
    }

    const daySet = new Set(t.activeDays.filter(d => DAY_KEY_RE.test(d)));
    for (const d of s.activeDays) {
      if (DAY_KEY_RE.test(d)) daySet.add(d);
    }
    if (daySet.size > s.activeDays.length) localAhead = true;
    t.activeDays = Array.from(daySet).sort().slice(-31);

    pruneBucket(t);
    return { bucket: t, localAhead };
  }

  function computeLongestStreak(dayKeys) {
    if (!Array.isArray(dayKeys) || dayKeys.length === 0) return 0;
    const sorted = Array.from(new Set(dayKeys.filter(d => DAY_KEY_RE.test(d)))).sort();
    let best = 1;
    let cur = 1;
    for (let i = 1; i < sorted.length; i++) {
      const prev = new Date(sorted[i - 1] + 'T00:00:00').getTime();
      const curr = new Date(sorted[i] + 'T00:00:00').getTime();
      const diffDays = Math.round((curr - prev) / 86400000);
      if (diffDays === 1) {
        cur += 1;
        if (cur > best) best = cur;
      } else if (diffDays > 1) {
        cur = 1;
      }
    }
    return best;
  }

  class AuraRewindEngine {
    constructor() {
      this.app = null;
      this.stats = {};
      this.snapshots = {};
      this._hasSyncedOnce = false;
      this._session = null;
      this._overlayEl = null;
      this._stageEl = null;
      this._bgmAudio = null;
      this._bgmBlobUrl = null;
      this._bgmIsCached = false;
      this._bgmPlaying = false;
      this._bgmLoading = false;
      this._bgmWasMainPlaying = false;
      this._bgmMode = 'none';
      this._bgmTrackId = null;
      this._bgmTimeout = null;
      this._bgmRequestSeq = 0;
      this._slideTimer = null;
      this._timerStartedAt = 0;
      this._timerRemaining = SLIDE_DURATION_MS;
      this._isPaused = false;
      this._holdTimeout = null;
      this._holdTriggered = false;
      this._pointerStartX = 0;
      this._pointerStartY = 0;
      this._currentSlide = 0;
      this._currentPeriodType = 'year';
      this._currentPeriodKey = String(new Date().getFullYear());
      this._currentData = null;
      this._posterTheme = 'aurora';
      this._countAnimId = null;
      this._boundKeyHandler = (e) => this._handleKeyDown(e);
      this._isSyncing = false;
    }

    init(appInstance) {
      this.app = appInstance || window.app || null;
      this.stats = this._loadLocalStats();
      this.snapshots = this._loadLocalSnapshots();
      this.renderHomeBanner();
      this.syncWithServer();
    }

    isEn() {
      return Boolean(this.app && this.app.userProfile && this.app.userProfile.lang === 'en');
    }

    getUserKey() {
      if (this.app && typeof this.app.getUserKey === 'function') {
        return this.app.getUserKey() || 'guest';
      }
      return 'guest';
    }

    getAuthHeaders() {
      const userKey = this.getUserKey();
      return {
        'Content-Type': 'application/json',
        'x-user-email': (this.app && this.app.currentUser && this.app.currentUser.email) || '',
        'x-user-id': userKey,
        'x-device-id': userKey
      };
    }

    storageKey() {
      return 'aurasound_rewind_v1_' + String(this.getUserKey()).toLowerCase().replace(/[^a-z0-9@._-]/g, '_');
    }

    snapshotsStorageKey() {
      return 'aurasound_rewind_snapshots_v1_' + String(this.getUserKey()).toLowerCase().replace(/[^a-z0-9@._-]/g, '_');
    }

    _getSnapshotKey(periodType, periodKey) {
      return `${periodType}:${periodKey}`;
    }

    _loadLocalSnapshots() {
      try {
        const raw = localStorage.getItem(this.snapshotsStorageKey());
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        const cleaned = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (SNAPSHOT_KEY_RE.test(k) && v && typeof v === 'object' && Array.isArray(v.topTracks) && v.topTracks.length > 0) {
            cleaned[k] = v;
          }
        }
        return cleaned;
      } catch (e) {
        return {};
      }
    }

    _saveLocalSnapshots() {
      try {
        localStorage.setItem(this.snapshotsStorageKey(), JSON.stringify(this.snapshots));
      } catch (e) {
        console.warn('[AuraRewind] localStorage snapshot save warning:', e);
      }
    }

    _serializeSnapshot(data) {
      const topTracks = (Array.isArray(data.topTracks) ? data.topTracks : []).slice(0, 20).map(t => ({
        id: String(t.id),
        title: String(t.title || 'Untitled'),
        artist: String(t.artist || 'AuraSound'),
        thumbnail: getBestThumb(t),
        type: String(t.type || 'youtube'),
        duration: String(t.duration || '0:00'),
        plays: Math.max(0, Math.round(Number(t.plays) || 0)),
        seconds: Math.max(0, Math.round(Number(t.seconds) || 0))
      }));

      const topArtists = (Array.isArray(data.topArtists) ? data.topArtists : []).slice(0, 5).map(a => ({
        name: String(a.name || 'AuraSound'),
        plays: Math.max(0, Math.round(Number(a.plays) || 0)),
        seconds: Math.max(0, Math.round(Number(a.seconds) || 0)),
        thumbnail: String(a.thumbnail || '/images/supermix.jpg')
      }));

      const defaultRanges = { morning: '05–11', noon: '11–15', evening: '15–19', night: '19–23', latenight: '23–05' };
      const slotKeys = ['morning', 'noon', 'evening', 'night', 'latenight'];
      const rawSlots = Array.isArray(data.timeSlots) ? data.timeSlots : [];
      const timeSlots = slotKeys.map(sk => {
        const found = rawSlots.find(s => s && s.key === sk);
        return {
          key: sk,
          range: found && found.range ? String(found.range) : defaultRanges[sk],
          count: Math.max(0, Math.round(Number(found?.count) || 0))
        };
      });

      const persona = data.persona ? {
        key: String(data.persona.key || ''),
        icon: String(data.persona.icon || '✨'),
        title: String(data.persona.title || 'Vibe Curator'),
        desc: String(data.persona.desc || '')
      } : { key: '', icon: '✨', title: 'Vibe Curator', desc: '' };

      return {
        periodType: data.periodType === 'year' ? 'year' : 'month',
        periodKey: String(data.periodKey),
        lockedAt: Number(data.lockedAt) > 0 ? Math.round(Number(data.lockedAt)) : Date.now(),
        totalSeconds: Math.max(0, Math.round(Number(data.totalSeconds) || 0)),
        totalMinutes: Math.max(0, Math.round(Number(data.totalMinutes) || 0)),
        totalHours: Number.isFinite(Number(data.totalHours)) ? +(Number(data.totalHours)).toFixed(1) : 0,
        totalPlays: Math.max(0, Math.round(Number(data.totalPlays) || 0)),
        uniqueTracks: Math.max(topTracks.length, Math.round(Number(data.uniqueTracks) || 0)),
        uniqueArtists: Math.max(topArtists.length, Math.round(Number(data.uniqueArtists) || 0)),
        activeDaysCount: Math.max(0, Math.round(Number(data.activeDaysCount) || 0)),
        longestStreak: Math.max(0, Math.round(Number(data.longestStreak) || 0)),
        topTracks,
        topArtists,
        timeSlots,
        peakSlotKey: (data.peakSlot && data.peakSlot.key) ? String(data.peakSlot.key) : 'night',
        peakMonth: data.peakMonth ? { ...data.peakMonth } : null,
        persona,
        isPreviewFromHistory: Boolean(data.isPreviewFromHistory)
      };
    }

    _hydrateSnapshot(snap) {
      const en = this.isEn();
      const slotLabels = {
        morning: en ? 'Morning' : 'Pagi',
        noon: en ? 'Midday' : 'Siang',
        evening: en ? 'Evening' : 'Sore',
        night: en ? 'Night' : 'Malam',
        latenight: en ? 'Late' : 'Begadang'
      };
      const defaultRanges = { morning: '05–11', noon: '11–15', evening: '15–19', night: '19–23', latenight: '23–05' };
      const slotKeys = ['morning', 'noon', 'evening', 'night', 'latenight'];
      const rawSlots = Array.isArray(snap.timeSlots) ? snap.timeSlots : [];
      const timeSlots = slotKeys.map(sk => {
        const found = rawSlots.find(s => s && s.key === sk);
        return {
          key: sk,
          label: slotLabels[sk],
          range: found && found.range ? String(found.range) : defaultRanges[sk],
          count: Math.max(0, Math.round(Number(found?.count) || 0))
        };
      });
      const peakSlot = timeSlots.find(s => s.key === snap.peakSlotKey) || timeSlots[3];

      const personaDescMap = {
        'Midnight Dreamer': en
          ? 'Your best music moments happen when the city finally goes quiet.'
          : 'Momen musik terbaikmu selalu hadir saat malam sudah tenang dan dunia terlelap.',
        'Morning Energizer': en
          ? 'You kick off every day with crisp beats and fresh energy.'
          : 'Kamu selalu memulai hari lebih hidup ditemani playlist favorit sejak pagi.',
        'On-Repeat Loyalist': en
          ? 'When a track hits right, you replay it until every lyric feels like home.'
          : 'Begitu nemu satu lagu yang pas di hati, kamu rela memutarnya berulang kali tanpa bosan.',
        'Sound Explorer': en
          ? 'You love wandering across artists, genres, and fresh moods.'
          : 'Selera musikmu luas banget — selalu penasaran menjelajahi artis dan nuansa baru.',
        'Aura Devotee': en
          ? 'Music is your daily companion — steady rhythm, deep focus, pure vibes.'
          : 'Musik sudah jadi teman harian setia yang selalu nemenin aktivitas dan mood-mu.',
        'Vibe Curator': en
          ? 'Every track you pick is chosen for the exact feeling of the moment.'
          : 'Setiap lagu yang kamu putar selalu dipilih dengan rasa dan vibe yang tepat.'
      };

      const rawPersona = snap.persona || {};
      const personaTitle = rawPersona.title || 'Vibe Curator';
      const persona = {
        key: rawPersona.key || '',
        icon: rawPersona.icon || '✨',
        title: personaTitle,
        desc: personaDescMap[personaTitle] || rawPersona.desc || ''
      };

      const topTracks = (Array.isArray(snap.topTracks) ? snap.topTracks : []).map(t => ({
        ...t,
        thumbnail: getBestThumb(t)
      }));

      const topArtists = (Array.isArray(snap.topArtists) ? snap.topArtists : []).map(a => {
        const cachedAvatar = this._getCachedArtistAvatar(a.name);
        return {
          ...a,
          thumbnail: (cachedAvatar && !isPlaceholderThumb(cachedAvatar))
            ? cachedAvatar
            : (a.thumbnail || '/images/supermix.jpg')
        };
      });

      const totalSeconds = Math.max(0, Math.round(Number(snap.totalSeconds) || 0));
      const totalMinutes = Math.max(0, Math.round(Number(snap.totalMinutes) || (totalSeconds > 0 ? Math.max(1, Math.round(totalSeconds / 60)) : 0)));
      const totalHours = Number.isFinite(Number(snap.totalHours)) ? +(Number(snap.totalHours)).toFixed(1) : +(totalMinutes / 60).toFixed(1);

      return {
        periodType: snap.periodType === 'year' ? 'year' : 'month',
        periodKey: String(snap.periodKey),
        label: this.getPeriodLabel(snap.periodType, snap.periodKey),
        shortLabel: this.getPeriodLabel(snap.periodType, snap.periodKey, true),
        totalSeconds,
        totalMinutes,
        totalHours,
        totalPlays: Math.max(0, Math.round(Number(snap.totalPlays) || 0)),
        uniqueTracks: Math.max(topTracks.length, Math.round(Number(snap.uniqueTracks) || 0)),
        uniqueArtists: Math.max(topArtists.length, Math.round(Number(snap.uniqueArtists) || 0)),
        activeDaysCount: Math.max(0, Math.round(Number(snap.activeDaysCount) || 0)),
        longestStreak: Math.max(0, Math.round(Number(snap.longestStreak) || 0)),
        topTracks,
        topArtists,
        timeSlots,
        peakSlot,
        peakMonth: snap.peakMonth ? { ...snap.peakMonth } : null,
        persona,
        isPreviewFromHistory: Boolean(snap.isPreviewFromHistory),
        isLocked: true,
        lockedAt: Number(snap.lockedAt) || 0,
        isEmpty: topTracks.length === 0
      };
    }

    lockPeriodSnapshot(periodType, periodKey, data) {
      const key = this._getSnapshotKey(periodType, periodKey);
      if (!SNAPSHOT_KEY_RE.test(key)) return false;
      if (!data || data.isEmpty || !Array.isArray(data.topTracks) || data.topTracks.length === 0) return false;
      if (this.snapshots && this.snapshots[key]) return false;

      this.snapshots = this.snapshots || {};
      this.snapshots[key] = this._serializeSnapshot(data);
      this._saveLocalSnapshots();

      const userKey = this.getUserKey();
      fetch('/api/user/rewind/sync', {
        method: 'POST',
        headers: this.getAuthHeaders(),
        body: JSON.stringify({
          userId: userKey,
          rewindStats: this.stats,
          rewindSnapshots: this.snapshots
        })
      }).catch(() => {});
      return true;
    }

    _loadLocalStats() {
      try {
        const raw = localStorage.getItem(this.storageKey());
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        const cleaned = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (MONTH_KEY_RE.test(k)) cleaned[k] = ensureBucket(v);
        }
        return cleaned;
      } catch (e) {
        return {};
      }
    }

    _saveLocalStats() {
      try {
        localStorage.setItem(this.storageKey(), JSON.stringify(this.stats));
      } catch (e) {
        console.warn('[AuraRewind] localStorage save warning:', e);
      }
    }

    onUserChanged() {
      this.stats = this._loadLocalStats();
      this.snapshots = this._loadLocalSnapshots();
      this._hasSyncedOnce = false;
      this.renderHomeBanner();
      this.syncWithServer();
    }

    async syncWithServer() {
      if (this._isSyncing) return;
      this._isSyncing = true;
      let snapshotChanged = false;
      try {
        const userKey = this.getUserKey();
        const res = await fetch(`/api/user/rewind?userId=${encodeURIComponent(userKey)}`, {
          headers: this.getAuthHeaders()
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!data || !data.success) return;

        const serverStats = (data.rewindStats && typeof data.rewindStats === 'object') ? data.rewindStats : {};
        const serverSnapshots = (data.rewindSnapshots && typeof data.rewindSnapshots === 'object') ? data.rewindSnapshots : {};
        const serverKeys = Object.keys(serverStats).filter(k => MONTH_KEY_RE.test(k));
        const localKeys = Object.keys(this.stats).filter(k => MONTH_KEY_RE.test(k));
        const serverSnapKeys = Object.keys(serverSnapshots).filter(k => SNAPSHOT_KEY_RE.test(k));
        const localSnapKeys = Object.keys(this.snapshots || {}).filter(k => SNAPSHOT_KEY_RE.test(k));

        let needPushBack = false;

        if (serverKeys.length === 0 && localKeys.length > 0) {
          needPushBack = true;
        } else if (serverKeys.length > 0) {
          const allKeys = new Set([...serverKeys, ...localKeys]);
          for (const mk of allKeys) {
            if (!serverStats[mk] && this.stats[mk]) {
              needPushBack = true;
            } else if (serverStats[mk] && !this.stats[mk]) {
              this.stats[mk] = ensureBucket(serverStats[mk]);
            } else {
              const { bucket, localAhead } = mergeBucketsInto(this.stats[mk], serverStats[mk]);
              this.stats[mk] = bucket;
              if (localAhead) needPushBack = true;
            }
          }
          this._saveLocalStats();
        }

        // First-locked-wins snapshot merge across laptop & phone
        const allSnapKeys = new Set([...serverSnapKeys, ...localSnapKeys]);
        for (const sk of allSnapKeys) {
          const srv = serverSnapshots[sk];
          const loc = this.snapshots[sk];
          if (srv && (!loc || !Array.isArray(loc.topTracks) || loc.topTracks.length === 0)) {
            if (Array.isArray(srv.topTracks) && srv.topTracks.length > 0) {
              this.snapshots[sk] = srv;
              snapshotChanged = true;
            }
          } else if (loc && !srv) {
            needPushBack = true;
          } else if (srv && loc && Array.isArray(srv.topTracks) && srv.topTracks.length > 0) {
            const srvLocked = Number(srv.lockedAt) || 0;
            const locLocked = Number(loc.lockedAt) || 0;
            if (srvLocked > 0 && (locLocked === 0 || srvLocked < locLocked)) {
              this.snapshots[sk] = srv;
              snapshotChanged = true;
            } else if (locLocked > 0 && (srvLocked === 0 || locLocked < srvLocked)) {
              needPushBack = true;
            }
          }
        }
        if (snapshotChanged) {
          this._saveLocalSnapshots();
        }

        if (needPushBack) {
          fetch('/api/user/rewind/sync', {
            method: 'POST',
            headers: this.getAuthHeaders(),
            body: JSON.stringify({
              userId: userKey,
              rewindStats: this.stats,
              rewindSnapshots: this.snapshots
            })
          }).catch(() => {});
        }
      } catch (e) {
        // Offline or network hiccup — local stats & snapshots continue working smoothly
      } finally {
        this._isSyncing = false;
        this._hasSyncedOnce = true;
        this.renderHomeBanner();
        if (snapshotChanged && this._overlayEl && this._currentPeriodType && this._currentPeriodKey) {
          this._currentData = this.computeRewindData(this._currentPeriodType, this._currentPeriodKey);
          this._renderSlide(this._currentSlide);
        }
      }
    }

    // ==========================================
    // PLAYBACK SESSION TRACKING (Low Overhead)
    // ==========================================
    onTrackStart(track) {
      if (!track || !track.id || track.id === 'dsp-test-demo') return;
      this.flushCurrentSession(false, false);
      this._session = {
        track: {
          id: String(track.id),
          title: String(track.title || 'Untitled'),
          artist: String(track.artist || 'AuraSound'),
          thumbnail: getBestThumb(track),
          duration: String(track.duration || '0:00'),
          type: String(track.type || 'youtube')
        },
        activeSeconds: 0,
        lastProgressPos: null,
        lastTickTs: Date.now(),
        flushed: false,
        startedAt: Date.now()
      };
    }

    onProgressTick(track, currentSec, durationSec, isPlaying) {
      const s = this._session;
      if (!s || s.flushed || !track || s.track.id !== String(track.id)) return;
      const now = Date.now();
      if (!isPlaying) {
        s.lastTickTs = now;
        if (Number.isFinite(currentSec)) s.lastProgressPos = currentSec;
        return;
      }

      let delta = 0;
      if (Number.isFinite(currentSec) && s.lastProgressPos !== null) {
        const posDelta = currentSec - s.lastProgressPos;
        if (posDelta > 0 && posDelta <= 4) {
          delta = posDelta;
        }
      } else {
        const wallDelta = (now - s.lastTickTs) / 1000;
        if (wallDelta > 0 && wallDelta <= 2.5) {
          delta = wallDelta;
        }
      }

      s.lastTickTs = now;
      if (Number.isFinite(currentSec)) s.lastProgressPos = currentSec;
      if (delta > 0) {
        const cap = (Number.isFinite(durationSec) && durationSec > 15) ? Math.min(1800, durationSec) : 1800;
        s.activeSeconds = Math.min(cap, s.activeSeconds + delta);
      }
    }

    onTrackComplete(track) {
      if (this._session && (!track || this._session.track.id === String(track.id))) {
        this.flushCurrentSession(false, true);
      }
    }

    flushCurrentSession(useBeacon = false, completed = false) {
      const s = this._session;
      if (!s || s.flushed) return;

      const secs = Math.round(s.activeSeconds);
      const qualifies = secs >= 30 || (completed && secs >= 15);
      s.flushed = true;
      if (!qualifies) return;

      const playedAt = Date.now();
      const d = new Date(playedAt);
      const monthKey = toMonthKey(d);
      const dayKey = toDayKey(d);
      const hour = d.getHours();

      const payload = {
        track: s.track,
        playedSeconds: Math.min(1800, Math.max(15, secs)),
        playedAt,
        monthKey,
        dayKey,
        hour,
        completed: Boolean(completed)
      };

      // Update local monthly bucket immediately
      this._recordLocalEvent(payload);
      this._saveLocalStats();

      // Send tiny ~250B event to backend
      try {
        fetch('/api/user/rewind/log', {
          method: 'POST',
          headers: this.getAuthHeaders(),
          body: JSON.stringify({ ...payload, userId: this.getUserKey() }),
          keepalive: Boolean(useBeacon)
        }).catch(() => {});
      } catch (e) {}

      if (this.app && this.app.activeTab === 'home') {
        this.renderHomeBanner();
      }
    }

    _recordLocalEvent(evt) {
      const bucket = ensureBucket(this.stats[evt.monthKey]);
      const secs = evt.playedSeconds;
      bucket.totalSeconds += secs;
      bucket.totalPlays += 1;

      const tId = evt.track.id;
      const thumb = evt.track.thumbnail || '/images/supermix.jpg';
      if (bucket.tracks[tId]) {
        bucket.tracks[tId].plays = (Number(bucket.tracks[tId].plays) || 0) + 1;
        bucket.tracks[tId].seconds = (Number(bucket.tracks[tId].seconds) || 0) + secs;
        bucket.tracks[tId].lastPlayedAt = evt.playedAt;
        if (evt.track.title) bucket.tracks[tId].title = evt.track.title;
        if (evt.track.artist) bucket.tracks[tId].artist = evt.track.artist;
        if (thumb) bucket.tracks[tId].thumbnail = thumb;
      } else {
        bucket.tracks[tId] = {
          id: tId,
          title: evt.track.title,
          artist: evt.track.artist,
          thumbnail: thumb,
          type: evt.track.type,
          duration: evt.track.duration,
          plays: 1,
          seconds: secs,
          lastPlayedAt: evt.playedAt
        };
      }

      const artistName = cleanArtistName(evt.track.artist);
      const artistKey = artistName.toLowerCase();
      if (bucket.artists[artistKey]) {
        bucket.artists[artistKey].plays = (Number(bucket.artists[artistKey].plays) || 0) + 1;
        bucket.artists[artistKey].seconds = (Number(bucket.artists[artistKey].seconds) || 0) + secs;
        if (isPlaceholderThumb(bucket.artists[artistKey].thumbnail) && !isPlaceholderThumb(thumb)) {
          bucket.artists[artistKey].thumbnail = thumb;
        }
      } else {
        bucket.artists[artistKey] = {
          name: artistName,
          plays: 1,
          seconds: secs,
          thumbnail: thumb
        };
      }

      const hr = Math.min(23, Math.max(0, Number(evt.hour) || 0));
      bucket.hours[hr] = (Number(bucket.hours[hr]) || 0) + 1;
      if (DAY_KEY_RE.test(evt.dayKey) && !bucket.activeDays.includes(evt.dayKey) && bucket.activeDays.length < 31) {
        bucket.activeDays.push(evt.dayKey);
        bucket.activeDays.sort();
      }
      pruneBucket(bucket);
      this.stats[evt.monthKey] = bucket;
    }

    // ==========================================
    // PERIODS, AGGREGATION, PERSONA & FALLBACK
    // ==========================================
    getPeriodLabel(periodType, periodKey, short = false) {
      const names = this.isEn() ? MONTHS_EN : MONTHS_ID;
      if (periodType === 'year') {
        return short ? String(periodKey) : `Aura Rewind ${periodKey}`;
      }
      if (MONTH_KEY_RE.test(periodKey)) {
        const [y, m] = periodKey.split('-').map(Number);
        const mName = names[m - 1] || periodKey;
        return short ? `${mName.slice(0, 3)} ${y}` : `Rewind ${mName} ${y}`;
      }
      return `Aura Rewind ${periodKey}`;
    }

    getAvailablePeriods() {
      const now = new Date();
      const curYear = String(now.getFullYear());
      const curMonth = toMonthKey(now);
      const monthSet = new Set([curMonth]);
      const yearSet = new Set([curYear]);

      for (const mk of Object.keys(this.stats)) {
        if (MONTH_KEY_RE.test(mk)) {
          monthSet.add(mk);
          yearSet.add(mk.slice(0, 4));
        }
      }

      for (const sk of Object.keys(this.snapshots || {})) {
        if (SNAPSHOT_KEY_RE.test(sk)) {
          const [t, k] = sk.split(':');
          if (t === 'year') yearSet.add(k);
          else if (t === 'month') {
            monthSet.add(k);
            yearSet.add(k.slice(0, 4));
          }
        }
      }

      const years = Array.from(yearSet).sort().reverse().map(y => ({
        type: 'year',
        key: y,
        label: this.getPeriodLabel('year', y)
      }));

      const months = Array.from(monthSet).sort().reverse().map(m => ({
        type: 'month',
        key: m,
        label: this.getPeriodLabel('month', m)
      }));

      return [...years, ...months];
    }

    getActiveBannerPeriod() {
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth(); // 0..11
      const day = now.getDate();

      const prevMonthDate = new Date(year, month - 1, 1);
      const prevMonthKey = toMonthKey(prevMonthDate);
      const curMonthKey = toMonthKey(now);

      // Yearly Window: Dec 1-31 (current year) OR Jan 1-7 (previous year)
      if (month === 11) {
        return {
          primary: { type: 'year', key: String(year) },
          secondary: { type: 'month', key: curMonthKey }
        };
      }
      if (month === 0 && day <= 7) {
        return {
          primary: { type: 'year', key: String(year - 1) },
          secondary: { type: 'month', key: prevMonthKey }
        };
      }
      // Monthly Window: Day 1-7 of any month -> previous month recap
      if (day >= 1 && day <= 7) {
        return {
          primary: { type: 'month', key: prevMonthKey },
          secondary: { type: 'year', key: String(year) }
        };
      }
      return null;
    }

    _getFallbackSourceItems() {
      let playHistory = [];
      try {
        const parsed = JSON.parse(localStorage.getItem('aurasound_play_history') || '[]');
        if (Array.isArray(parsed)) playHistory = parsed;
      } catch (e) {}
      const tasteHistory = (window.tasteEngine && window.tasteEngine.taste && Array.isArray(window.tasteEngine.taste.history))
        ? window.tasteEngine.taste.history : [];
      const favorites = (this.app && Array.isArray(this.app.favorites)) ? this.app.favorites : [];
      const tasteArtists = (window.tasteEngine && window.tasteEngine.taste && window.tasteEngine.taste.artists)
        ? window.tasteEngine.taste.artists : {};
      return { playHistory, tasteHistory, favorites, tasteArtists };
    }

    _buildFallbackPreview(periodType, periodKey) {
      const { playHistory, tasteHistory, favorites, tasteArtists } = this._getFallbackSourceItems();
      const map = new Map();

      const addTrack = (t, baseWeight) => {
        if (!t || !t.id) return;
        const id = String(t.id);
        const dur = Math.max(90, Math.min(480, parseDurToSec(t.duration)));
        const ex = map.get(id);
        if (ex) {
          ex.plays += baseWeight;
          ex.seconds += dur * baseWeight;
        } else {
          map.set(id, {
            id,
            title: String(t.title || 'Untitled'),
            artist: String(t.artist || 'AuraSound'),
            thumbnail: getBestThumb(t),
            type: String(t.type || 'youtube'),
            duration: String(t.duration || '3:30'),
            plays: baseWeight,
            seconds: dur * baseWeight,
            playedAt: Number(t.playedAt || t.addedAt) || Date.now()
          });
        }
      };

      playHistory.forEach((t, idx) => addTrack(t, idx < 3 ? 3 : idx < 8 ? 2 : 1));
      tasteHistory.forEach((t, idx) => addTrack(t, idx < 5 ? 2 : 1));
      favorites.forEach((t) => addTrack(t, 2));

      const artistMap = new Map();
      for (const t of map.values()) {
        const aName = cleanArtistName(t.artist);
        const aKey = aName.toLowerCase();
        const boost = tasteArtists[aName] ? Math.max(0, Math.round((Number(tasteArtists[aName].plays) || 0))) : 0;
        const ex = artistMap.get(aKey);
        if (ex) {
          ex.plays += t.plays;
          ex.seconds += t.seconds;
          if (isPlaceholderThumb(ex.thumbnail) && !isPlaceholderThumb(t.thumbnail)) {
            ex.thumbnail = t.thumbnail;
          }
        } else {
          artistMap.set(aKey, {
            name: aName,
            plays: t.plays + boost,
            seconds: t.seconds + boost * 195,
            thumbnail: t.thumbnail
          });
        }
      }

      const tracks = Array.from(map.values()).sort((a, b) => (b.plays * 180 + b.seconds) - (a.plays * 180 + a.seconds));
      const artists = Array.from(artistMap.values()).sort((a, b) => (b.plays * 180 + b.seconds) - (a.plays * 180 + a.seconds));
      const totalSeconds = tracks.reduce((sum, t) => sum + t.seconds, 0);
      const totalPlays = tracks.reduce((sum, t) => sum + t.plays, 0);

      // Derive rough hour distribution from timestamps
      const hours = new Array(24).fill(0);
      const daySet = new Set();
      [...playHistory, ...tasteHistory].forEach(t => {
        if (t && t.playedAt) {
          const d = new Date(Number(t.playedAt));
          if (!isNaN(d.getTime())) {
            hours[d.getHours()] += 1;
            daySet.add(toDayKey(d));
          }
        }
      });

      return this._finalizeRewindData({
        periodType,
        periodKey,
        totalSeconds,
        totalPlays,
        tracks,
        artists,
        hours,
        activeDays: Array.from(daySet),
        peakMonth: null,
        isPreviewFromHistory: true
      });
    }

    computeRewindData(periodType, periodKey) {
      const snapKey = this._getSnapshotKey(periodType, periodKey);
      if (this.snapshots && this.snapshots[snapKey]) {
        return this._hydrateSnapshot(this.snapshots[snapKey]);
      }

      const matchingKeys = Object.keys(this.stats).filter(mk => {
        if (!MONTH_KEY_RE.test(mk)) return false;
        return periodType === 'year' ? mk.startsWith(periodKey + '-') : mk === periodKey;
      }).sort();

      let totalSeconds = 0;
      let totalPlays = 0;
      const trackAgg = {};
      const artistAgg = {};
      const hours = new Array(24).fill(0);
      const activeDaySet = new Set();
      let peakMonth = null;

      for (const mk of matchingKeys) {
        const b = ensureBucket(this.stats[mk]);
        totalSeconds += b.totalSeconds;
        totalPlays += b.totalPlays;

        let monthTopTrack = null;
        for (const [id, tr] of Object.entries(b.tracks)) {
          if (!tr) continue;
          if (!monthTopTrack || (Number(tr.plays) || 0) > (Number(monthTopTrack.plays) || 0)) {
            monthTopTrack = tr;
          }
          if (trackAgg[id]) {
            trackAgg[id].plays += Number(tr.plays) || 0;
            trackAgg[id].seconds += Number(tr.seconds) || 0;
            if (tr.thumbnail && (!trackAgg[id].thumbnail || trackAgg[id].thumbnail === '/icons/icon.svg')) {
              trackAgg[id].thumbnail = tr.thumbnail;
            }
          } else {
            trackAgg[id] = { ...tr, plays: Number(tr.plays) || 0, seconds: Number(tr.seconds) || 0 };
          }
        }

        if (b.totalSeconds > 0 && (!peakMonth || b.totalSeconds > peakMonth.seconds)) {
          peakMonth = {
            monthKey: mk,
            label: this.getPeriodLabel('month', mk).replace(/^Rewind\s+/i, ''),
            seconds: b.totalSeconds,
            minutes: Math.max(1, Math.round(b.totalSeconds / 60)),
            topTrackTitle: monthTopTrack ? monthTopTrack.title : ''
          };
        }

        for (const [ak, ar] of Object.entries(b.artists)) {
          if (!ar) continue;
          if (artistAgg[ak]) {
            artistAgg[ak].plays += Number(ar.plays) || 0;
            artistAgg[ak].seconds += Number(ar.seconds) || 0;
            if (ar.thumbnail && (!artistAgg[ak].thumbnail || artistAgg[ak].thumbnail === '/icons/icon.svg')) {
              artistAgg[ak].thumbnail = ar.thumbnail;
            }
          } else {
            artistAgg[ak] = { ...ar, plays: Number(ar.plays) || 0, seconds: Number(ar.seconds) || 0 };
          }
        }

        for (let i = 0; i < 24; i++) hours[i] += Number(b.hours[i]) || 0;
        for (const dk of b.activeDays) if (DAY_KEY_RE.test(dk)) activeDaySet.add(dk);
      }

      if (totalPlays === 0) {
        return this._buildFallbackPreview(periodType, periodKey);
      }

      const tracks = Object.values(trackAgg).sort((a, b) => (b.plays * 180 + b.seconds) - (a.plays * 180 + a.seconds));
      const artists = Object.values(artistAgg).sort((a, b) => (b.plays * 180 + b.seconds) - (a.plays * 180 + a.seconds));

      return this._finalizeRewindData({
        periodType,
        periodKey,
        totalSeconds,
        totalPlays,
        tracks,
        artists,
        hours,
        activeDays: Array.from(activeDaySet).sort(),
        peakMonth: periodType === 'year' ? peakMonth : null,
        isPreviewFromHistory: false
      });
    }

    _finalizeRewindData(raw) {
      const en = this.isEn();
      const totalMinutes = raw.totalSeconds > 0 ? Math.max(1, Math.round(raw.totalSeconds / 60)) : 0;
      const totalHours = +(totalMinutes / 60).toFixed(1);
      const topTracks = raw.tracks.slice(0, 20).map(t => ({ ...t, thumbnail: getBestThumb(t) }));
      const topArtists = raw.artists.slice(0, 5).map(a => {
        const aKey = String(a.name || '').toLowerCase();
        const cachedAvatar = this._getCachedArtistAvatar(a.name);
        let resolvedThumb = '/images/supermix.jpg';
        if (cachedAvatar && !isPlaceholderThumb(cachedAvatar)) {
          resolvedThumb = cachedAvatar;
        } else if (!isPlaceholderThumb(a.thumbnail)) {
          resolvedThumb = upgradeYtThumb(a.thumbnail);
        } else {
          const trackMatch = raw.tracks.find(t =>
            cleanArtistName(t.artist).toLowerCase() === aKey && !isPlaceholderThumb(getBestThumb(t))
          );
          if (trackMatch) resolvedThumb = getBestThumb(trackMatch);
        }
        return { ...a, thumbnail: resolvedThumb };
      });

      // 5 Time-of-Day slots
      const sumRange = (idxs) => idxs.reduce((acc, h) => acc + (Number(raw.hours[h]) || 0), 0);
      const timeSlots = [
        { key: 'morning', label: en ? 'Morning' : 'Pagi', range: '05–11', count: sumRange([5, 6, 7, 8, 9, 10]) },
        { key: 'noon', label: en ? 'Midday' : 'Siang', range: '11–15', count: sumRange([11, 12, 13, 14]) },
        { key: 'evening', label: en ? 'Evening' : 'Sore', range: '15–19', count: sumRange([15, 16, 17, 18]) },
        { key: 'night', label: en ? 'Night' : 'Malam', range: '19–23', count: sumRange([19, 20, 21, 22]) },
        { key: 'latenight', label: en ? 'Late' : 'Begadang', range: '23–05', count: sumRange([23, 0, 1, 2, 3, 4]) }
      ];
      let peakSlot = timeSlots[3];
      for (const slot of timeSlots) {
        if (slot.count > peakSlot.count) peakSlot = slot;
      }

      // Compute Persona
      const topTrackShare = (raw.totalPlays > 0 && topTracks[0]) ? (topTracks[0].plays / raw.totalPlays) : 0;
      const totalHourSum = timeSlots.reduce((a, b) => a + b.count, 0);
      let persona;
      if (peakSlot.key === 'latenight' && peakSlot.count > 0 && (peakSlot.count / Math.max(1, totalHourSum)) >= 0.3) {
        persona = {
          icon: '🌙',
          title: 'Midnight Dreamer',
          desc: en ? 'Your best music moments happen when the city finally goes quiet.' : 'Momen musik terbaikmu selalu hadir saat malam sudah tenang dan dunia terlelap.'
        };
      } else if (peakSlot.key === 'morning' && peakSlot.count > 0 && (peakSlot.count / Math.max(1, totalHourSum)) >= 0.32) {
        persona = {
          icon: '☀️',
          title: 'Morning Energizer',
          desc: en ? 'You kick off every day with crisp beats and fresh energy.' : 'Kamu selalu memulai hari lebih hidup ditemani playlist favorit sejak pagi.'
        };
      } else if (topTrackShare >= 0.22 && topTracks[0] && topTracks[0].plays >= 3) {
        persona = {
          icon: '🔁',
          title: 'On-Repeat Loyalist',
          desc: en ? 'When a track hits right, you replay it until every lyric feels like home.' : 'Begitu nemu satu lagu yang pas di hati, kamu rela memutarnya berulang kali tanpa bosan.'
        };
      } else if (raw.artists.length >= 10 && raw.artists.length >= raw.tracks.length * 0.6) {
        persona = {
          icon: '🧭',
          title: 'Sound Explorer',
          desc: en ? 'You love wandering across artists, genres, and fresh moods.' : 'Selera musikmu luas banget — selalu penasaran menjelajahi artis dan nuansa baru.'
        };
      } else if (totalMinutes >= 180 && raw.activeDays.length >= 5) {
        persona = {
          icon: '🎧',
          title: 'Aura Devotee',
          desc: en ? 'Music is your daily companion — steady rhythm, deep focus, pure vibes.' : 'Musik sudah jadi teman harian setia yang selalu nemenin aktivitas dan mood-mu.'
        };
      } else {
        persona = {
          icon: '✨',
          title: 'Vibe Curator',
          desc: en ? 'Every track you pick is chosen for the exact feeling of the moment.' : 'Setiap lagu yang kamu putar selalu dipilih dengan rasa dan vibe yang tepat.'
        };
      }

      return {
        periodType: raw.periodType,
        periodKey: raw.periodKey,
        label: this.getPeriodLabel(raw.periodType, raw.periodKey),
        shortLabel: this.getPeriodLabel(raw.periodType, raw.periodKey, true),
        totalSeconds: raw.totalSeconds,
        totalMinutes,
        totalHours,
        totalPlays: raw.totalPlays,
        uniqueTracks: raw.tracks.length,
        uniqueArtists: raw.artists.length,
        activeDaysCount: raw.activeDays.length,
        longestStreak: computeLongestStreak(raw.activeDays),
        topTracks,
        topArtists,
        timeSlots,
        peakSlot,
        peakMonth: raw.peakMonth,
        persona,
        isPreviewFromHistory: Boolean(raw.isPreviewFromHistory),
        isEmpty: raw.totalPlays === 0 || topTracks.length === 0
      };
    }

    // ==========================================
    // HOME BANNER (Auto-Show / Auto-Hide Window)
    // ==========================================
    dismissBanner(periodKey, event) {
      if (event) {
        event.stopPropagation();
        event.preventDefault();
      }
      try {
        localStorage.setItem('aurasound_rewind_dismissed_' + periodKey, '1');
      } catch (e) {}
      this.renderHomeBanner();
    }

    renderHomeBanner() {
      const slot = document.getElementById('aura-rewind-home-slot');
      const navBadge = document.getElementById('rewind-nav-badge');
      const activeWin = this.getActiveBannerPeriod();

      if (!activeWin) {
        if (slot) slot.innerHTML = '';
        if (navBadge) navBadge.style.display = 'none';
        return;
      }

      const primary = activeWin.primary;
      const secondary = activeWin.secondary;
      const data = this.computeRewindData(primary.type, primary.key);
      const { playHistory, favorites } = this._getFallbackSourceItems();
      const hasEnoughActivity = (!data.isPreviewFromHistory && data.totalPlays >= 3) || (playHistory.length + favorites.length >= 3);

      const isDismissed = (() => {
        try { return localStorage.getItem('aurasound_rewind_dismissed_' + primary.key) === '1'; } catch (e) { return false; }
      })();

      if (navBadge) {
        navBadge.style.display = (hasEnoughActivity && !isDismissed) ? 'inline-block' : 'none';
      }

      if (!slot) return;
      if (isDismissed || !hasEnoughActivity || data.isEmpty) {
        slot.innerHTML = '';
        return;
      }

      if (this._hasSyncedOnce || !this._isSyncing) {
        this.lockPeriodSnapshot(primary.type, primary.key, data);
      }

      const en = this.isEn();
      const topTrack = data.topTracks[0];
      const topArtist = data.topArtists[0];
      const thumb = topTrack ? topTrack.thumbnail : '/images/supermix.jpg';
      const badgeText = primary.type === 'year'
        ? (en ? `YEARLY REWIND • ${primary.key}` : `REWIND TAHUNAN • ${primary.key}`)
        : (en ? 'MONTHLY REWIND' : 'REWIND BULANAN');
      const titleText = data.label;
      const subText = data.isPreviewFromHistory
        ? (en ? `Ready to preview • Top vibe: ${topArtist ? topArtist.name : 'Your Favorites'}` : `Pratinjau siap dibuka • Favorit: ${topArtist ? topArtist.name : 'Lagu Pilihanmu'}`)
        : (en ? `${formatNumber(data.totalMinutes)} mins listened • Top: ${topArtist ? topArtist.name : topTrack.title}` : `${formatNumber(data.totalMinutes)} menit mendengar • Top: ${topArtist ? topArtist.name : topTrack.title}`);

      const secondaryLabel = secondary.type === 'month'
        ? this.getPeriodLabel('month', secondary.key, true)
        : String(secondary.key);

      slot.innerHTML = `
        <div class="rewind-banner-card" role="button" tabindex="0" onclick="window.auraRewind.open('${escHtml(primary.type)}', '${escHtml(primary.key)}')">
          <img class="rewind-banner-bg-thumb" src="${escHtml(thumb)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">
          <button type="button" class="rewind-banner-dismiss" title="${en ? 'Hide banner' : 'Tutup banner'}" aria-label="Close" onclick="window.auraRewind.dismissBanner('${escHtml(primary.key)}', event)">✕</button>
          <div class="rewind-banner-left">
            <div class="rewind-banner-cover-wrap">
              <div class="rewind-banner-vinyl"></div>
              <img class="rewind-banner-cover" src="${escHtml(thumb)}" alt="${escHtml(topTrack ? topTrack.title : '')}" loading="lazy" decoding="async" onerror="this.src='/images/supermix.jpg'">
            </div>
            <div class="rewind-banner-copy">
              <div class="rewind-banner-pills">
                <span class="rewind-banner-badge">✨ ${escHtml(badgeText)}</span>
                <span class="rewind-banner-stat-pill">${formatNumber(data.totalMinutes)} ${en ? 'min' : 'mnt'}</span>
              </div>
              <div class="rewind-banner-title">${escHtml(titleText)}</div>
              <div class="rewind-banner-subtitle">${escHtml(subText)}</div>
            </div>
          </div>
          <div class="rewind-banner-actions">
            <button type="button" class="rewind-banner-secondary" onclick="event.stopPropagation(); window.auraRewind.open('${escHtml(secondary.type)}', '${escHtml(secondary.key)}')">${escHtml(secondaryLabel)}</button>
            <button type="button" class="rewind-banner-cta" onclick="event.stopPropagation(); window.auraRewind.open('${escHtml(primary.type)}', '${escHtml(primary.key)}')">${en ? 'Open Rewind →' : 'Mulai Rewind →'}</button>
          </div>
        </div>
      `;
    }

    // ==========================================
    // FULLSCREEN 7-SLIDE STORY OVERLAY
    // ==========================================
    open(periodType, periodKey) {
      const now = new Date();
      if (!periodType || !periodKey) {
        const activeWin = this.getActiveBannerPeriod();
        if (activeWin) {
          periodType = activeWin.primary.type;
          periodKey = activeWin.primary.key;
        } else {
          periodType = 'year';
          periodKey = String(now.getFullYear());
        }
      }

      this._currentPeriodType = periodType;
      this._currentPeriodKey = periodKey;
      this._currentData = this.computeRewindData(periodType, periodKey);
      if (this._currentData && !this._currentData.isEmpty) {
        this.lockPeriodSnapshot(periodType, periodKey, this._currentData);
      }
      this._currentSlide = 0;
      this._isPaused = false;

      if (!this._overlayEl) {
        this._mountOverlay();
      }
      this._renderPeriodSelect();
      this._renderSlide(0);
      this._prepareBgmForTopTrack();
      this._hydrateTopArtistAvatars();
    }

    switchPeriod(combinedVal) {
      if (!combinedVal) return;
      const [type, key] = combinedVal.split(':');
      if (!type || !key) return;
      this._stopBgm();
      this._currentPeriodType = type;
      this._currentPeriodKey = key;
      this._currentData = this.computeRewindData(type, key);
      if (this._currentData && !this._currentData.isEmpty) {
        this.lockPeriodSnapshot(type, key, this._currentData);
      }
      this._currentSlide = 0;
      this._isPaused = false;
      if (this._stageEl) this._stageEl.classList.remove('is-paused');
      this._renderSlide(0);
      this._prepareBgmForTopTrack();
      this._hydrateTopArtistAvatars();
    }

    _loadArtistAvatarCache() {
      try {
        const raw = localStorage.getItem(ARTIST_AVATAR_CACHE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
      } catch (e) {
        return {};
      }
    }

    _getCachedArtistAvatar(name) {
      if (!name) return null;
      const key = String(name).trim().toLowerCase();
      const cache = this._loadArtistAvatarCache();
      const entry = cache[key];
      if (!entry || !entry.url || !entry.ts) return null;
      if ((Date.now() - entry.ts) > ARTIST_AVATAR_TTL_MS) return null;
      return isPlaceholderThumb(entry.url) ? null : entry.url;
    }

    _saveCachedArtistAvatar(name, url) {
      if (!name || isPlaceholderThumb(url)) return;
      const key = String(name).trim().toLowerCase();
      const cache = this._loadArtistAvatarCache();
      cache[key] = { url, ts: Date.now() };
      const entries = Object.entries(cache);
      if (entries.length > ARTIST_AVATAR_MAX) {
        entries.sort((a, b) => (Number(b[1]?.ts) || 0) - (Number(a[1]?.ts) || 0));
        const pruned = {};
        for (let i = 0; i < ARTIST_AVATAR_MAX; i++) pruned[entries[i][0]] = entries[i][1];
        try { localStorage.setItem(ARTIST_AVATAR_CACHE_KEY, JSON.stringify(pruned)); } catch (e) {}
        return;
      }
      try { localStorage.setItem(ARTIST_AVATAR_CACHE_KEY, JSON.stringify(cache)); } catch (e) {}
    }

    async _hydrateTopArtistAvatars() {
      const data = this._currentData;
      if (!data || !Array.isArray(data.topArtists) || data.topArtists.length === 0) return;
      const periodKeySnapshot = data.periodKey;

      await Promise.allSettled(data.topArtists.slice(0, 5).map(async (artist) => {
        if (!artist || !artist.name) return;
        if (/^(suno\b|aurasound\b|unknown\b)/i.test(artist.name)) return;
        const aKey = String(artist.name).trim().toLowerCase();
        const cached = this._getCachedArtistAvatar(artist.name);
        if (cached) {
          artist.thumbnail = cached;
          return;
        }
        try {
          const res = await fetch(`/api/rewind/artist-avatar?name=${encodeURIComponent(artist.name)}`);
          if (!res.ok) return;
          const json = await res.json();
          if (!json || !json.success || !json.avatar || isPlaceholderThumb(json.avatar)) return;
          const avatarUrl = upgradeYtThumb(json.avatar);
          this._saveCachedArtistAvatar(artist.name, avatarUrl);
          if (!this._currentData || this._currentData.periodKey !== periodKeySnapshot) return;
          artist.thumbnail = avatarUrl;
          if (this._overlayEl) {
            this._overlayEl.querySelectorAll('img[data-rewind-artist-key]').forEach(img => {
              if (img.getAttribute('data-rewind-artist-key') === aKey) {
                img.src = avatarUrl;
              }
            });
          }
        } catch (e) {}
      }));
    }

    close() {
      this._clearSlideTimer();
      this._cancelCountAnim();
      this._stopBgm();
      document.removeEventListener('keydown', this._boundKeyHandler);
      document.body.style.overflow = '';
      if (this._overlayEl) {
        this._overlayEl.remove();
        this._overlayEl = null;
        this._stageEl = null;
      }
      this._currentData = null;
    }

    _mountOverlay() {
      const en = this.isEn();
      const overlay = document.createElement('div');
      overlay.id = 'aura-rewind-overlay';
      overlay.className = 'aura-rewind-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', 'Aura Rewind Story');

      overlay.innerHTML = `
        <button type="button" class="rewind-desktop-nav" id="rewind-prev-arrow" aria-label="${en ? 'Previous slide' : 'Slide sebelumnya'}">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"/></svg>
        </button>

        <div class="rewind-stage" id="rewind-stage" data-slide-theme="0">
          <div class="rewind-aurora-bg" aria-hidden="true">
            <div class="rewind-orb rewind-orb-1"></div>
            <div class="rewind-orb rewind-orb-2"></div>
            <div class="rewind-orb rewind-orb-3"></div>
          </div>

          <div class="rewind-top-chrome">
            <div class="rewind-progress-row" id="rewind-progress-row">
              ${Array.from({ length: TOTAL_SLIDES }).map((_, idx) => `
                <div class="rewind-progress-track" data-slide-idx="${idx}">
                  <div class="rewind-progress-fill"></div>
                </div>
              `).join('')}
            </div>
            <div class="rewind-controls-row">
              <div class="rewind-period-select-wrap">
                <select class="rewind-period-select" id="rewind-period-select" aria-label="Pilih periode Rewind"></select>
                <span class="rewind-period-chevron">▾</span>
              </div>
              <div class="rewind-chrome-right">
                <button type="button" class="rewind-pause-btn" id="rewind-pause-btn" title="${en ? 'Pause / Resume (Space)' : 'Jeda / Lanjut (Spasi)'}" aria-label="${en ? 'Pause auto-advance' : 'Jeda otomatis'}">⏸</button>
                <button type="button" class="rewind-bgm-btn" id="rewind-bgm-btn" title="Audio BGM">🔇 ${en ? 'Sound' : 'Suara'}</button>
                <button type="button" class="rewind-close-btn" id="rewind-close-btn" title="${en ? 'Close' : 'Tutup'}" aria-label="Close">✕</button>
              </div>
            </div>
          </div>

          <div class="rewind-slide-body" id="rewind-slide-body"></div>

          <div class="rewind-desktop-footer" id="rewind-desktop-footer">
            <button type="button" class="rewind-footer-nav-btn" id="rewind-footer-prev">← ${en ? 'Back' : 'Sebelumnya'}</button>
            <div class="rewind-chapter-pills" id="rewind-chapter-pills">
              ${(en
                ? ['Intro', 'Time', '#1 Song', 'Top 5 Songs', 'Top 5 Artists', 'Persona', 'Poster']
                : ['Intro', 'Waktu', 'Lagu #1', 'Top 5 Lagu', 'Top 5 Artis', 'Persona', 'Poster']
              ).map((lbl, idx) => `
                <button type="button" class="rewind-chapter-pill" data-chapter-idx="${idx}">${escHtml(lbl)}</button>
              `).join('')}
            </div>
            <button type="button" class="rewind-footer-nav-btn rewind-footer-next" id="rewind-footer-next">${en ? 'Next' : 'Berikutnya'} →</button>
          </div>
        </div>

        <button type="button" class="rewind-desktop-nav" id="rewind-next-arrow" aria-label="${en ? 'Next slide' : 'Slide berikutnya'}">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      `;

      document.body.appendChild(overlay);
      document.body.style.overflow = 'hidden';
      this._overlayEl = overlay;
      this._stageEl = overlay.querySelector('#rewind-stage');

      // Bind chrome buttons
      overlay.querySelector('#rewind-close-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      overlay.querySelector('#rewind-prev-arrow').addEventListener('click', (e) => {
        e.stopPropagation();
        this.prevSlide();
      });
      overlay.querySelector('#rewind-next-arrow').addEventListener('click', (e) => {
        e.stopPropagation();
        this.nextSlide();
      });
      overlay.querySelector('#rewind-period-select').addEventListener('change', (e) => {
        this.switchPeriod(e.target.value);
      });
      overlay.querySelector('#rewind-bgm-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleBgm();
      });
      const pauseBtn = overlay.querySelector('#rewind-pause-btn');
      if (pauseBtn) {
        pauseBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.togglePause();
        });
      }
      const footerPrev = overlay.querySelector('#rewind-footer-prev');
      if (footerPrev) {
        footerPrev.addEventListener('click', (e) => {
          e.stopPropagation();
          this.prevSlide();
        });
      }
      const footerNext = overlay.querySelector('#rewind-footer-next');
      if (footerNext) {
        footerNext.addEventListener('click', (e) => {
          e.stopPropagation();
          this.nextSlide();
        });
      }
      overlay.querySelectorAll('.rewind-chapter-pill').forEach(pill => {
        pill.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = Number(pill.getAttribute('data-chapter-idx'));
          if (Number.isFinite(idx)) this.goToSlide(idx);
        });
      });

      // Click backdrop to close on desktop
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) this.close();
      });

      // Progress bar segment jump
      overlay.querySelectorAll('.rewind-progress-track').forEach(trackEl => {
        trackEl.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = Number(trackEl.getAttribute('data-slide-idx'));
          if (Number.isFinite(idx)) this.goToSlide(idx);
        });
      });

      // Gesture navigation on stage body (tap left/right, hold to pause, horizontal swipe)
      const slideBody = overlay.querySelector('#rewind-slide-body');
      const isInteractive = (target) => Boolean(target.closest('button, select, input, a, .rewind-poster-actions, .rewind-theme-swatches'));

      slideBody.addEventListener('pointerdown', (e) => {
        if (window.innerWidth >= 900) return;
        if (isInteractive(e.target)) return;
        this._holdTriggered = false;
        this._pointerStartX = e.clientX;
        this._pointerStartY = e.clientY;
        clearTimeout(this._holdTimeout);
        this._holdTimeout = setTimeout(() => {
          this._holdTriggered = true;
          this._pauseTimer();
        }, 220);
      });

      slideBody.addEventListener('pointerup', (e) => {
        clearTimeout(this._holdTimeout);
        if (window.innerWidth >= 900) return;
        if (isInteractive(e.target)) return;
        if (this._holdTriggered) {
          this._holdTriggered = false;
          this._resumeTimer();
          return;
        }
        const dx = e.clientX - this._pointerStartX;
        const dy = e.clientY - this._pointerStartY;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) this.nextSlide();
          else this.prevSlide();
          return;
        }
        if (Math.abs(dy) > 100 && dy > 0 && window.innerWidth <= 768) {
          this.close();
          return;
        }
        const rect = slideBody.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
        if (relX < 0.3) this.prevSlide();
        else if (this._currentSlide < TOTAL_SLIDES - 1) this.nextSlide();
      });

      slideBody.addEventListener('pointercancel', () => {
        clearTimeout(this._holdTimeout);
        if (this._holdTriggered) {
          this._holdTriggered = false;
          this._resumeTimer();
        }
      });

      document.addEventListener('keydown', this._boundKeyHandler);
    }

    _handleKeyDown(e) {
      if (!this._overlayEl) return;
      if (e.key === 'Escape') {
        this.close();
      } else if (e.key === 'ArrowRight') {
        this.nextSlide();
      } else if (e.key === 'ArrowLeft') {
        this.prevSlide();
      } else if (e.key === ' ' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'SELECT') {
        e.preventDefault();
        if (this._isPaused) this._resumeTimer();
        else this._pauseTimer();
      }
    }

    _renderPeriodSelect() {
      if (!this._overlayEl) return;
      const sel = this._overlayEl.querySelector('#rewind-period-select');
      if (!sel) return;
      const periods = this.getAvailablePeriods();
      const curVal = `${this._currentPeriodType}:${this._currentPeriodKey}`;
      sel.innerHTML = periods.map(p => {
        const val = `${p.type}:${p.key}`;
        return `<option value="${escHtml(val)}" ${val === curVal ? 'selected' : ''}>${escHtml(p.label)}</option>`;
      }).join('');
    }

    goToSlide(idx) {
      const target = Math.max(0, Math.min(TOTAL_SLIDES - 1, idx));
      this._currentSlide = target;
      this._isPaused = false;
      if (this._stageEl) this._stageEl.classList.remove('is-paused');
      this._renderSlide(target);
    }

    nextSlide() {
      if (this._currentSlide < TOTAL_SLIDES - 1) {
        this.goToSlide(this._currentSlide + 1);
      }
    }

    prevSlide() {
      if (this._currentSlide > 0) {
        this.goToSlide(this._currentSlide - 1);
      }
    }

    _clearSlideTimer() {
      if (this._slideTimer) {
        clearTimeout(this._slideTimer);
        this._slideTimer = null;
      }
    }

    _startSlideTimer(ms = SLIDE_DURATION_MS) {
      this._clearSlideTimer();
      if (this._currentSlide >= TOTAL_SLIDES - 1 || !this._currentData || this._currentData.isEmpty) {
        return; // Hold on poster card or empty state
      }
      this._timerRemaining = ms;
      this._timerStartedAt = Date.now();
      this._slideTimer = setTimeout(() => {
        if (!this._isPaused && this._overlayEl) this.nextSlide();
      }, ms);
    }

    togglePause() {
      if (this._currentSlide >= TOTAL_SLIDES - 1 || !this._currentData || this._currentData.isEmpty) return;
      if (this._isPaused) this._resumeTimer();
      else this._pauseTimer();
    }

    _syncPauseBtn() {
      if (!this._overlayEl) return;
      const pauseBtn = this._overlayEl.querySelector('#rewind-pause-btn');
      if (!pauseBtn) return;
      const en = this.isEn();
      const disabled = !this._currentData || this._currentData.isEmpty || this._currentSlide >= TOTAL_SLIDES - 1;
      pauseBtn.disabled = disabled;
      pauseBtn.textContent = this._isPaused ? '▶' : '⏸';
      pauseBtn.title = this._isPaused
        ? (en ? 'Resume (Space)' : 'Lanjut (Spasi)')
        : (en ? 'Pause (Space)' : 'Jeda (Spasi)');
    }

    _pauseTimer() {
      if (this._isPaused) return;
      this._isPaused = true;
      if (this._stageEl) this._stageEl.classList.add('is-paused');
      if (this._slideTimer) {
        const elapsed = Date.now() - this._timerStartedAt;
        this._timerRemaining = Math.max(300, this._timerRemaining - elapsed);
        this._clearSlideTimer();
      }
      this._syncPauseBtn();
    }

    _resumeTimer() {
      if (!this._isPaused) return;
      this._isPaused = false;
      if (this._stageEl) this._stageEl.classList.remove('is-paused');
      this._startSlideTimer(this._timerRemaining);
      this._syncPauseBtn();
    }

    _cancelCountAnim() {
      if (this._countAnimId) {
        cancelAnimationFrame(this._countAnimId);
        this._countAnimId = null;
      }
    }

    _animateCounter(el, targetVal) {
      this._cancelCountAnim();
      if (!el) return;
      const start = performance.now();
      const duration = 900;
      const step = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = formatNumber(Math.round(targetVal * eased));
        if (t < 1) this._countAnimId = requestAnimationFrame(step);
        else this._countAnimId = null;
      };
      this._countAnimId = requestAnimationFrame(step);
    }

    _updateProgressBars(activeIdx) {
      if (!this._overlayEl) return;
      const isEmpty = !this._currentData || this._currentData.isEmpty;
      this._overlayEl.querySelectorAll('.rewind-progress-track').forEach((track, i) => {
        track.classList.remove('is-active', 'is-done');
        track.style.setProperty('--rewind-duration', `${SLIDE_DURATION_MS}ms`);
        // Force reflow to restart CSS fill animation cleanly
        const fill = track.querySelector('.rewind-progress-fill');
        if (fill) {
          fill.style.animation = 'none';
          void fill.offsetWidth;
          fill.style.animation = '';
        }
        if (i < activeIdx) track.classList.add('is-done');
        else if (i === activeIdx && !isEmpty && activeIdx < TOTAL_SLIDES - 1) track.classList.add('is-active');
        else if (i === activeIdx && activeIdx === TOTAL_SLIDES - 1 && !isEmpty) track.classList.add('is-done');
      });

      const prevBtn = this._overlayEl.querySelector('#rewind-prev-arrow');
      const nextBtn = this._overlayEl.querySelector('#rewind-next-arrow');
      if (prevBtn) prevBtn.disabled = activeIdx <= 0 || isEmpty;
      if (nextBtn) nextBtn.disabled = activeIdx >= TOTAL_SLIDES - 1 || isEmpty;

      const footerPrev = this._overlayEl.querySelector('#rewind-footer-prev');
      const footerNext = this._overlayEl.querySelector('#rewind-footer-next');
      if (footerPrev) footerPrev.disabled = activeIdx <= 0 || isEmpty;
      if (footerNext) footerNext.disabled = activeIdx >= TOTAL_SLIDES - 1 || isEmpty;

      this._overlayEl.querySelectorAll('.rewind-chapter-pill').forEach((pill, i) => {
        pill.classList.toggle('active', i === activeIdx);
        pill.disabled = isEmpty;
      });
      this._syncPauseBtn();
    }

    _renderSlide(idx) {
      if (!this._overlayEl || !this._stageEl) return;
      const body = this._overlayEl.querySelector('#rewind-slide-body');
      const data = this._currentData;
      const en = this.isEn();

      this._cancelCountAnim();
      this._stageEl.setAttribute('data-slide-theme', String(idx));
      this._updateProgressBars(idx);

      if (!data || data.isEmpty) {
        this._clearSlideTimer();
        body.innerHTML = `
          <div class="rewind-empty-state rewind-slide-enter">
            <div class="rewind-empty-emoji">🎧</div>
            <div class="rewind-headline">${en ? 'Your Rewind is Warming Up' : 'Aura Rewind Belum Terisi'}</div>
            <div class="rewind-subline">${en ? 'Listen to a few songs for at least 30 seconds each, and we will craft your story right here.' : 'Putar beberapa lagu minimal 30 detik dulu, nanti AuraSound bakal merangkum perjalanan musikmu di sini!'}</div>
            <button type="button" class="rewind-banner-cta" style="margin-top:22px;" onclick="window.auraRewind.close()">${en ? 'Start Listening' : 'Mulai Dengar Lagu'}</button>
          </div>
        `;
        return;
      }

      const userName = (this.app && this.app.userProfile && this.app.userProfile.name && this.app.userProfile.name !== 'User')
        ? this.app.userProfile.name
        : ((this.app && this.app.currentUser && this.app.currentUser.name) || (en ? 'Music Lover' : 'Sobat Musik'));
      const userAvatar = (this.app && this.app.userProfile && this.app.userProfile.avatar) || '/images/avatar.jpg';

      let html = '';

      if (idx === 0) {
        html = `
          <div class="rewind-slide-intro rewind-slide-enter">
            <div class="rewind-intro-visual">
              <div class="rewind-intro-ring">
                <img class="rewind-intro-avatar" src="${escHtml(userAvatar)}" alt="${escHtml(userName)}" onerror="this.src='/images/avatar.jpg'">
              </div>
            </div>
            <div class="rewind-intro-text">
              <div class="rewind-kicker">${en ? 'YOUR SOUND JOURNEY' : 'PERJALANAN MUSIKMU'}</div>
              <div class="rewind-intro-title">${escHtml(data.label)}</div>
              <div class="rewind-subline">${en ? `Hey ${escHtml(userName)}, ready to rewind the tracks that stayed with you?` : `Hai ${escHtml(userName)}, siap putar balik lagu-lagu yang paling sering nemenin kamu?`}</div>
              ${data.isPreviewFromHistory ? `<div class="rewind-preview-pill">✨ ${en ? 'Preview from recent history' : 'Pratinjau dari riwayat & favorit'}</div>` : ''}
              <button type="button" class="rewind-desktop-start-btn" onclick="window.auraRewind.nextSlide()">${en ? 'Start Rewind →' : 'Mulai Rewind →'}</button>
              <div class="rewind-tap-hint">${en ? 'Tap right to continue →' : 'Tap kanan untuk lanjut →'}</div>
            </div>
          </div>
        `;
      } else if (idx === 1) {
        const nonstopHrs = data.totalHours >= 1 ? `${data.totalHours} ${en ? 'hours' : 'jam'}` : `${data.totalMinutes} ${en ? 'minutes' : 'menit'}`;
        html = `
          <div class="rewind-slide-stats rewind-slide-enter">
            <div class="rewind-stats-hero">
              <div class="rewind-kicker">${en ? 'LISTENING TIME' : 'TOTAL WAKTU DENGAR'}</div>
              <div class="rewind-big-counter" id="rewind-minutes-counter">0</div>
              <div class="rewind-big-unit">${en ? 'Minutes Played' : 'Menit Mendengarkan'}</div>
              <div class="rewind-fun-fact">🎧 ${en ? `That equals <b>${escHtml(nonstopHrs)}</b> of pure soundtrack.` : `Setara <b>${escHtml(nonstopHrs)}</b> musik nonstop nemenin harimu.`}</div>
            </div>
            <div class="rewind-stat-grid">
              <div class="rewind-stat-pill">
                <div class="rewind-stat-pill-val">${formatNumber(data.totalPlays)}</div>
                <div class="rewind-stat-pill-lbl">${en ? 'Plays' : 'Putaran'}</div>
              </div>
              <div class="rewind-stat-pill">
                <div class="rewind-stat-pill-val">${formatNumber(data.uniqueTracks)}</div>
                <div class="rewind-stat-pill-lbl">${en ? 'Tracks' : 'Lagu Unik'}</div>
              </div>
              <div class="rewind-stat-pill">
                <div class="rewind-stat-pill-val">${formatNumber(data.activeDaysCount || data.uniqueArtists)}</div>
                <div class="rewind-stat-pill-lbl">${data.activeDaysCount ? (en ? 'Active Days' : 'Hari Aktif') : (en ? 'Artists' : 'Artis')}</div>
              </div>
            </div>
          </div>
        `;
      } else if (idx === 2) {
        const top = data.topTracks[0];
        const topMins = Math.max(1, Math.round((top.seconds || 180) / 60));
        html = `
          <div class="rewind-slide-top1 rewind-slide-enter">
            <div class="rewind-top1-visual">
              <div class="rewind-kicker rewind-mobile-only-kicker">${en ? 'YOUR #1 SONG' : 'LAGU #1 PALING DIPUTAR'}</div>
              <div class="rewind-vinyl-stage">
                <div class="rewind-vinyl-disc"></div>
                <img class="rewind-top1-cover" src="${escHtml(top.thumbnail)}" alt="${escHtml(top.title)}" onerror="this.src='/images/supermix.jpg'">
              </div>
            </div>
            <div class="rewind-top1-meta">
              <div class="rewind-kicker rewind-desktop-only-kicker">${en ? 'YOUR #1 SONG' : 'LAGU #1 PALING DIPUTAR'}</div>
              <div class="rewind-top1-title">${escHtml(top.title)}</div>
              <div class="rewind-top1-artist">${escHtml(cleanArtistName(top.artist))}</div>
              <div class="rewind-spotlight-chips">
                <span class="rewind-chip">🔁 ${formatNumber(top.plays)}× ${en ? 'plays' : 'diputar'}</span>
                <span class="rewind-chip">⏱ ${formatNumber(topMins)} ${en ? 'min' : 'menit'}</span>
              </div>
              <button type="button" class="rewind-play-track-btn rewind-play-top1-btn" data-rewind-play-id="${escHtml(top.id)}" onclick="window.auraRewind.playPreviewTrack('${escHtml(top.id)}', event)">▶ ${en ? 'Play #1 Song' : 'Putar Lagu #1'}</button>
            </div>
          </div>
        `;
      } else if (idx === 3) {
        const top5 = data.topTracks.slice(0, 5);
        const top1 = top5[0];
        const maxPlays = Math.max(1, ...top5.map(t => Number(t.plays) || 1));
        html = `
          <div class="rewind-slide-top5 rewind-slide-enter">
            <div class="rewind-top5-header">
              <div class="rewind-kicker">${en ? 'ON HEAVY ROTATION' : 'PALING SERING DIULANG'}</div>
              <div class="rewind-headline">${en ? 'Your Top 5 Songs' : 'Top 5 Lagu Favorit'}</div>
              <div class="rewind-top5-desktop-summary">
                <img src="${escHtml(top1.thumbnail)}" alt="${escHtml(top1.title)}" onerror="this.src='/images/supermix.jpg'">
                <div>
                  <div class="rewind-top5-summary-title">${escHtml(top1.title)}</div>
                  <div class="rewind-top5-summary-meta">${formatNumber(data.totalPlays)}× ${en ? 'total plays' : 'total putaran'} • ${formatNumber(data.uniqueTracks)} ${en ? 'unique tracks' : 'lagu unik'}</div>
                </div>
              </div>
            </div>
            <div class="rewind-track-list">
              ${top5.map((t, i) => {
                const pct = Math.max(14, Math.round(((Number(t.plays) || 1) / maxPlays) * 100));
                return `
                  <div class="rewind-track-row" style="--i:${i}">
                    <div class="rewind-rank">${i + 1}</div>
                    <img class="rewind-row-thumb" data-yt-id="${escHtml(t.id)}" src="${escHtml(t.thumbnail)}" alt="${escHtml(t.title)}" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="rewind-row-info">
                      <div class="rewind-row-title">${escHtml(t.title)}</div>
                      <div class="rewind-row-artist">${escHtml(cleanArtistName(t.artist))}</div>
                      <div class="rewind-row-bar-track"><div class="rewind-row-bar-fill" style="width:${pct}%"></div></div>
                    </div>
                    <div class="rewind-row-plays">${formatNumber(t.plays)}×</div>
                    <button type="button" class="rewind-row-play-btn" data-rewind-play-id="${escHtml(t.id)}" aria-label="${en ? 'Play preview' : 'Putar lagu'}" onclick="window.auraRewind.playPreviewTrack('${escHtml(t.id)}', event)">▶</button>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `;
      } else if (idx === 4) {
        const topA = data.topArtists[0] || { name: 'AuraSound', plays: 1, seconds: 180, thumbnail: '/images/supermix.jpg' };
        const topAMins = Math.max(1, Math.round((topA.seconds || 180) / 60));
        const others = data.topArtists.slice(1, 5);
        html = `
          <div class="rewind-slide-artists rewind-slide-enter">
            <div class="rewind-artists-left">
              <div class="rewind-kicker" style="text-align:center;">${en ? 'TOP ARTISTS' : 'ARTIS PALING SETIA'}</div>
              <div class="rewind-artist-spotlight">
                <div class="rewind-artist-avatar-wrap">
                  <img class="rewind-artist-avatar" data-rewind-artist-key="${escHtml(String(topA.name || '').trim().toLowerCase())}" src="${escHtml(topA.thumbnail)}" alt="${escHtml(topA.name)}" onerror="this.src='/images/supermix.jpg'">
                  <span class="rewind-artist-crown">#1 ARTIST</span>
                </div>
                <div class="rewind-artist-top-name">${escHtml(topA.name)}</div>
                <div class="rewind-artist-top-meta">${formatNumber(topA.plays)}× ${en ? 'plays' : 'diputar'} • ${formatNumber(topAMins)} ${en ? 'min' : 'menit'}</div>
              </div>
            </div>
            <div class="rewind-artists-right">
              <div class="rewind-artists-right-title">${en ? 'Runners-Up in Your Rotation' : 'Artis Favorit Lainnya'}</div>
              <div class="rewind-artist-grid">
                ${others.map((a, i) => `
                  <div class="rewind-artist-mini" style="--i:${i + 1}">
                    <img data-rewind-artist-key="${escHtml(String(a.name || '').trim().toLowerCase())}" src="${escHtml(a.thumbnail)}" alt="${escHtml(a.name)}" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="rewind-artist-mini-info">
                      <div class="rewind-artist-mini-name">#${i + 2} ${escHtml(a.name)}</div>
                      <div class="rewind-artist-mini-meta">${formatNumber(a.plays)}× ${en ? 'plays' : 'putaran'}</div>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        `;
      } else if (idx === 5) {
        const maxCount = Math.max(1, ...data.timeSlots.map(s => s.count));
        html = `
          <div class="rewind-slide-persona rewind-slide-enter">
            <div class="rewind-persona-left">
              <div class="rewind-kicker">${en ? 'LISTENING RHYTHM' : 'JAM FAVORIT & PERSONA'}</div>
              <div class="rewind-headline">${en ? 'Your Aura Persona' : 'Aura Persona Kamu'}</div>
              <div class="rewind-hours-card">
                <div class="rewind-hours-bars">
                  ${data.timeSlots.map(slot => {
                    const pct = slot.count > 0 ? Math.max(16, Math.round((slot.count / maxCount) * 100)) : 8;
                    const isPeak = slot.key === data.peakSlot.key && slot.count > 0;
                    return `
                      <div class="rewind-hour-col ${isPeak ? 'is-peak' : ''}">
                        <div class="rewind-hour-bar-wrap">
                          <div class="rewind-hour-bar" style="height:${pct}%"></div>
                        </div>
                        <span class="rewind-hour-label">${escHtml(slot.label)}</span>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            </div>
            <div class="rewind-persona-right">
              <div class="rewind-persona-card">
                <div class="rewind-persona-icon">${data.persona.icon}</div>
                <div class="rewind-persona-title">${escHtml(data.persona.title)}</div>
                <div class="rewind-persona-desc">${escHtml(data.persona.desc)}</div>
                ${data.peakMonth ? `<div class="rewind-peak-month-pill">🔥 ${en ? 'Peak Month' : 'Bulan Paling Aktif'}: ${escHtml(data.peakMonth.label)} (${formatNumber(data.peakMonth.minutes)} ${en ? 'min' : 'mnt'})</div>` : (data.longestStreak >= 2 ? `<div class="rewind-peak-month-pill">🔥 ${en ? 'Best Streak' : 'Streak Terbaik'}: ${data.longestStreak} ${en ? 'days' : 'hari'}</div>` : '')}
              </div>
            </div>
          </div>
        `;
      } else {
        const top = data.topTracks[0];
        const t5 = data.topTracks.slice(0, 5);
        const a5 = data.topArtists.slice(0, 5);
        html = `
          <div class="rewind-slide-poster rewind-slide-enter">
            <div class="rewind-poster-preview-col">
              <div class="rewind-poster-card" id="rewind-poster-card" data-poster-theme="${escHtml(this._posterTheme)}">
                <div class="rewind-poster-header">
                  <span class="rewind-poster-brand">AURASOUND</span>
                  <span class="rewind-poster-year">${escHtml(data.shortLabel.toUpperCase())}</span>
                </div>
                <div class="rewind-poster-hero">
                  <img class="rewind-poster-cover" src="${escHtml(top.thumbnail)}" alt="${escHtml(top.title)}" onerror="this.src='/images/supermix.jpg'">
                  <div class="rewind-poster-hero-meta">
                    <div class="rewind-poster-mins">${formatNumber(data.totalMinutes)}</div>
                    <div class="rewind-poster-mins-lbl">${en ? 'Minutes Listened' : 'Menit Mendengarkan'}</div>
                    <span class="rewind-poster-persona-tag">${data.persona.icon} ${escHtml(data.persona.title)}</span>
                  </div>
                </div>
                <div class="rewind-poster-cols">
                  <div>
                    <div class="rewind-poster-col-title">${en ? 'TOP SONGS' : 'TOP LAGU'}</div>
                    ${t5.map((t, i) => `<div class="rewind-poster-col-item">${i + 1}. ${escHtml(t.title)}</div>`).join('')}
                  </div>
                  <div>
                    <div class="rewind-poster-col-title">${en ? 'TOP ARTISTS' : 'TOP ARTIS'}</div>
                    ${a5.map((a, i) => `<div class="rewind-poster-col-item">${i + 1}. ${escHtml(a.name)}</div>`).join('')}
                  </div>
                </div>
                <div class="rewind-poster-footer">
                  <span>${escHtml(data.label)}</span>
                  <span>${formatNumber(data.totalPlays)} ${en ? 'plays' : 'putaran'}</span>
                </div>
              </div>
            </div>

            <div class="rewind-poster-controls-col">
              <div class="rewind-poster-studio-copy">
                <div class="rewind-kicker">${en ? 'SHARE & ARCHIVE' : 'BAGIKAN & SIMPAN'}</div>
                <div class="rewind-headline">${en ? 'Your Rewind Poster' : 'Poster Aura Rewind'}</div>
                <div class="rewind-subline">${en ? 'Pick your favorite card theme, export a sharp 1080×1920 PNG poster, or save your Top 20 tracks directly into Playlists.' : 'Pilih tema warna favoritmu, unduh poster HD 1080×1920 PNG untuk dibagikan, atau simpan Top 20 lagu langsung ke Playlist Saya.'}</div>
              </div>

              <div class="rewind-theme-swatches">
                <button type="button" class="rewind-swatch-btn ${this._posterTheme === 'aurora' ? 'active' : ''}" data-theme="aurora" onclick="window.auraRewind.setPosterTheme('aurora')">
                  <span class="rewind-swatch-dot dot-aurora"></span> Aurora
                </button>
                <button type="button" class="rewind-swatch-btn ${this._posterTheme === 'obsidian' ? 'active' : ''}" data-theme="obsidian" onclick="window.auraRewind.setPosterTheme('obsidian')">
                  <span class="rewind-swatch-dot dot-obsidian"></span> Obsidian
                </button>
                <button type="button" class="rewind-swatch-btn ${this._posterTheme === 'sunset' ? 'active' : ''}" data-theme="sunset" onclick="window.auraRewind.setPosterTheme('sunset')">
                  <span class="rewind-swatch-dot dot-sunset"></span> Sunset
                </button>
              </div>

              <div class="rewind-poster-actions">
                <button type="button" class="rewind-action-btn rewind-action-primary" id="btn-rewind-download" onclick="window.auraRewind.downloadPosterPng()">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                  ${en ? 'Save PNG' : 'Download PNG'}
                </button>
                <button type="button" class="rewind-action-btn rewind-action-secondary" id="btn-rewind-playlist" onclick="window.auraRewind.saveRewindPlaylist()">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>
                  ${en ? 'Save Playlist' : 'Simpan Playlist'}
                </button>
              </div>
            </div>
          </div>
        `;
      }

      body.innerHTML = html;
      this._syncTrackPlayButtons();

      if (idx === 1) {
        this._animateCounter(body.querySelector('#rewind-minutes-counter'), data.totalMinutes);
      }

      this._startSlideTimer(SLIDE_DURATION_MS);
    }

    setPosterTheme(theme) {
      if (!['aurora', 'obsidian', 'sunset'].includes(theme)) return;
      this._posterTheme = theme;
      if (!this._overlayEl) return;
      const card = this._overlayEl.querySelector('#rewind-poster-card');
      if (card) card.setAttribute('data-poster-theme', theme);
      this._overlayEl.querySelectorAll('.rewind-swatch-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-theme') === theme);
      });
    }

    // ==========================================
    // DATA-SAVER BGM PLAYER (Isolated Audio + YT Fallback)
    // ==========================================
    _buildStreamUrl(track) {
      if (!track || !track.id) return '';
      if (track.type === 'suno' || track.type === 'local') {
        const raw = track.audio_url || `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${encodeURIComponent(track.id)}.m4a`;
        return `/api/proxy-audio?id=${encodeURIComponent(track.id)}&url=${encodeURIComponent(raw)}`;
      }
      return `/api/stream-audio?id=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}`;
    }

    _clearBgmTimeout() {
      if (this._bgmTimeout) {
        clearTimeout(this._bgmTimeout);
        this._bgmTimeout = null;
      }
    }

    async _prepareBgmForTopTrack() {
      this._stopBgm();
      this._bgmIsCached = false;
      this._updateBgmButton();
      const top = this._currentData && this._currentData.topTracks && this._currentData.topTracks[0];
      if (!top || !top.id) return;

      const seq = ++this._bgmRequestSeq;
      // Check IndexedDB cache first -> 0 KB mobile data!
      try {
        if (window.audioCache && typeof window.audioCache.getAudioBlob === 'function') {
          const blob = await window.audioCache.getAudioBlob(top.id);
          if (seq !== this._bgmRequestSeq || !this._overlayEl) return;
          if (blob && this._currentData && this._currentData.topTracks[0]?.id === top.id) {
            this._bgmIsCached = true;
            this._bgmTrackId = top.id;
            this._bgmBlobUrl = URL.createObjectURL(blob);
            this._startBgmAudio(this._bgmBlobUrl, top, seq, true);
            return;
          }
        }
      } catch (e) {}
      this._updateBgmButton();
    }

    _pauseMainAppIfPlaying() {
      try {
        if (this.app && typeof this.app.isPlayingState === 'function' && this.app.isPlayingState()) {
          this._bgmWasMainPlaying = true;
          if (typeof this.app.togglePlay === 'function') {
            this.app.togglePlay();
          } else {
            if (this.app.nativeAudio) this.app.nativeAudio.pause();
            if (window.ytPlayer && typeof window.ytPlayer.pause === 'function') window.ytPlayer.pause();
          }
        }
      } catch (e) {}
    }

    _fallbackBgmToYouTube(track, seq) {
      if (seq !== undefined && seq !== this._bgmRequestSeq) return;
      this._clearBgmTimeout();
      if (!this._overlayEl || !track || !track.id) return;
      if (track.type === 'suno' || track.type === 'local') {
        this._bgmPlaying = false;
        this._bgmLoading = false;
        this._bgmMode = 'none';
        this._updateBgmButton();
        this._syncTrackPlayButtons();
        return;
      }
      if (!window.ytPlayer || typeof window.ytPlayer.loadAndPlay !== 'function') {
        this._bgmPlaying = false;
        this._bgmLoading = false;
        this._bgmMode = 'none';
        this._updateBgmButton();
        this._syncTrackPlayButtons();
        return;
      }

      if (this._bgmAudio) {
        try {
          this._bgmAudio.onplaying = null;
          this._bgmAudio.onerror = null;
          this._bgmAudio.pause();
          this._bgmAudio.removeAttribute('src');
        } catch (e) {}
      }

      this._bgmMode = 'yt';
      this._bgmTrackId = track.id;
      this._bgmPlaying = true;
      this._bgmLoading = false;
      this._updateBgmButton();
      this._syncTrackPlayButtons();
      try {
        window.ytPlayer.loadAndPlay(track, undefined, 0);
      } catch (e) {
        this._bgmPlaying = false;
        this._bgmMode = 'none';
        this._updateBgmButton();
        this._syncTrackPlayButtons();
      }
    }

    _startBgmAudio(src, track, seq, isCachedBlob = false) {
      if (!this._overlayEl || !src) return;
      if (seq !== undefined && seq !== this._bgmRequestSeq) return;
      this._clearBgmTimeout();
      this._pauseMainAppIfPlaying();

      if (this._bgmMode === 'yt' && window.ytPlayer && typeof window.ytPlayer.stop === 'function') {
        try { window.ytPlayer.stop(); } catch (e) {}
      }

      if (!this._bgmAudio) {
        this._bgmAudio = new Audio();
      }
      const audio = this._bgmAudio;
      audio.playsInline = true;
      audio.preload = 'auto';
      audio.loop = true;
      audio.volume = 0.6;
      this._bgmMode = 'native';
      this._bgmTrackId = track ? track.id : this._bgmTrackId;
      this._bgmIsCached = Boolean(isCachedBlob);

      let triedSunoDirect = false;
      audio.onplaying = () => {
        if (seq !== undefined && seq !== this._bgmRequestSeq) return;
        this._clearBgmTimeout();
        this._bgmPlaying = true;
        this._bgmLoading = false;
        this._bgmMode = 'native';
        this._updateBgmButton();
        this._syncTrackPlayButtons();
      };
      audio.onerror = () => {
        if (seq !== undefined && seq !== this._bgmRequestSeq) return;
        this._clearBgmTimeout();
        if (track && (track.type === 'suno' || track.type === 'local') && track.audio_url && !triedSunoDirect && audio.src !== track.audio_url) {
          triedSunoDirect = true;
          audio.src = track.audio_url;
          audio.play().catch(() => this._fallbackBgmToYouTube(track, seq));
          return;
        }
        if (!isCachedBlob) {
          this._fallbackBgmToYouTube(track, seq);
        } else {
          this._bgmPlaying = false;
          this._bgmLoading = false;
          this._bgmMode = 'none';
          this._updateBgmButton();
          this._syncTrackPlayButtons();
        }
      };

      // Safety fallback timeout for serverless/mobile networks where /api/stream-audio hangs or is blocked
      if (!isCachedBlob && track && track.type !== 'suno' && track.type !== 'local') {
        this._bgmTimeout = setTimeout(() => {
          if (seq !== undefined && seq !== this._bgmRequestSeq) return;
          if (!this._bgmPlaying && this._bgmMode === 'native') {
            this._fallbackBgmToYouTube(track, seq);
          }
        }, 7000);
      }

      audio.src = src;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(() => {
          if (seq !== undefined && seq !== this._bgmRequestSeq) return;
          this._clearBgmTimeout();
          this._bgmPlaying = true;
          this._bgmLoading = false;
          this._bgmMode = 'native';
          this._updateBgmButton();
          this._syncTrackPlayButtons();
        }).catch((err) => {
          if (seq !== undefined && seq !== this._bgmRequestSeq) return;
          // Autoplay policy block on mobile (NotAllowedError) -> leave ready for user tap
          if (isCachedBlob && err && err.name === 'NotAllowedError') {
            this._clearBgmTimeout();
            this._bgmPlaying = false;
            this._bgmLoading = false;
            this._updateBgmButton();
            this._syncTrackPlayButtons();
            return;
          }
          if (!isCachedBlob) {
            this._fallbackBgmToYouTube(track, seq);
          } else {
            this._clearBgmTimeout();
            this._bgmPlaying = false;
            this._bgmLoading = false;
            this._updateBgmButton();
            this._syncTrackPlayButtons();
          }
        });
      }
    }

    async playPreviewTrack(trackId, event) {
      if (event) {
        event.stopPropagation();
        event.preventDefault();
      }
      const data = this._currentData;
      if (!data || !Array.isArray(data.topTracks)) return;
      const track = data.topTracks.find(t => String(t.id) === String(trackId));
      if (!track || !track.id) return;

      // Toggle off if tapping the currently playing track
      if (this._bgmPlaying && String(this._bgmTrackId) === String(track.id)) {
        this._stopBgm();
        return;
      }

      this._pauseMainAppIfPlaying();
      this._stopBgm();
      const seq = ++this._bgmRequestSeq;
      this._bgmTrackId = track.id;
      this._bgmLoading = true;
      this._bgmIsCached = false;
      this._updateBgmButton();
      this._syncTrackPlayButtons();

      // Synchronously create Audio object inside tap gesture to preserve mobile playback permission
      if (!this._bgmAudio) {
        this._bgmAudio = new Audio();
        this._bgmAudio.playsInline = true;
      }

      // Try IndexedDB cache first (0 KB mobile data)
      try {
        if (window.audioCache && typeof window.audioCache.getAudioBlob === 'function') {
          const blob = await window.audioCache.getAudioBlob(track.id);
          if (seq !== this._bgmRequestSeq || !this._overlayEl) return;
          if (blob) {
            this._bgmBlobUrl = URL.createObjectURL(blob);
            this._startBgmAudio(this._bgmBlobUrl, track, seq, true);
            return;
          }
        }
      } catch (e) {}

      if (seq !== this._bgmRequestSeq || !this._overlayEl) return;
      const streamUrl = this._buildStreamUrl(track);
      this._startBgmAudio(streamUrl, track, seq, false);
    }

    async toggleBgm() {
      if (this._bgmLoading) return;
      if (this._bgmPlaying) {
        if (this._bgmMode === 'yt' && window.ytPlayer && typeof window.ytPlayer.pause === 'function') {
          try { window.ytPlayer.pause(); } catch (e) {}
        } else if (this._bgmAudio) {
          try { this._bgmAudio.pause(); } catch (e) {}
        }
        this._bgmPlaying = false;
        this._updateBgmButton();
        this._syncTrackPlayButtons();
        return;
      }

      if (this._bgmMode === 'yt' && this._bgmTrackId && window.ytPlayer && typeof window.ytPlayer.play === 'function') {
        this._pauseMainAppIfPlaying();
        try { window.ytPlayer.play(); } catch (e) {}
        this._bgmPlaying = true;
        this._updateBgmButton();
        this._syncTrackPlayButtons();
        return;
      }

      if (this._bgmAudio && this._bgmAudio.src) {
        this._pauseMainAppIfPlaying();
        const curTrack = this._currentData?.topTracks?.find(t => String(t.id) === String(this._bgmTrackId)) || this._currentData?.topTracks?.[0];
        const seq = ++this._bgmRequestSeq;
        this._bgmAudio.play().then(() => {
          if (seq !== this._bgmRequestSeq) return;
          this._bgmPlaying = true;
          this._updateBgmButton();
          this._syncTrackPlayButtons();
        }).catch(() => {
          if (curTrack) this._fallbackBgmToYouTube(curTrack, seq);
        });
        return;
      }

      const top = this._currentData && this._currentData.topTracks && this._currentData.topTracks[0];
      if (!top || !top.id) return;
      return this.playPreviewTrack(top.id);
    }

    _stopBgm() {
      this._bgmRequestSeq += 1;
      this._clearBgmTimeout();
      if (this._bgmMode === 'yt' && window.ytPlayer && typeof window.ytPlayer.stop === 'function') {
        try { window.ytPlayer.stop(); } catch (e) {}
      }
      if (this._bgmAudio) {
        try {
          this._bgmAudio.onplaying = null;
          this._bgmAudio.onerror = null;
          this._bgmAudio.pause();
          this._bgmAudio.removeAttribute('src');
          this._bgmAudio.load();
        } catch (e) {}
        this._bgmAudio = null;
      }
      if (this._bgmBlobUrl) {
        try { URL.revokeObjectURL(this._bgmBlobUrl); } catch (e) {}
        this._bgmBlobUrl = null;
      }
      this._bgmMode = 'none';
      this._bgmTrackId = null;
      this._bgmPlaying = false;
      this._bgmLoading = false;
      this._bgmWasMainPlaying = false;
      this._updateBgmButton();
      this._syncTrackPlayButtons();
    }

    _updateBgmButton() {
      if (!this._overlayEl) return;
      const btn = this._overlayEl.querySelector('#rewind-bgm-btn');
      if (!btn) return;
      const en = this.isEn();
      btn.classList.toggle('is-playing', this._bgmPlaying);
      if (this._bgmLoading) {
        btn.textContent = en ? '⏳ Loading' : '⏳ Memuat';
      } else if (this._bgmPlaying) {
        btn.textContent = this._bgmIsCached ? '🔊 #1 Cache' : (en ? '🔊 Playing' : '🔊 Sedang Putar');
      } else {
        btn.textContent = this._bgmIsCached ? (en ? '🔇 Play #1' : '🔇 Putar #1') : (en ? '🔇 Play #1' : '🔇 Lagu #1');
      }
    }

    _syncTrackPlayButtons() {
      if (!this._overlayEl) return;
      const en = this.isEn();
      this._overlayEl.querySelectorAll('[data-rewind-play-id]').forEach(btn => {
        const id = btn.getAttribute('data-rewind-play-id');
        const isCurrent = this._bgmTrackId !== null && String(id) === String(this._bgmTrackId);
        const isPlaying = isCurrent && this._bgmPlaying;
        const isLoading = isCurrent && this._bgmLoading;
        btn.classList.toggle('is-playing', isPlaying);
        if (btn.classList.contains('rewind-play-top1-btn')) {
          if (isLoading) btn.textContent = en ? '⏳ Loading...' : '⏳ Memuat...';
          else if (isPlaying) btn.textContent = en ? '⏸ Pause #1' : '⏸ Jeda Lagu #1';
          else btn.textContent = en ? '▶ Play #1 Song' : '▶ Putar Lagu #1';
        } else {
          btn.textContent = isLoading ? '⏳' : (isPlaying ? '⏸' : '▶');
        }
      });
    }

    // ==========================================
    // HIGH-RES 1080x1920 PNG POSTER EXPORT
    // ==========================================
    async _loadProxiedImage(url) {
      if (!url) return null;
      const trySrc = url.startsWith('http')
        ? `/api/rewind/thumb-proxy?url=${encodeURIComponent(url)}`
        : url;
      return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const timer = setTimeout(() => resolve(null), 5000);
        img.onload = () => { clearTimeout(timer); resolve(img); };
        img.onerror = () => { clearTimeout(timer); resolve(null); };
        img.src = trySrc;
      });
    }

    _roundRect(ctx, x, y, w, h, r) {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    _truncateCanvasText(ctx, text, maxW) {
      const str = String(text || '');
      if (ctx.measureText(str).width <= maxW) return str;
      let out = str;
      while (out.length > 1 && ctx.measureText(out + '…').width > maxW) {
        out = out.slice(0, -1);
      }
      return out + '…';
    }

    async downloadPosterPng() {
      const data = this._currentData;
      if (!data || data.isEmpty) return;
      const en = this.isEn();
      const btn = this._overlayEl && this._overlayEl.querySelector('#btn-rewind-download');
      if (btn) {
        btn.disabled = true;
        btn.textContent = en ? 'Rendering...' : 'Menyiapkan...';
      }

      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');

      try {
        const theme = this._posterTheme || 'aurora';
        const palettes = {
          aurora: { bg: '#070b14', orb1: 'rgba(139, 92, 246, 0.58)', orb2: 'rgba(56, 189, 248, 0.45)', orb3: 'rgba(5, 213, 148, 0.45)', accent: '#34d399', border: 'rgba(255,255,255,0.22)' },
          obsidian: { bg: '#070709', orb1: 'rgba(251, 191, 36, 0.34)', orb2: 'rgba(217, 119, 6, 0.24)', orb3: 'rgba(148, 163, 184, 0.18)', accent: '#fbbf24', border: 'rgba(251,191,36,0.42)' },
          sunset: { bg: '#140712', orb1: 'rgba(244, 63, 94, 0.62)', orb2: 'rgba(217, 70, 239, 0.45)', orb3: 'rgba(245, 158, 11, 0.42)', accent: '#fb7185', border: 'rgba(244,63,94,0.42)' }
        };
        const p = palettes[theme] || palettes.aurora;

        // Background
        ctx.fillStyle = p.bg;
        ctx.fillRect(0, 0, 1080, 1920);

        const drawGlow = (cx, cy, r, color) => {
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          g.addColorStop(0, color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, 1080, 1920);
        };
        drawGlow(200, 260, 620, p.orb1);
        drawGlow(900, 520, 560, p.orb2);
        drawGlow(540, 1680, 680, p.orb3);

        // Glass Frame Card
        this._roundRect(ctx, 64, 110, 952, 1700, 56);
        ctx.fillStyle = 'rgba(10, 15, 26, 0.56)';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = p.border;
        ctx.stroke();

        // Header
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('AURASOUND', 120, 208);

        ctx.fillStyle = p.accent;
        ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
        const periodTag = data.shortLabel.toUpperCase();
        ctx.textAlign = 'right';
        ctx.fillText(periodTag, 960, 208);
        ctx.textAlign = 'left';

        // Big Title
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 78px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(this._truncateCanvasText(ctx, data.label, 840), 120, 318);

        // Top #1 Artwork
        const topTrack = data.topTracks[0];
        const coverImg = await this._loadProxiedImage(topTrack.thumbnail);
        ctx.save();
        this._roundRect(ctx, 290, 376, 500, 500, 44);
        ctx.clip();
        if (coverImg) {
          ctx.drawImage(coverImg, 290, 376, 500, 500);
        } else {
          // Stylized vinyl fallback
          const vg = ctx.createRadialGradient(540, 626, 30, 540, 626, 260);
          vg.addColorStop(0, p.accent);
          vg.addColorStop(0.28, '#0f172a');
          vg.addColorStop(1, '#1e293b');
          ctx.fillStyle = vg;
          ctx.fillRect(290, 376, 500, 500);
        }
        ctx.restore();
        this._roundRect(ctx, 290, 376, 500, 500, 44);
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.stroke();

        // Stats Highlight
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 84px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`${formatNumber(data.totalMinutes)} ${en ? 'min' : 'mnt'}`, 540, 995);

        ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
        ctx.font = '600 32px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`${formatNumber(data.totalPlays)} ${en ? 'plays' : 'putaran'} • ${formatNumber(data.uniqueTracks)} ${en ? 'songs' : 'lagu'} • ${data.persona.icon} ${data.persona.title}`, 540, 1052);
        ctx.textAlign = 'left';

        // Divider
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(120, 1105, 840, 2);

        // Two columns: Top 5 Songs & Top 5 Artists
        ctx.fillStyle = p.accent;
        ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(en ? 'TOP 5 SONGS' : 'TOP 5 LAGU', 120, 1172);
        ctx.fillText(en ? 'TOP 5 ARTISTS' : 'TOP 5 ARTIS', 570, 1172);

        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
        data.topTracks.slice(0, 5).forEach((t, i) => {
          ctx.fillText(this._truncateCanvasText(ctx, `${i + 1}. ${t.title}`, 420), 120, 1236 + i * 74);
        });
        data.topArtists.slice(0, 5).forEach((a, i) => {
          ctx.fillText(this._truncateCanvasText(ctx, `${i + 1}. ${a.name}`, 390), 570, 1236 + i * 74);
        });

        // Footer
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(120, 1650, 840, 2);

        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.font = '700 30px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('aurasound.app • Aura Rewind', 120, 1724);
        ctx.textAlign = 'right';
        ctx.fillText(`#AuraRewind${data.periodKey.replace('-', '')}`, 960, 1724);
        ctx.textAlign = 'left';

        const fileName = `Aura-Rewind-${data.periodKey}.png`;
        await new Promise((resolve) => {
          if (canvas.toBlob) {
            canvas.toBlob((blob) => {
              if (blob) {
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = fileName;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1500);
              }
              resolve();
            }, 'image/png');
          } else {
            const dataUrl = canvas.toDataURL('image/png');
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            resolve();
          }
        });

        if (this.app && typeof this.app.showToast === 'function') {
          this.app.showToast(en ? 'Rewind poster downloaded! 📸' : 'Poster Aura Rewind berhasil disimpan! 📸', 'success');
        }
      } catch (err) {
        console.error('[AuraRewind] PNG export error:', err);
        if (this.app && typeof this.app.showToast === 'function') {
          this.app.showToast(en ? 'Failed to export poster PNG' : 'Gagal membuat gambar poster PNG', 'error');
        }
      } finally {
        // Release canvas memory immediately
        canvas.width = 0;
        canvas.height = 0;
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> ${en ? 'Save PNG' : 'Download PNG'}`;
        }
      }
    }

    // ==========================================
    // SAVE AS PLAYLIST
    // ==========================================
    async saveRewindPlaylist() {
      const data = this._currentData;
      if (!data || data.isEmpty || !this.app) return;
      const en = this.isEn();
      const btn = this._overlayEl && this._overlayEl.querySelector('#btn-rewind-playlist');
      if (btn) btn.disabled = true;

      try {
        const tracks = data.topTracks.slice(0, 20).map(t => ({
          id: t.id,
          title: t.title,
          artist: t.artist,
          thumbnail: t.thumbnail,
          duration: t.duration || '3:30',
          type: t.type || 'youtube'
        }));

        const plId = `pl-rewind-${data.periodKey}`;
        const plObj = {
          id: plId,
          title: `Aura Rewind ${data.shortLabel}`,
          tracks,
          thumbnail: tracks[0] ? tracks[0].thumbnail : '/icons/icon.svg',
          createdAt: new Date().toLocaleDateString('id-ID'),
          isRewind: true
        };

        if (!Array.isArray(this.app.playlists)) this.app.playlists = [];
        const existingIdx = this.app.playlists.findIndex(p => p && p.id === plId);
        if (existingIdx !== -1) this.app.playlists[existingIdx] = plObj;
        else this.app.playlists.unshift(plObj);

        if (typeof this.app.savePlaylists === 'function') this.app.savePlaylists();
        if (this.app.activeTab === 'playlists' && typeof this.app.renderPlaylists === 'function') {
          this.app.renderPlaylists();
        }

        const userKey = this.getUserKey();
        fetch('/api/playlists', {
          method: 'POST',
          headers: this.getAuthHeaders(),
          body: JSON.stringify({
            ...plObj,
            userId: userKey,
            userEmail: (this.app.currentUser && this.app.currentUser.email) || '',
            deviceId: userKey
          })
        }).catch(() => {});

        if (typeof this.app.showToast === 'function') {
          this.app.showToast(en ? `Saved "${plObj.title}" to Playlists! 🎵` : `Playlist "${plObj.title}" tersimpan! 🎵`, 'success');
        }
      } catch (err) {
        console.error('[AuraRewind] Save playlist error:', err);
        if (typeof this.app.showToast === 'function') {
          this.app.showToast(en ? 'Failed to save playlist' : 'Gagal menyimpan playlist Rewind', 'error');
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    }
  }

  window.auraRewind = new AuraRewindEngine();
})();
