/**
 * AuraSound Unified Offline Storage Adapter
 * Supports:
 * - Desktop (Electron + local server.js filesystem with user-selectable folder)
 * - Android APK (Java Native Bridge + SAF folder picker + same-origin Range streaming)
 * - Web / iOS PWA (Dedicated IndexedDB AuraOfflineStore_v1, isolated from auto-cache)
 */
(function () {
  'use strict';

  const PROD_ORIGIN = 'https://project-aplikasi-music.vercel.app';
  const IDB_NAME = 'AuraOfflineStore_v1';
  const IDB_VERSION = 1;
  const STORE_META = 'offline_meta';
  const STORE_AUDIO = 'offline_audio';
  const STORE_COVERS = 'offline_covers';
  const STORE_LYRICS = 'offline_lyrics';

  class AuraOfflineStorage {
    constructor() {
      this._backend = 'web';
      this._initialized = false;
      this._initPromise = null;
      this._db = null;

      this._tracksMap = new Map();
      this._tracksList = [];
      this._totalBytes = 0;
      this._folderInfo = { folder: '', defaultFolder: '', isDefault: true, label: '' };

      this._inFlight = new Map(); // id -> { pct, status, promise, resolve, reject }
      this._queue = [];
      this._queueRunning = false;

      this._coverBlobUrls = new Map(); // id -> objectUrl (Web only)
      this._activeAudioObjectUrl = null; // Web only

      this._bindAndroidCallbacks();
      this._initPromise = this.init();
    }

    _bindAndroidCallbacks() {
      window.__onAndroidOfflineProgress = (trackId, pct) => {
        if (!trackId) return;
        const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
        const info = this._inFlight.get(trackId);
        if (info) info.pct = clamped;
        this._emitProgress(trackId, clamped, 'downloading');
      };

      window.__onAndroidOfflineComplete = (trackId, success, payloadOrErr) => {
        const info = this._inFlight.get(trackId);
        if (success) {
          try {
            const entry = typeof payloadOrErr === 'string' ? JSON.parse(payloadOrErr) : payloadOrErr;
            if (entry && entry.id) {
              this._upsertLocalTrack(entry);
            }
          } catch (_) {}
          this._inFlight.delete(trackId);
          this._emitProgress(trackId, 100, 'done');
          this._emitUpdated('downloaded', trackId);
          if (info && info.resolve) info.resolve({ success: true, track: this._tracksMap.get(trackId) });
        } else {
          this._inFlight.delete(trackId);
          const errMsg = String(payloadOrErr || 'Gagal mengunduh lagu');
          this._emitProgress(trackId, 0, 'error', errMsg);
          this._emitUpdated('error', trackId);
          if (info && info.reject) info.reject(new Error(errMsg));
        }
      };

      window.__onAndroidOfflineFolderPicked = (jsonStr) => {
        try {
          const parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
          if (parsed && parsed.label) {
            this._folderInfo = {
              folder: parsed.label,
              defaultFolder: parsed.defaultLabel || 'Penyimpanan Aplikasi (Default)',
              isDefault: Boolean(parsed.isDefault),
              label: parsed.label
            };
          }
        } catch (_) {}
        this._emitUpdated('folder-changed', null);
      };
    }

    async init() {
      if (this._initialized) return;

      // 1. Android APK native bridge
      if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.offlineListJson === 'function') {
        this._backend = 'android';
        await this.refreshFolderInfo();
        await this.refreshList();
        this._initialized = true;
        this._emitUpdated('init', null);
        return;
      }

      // 2. Desktop Electron (or localhost Node server)
      const isElectron = Boolean(window.electronAPI && window.electronAPI.isElectron);
      const isLocalhost = typeof location !== 'undefined' &&
        (location.hostname === 'localhost' || location.hostname === '127.0.0.1');

      if (isElectron) {
        this._backend = 'desktop';
        await this.refreshFolderInfo();
        await this.refreshList();
        this._initialized = true;
        this._emitUpdated('init', null);
        return;
      }

      if (isLocalhost) {
        try {
          const res = await fetch('/api/offline/config', { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            if (data && data.success) {
              this._backend = 'desktop';
              this._folderInfo = {
                folder: data.folder || '',
                defaultFolder: data.defaultFolder || '',
                isDefault: Boolean(data.isDefault),
                label: data.folder || ''
              };
              await this.refreshList();
              this._initialized = true;
              this._emitUpdated('init', null);
              return;
            }
          }
        } catch (_) {}
      }

      // 3. Web / iOS PWA fallback (dedicated IndexedDB)
      this._backend = 'web';
      await this._openIdb();
      await this.refreshList();
      this._initialized = true;
      this._emitUpdated('init', null);
    }

    async _openIdb() {
      if (this._db) return this._db;
      if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
      return new Promise((resolve) => {
        try {
          const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_META)) {
              const s = db.createObjectStore(STORE_META, { keyPath: 'id' });
              s.createIndex('savedAt', 'savedAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_AUDIO)) {
              db.createObjectStore(STORE_AUDIO, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_COVERS)) {
              db.createObjectStore(STORE_COVERS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_LYRICS)) {
              db.createObjectStore(STORE_LYRICS, { keyPath: 'id' });
            }
          };
          req.onsuccess = (e) => {
            this._db = e.target.result;
            resolve(this._db);
          };
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
    }

    _upsertLocalTrack(entry) {
      if (!entry || !entry.id) return;
      this._tracksMap.set(entry.id, entry);
      this._rebuildTracksList();
    }

    _rebuildTracksList() {
      this._tracksList = Array.from(this._tracksMap.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
      this._totalBytes = this._tracksList.reduce((acc, t) => acc + (Number(t.size) || 0), 0);
    }

    _emitUpdated(reason, trackId) {
      try {
        window.dispatchEvent(new CustomEvent('aurasound-offline-updated', {
          detail: {
            reason,
            trackId,
            count: this._tracksList.length,
            totalBytes: this._totalBytes,
            backend: this._backend
          }
        }));
      } catch (_) {}
    }

    _emitProgress(trackId, pct, status, error = null) {
      try {
        window.dispatchEvent(new CustomEvent('aurasound-offline-progress', {
          detail: { trackId, pct, status, error }
        }));
      } catch (_) {}
    }

    getBackend() {
      return this._backend;
    }

    canChooseFolder() {
      return this._backend === 'desktop' || this._backend === 'android';
    }

    canOpenFolder() {
      return this._backend === 'desktop' && Boolean(window.electronAPI && typeof window.electronAPI.openOfflineFolder === 'function');
    }

    isDeviceOnline() {
      if (this._backend === 'android' && window.AuraSoundAndroid && typeof window.AuraSoundAndroid.isDeviceOnline === 'function') {
        try {
          return Boolean(window.AuraSoundAndroid.isDeviceOnline());
        } catch (_) {}
      }
      return typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    }

    async refreshFolderInfo() {
      try {
        if (this._backend === 'android') {
          if (typeof window.AuraSoundAndroid.offlineGetFolderInfoJson === 'function') {
            const raw = window.AuraSoundAndroid.offlineGetFolderInfoJson();
            const parsed = JSON.parse(raw || '{}');
            this._folderInfo = {
              folder: parsed.label || 'Penyimpanan Aplikasi (Default)',
              defaultFolder: parsed.defaultLabel || 'Penyimpanan Aplikasi (Default)',
              isDefault: parsed.isDefault !== false,
              label: parsed.label || 'Penyimpanan Aplikasi (Default)'
            };
          }
          return this._folderInfo;
        }
        if (this._backend === 'desktop') {
          if (window.electronAPI && typeof window.electronAPI.getOfflineFolder === 'function') {
            const info = await window.electronAPI.getOfflineFolder();
            this._folderInfo = {
              folder: info.folder || '',
              defaultFolder: info.defaultFolder || '',
              isDefault: Boolean(info.isDefault),
              label: info.folder || ''
            };
          } else {
            const res = await fetch('/api/offline/config', { cache: 'no-store' });
            if (res.ok) {
              const info = await res.json();
              this._folderInfo = {
                folder: info.folder || '',
                defaultFolder: info.defaultFolder || '',
                isDefault: Boolean(info.isDefault),
                label: info.folder || ''
              };
            }
          }
          return this._folderInfo;
        }
      } catch (_) {}
      this._folderInfo = {
        folder: 'Penyimpanan Browser (Offline)',
        defaultFolder: 'Penyimpanan Browser (Offline)',
        isDefault: true,
        label: 'Penyimpanan Browser (Offline)'
      };
      return this._folderInfo;
    }

    getFolderInfo() {
      return this._folderInfo;
    }

    async chooseFolder() {
      await this._initPromise;
      if (this._backend === 'android') {
        if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.offlinePickFolder === 'function') {
          window.AuraSoundAndroid.offlinePickFolder();
          return { ok: true, pending: true };
        }
        return { ok: false, error: 'Folder picker tidak tersedia' };
      }
      if (this._backend === 'desktop' && window.electronAPI && typeof window.electronAPI.selectOfflineFolder === 'function') {
        const res = await window.electronAPI.selectOfflineFolder();
        if (res && !res.canceled && res.ok) {
          this._folderInfo = {
            folder: res.folder || '',
            defaultFolder: res.defaultFolder || '',
            isDefault: Boolean(res.isDefault),
            label: res.folder || ''
          };
          // Keep server.js in sync in case Electron and server read config separately
          fetch('/api/offline/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folder: res.folder })
          }).catch(() => {});
          this._emitUpdated('folder-changed', null);
        }
        return res;
      }
      return { ok: false, error: 'Pilihan folder hanya tersedia di Desktop & Android APK' };
    }

    async resetFolder() {
      await this._initPromise;
      if (this._backend === 'android' && typeof window.AuraSoundAndroid.offlineResetFolder === 'function') {
        window.AuraSoundAndroid.offlineResetFolder();
        await this.refreshFolderInfo();
        this._emitUpdated('folder-changed', null);
        return { ok: true, ...this._folderInfo };
      }
      if (this._backend === 'desktop') {
        let info = null;
        if (window.electronAPI && typeof window.electronAPI.resetOfflineFolder === 'function') {
          info = await window.electronAPI.resetOfflineFolder();
        }
        try {
          const res = await fetch('/api/offline/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reset: true })
          });
          if (!info && res.ok) info = await res.json();
        } catch (_) {}
        if (info) {
          this._folderInfo = {
            folder: info.folder || '',
            defaultFolder: info.defaultFolder || '',
            isDefault: true,
            label: info.folder || ''
          };
        }
        this._emitUpdated('folder-changed', null);
        return { ok: true, ...this._folderInfo };
      }
      return { ok: false };
    }

    async openFolder() {
      if (this.canOpenFolder()) {
        return window.electronAPI.openOfflineFolder();
      }
      return { ok: false };
    }

    async refreshList() {
      try {
        if (this._backend === 'android') {
          const raw = window.AuraSoundAndroid.offlineListJson();
          const data = JSON.parse(raw || '{}');
          const list = Array.isArray(data.tracks) ? data.tracks : [];
          this._tracksMap.clear();
          list.forEach(t => { if (t && t.id) this._tracksMap.set(t.id, t); });
          this._rebuildTracksList();
          if (data.folderLabel) {
            this._folderInfo = {
              folder: data.folderLabel,
              defaultFolder: data.defaultLabel || 'Penyimpanan Aplikasi (Default)',
              isDefault: !data.isCustomFolder,
              label: data.folderLabel
            };
          }
          return this._tracksList;
        }

        if (this._backend === 'desktop') {
          const res = await fetch('/api/offline/list', { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            const list = Array.isArray(data.tracks) ? data.tracks : [];
            this._tracksMap.clear();
            list.forEach(t => { if (t && t.id) this._tracksMap.set(t.id, t); });
            this._rebuildTracksList();
            if (data.folder) {
              this._folderInfo.folder = data.folder;
              this._folderInfo.label = data.folder;
            }
          }
          return this._tracksList;
        }

        // Web IndexedDB
        const db = await this._openIdb();
        if (!db) return [];
        const items = await new Promise((resolve) => {
          const tx = db.transaction(STORE_META, 'readonly');
          const req = tx.objectStore(STORE_META).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        });
        this._tracksMap.clear();
        items.forEach(t => { if (t && t.id) this._tracksMap.set(t.id, t); });
        this._rebuildTracksList();
        return this._tracksList;
      } catch (err) {
        console.warn('[OfflineStorage] refreshList error:', err?.message || err);
        return this._tracksList;
      }
    }

    isDownloaded(trackId) {
      return Boolean(trackId && this._tracksMap.has(trackId));
    }

    isDownloading(trackId) {
      return Boolean(trackId && this._inFlight.has(trackId));
    }

    getDownloadProgress(trackId) {
      const info = this._inFlight.get(trackId);
      return info ? (info.pct || 0) : 0;
    }

    getTracks() {
      return this._tracksList.slice();
    }

    getTrackMeta(trackId) {
      return this._tracksMap.get(trackId) || null;
    }

    getStats() {
      return {
        count: this._tracksList.length,
        totalBytes: this._totalBytes,
        totalMb: (this._totalBytes / (1024 * 1024)).toFixed(1),
        backend: this._backend
      };
    }

    async getAudioUrl(trackId) {
      await this._initPromise;
      if (!trackId || !this._tracksMap.has(trackId)) return null;

      if (this._backend === 'desktop') {
        return `/api/offline/audio/${encodeURIComponent(trackId)}`;
      }
      if (this._backend === 'android') {
        return `${PROD_ORIGIN}/__offline/audio/${encodeURIComponent(trackId)}`;
      }

      // Web IndexedDB
      const db = await this._openIdb();
      if (!db) return null;
      const record = await new Promise((resolve) => {
        const tx = db.transaction(STORE_AUDIO, 'readonly');
        const req = tx.objectStore(STORE_AUDIO).get(trackId);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (!record || !record.blob) return null;
      if (this._activeAudioObjectUrl) {
        try { URL.revokeObjectURL(this._activeAudioObjectUrl); } catch (_) {}
      }
      this._activeAudioObjectUrl = URL.createObjectURL(record.blob);
      return this._activeAudioObjectUrl;
    }

    getCoverUrl(trackId) {
      if (!trackId) return null;
      const meta = this._tracksMap.get(trackId);
      if (!meta || !meta.hasCover) return null;
      if (this._backend === 'desktop') {
        return `/api/offline/cover/${encodeURIComponent(trackId)}`;
      }
      if (this._backend === 'android') {
        return `${PROD_ORIGIN}/__offline/cover/${encodeURIComponent(trackId)}`;
      }
      // Web IndexedDB: return cached object URL if already loaded, otherwise trigger lazy load
      if (this._coverBlobUrls.has(trackId)) {
        return this._coverBlobUrls.get(trackId);
      }
      return null;
    }

    async getCoverUrlAsync(trackId) {
      const syncUrl = this.getCoverUrl(trackId);
      if (syncUrl) return syncUrl;
      if (this._backend !== 'web' || !trackId) return null;
      const meta = this._tracksMap.get(trackId);
      if (!meta || !meta.hasCover) return null;
      const db = await this._openIdb();
      if (!db) return null;
      const record = await new Promise((resolve) => {
        const tx = db.transaction(STORE_COVERS, 'readonly');
        const req = tx.objectStore(STORE_COVERS).get(trackId);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (record && record.blob) {
        const url = URL.createObjectURL(record.blob);
        this._coverBlobUrls.set(trackId, url);
        return url;
      }
      return null;
    }

    async getLyrics(trackId) {
      await this._initPromise;
      if (!trackId || !this._tracksMap.has(trackId)) return null;
      const meta = this._tracksMap.get(trackId);
      if (meta && meta.hasLyrics === false) return null;

      try {
        if (this._backend === 'desktop') {
          const res = await fetch(`/api/offline/lyrics/${encodeURIComponent(trackId)}`, { cache: 'no-store' });
          if (!res.ok) return null;
          const data = await res.json();
          return (data && data.found && data.lyrics) ? data.lyrics : null;
        }
        if (this._backend === 'android') {
          const raw = window.AuraSoundAndroid.offlineGetLyricsJson(trackId);
          if (!raw) return null;
          const parsed = JSON.parse(raw);
          return (parsed && Array.isArray(parsed.parsedLyrics) && parsed.parsedLyrics.length > 0) ? parsed : null;
        }
        const db = await this._openIdb();
        if (!db) return null;
        const record = await new Promise((resolve) => {
          const tx = db.transaction(STORE_LYRICS, 'readonly');
          const req = tx.objectStore(STORE_LYRICS).get(trackId);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        });
        return (record && record.lyrics && Array.isArray(record.lyrics.parsedLyrics)) ? record.lyrics : null;
      } catch (_) {
        return null;
      }
    }

    _buildAudioDownloadUrl(track, absolute = false) {
      let rel = '';
      if (track.type === 'suno' || track.type === 'local') {
        let targetUrl = track.audio_url;
        if (!targetUrl || String(targetUrl).includes('/api/forbidden')) {
          targetUrl = `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${track.id}.m4a`;
        }
        rel = `/api/proxy-audio?id=${encodeURIComponent(track.id || '')}&url=${encodeURIComponent(targetUrl)}`;
      } else {
        rel = `/api/stream-audio?id=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}&format=m4a`;
      }
      if (!absolute) return rel;
      const base = (typeof location !== 'undefined' && location.origin && location.origin.startsWith('http'))
        ? location.origin
        : PROD_ORIGIN;
      return `${base}${rel}`;
    }

    async _collectBestEffortLyrics(track) {
      try {
        if (track._parsedLyrics && Array.isArray(track._parsedLyrics) && track._parsedLyrics.length > 0) {
          return {
            parsedLyrics: track._parsedLyrics,
            type: track._lyricsType || 'synced',
            lang: track._lyricsLang || null,
            hasRomaji: Boolean(track._hasRomaji),
            hasWordSync: Boolean(track._hasWordSync),
            braccatoLyrics: track._braccatoLyrics || null
          };
        }
        // Suno inline lyrics fallback (0 extra network calls to Suno auth)
        if (track.type === 'suno') {
          const text = (track.syncedLyrics || track.lyrics_synced || track.lyrics || '').trim();
          if (text) {
            const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
            const parsed = [];
            for (const line of lines) {
              const m = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
              if (m) {
                parsed.push({ time: parseInt(m[1], 10) * 60 + parseFloat(m[2]), text: m[3] });
              } else {
                parsed.push({ time: 0, text: line });
              }
            }
            if (parsed.length > 0) {
              return {
                parsedLyrics: parsed,
                type: parsed.some(p => p.time > 0) ? 'synced' : 'plain',
                lang: null,
                hasRomaji: false,
                hasWordSync: false,
                braccatoLyrics: null
              };
            }
          }
          return null;
        }
        if (!this.isDeviceOnline()) return null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        try {
          const params = new URLSearchParams({
            title: track.title || '',
            artist: track.artist || '',
            videoId: track.id || ''
          });
          const res = await fetch(`/api/lyrics?${params.toString()}`, { signal: controller.signal });
          if (res.ok) {
            const data = await res.json();
            if (data && data.found && Array.isArray(data.parsedLyrics) && data.parsedLyrics.length > 0) {
              return {
                parsedLyrics: data.parsedLyrics,
                type: data.type || 'synced',
                lang: data.lang || null,
                hasRomaji: Boolean(data.hasRomaji),
                hasWordSync: Boolean(data.hasWordSync),
                braccatoLyrics: data.braccatoLyrics || null
              };
            }
          }
        } finally {
          clearTimeout(timer);
        }
      } catch (_) {}
      return null;
    }

    async downloadTrack(track) {
      await this._initPromise;
      if (!track || !track.id) throw new Error('Data lagu tidak valid');
      const trackId = track.id;

      if (this.isDownloaded(trackId)) {
        return { success: true, alreadyDownloaded: true, track: this._tracksMap.get(trackId) };
      }
      if (this._inFlight.has(trackId)) {
        return this._inFlight.get(trackId).promise;
      }
      if (!this.isDeviceOnline()) {
        throw new Error('Tidak ada koneksi internet untuk mengunduh lagu');
      }

      const safeTrack = {
        id: track.id,
        title: track.title || 'Untitled Track',
        artist: track.artist || 'AuraSound',
        album: track.album || '',
        duration: track.duration || '0:00',
        type: track.type || 'youtube',
        isOfficial: Boolean(track.isOfficial),
        tag: track.tag || '',
        isSpotify: Boolean(track.isSpotify),
        audio_url: track.audio_url || '',
        thumbnail: (track.thumbnail && !String(track.thumbnail).includes('/__offline/'))
          ? track.thumbnail
          : (track.originalThumbnail || '')
      };

      // --- ANDROID NATIVE STREAMING DOWNLOAD ---
      if (this._backend === 'android') {
        let resolveFn, rejectFn;
        const promise = new Promise((resolve, reject) => {
          resolveFn = resolve;
          rejectFn = reject;
        });
        this._inFlight.set(trackId, { pct: 5, status: 'downloading', promise, resolve: resolveFn, reject: rejectFn });
        this._emitProgress(trackId, 5, 'downloading');

        try {
          const lyrics = await this._collectBestEffortLyrics(track);
          const payload = {
            track: safeTrack,
            audioUrl: this._buildAudioDownloadUrl(track, true),
            coverUrl: safeTrack.thumbnail || '',
            lyrics: lyrics || null
          };
          window.AuraSoundAndroid.offlineDownloadTrack(JSON.stringify(payload));
        } catch (err) {
          this._inFlight.delete(trackId);
          this._emitProgress(trackId, 0, 'error', err?.message || 'Gagal memulai unduhan');
          rejectFn(err);
        }
        return promise;
      }

      // --- DESKTOP LOCAL SERVER STREAMING DOWNLOAD ---
      if (this._backend === 'desktop') {
        const promise = (async () => {
          this._emitProgress(trackId, 10, 'downloading');
          let fakePct = 10;
          const timer = setInterval(() => {
            if (!this._inFlight.has(trackId)) { clearInterval(timer); return; }
            fakePct = Math.min(90, fakePct + 7);
            const info = this._inFlight.get(trackId);
            if (info) info.pct = fakePct;
            this._emitProgress(trackId, fakePct, 'downloading');
          }, 450);

          try {
            const lyrics = await this._collectBestEffortLyrics(track);
            const res = await fetch('/api/offline/download', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                track: safeTrack,
                audioUrl: this._buildAudioDownloadUrl(track, false),
                coverUrl: safeTrack.thumbnail || '',
                lyrics: lyrics || null
              })
            });
            clearInterval(timer);
            const data = await res.json();
            if (!res.ok || !data.success) {
              throw new Error(data.error || 'Gagal mengunduh lagu');
            }
            this._upsertLocalTrack(data.track);
            this._inFlight.delete(trackId);
            this._emitProgress(trackId, 100, 'done');
            this._emitUpdated('downloaded', trackId);
            return { success: true, track: data.track };
          } catch (err) {
            clearInterval(timer);
            this._inFlight.delete(trackId);
            this._emitProgress(trackId, 0, 'error', err?.message || 'Gagal mengunduh lagu');
            this._emitUpdated('error', trackId);
            throw err;
          }
        })();
        this._inFlight.set(trackId, { pct: 10, status: 'downloading', promise });
        return promise;
      }

      // --- WEB / IOS INDEXEDDB DOWNLOAD (reuses audio-cache if already cached!) ---
      const promise = (async () => {
        try {
          if (navigator.storage && typeof navigator.storage.persist === 'function') {
            navigator.storage.persist().catch(() => {});
          }
          const db = await this._openIdb();
          if (!db) throw new Error('Browser tidak mendukung penyimpanan offline (IndexedDB)');

          this._emitProgress(trackId, 5, 'downloading');
          let audioBlob = null;

          // Zero extra data: reuse already-cached audio blob if available
          if (window.audioCache && typeof window.audioCache.getAudioBlob === 'function') {
            try {
              const cached = await window.audioCache.getAudioBlob(trackId);
              if (cached && cached.size > 4096) {
                audioBlob = cached;
                this._emitProgress(trackId, 75, 'downloading');
              }
            } catch (_) {}
          }

          if (!audioBlob) {
            const url = this._buildAudioDownloadUrl(track, false);
            const resp = await fetch(url);
            if (!resp.ok) throw new Error(`Gagal mengunduh audio (HTTP ${resp.status})`);
            const total = Number(resp.headers.get('content-length')) || 0;
            const mime = resp.headers.get('content-type') || 'audio/mp4';

            if (resp.body && typeof resp.body.getReader === 'function') {
              const reader = resp.body.getReader();
              const chunks = [];
              let received = 0;
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) {
                  chunks.push(value);
                  received += value.byteLength;
                  const pct = total > 0 ? Math.min(88, Math.round((received / total) * 85) + 5) : Math.min(85, 10 + Math.round(received / (100 * 1024)));
                  const info = this._inFlight.get(trackId);
                  if (info) info.pct = pct;
                  this._emitProgress(trackId, pct, 'downloading');
                }
              }
              audioBlob = new Blob(chunks, { type: mime });
            } else {
              audioBlob = await resp.blob();
            }
          }

          if (!audioBlob || audioBlob.size < 4096) {
            throw new Error('File audio hasil unduhan terlalu kecil / tidak valid');
          }

          // Best-effort cover blob
          let coverBlob = null;
          if (safeTrack.thumbnail) {
            try {
              const cRes = await fetch(safeTrack.thumbnail);
              if (cRes.ok) {
                const cb = await cRes.blob();
                if (cb && cb.size > 200) coverBlob = cb;
              }
            } catch (_) {}
          }

          // Best-effort lyrics
          const lyrics = await this._collectBestEffortLyrics(track);

          const meta = {
            ...safeTrack,
            mimeType: audioBlob.type || 'audio/mp4',
            size: audioBlob.size,
            hasCover: Boolean(coverBlob),
            hasLyrics: Boolean(lyrics),
            savedAt: Date.now(),
            originalThumbnail: safeTrack.thumbnail
          };

          await new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_META, STORE_AUDIO, STORE_COVERS, STORE_LYRICS], 'readwrite');
            tx.objectStore(STORE_META).put(meta);
            tx.objectStore(STORE_AUDIO).put({ id: trackId, blob: audioBlob });
            if (coverBlob) {
              tx.objectStore(STORE_COVERS).put({ id: trackId, blob: coverBlob });
            }
            if (lyrics) {
              tx.objectStore(STORE_LYRICS).put({ id: trackId, lyrics });
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan ke IndexedDB'));
          });

          if (coverBlob) {
            const old = this._coverBlobUrls.get(trackId);
            if (old) try { URL.revokeObjectURL(old); } catch (_) {}
            this._coverBlobUrls.set(trackId, URL.createObjectURL(coverBlob));
          }

          this._upsertLocalTrack(meta);
          this._inFlight.delete(trackId);
          this._emitProgress(trackId, 100, 'done');
          this._emitUpdated('downloaded', trackId);
          return { success: true, track: meta };
        } catch (err) {
          this._inFlight.delete(trackId);
          this._emitProgress(trackId, 0, 'error', err?.message || 'Gagal mengunduh lagu');
          this._emitUpdated('error', trackId);
          throw err;
        }
      })();

      this._inFlight.set(trackId, { pct: 5, status: 'downloading', promise });
      return promise;
    }

    async downloadQueue(tracks) {
      await this._initPromise;
      const pending = (Array.isArray(tracks) ? tracks : [])
        .filter(t => t && t.id && !this.isDownloaded(t.id) && !this.isDownloading(t.id));
      if (pending.length === 0) return { queued: 0, completed: 0, failed: 0 };

      let completed = 0;
      let failed = 0;
      for (const t of pending) {
        if (!this.isDeviceOnline()) break;
        try {
          await this.downloadTrack(t);
          completed++;
        } catch (_) {
          failed++;
        }
      }
      return { queued: pending.length, completed, failed };
    }

    async deleteTrack(trackId) {
      await this._initPromise;
      if (!trackId) return false;

      try {
        if (this._backend === 'android') {
          window.AuraSoundAndroid.offlineDeleteTrack(trackId);
        } else if (this._backend === 'desktop') {
          await fetch(`/api/offline/${encodeURIComponent(trackId)}`, { method: 'DELETE' });
        } else {
          const db = await this._openIdb();
          if (db) {
            await new Promise((resolve) => {
              const tx = db.transaction([STORE_META, STORE_AUDIO, STORE_COVERS, STORE_LYRICS], 'readwrite');
              tx.objectStore(STORE_META).delete(trackId);
              tx.objectStore(STORE_AUDIO).delete(trackId);
              tx.objectStore(STORE_COVERS).delete(trackId);
              tx.objectStore(STORE_LYRICS).delete(trackId);
              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
            });
          }
          const url = this._coverBlobUrls.get(trackId);
          if (url) {
            try { URL.revokeObjectURL(url); } catch (_) {}
            this._coverBlobUrls.delete(trackId);
          }
        }
        this._tracksMap.delete(trackId);
        this._rebuildTracksList();
        this._emitUpdated('deleted', trackId);
        return true;
      } catch (err) {
        console.warn('[OfflineStorage] deleteTrack error:', err?.message || err);
        return false;
      }
    }

    async deleteAll() {
      await this._initPromise;
      try {
        if (this._backend === 'android') {
          window.AuraSoundAndroid.offlineDeleteAll();
        } else if (this._backend === 'desktop') {
          await fetch('/api/offline', { method: 'DELETE' });
        } else {
          const db = await this._openIdb();
          if (db) {
            await new Promise((resolve) => {
              const tx = db.transaction([STORE_META, STORE_AUDIO, STORE_COVERS, STORE_LYRICS], 'readwrite');
              tx.objectStore(STORE_META).clear();
              tx.objectStore(STORE_AUDIO).clear();
              tx.objectStore(STORE_COVERS).clear();
              tx.objectStore(STORE_LYRICS).clear();
              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
            });
          }
          for (const url of this._coverBlobUrls.values()) {
            try { URL.revokeObjectURL(url); } catch (_) {}
          }
          this._coverBlobUrls.clear();
        }
        this._tracksMap.clear();
        this._rebuildTracksList();
        this._emitUpdated('cleared', null);
        return true;
      } catch (err) {
        console.warn('[OfflineStorage] deleteAll error:', err?.message || err);
        return false;
      }
    }
  }

  window.offlineStorage = new AuraOfflineStorage();
})();
