/**
 * AuraSound YouTube Player Integration
 * Wraps YouTube IFrame API with event handling, progress tracking, and MediaSession
 */

class YTPlayerManager {
  constructor() {
    this.player = null;
    this.isReady = false;
    this.isPlaying = false;
    this._isStopped = true;
    this._loadSeq = 0;
    this.currentTrack = null;
    this.progressInterval = null;
    this.onStateChangeCallback = null;
    this.onProgressCallback = null;
    this._lastRawTime = 0;
    this._lastRawTimestamp = performance.now();
    this._interpolatedTime = 0;
    this._networkRetryCount = 0;
    this._retryTimer = null;
    this._unstartedWatchdog = null;
    this._lastRequestedStartSeconds = 0;
    this.initYouTubeIFrameAPI();
  }

  initYouTubeIFrameAPI() {
    if (window.YT && window.YT.Player) {
      this.createPlayer();
      return;
    }

    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    const firstScriptTag = document.getElementsByTagName('script')[0];
    firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);

    window.onYouTubeIframeAPIReady = () => {
      this.createPlayer();
    };
  }

  createPlayer() {
    let container = document.getElementById('yt-player-wrapper');
    if (!container) {
      container = document.createElement('div');
      container.id = 'yt-player-wrapper';
      container.style.position = 'fixed';
      container.style.top = '0px';
      container.style.width = '1px';
      container.style.height = '1px';
      container.style.overflow = 'hidden';
      container.style.opacity = '0.01';
      container.style.pointerEvents = 'none';
      container.style.left = '-9999px';
      document.body.appendChild(container);
    }

    const playerDiv = document.createElement('div');
    playerDiv.id = 'yt-iframe-player';
    container.appendChild(playerDiv);

    this.player = new window.YT.Player('yt-iframe-player', {
      height: '200',
      width: '200',
      playerVars: {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        fs: 0,
        modestbranding: 1,
        playsinline: 1,
        rel: 0,
        html5: 1,
        vq: 'tiny'
      },
      events: {
        onReady: () => {
          this.isReady = true;
          this.installPlayGuard();
          console.log('YouTube Player API Ready.');
        },
        onStateChange: (event) => {
          this.handleStateChange(event.data);
        },
        onError: (e) => {
          console.warn('YouTube Player Error code:', e.data);
          this.handlePlaybackError(e.data);
        }
      }
    });
    this.installPlayGuard();
  }

  /**
   * Guard player.playVideo() so background watchdogs (e.g. legacy Android WebView bridge)
   * cannot accidentally resume a stopped/paused YouTube video while switching tracks or using native audio.
   */
  installPlayGuard() {
    if (!this.player || typeof this.player.playVideo !== 'function' || this.player._playGuardInstalled) return;
    const rawPlayVideo = this.player.playVideo.bind(this.player);
    this.player._rawPlayVideo = rawPlayVideo;
    this.player.playVideo = () => {
      if (this._isStopped || (window.app && window.app.currentAudioMode === 'native')) {
        return;
      }
      return rawPlayVideo();
    };
    this.player._playGuardInstalled = true;
  }

  clearUnstartedWatchdog() {
    if (this._unstartedWatchdog) {
      clearTimeout(this._unstartedWatchdog);
      this._unstartedWatchdog = null;
    }
  }

  clearRetryTimer() {
    this.clearUnstartedWatchdog();
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }
    if (this._onlineRetryCleanup) {
      try { this._onlineRetryCleanup(); } catch (_) {}
      this._onlineRetryCleanup = null;
    }
  }

  _parseDurationSeconds(track) {
    if (!track) return 0;
    if (typeof track.seconds === 'number' && isFinite(track.seconds) && track.seconds > 0) {
      return Math.round(track.seconds);
    }
    const raw = String(track.duration || '').trim();
    if (!raw) return 0;
    const parts = raw.split(':').map(n => parseInt(n, 10));
    if (parts.some(n => isNaN(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  _normalizeCompareText(str) {
    if (!str) return '';
    return String(str)
      .toLowerCase()
      .replace(/[(（\[【《]\s*(?:official\s*(?:music\s*)?(?:video|audio|mv|film|lyric(?:s)?\s*video)?|audio\s*only|lyric(?:s)?(?:\s*video)?|m\/v|mv|hd|4k|uhd|hq|live|visualizer)\s*[)）\]】》]/giu, ' ')
      .replace(/\b(?:official\s*(?:music\s*)?(?:video|audio|mv|film|lyric(?:s)?\s*video)?|lyric\s*video|m\/v|mv|topic)\b/giu, ' ')
      .replace(/\s*-\s*topic\b/giu, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  isMatchingAlternativeTrack(originalTrack, candidate) {
    if (!originalTrack || !candidate || !candidate.title) return false;

    const origTitleRaw = String(originalTrack.title || '');
    const candTitleRaw = String(candidate.title || '');
    const versionGuardRegex = /\b(cover|remix|karaoke|instrumental|sped\s*up|slowed|nightcore|8d|piano\s*ver|acoustic|reaction|parody|mashup|live)\b/i;
    if (!versionGuardRegex.test(origTitleRaw) && versionGuardRegex.test(candTitleRaw)) {
      return false;
    }

    const normOrigTitle = this._normalizeCompareText(origTitleRaw);
    const normCandTitle = this._normalizeCompareText(candTitleRaw);
    if (!normOrigTitle || !normCandTitle) return false;

    let titleMatches = false;
    if (normOrigTitle === normCandTitle) {
      titleMatches = true;
    } else if (Math.min(normOrigTitle.length, normCandTitle.length) >= 3 &&
               (normCandTitle.includes(normOrigTitle) || normOrigTitle.includes(normCandTitle))) {
      titleMatches = true;
    } else {
      const splitTokens = (text) => {
        const all = text.split(' ').filter(Boolean);
        const longTokens = all.filter(t => t.length >= 2 || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(t));
        return longTokens.length > 0 ? longTokens : all;
      };
      const origTokens = splitTokens(normOrigTitle);
      const candSet = new Set(splitTokens(normCandTitle));
      const shorterLen = Math.min(origTokens.length, candSet.size);
      if (shorterLen > 0) {
        let overlap = 0;
        for (const t of origTokens) {
          if (candSet.has(t)) overlap++;
        }
        if (overlap / shorterLen >= 0.7) {
          titleMatches = true;
        }
      }
    }
    if (!titleMatches) return false;

    const origArtistRaw = String(originalTrack.artist || '').trim();
    const normOrigArtist = this._normalizeCompareText(origArtistRaw);
    const genericPublisherRegex = /^(?:aurasound|unknown|various\s*artists?|vevo|1thek|smtown|hybe(?:\s*labels?)?|jyp(?:\s*ent(?:ertainment)?)?|yg(?:\s*ent(?:ertainment)?)?|starship(?:tv)?|stone\s*music|official|topic|channel)$/i;
    if (normOrigArtist && !genericPublisherRegex.test(normOrigArtist)) {
      const normCandArtist = this._normalizeCompareText(candidate.artist || candidate.author || '');
      const artistMatched = (normCandArtist && (normCandArtist.includes(normOrigArtist) || normOrigArtist.includes(normCandArtist))) ||
        normCandTitle.includes(normOrigArtist);
      if (!artistMatched) {
        const artistTokens = normOrigArtist.split(' ').filter(t => t.length >= 2 || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(t));
        const hasTokenMatch = artistTokens.some(t => normCandArtist.includes(t) || normCandTitle.includes(t));
        if (!hasTokenMatch) return false;
      }
    }

    const origSec = this._parseDurationSeconds(originalTrack);
    const candSec = this._parseDurationSeconds(candidate);
    if (origSec > 0 && candSec > 0 && Math.abs(candSec - origSec) > 45) {
      return false;
    }

    return true;
  }

  async handlePlaybackError(errorCode) {
    if (this._isStopped || (window.app && window.app.currentAudioMode === 'native')) {
      return;
    }
    const errSeq = this._loadSeq;
    const track = this.currentTrack;
    this.clearRetryTimer();

    const isOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    const isTransientNetworkError = (errorCode === 5 || errorCode === 2 || isOffline);

    // Branch A: Network or transient HTML5 playback error -> retry the exact same video ID, never switch songs
    if (isTransientNetworkError) {
      if (track && this._networkRetryCount < 3) {
        this._networkRetryCount++;
        const resumePos = Math.max(this.getCurrentTime() || 0, this._lastRequestedStartSeconds || 0);
        const delayMs = [1500, 3000, 5000][this._networkRetryCount - 1] || 5000;
        console.warn(`[YTPlayer] Transient error (${errorCode}, offline=${isOffline}). Retrying same track (${this._networkRetryCount}/3) at ${Math.floor(resumePos)}s...`);

        const executeRetry = () => {
          this.clearRetryTimer();
          if (this._isStopped || errSeq !== this._loadSeq || (window.app && window.app.currentAudioMode === 'native')) {
            return;
          }
          this.loadAndPlay(track, errSeq, resumePos);
        };

        if (isOffline && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          const onOnline = () => executeRetry();
          window.addEventListener('online', onOnline, { once: true });
          const fallbackTimer = setTimeout(executeRetry, 15000);
          this._retryTimer = fallbackTimer;
          this._onlineRetryCleanup = () => {
            window.removeEventListener('online', onOnline);
          };
        } else {
          this._retryTimer = setTimeout(executeRetry, delayMs);
        }
        return;
      }

      if (this._isStopped || errSeq !== this._loadSeq || (window.app && window.app.currentAudioMode === 'native')) {
        return;
      }
      if (window.app && window.app.showToast) {
        window.app.showToast('Koneksi tidak stabil, beralih ke lagu berikutnya...', 'warning');
      }
      if (window.app && window.app.playNext) {
        this._retryTimer = setTimeout(() => {
          this._retryTimer = null;
          if (!this._isStopped && errSeq === this._loadSeq && (!window.app || window.app.currentAudioMode !== 'native')) {
            window.app.playNext();
          }
        }, 1200);
      }
      return;
    }

    // Branch B: Embed-restricted or unavailable video (100, 101, 150) -> search strictly verified same-song alternative
    const isEmbedOrUnavailable = (errorCode === 100 || errorCode === 101 || errorCode === 150);
    if (isEmbedOrUnavailable && track && !track._fallbackRetried && track.title) {
      track._fallbackRetried = true;
      console.log(`[YTPlayer] Error ${errorCode}. Searching verified alternative for: "${track.title}"...`);

      try {
        const query = `${track.title} ${track.artist || ''} official audio`;
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const data = await res.json();
        if (this._isStopped || errSeq !== this._loadSeq || (window.app && window.app.currentAudioMode === 'native')) {
          return;
        }
        const candidateTracks = data.tracks || data.results || [];
        const currentPlayingId = (track.resolvedStudioId && track.resolvedStudioId.length === 11)
          ? track.resolvedStudioId
          : track.id;

        if (data.success && candidateTracks.length > 0 && this.currentTrack === track) {
          const altTrack = candidateTracks.find(r =>
            r && r.id &&
            r.id !== currentPlayingId &&
            r.id !== track.id &&
            this.isMatchingAlternativeTrack(track, r)
          );
          if (altTrack) {
            console.log(`[YTPlayer] Found verified alternative: "${altTrack.title}" (${altTrack.id}), playing...`);
            const resumePos = Math.max(this.getCurrentTime() || 0, this._lastRequestedStartSeconds || 0);
            const fallbackTrack = {
              ...track,
              id: altTrack.id,
              resolvedStudioId: null,
              _fallbackRetried: true
            };
            if (window.app) {
              window.app._lastYtDurationChecked = false;
              window.app._pendingYtLyricsRefresh = true;
            }
            this.loadAndPlay(fallbackTrack, errSeq, resumePos);
            return;
          }
        }
      } catch (err) {
        console.warn('[YTPlayer] Fallback search error:', err);
      }
    }

    if (this._isStopped || errSeq !== this._loadSeq || (window.app && window.app.currentAudioMode === 'native')) {
      return;
    }

    // If already retried or no verified alternative found, notify user and advance queue
    if (window.app && window.app.showToast) {
      window.app.showToast('Lagu ini memiliki batasan pemutaran, beralih ke lagu berikutnya...', 'warning');
    }
    if (window.app && window.app.playNext) {
      this._retryTimer = setTimeout(() => {
        this._retryTimer = null;
        if (!this._isStopped && errSeq === this._loadSeq && (!window.app || window.app.currentAudioMode !== 'native')) {
          window.app.playNext();
        }
      }, 1200);
    }
  }

  loadAndPlay(track, _seq, startSeconds = 0) {
    this.clearRetryTimer();
    const isFreshLoad = (_seq === undefined);
    const seq = !isFreshLoad ? _seq : ++this._loadSeq;
    if (seq !== this._loadSeq) return;
    if (isFreshLoad) {
      this._networkRetryCount = 0;
    }

    const safeStart = (typeof startSeconds === 'number' && isFinite(startSeconds) && startSeconds > 0.5)
      ? Math.floor(startSeconds)
      : 0;
    this._lastRequestedStartSeconds = safeStart;

    this.currentTrack = track;
    this._isStopped = false;

    if (!this.player || !this.isReady) {
      this._retryTimer = setTimeout(() => this.loadAndPlay(track, seq, safeStart), 400);
      return;
    }

    try {
      this.installPlayGuard();
      const vidId = (track.resolvedStudioId && track.resolvedStudioId.length === 11) ? track.resolvedStudioId : track.id;
      const loadOpts = {
        videoId: vidId,
        suggestedQuality: 'tiny'
      };
      if (safeStart > 0) {
        loadOpts.startSeconds = safeStart;
        this._lastRawTime = safeStart;
        this._interpolatedTime = safeStart;
        this._lastEmittedTime = safeStart;
        this._lastRawTimestamp = performance.now();
      }
      this.player.loadVideoById(loadOpts);
      if (this.player.setPlaybackQuality) {
        this.player.setPlaybackQuality('tiny');
      }
      if (this.player.unMute) {
        this.player.unMute();
      }
      if (this.player.setVolume) {
        const currentVol = (window.app && window.app.currentVolume !== undefined) ? Math.round(window.app.currentVolume * 100) : 100;
        this.player.setVolume(currentVol);
      }
      this.player.playVideo();
      this.startProgressTracker();
      this.updateMediaSession(track);

      // Watchdog for mobile WebView/4G+: if YT player stalls in unstarted (-1) or cued (5), nudge playVideo() and retry once
      this._unstartedWatchdog = setTimeout(() => {
        this._unstartedWatchdog = null;
        if (this._isStopped || seq !== this._loadSeq || (window.app && window.app.currentAudioMode === 'native') || !this.player || !this.isReady) {
          return;
        }
        const st = typeof this.player.getPlayerState === 'function' ? this.player.getPlayerState() : -1;
        if (st === -1 || st === 5) {
          console.warn(`[YTPlayer] Playback stalled in state ${st}, nudging playVideo()...`);
          try { this.player.playVideo(); } catch (_) {}
          this._unstartedWatchdog = setTimeout(() => {
            this._unstartedWatchdog = null;
            if (this._isStopped || seq !== this._loadSeq || (window.app && window.app.currentAudioMode === 'native') || !this.player || !this.isReady) {
              return;
            }
            const st2 = typeof this.player.getPlayerState === 'function' ? this.player.getPlayerState() : -1;
            const online = (typeof navigator === 'undefined' || navigator.onLine !== false);
            if (st2 === -1 && online && this._networkRetryCount < 2) {
              this._networkRetryCount++;
              console.warn(`[YTPlayer] Still unstarted (-1), reloading track (${this._networkRetryCount}/2)...`);
              this.loadAndPlay(track, seq, safeStart);
            }
          }, 4500);
        }
      }, 3500);

      // Trigger Visualizer
      if (window.audioEngine) {
        window.audioEngine.isSimulatedVisualizer = true;
        window.audioEngine.resume();
      }
    } catch (err) {
      console.error('Failed to load YouTube track:', err);
    }
  }

  togglePlay() {
    if (!this.player || !this.isReady) return;
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  play() {
    if (window.app && window.app.currentAudioMode === 'native') return;
    if (this.player && this.isReady) {
      this._isStopped = false;
      this.isPlaying = true;
      if (window.audioEngine) window.audioEngine.isSimulatedVisualizer = true;
      if (this.onStateChangeCallback) this.onStateChangeCallback(true);
      this.syncAndroidPlayback(true);
      this.player.playVideo();
    }
  }

  pause() {
    this._loadSeq++;
    this._isStopped = true;
    this.clearRetryTimer();
    if (this.player && this.isReady) {
      this.isPlaying = false;
      this._isBuffering = false;
      if (window.audioEngine) window.audioEngine.isSimulatedVisualizer = false;
      if (this.onStateChangeCallback) this.onStateChangeCallback(false);
      this.syncAndroidPlayback(false);
      this.player.pauseVideo();
    }
  }

  stop() {
    this._loadSeq++;
    this._isStopped = true;
    this.clearRetryTimer();
    this._networkRetryCount = 0;
    this._lastRequestedStartSeconds = 0;
    this.isPlaying = false;
    this._isBuffering = false;
    this.currentTrack = null;
    if (this.progressInterval) {
      clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
    if (window.audioEngine) window.audioEngine.isSimulatedVisualizer = false;
    if (this.player) {
      try {
        if (typeof this.player.pauseVideo === 'function') this.player.pauseVideo();
      } catch (_) {}
      try {
        if (typeof this.player.stopVideo === 'function') this.player.stopVideo();
      } catch (_) {}
    }
  }

  syncAndroidPlayback(isPlaying) {
    if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.updatePlaybackState === 'function') {
      const tr = this.currentTrack || {};
      window.AuraSoundAndroid.updatePlaybackState(
        tr.title || 'AuraSound Music',
        tr.artist || 'AuraSound',
        tr.thumbnail || '',
        Boolean(isPlaying)
      );
    }
  }

  isPlayingState() {
    if (this.player && this.isReady && typeof this.player.getPlayerState === 'function') {
      const state = this.player.getPlayerState();
      return state === 1 || state === 3; // playing or buffering
    }
    return Boolean(this.isPlaying);
  }

  seekTo(seconds) {
    this._lastRawTime = seconds;
    this._lastRawTimestamp = performance.now();
    this._interpolatedTime = seconds;
    this._lastEmittedTime = seconds;
    if (this.player && this.isReady) {
      this.player.seekTo(seconds, true);
    }
  }

  getCurrentTime() {
    if (!this.player || !this.isReady || typeof this.player.getCurrentTime !== 'function') {
      return 0;
    }

    const raw = this.player.getCurrentTime() || 0;
    const now = performance.now();

    // If paused, stopped, buffering, or not playing, lock to exact raw time
    if (!this.isPlaying || this._isBuffering) {
      this._lastRawTime = raw;
      this._lastRawTimestamp = now;
      this._interpolatedTime = raw;
      this._lastEmittedTime = raw;
      return raw;
    }

    // Initialize baseline on first playback tick
    if (!this._lastRawTimestamp || this._lastRawTimestamp === 0) {
      this._lastRawTime = raw;
      this._lastRawTimestamp = now;
      this._interpolatedTime = raw;
      this._lastEmittedTime = raw;
      return raw;
    }

    // Exact wall-clock elapsed time since last frame in seconds (60-120 FPS render rate)
    const dt = Math.max(0, (now - this._lastRawTimestamp) / 1000);
    this._lastRawTimestamp = now;

    // Advance clock continuously at real-time rate (monotonically forward)
    // Clamped to 0.1s to prevent runaway spikes if CPU lagged or tab was hidden
    this._interpolatedTime += Math.min(dt, 0.1);

    // Strict Anti-Runaway Clamp:
    // When YouTube iframe stalls or buffers, never let clock drift more than 280ms ahead of last confirmed audio tick
    this._interpolatedTime = Math.min(this._interpolatedTime, this._lastRawTime + 0.28);

    // When YouTube iframe delivers a new time tick (~every 250ms)
    if (raw !== this._lastRawTime) {
      this._lastRawTime = raw;
      const phaseError = raw - this._interpolatedTime;

      // Fast convergence: snap directly if drift exceeds 150ms, otherwise blend tightly
      if (Math.abs(phaseError) > 0.15) {
        this._interpolatedTime = raw;
      } else {
        this._interpolatedTime = this._interpolatedTime + phaseError * 0.75;
      }
    }

    // Strict Monotonic Guarantee during forward playback: clock must NEVER retreat
    if (this._lastEmittedTime !== undefined && Math.abs(this._interpolatedTime - this._lastEmittedTime) < 0.5) {
      this._interpolatedTime = Math.max(this._lastEmittedTime, this._interpolatedTime);
    }
    this._lastEmittedTime = this._interpolatedTime;

    return this._interpolatedTime;
  }

  setVolume(volPercent) {
    if (this.player && this.isReady) {
      this.player.setVolume(volPercent);
    }
  }

  handleStateChange(playerState) {
    // Ignore late or rogue events when stopped or when native audio is active
    if (this._isStopped || (window.app && window.app.currentAudioMode === 'native')) {
      if (playerState === 1 || playerState === 3) {
        try {
          if (this.player && typeof this.player.pauseVideo === 'function') this.player.pauseVideo();
        } catch (_) {}
        try {
          if (this.player && typeof this.player.stopVideo === 'function') this.player.stopVideo();
        } catch (_) {}
      }
      this.isPlaying = false;
      this._isBuffering = false;
      return;
    }

    // Reset clock baseline on state transitions
    const curRaw = (this.player && typeof this.player.getCurrentTime === 'function') ? (this.player.getCurrentTime() || 0) : 0;
    this._lastRawTime = curRaw;
    this._lastRawTimestamp = performance.now();
    this._interpolatedTime = curRaw;

    // YT.PlayerState: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
    if (playerState === 1 || playerState === 2 || playerState === 0) {
      this.clearUnstartedWatchdog();
    }
    if (playerState === 1) {
      this.isPlaying = true;
      this._isBuffering = false;
      this._networkRetryCount = 0;
      if (this.player && typeof this.player.setPlaybackQuality === 'function') {
        try { this.player.setPlaybackQuality('tiny'); } catch (_) {}
      }
      if (window.audioEngine) window.audioEngine.isSimulatedVisualizer = true;
      if (this.onStateChangeCallback) this.onStateChangeCallback(true);
      this.syncAndroidPlayback(true);
    } else if (playerState === 3) {
      this._isBuffering = true;
      if (this.player && typeof this.player.setPlaybackQuality === 'function') {
        try { this.player.setPlaybackQuality('tiny'); } catch (_) {}
      }
    } else if (playerState === 2 || playerState === 0) {
      this.isPlaying = false;
      this._isBuffering = false;
      if (window.audioEngine) window.audioEngine.isSimulatedVisualizer = false;
      if (this.onStateChangeCallback) this.onStateChangeCallback(false);
      this.syncAndroidPlayback(false);

      if (playerState === 0) {
        // Track ended -> record completion in taste engine and play next in queue
        if (window.tasteEngine && this.currentTrack) {
          try {
            const dur = this.player.getDuration ? (this.player.getDuration() || 180) : 180;
            window.tasteEngine.recordTrackEnd(this.currentTrack, dur, true);
          } catch (e) {}
        }
        if (window.app && window.app.playNext) {
          window.app.playNext();
        }
      }
    }
  }

  startProgressTracker() {
    if (this.progressInterval) clearInterval(this.progressInterval);

    this.progressInterval = setInterval(() => {
      if (this.player && this.isReady) {
        try {
          const state = this.player.getPlayerState ? this.player.getPlayerState() : -1;
          if (state === 1 || this.isPlaying) {
            const current = this.getCurrentTime();
            const duration = this.player.getDuration ? (this.player.getDuration() || 0) : 0;
            if (this.onProgressCallback) {
              this.onProgressCallback(current, duration);
            }
            if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.updatePlaybackProgress === 'function') {
              if (!this._lastAndroidSyncTime || Date.now() - this._lastAndroidSyncTime > 2500) {
                this._lastAndroidSyncTime = Date.now();
                window.AuraSoundAndroid.updatePlaybackProgress(Math.round(current * 1000), Math.round(duration * 1000), true);
              }
            }
          }
        } catch (e) {}
      }
    }, 250);
  }

  updateMediaSession(track) {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || 'AuraSound',
        album: 'AuraSound Music Hub',
        artwork: [
          { src: track.thumbnail || '/icons/icon.svg', sizes: '512x512', type: 'image/jpeg' }
        ]
      });

      navigator.mediaSession.setActionHandler('play', () => this.play());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        if (window.app && window.app.playPrev) window.app.playPrev();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        if (window.app && window.app.playNext) window.app.playNext();
      });
    }

    if (window.AuraSoundAndroid) {
      const dur = (this.player && this.player.getDuration) ? (this.player.getDuration() || 0) : 0;
      const cur = this.getCurrentTime() || 0;
      if (typeof window.AuraSoundAndroid.updatePlaybackStateWithProgress === 'function') {
        window.AuraSoundAndroid.updatePlaybackStateWithProgress(
          track.title || 'AuraSound Music',
          track.artist || 'AuraSound',
          track.thumbnail || '',
          Boolean(this.isPlaying),
          Math.round(cur * 1000),
          Math.round(dur * 1000)
        );
      } else if (typeof window.AuraSoundAndroid.updatePlaybackState === 'function') {
        window.AuraSoundAndroid.updatePlaybackState(
          track.title || 'AuraSound Music',
          track.artist || 'AuraSound',
          track.thumbnail || '',
          Boolean(this.isPlaying)
        );
      }
    }
  }
}

window.ytPlayer = new YTPlayerManager();
