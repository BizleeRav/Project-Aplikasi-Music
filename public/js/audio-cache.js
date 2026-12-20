/**
 * AuraSound Smart Audio Cache
 * High-Performance IndexedDB Audio Cache for 0 KB Replay & Instant Playback
 * Preserves 100% Original Lossless/Hi-Fi Audio Quality Without Re-compression
 */
(function() {
  'use strict';

  class AuraAudioCache {
    constructor() {
      this.dbName = 'AuraAudioStore_v3';
      this.version = 2;
      this.storeName = 'audio_tracks';
      this.metaStoreName = 'audio_meta';
      this.db = null;
      this._metaBackfilled = false;
      this.maxCachedTracks = 50; // Keep up to 50 tracks
      this.maxTotalSizeBytes = 300 * 1024 * 1024; // 300 MB maximum local cache
      this._initPromise = this.init();
    }

    async init() {
      if (typeof window === 'undefined' || !('indexedDB' in window)) {
        console.warn('[AudioCache] IndexedDB is not supported in this environment.');
        return null;
      }

      return new Promise((resolve) => {
        try {
          const req = window.indexedDB.open(this.dbName, this.version);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(this.storeName)) {
              const store = db.createObjectStore(this.storeName, { keyPath: 'id' });
              store.createIndex('lastAccessed', 'lastAccessed', { unique: false });
            }
            if (!db.objectStoreNames.contains(this.metaStoreName)) {
              const metaStore = db.createObjectStore(this.metaStoreName, { keyPath: 'id' });
              metaStore.createIndex('lastAccessed', 'lastAccessed', { unique: false });
            }
          };
          req.onsuccess = (e) => {
            this.db = e.target.result;
            console.log('[AudioCache] IndexedDB Smart Audio Cache initialized successfully.');
            resolve(this.db);
          };
          req.onerror = (e) => {
            console.warn('[AudioCache] IndexedDB open failed:', e);
            resolve(null);
          };
        } catch (err) {
          console.warn('[AudioCache] Init error:', err);
          resolve(null);
        }
      });
    }

    async ensureMetaIndex() {
      if (this._metaBackfilled) return;
      await this._initPromise;
      if (!this.db || !this.db.objectStoreNames.contains(this.metaStoreName)) return;

      try {
        const metaCount = await new Promise((resolve) => {
          const tx = this.db.transaction(this.metaStoreName, 'readonly');
          const req = tx.objectStore(this.metaStoreName).count();
          req.onsuccess = () => resolve(req.result || 0);
          req.onerror = () => resolve(0);
        });

        if (metaCount > 0) {
          this._metaBackfilled = true;
          return;
        }

        const trackCount = await new Promise((resolve) => {
          const tx = this.db.transaction(this.storeName, 'readonly');
          const req = tx.objectStore(this.storeName).count();
          req.onsuccess = () => resolve(req.result || 0);
          req.onerror = () => resolve(0);
        });

        if (trackCount === 0) {
          this._metaBackfilled = true;
          return;
        }

        // One-time cursor backfill: reads one track at a time so blobs are NOT loaded together into RAM
        await new Promise((resolve) => {
          const tx = this.db.transaction([this.storeName, this.metaStoreName], 'readwrite');
          const trackStore = tx.objectStore(this.storeName);
          const metaStore = tx.objectStore(this.metaStoreName);
          const req = trackStore.openCursor();
          req.onsuccess = (e) => {
            const cursor = e.target.result;
            if (!cursor) return;
            const item = cursor.value;
            if (item && item.id) {
              metaStore.put({
                id: item.id,
                size: item.size || (item.blob ? item.blob.size : 0),
                title: item.title || '',
                artist: item.artist || '',
                lastAccessed: item.lastAccessed || item.savedAt || Date.now(),
                savedAt: item.savedAt || Date.now()
              });
            }
            cursor.continue();
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
        this._metaBackfilled = true;
      } catch (err) {
        console.warn('[AudioCache] ensureMetaIndex error:', err);
      }
    }

    async isCached(trackId) {
      if (!trackId) return false;
      try {
        await this._initPromise;
        if (!this.db) return false;

        return new Promise((resolve) => {
          const tx = this.db.transaction(this.storeName, 'readonly');
          const req = tx.objectStore(this.storeName).count(trackId);
          req.onsuccess = () => resolve((req.result || 0) > 0);
          req.onerror = () => resolve(false);
        });
      } catch (err) {
        return false;
      }
    }

    async getAudioBlob(trackId) {
      if (!trackId) return null;
      try {
        await this._initPromise;
        if (!this.db) return null;

        const item = await new Promise((resolve) => {
          const tx = this.db.transaction(this.storeName, 'readonly');
          const store = tx.objectStore(this.storeName);
          const req = store.get(trackId);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        });

        if (item && item.blob) {
          // Update lastAccessed only in lightweight meta store (avoid re-serializing multi-MB blob!)
          if (this.db.objectStoreNames.contains(this.metaStoreName)) {
            try {
              const now = Date.now();
              const mtx = this.db.transaction(this.metaStoreName, 'readwrite');
              const metaStore = mtx.objectStore(this.metaStoreName);
              const mreq = metaStore.get(trackId);
              mreq.onsuccess = () => {
                const existing = mreq.result;
                metaStore.put({
                  id: trackId,
                  size: existing?.size ?? item.size ?? item.blob.size ?? 0,
                  title: existing?.title ?? item.title ?? '',
                  artist: existing?.artist ?? item.artist ?? '',
                  lastAccessed: now,
                  savedAt: existing?.savedAt ?? item.savedAt ?? now
                });
              };
            } catch (_) {}
          }
          return item.blob;
        }
        return null;
      } catch (err) {
        console.warn('[AudioCache] getAudioBlob error:', err);
        return null;
      }
    }

    async saveAudioBlob(trackId, blob, meta = {}) {
      if (!trackId || !blob || blob.size === 0) return false;
      try {
        await this._initPromise;
        if (!this.db) return false;

        await this.enforceQuotaLimit(blob.size);

        const now = Date.now();
        const hasMetaStore = this.db.objectStoreNames.contains(this.metaStoreName);
        const storeNames = hasMetaStore ? [this.storeName, this.metaStoreName] : [this.storeName];

        return new Promise((resolve) => {
          const tx = this.db.transaction(storeNames, 'readwrite');
          const store = tx.objectStore(this.storeName);
          const record = {
            id: trackId,
            blob: blob,
            mimeType: blob.type || 'audio/webm',
            size: blob.size,
            title: meta.title || '',
            artist: meta.artist || '',
            lastAccessed: now,
            savedAt: now
          };
          store.put(record);
          if (hasMetaStore) {
            tx.objectStore(this.metaStoreName).put({
              id: trackId,
              size: blob.size,
              title: meta.title || '',
              artist: meta.artist || '',
              lastAccessed: now,
              savedAt: now
            });
          }
          tx.oncomplete = () => {
            const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
            console.log(`[AudioCache] ⚡ Smart Cache saved "${meta.title || trackId}" (${sizeMb} MB). Future replays use 0 KB!`);
            resolve(true);
          };
          tx.onerror = () => resolve(false);
        });
      } catch (err) {
        console.warn('[AudioCache] saveAudioBlob error:', err);
        return false;
      }
    }

    async enforceQuotaLimit(newIncomingBytes = 0) {
      if (!this.db) return;
      try {
        await this.ensureMetaIndex();
        const hasMetaStore = this.db.objectStoreNames.contains(this.metaStoreName);
        const metaStoreTarget = hasMetaStore ? this.metaStoreName : this.storeName;

        const records = await new Promise((resolve) => {
          const tx = this.db.transaction(metaStoreTarget, 'readonly');
          const store = tx.objectStore(metaStoreTarget);
          const req = hasMetaStore ? store.getAll() : (() => {
            const out = [];
            const cursorReq = store.openCursor();
            cursorReq.onsuccess = (e) => {
              const cursor = e.target.result;
              if (!cursor) { resolve(out); return; }
              const v = cursor.value;
              out.push({ id: v.id, size: v.size || 0, title: v.title || '', lastAccessed: v.lastAccessed || 0 });
              cursor.continue();
            };
            cursorReq.onerror = () => resolve(out);
            return null;
          })();
          if (req) {
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
          }
        });

        if (!records || records.length === 0) return;

        let totalSize = records.reduce((sum, r) => sum + (r.size || 0), 0);
        // Sort oldest access first
        records.sort((a, b) => (a.lastAccessed || 0) - (b.lastAccessed || 0));

        const toEvict = [];
        while (
          (records.length >= this.maxCachedTracks || (totalSize + newIncomingBytes) > this.maxTotalSizeBytes) &&
          records.length > 0
        ) {
          const oldest = records.shift();
          totalSize -= (oldest.size || 0);
          toEvict.push(oldest);
        }

        if (toEvict.length > 0) {
          const storeNames = hasMetaStore ? [this.storeName, this.metaStoreName] : [this.storeName];
          await new Promise((res) => {
            const tx = this.db.transaction(storeNames, 'readwrite');
            const trackStore = tx.objectStore(this.storeName);
            const metaStore = hasMetaStore ? tx.objectStore(this.metaStoreName) : null;
            for (const oldest of toEvict) {
              trackStore.delete(oldest.id);
              if (metaStore) metaStore.delete(oldest.id);
            }
            tx.oncomplete = () => res();
            tx.onerror = () => res();
          });
          for (const oldest of toEvict) {
            console.log(`[AudioCache] Evicted oldest cached track "${oldest.title || oldest.id}" to maintain 300 MB quota.`);
          }
        }
      } catch (e) {
        console.warn('[AudioCache] Quota enforcement error:', e);
      }
    }

    async getCacheStats() {
      try {
        await this._initPromise;
        if (!this.db) return { count: 0, totalSizeMb: '0.00' };

        await this.ensureMetaIndex();
        const hasMetaStore = this.db.objectStoreNames.contains(this.metaStoreName);
        if (hasMetaStore) {
          const records = await new Promise((resolve) => {
            const tx = this.db.transaction(this.metaStoreName, 'readonly');
            const req = tx.objectStore(this.metaStoreName).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
          });
          const totalBytes = records.reduce((sum, r) => sum + (r.size || 0), 0);
          return {
            count: records.length,
            totalSizeMb: (totalBytes / (1024 * 1024)).toFixed(2)
          };
        }

        let count = 0;
        let totalBytes = 0;
        await new Promise((resolve) => {
          const tx = this.db.transaction(this.storeName, 'readonly');
          const req = tx.objectStore(this.storeName).openCursor();
          req.onsuccess = (e) => {
            const cursor = e.target.result;
            if (!cursor) { resolve(); return; }
            count++;
            totalBytes += (cursor.value?.size || 0);
            cursor.continue();
          };
          req.onerror = () => resolve();
        });
        return {
          count,
          totalSizeMb: (totalBytes / (1024 * 1024)).toFixed(2)
        };
      } catch (e) {
        return { count: 0, totalSizeMb: '0.00' };
      }
    }

    async clearCache() {
      try {
        await this._initPromise;
        if (!this.db) return;
        const hasMetaStore = this.db.objectStoreNames.contains(this.metaStoreName);
        const storeNames = hasMetaStore ? [this.storeName, this.metaStoreName] : [this.storeName];
        const tx = this.db.transaction(storeNames, 'readwrite');
        tx.objectStore(this.storeName).clear();
        if (hasMetaStore) tx.objectStore(this.metaStoreName).clear();
        this._metaBackfilled = true;
        console.log('[AudioCache] Cache cleared successfully.');
      } catch (e) {
        console.warn('[AudioCache] Clear cache error:', e);
      }
    }
  }

  window.audioCache = new AuraAudioCache();
})();

