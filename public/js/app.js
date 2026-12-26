/**
 * AuraSound - Main Application Controller
 * Handles Navigation, Search, Audio Playback Dispatcher, Queue, Favorites, Playlists, and Mobile QR Connect
 */

// Multi-stage thumbnail fallback: original -> i.ytimg.com webp -> i.ytimg.com jpg -> supermix.jpg
function isAuraProfileAvatarEl(img) {
  if (!img) return false;
  const id = img.id || '';
  if (id === 'top-user-avatar' || id === 'profile-preview-img' || id === 'google-active-avatar') return true;
  if (img.classList && (img.classList.contains('ytm-avatar-circle') || img.classList.contains('profile-avatar-img'))) return true;
  return false;
}

window.handleAuraThumbError = function (img, explicitId) {
  if (!img || img.tagName !== 'IMG') return false;
  if (isAuraProfileAvatarEl(img)) return false;
  if (img.classList && img.classList.contains('artist-hero-avatar')) return false;
  const rawId = explicitId || img.dataset.ytId || img.closest?.('[data-track-id]')?.dataset?.trackId || '';
  const step = parseInt(img.dataset.fbStep || '0', 10);

  // Offline cover fallback first (works even offline for downloaded tracks)
  if (rawId && step === 0 && window.offlineStorage && window.offlineStorage.isDownloaded(rawId)) {
    const offlineCover = window.offlineStorage.getCoverUrl(rawId);
    if (offlineCover && img.src !== offlineCover) {
      img.dataset.fbStep = '0.5';
      img.src = offlineCover;
      return true;
    }
  }

  const ytMatch = /^[a-zA-Z0-9_-]{11}$/.test(rawId)
    ? rawId
    : (img.src.match(/\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//)?.[1] || '');

  if (ytMatch && step === 0 && !img.src.includes(`i.ytimg.com/vi_webp/${ytMatch}/`)) {
    img.dataset.fbStep = '1';
    img.src = `https://i.ytimg.com/vi_webp/${ytMatch}/mqdefault.webp`;
    return true;
  }
  if (ytMatch && step <= 1 && !img.src.includes(`i.ytimg.com/vi/${ytMatch}/`)) {
    img.dataset.fbStep = '2';
    img.src = `https://i.ytimg.com/vi/${ytMatch}/mqdefault.jpg`;
    return true;
  }

  img.dataset.fbStep = '3';
  img.onerror = null;
  if (!img.src.endsWith('/images/supermix.jpg')) {
    img.src = '/images/supermix.jpg';
  }
  return false;
};

window.setAuraThumbSrc = function (img, trackOrUrl, explicitId) {
  if (!img) return;
  const id = explicitId || (typeof trackOrUrl === 'object' ? trackOrUrl?.id : '') || '';
  let url = (typeof trackOrUrl === 'string' ? trackOrUrl : trackOrUrl?.thumbnail) || '/images/supermix.jpg';
  // Prefer local offline cover automatically when offline or already using offline cover
  if (id && window.offlineStorage && window.offlineStorage.isDownloaded(id)) {
    const offlineCover = window.offlineStorage.getCoverUrl(id);
    if (offlineCover && (navigator.onLine === false || url.includes('/__offline/'))) {
      url = offlineCover;
    }
  }
  delete img.dataset.fbStep;
  if (id) img.dataset.ytId = id;
  else delete img.dataset.ytId;
  img.onerror = () => window.handleAuraThumbError(img);
  img.src = url;
};

// Capture-phase fallback before inline onerror="this.src='/images/supermix.jpg'" fires
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG') return;
  if (isAuraProfileAvatarEl(img)) return;
  if (img.classList && img.classList.contains('artist-hero-avatar')) return;
  if (img.src && img.src.endsWith('/images/supermix.jpg')) return;
  if (window.handleAuraThumbError(img)) {
    e.stopPropagation();
  }
}, true);

// Global safeguard: automatically intercept and replace 120x90 grey dummy YouTube 404 placeholder thumbnails
document.addEventListener('load', (e) => {
  if (e.target && e.target.tagName === 'IMG') {
    const img = e.target;
    if (img.src && img.src.includes('ytimg.com') && img.naturalWidth === 120 && img.naturalHeight === 90) {
      window.handleAuraThumbError(img);
    }
  }
}, true);

const AURASOUND_BETTER_LYRICS_THEME = `
/*
blyrics-early-scroll-consider-s = 0.72;
blyrics-line-scroll-duration = 450ms;
blyrics-target-scroll-pos-ratio = 0.38;
blyrics-swipe-lead-ratio = 0.12;
blyrics-swipe-duration-ratio = 1.25;
blyrics-line-synced-animation-delay = 40;
blyrics-letter-wave = true;
*/

:root {
  --blyrics-font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Satoshi", "Inter", sans-serif;
  --blyrics-font-size: clamp(1.65rem, 2.7vw, 2.45rem);
  --blyrics-font-weight: 750;
  --blyrics-line-height: 1.36;
  --blyrics-padding: 0.85rem;
  --blyrics-scale: 0.96;
  --blyrics-active-scale: 1.04;
  --blyrics-inactive-opacity: 0.32;
  --blyrics-active-opacity: 1;
  --blyrics-blur-amount: 1.5px;
  --blyrics-lyric-active-color: #ffffff;
  --blyrics-lyric-inactive-color: rgba(255, 255, 255, 0.32);
  --blyrics-glow-color: rgba(255, 255, 255, 0.65);
  --blyrics-richsync-timing-offset: 0.150s;
  --blyrics-timing-offset: 0.115s;
  --blyrics-scroll-timing-offset: 0.500s;
}

.blyrics--line {
  filter: blur(1.5px);
  opacity: 0.32;
  transform: scale(0.96);
  transform-origin: left center;
  transition: opacity 0.32s cubic-bezier(0.25, 1, 0.5, 1),
              filter 0.32s cubic-bezier(0.25, 1, 0.5, 1),
              transform 0.35s cubic-bezier(0.25, 1, 0.5, 1);
  will-change: transform, opacity, filter;
  cursor: pointer;
  padding: 0.75rem 0 !important;
}

.blyrics--line:hover {
  opacity: 0.75 !important;
  filter: blur(0px) !important;
}

.blyrics--line.blyrics--active {
  filter: blur(0px) !important;
  opacity: 1 !important;
  transform: scale(1.04);
  color: #ffffff !important;
  text-shadow: 0 0 24px rgba(255, 255, 255, 0.45), 0 0 40px rgba(56, 189, 248, 0.3);
}

.blyrics--romanized {
  font-size: 0.52em !important;
  font-weight: 500 !important;
  color: #38bdf8 !important;
  opacity: 0.88 !important;
  letter-spacing: 0.04em !important;
  margin-top: 0.25em !important;
}
`;

class App {
  constructor() {
    this.currentTrack = null;
    this.queue = [];
    this.queueIndex = -1;

    // 1. Instant Synchronous User & Session Hydration (0ms delay / zero reset flash)
    const serverSession = (typeof window !== 'undefined' && window.__AURASOUND_SERVER_SESSION__) 
      ? window.__AURASOUND_SERVER_SESSION__ 
      : null;
    let localGoogleUser = null;
    try {
      localGoogleUser = JSON.parse(localStorage.getItem('aurasound_google_user') || 'null');
    } catch (e) {}

    this.currentUser = serverSession || localGoogleUser || null;

    if (this.currentUser && this.currentUser.email) {
      try {
        localStorage.setItem('aurasound_google_user', JSON.stringify({
          email: this.currentUser.email,
          name: this.currentUser.name,
          avatar: this.currentUser.avatar,
          provider: this.currentUser.provider || 'google'
        }));
        localStorage.setItem('aurasound_login_dismissed', 'true');
        if (this.currentUser.tasteProfile) {
          localStorage.setItem('aurasound_taste_completed', 'true');
        }
      } catch (e) {}
    }

    // 2. Initialize User Profile immediately (with Android native backup fallback so HP never resets!)
    let savedProfile = null;
    try {
      savedProfile = JSON.parse(localStorage.getItem('aurasound_user_profile') || 'null');
    } catch (e) {}

    const isProfileDefault = !savedProfile ||
      ((!savedProfile.name || savedProfile.name === 'User') && (!savedProfile.avatar || savedProfile.avatar === '/images/avatar.jpg'));
    if (isProfileDefault && window.AuraSoundAndroid && typeof window.AuraSoundAndroid.loadUserProfileBackup === 'function') {
      try {
        const rawBackup = window.AuraSoundAndroid.loadUserProfileBackup();
        if (rawBackup) {
          const parsedBackup = JSON.parse(rawBackup);
          if (parsedBackup && (parsedBackup.name || parsedBackup.avatar)) {
            savedProfile = parsedBackup;
            try { localStorage.setItem('aurasound_user_profile', JSON.stringify(parsedBackup)); } catch (_) {}
          }
        }
      } catch (_) {}
    }

    const savedNameValid = savedProfile?.name && savedProfile.name.trim() && savedProfile.name.trim() !== 'User';
    const initialName = savedNameValid ? savedProfile.name.trim() : (this.currentUser?.name || savedProfile?.name || 'User');
    const savedAvatarIsData = savedProfile?.avatar && String(savedProfile.avatar).startsWith('data:image/');
    const savedAvatarIsCustom = savedProfile?.avatar && savedProfile.avatar !== '/images/avatar.jpg' && !String(savedProfile.avatar).includes('/api/user/avatar');
    const initialAvatar = savedAvatarIsData
      ? savedProfile.avatar
      : (savedAvatarIsCustom
        ? savedProfile.avatar
        : (this.currentUser?.avatar && !String(this.currentUser.avatar).includes('/api/user/avatar')
          ? this.currentUser.avatar
          : (savedProfile?.avatar || this.currentUser?.avatar || '/images/avatar.jpg')));
    const initialLang = savedProfile?.lang || this.currentUser?.lang || 'id';

    this.userProfile = {
      name: initialName,
      avatar: initialAvatar,
      lang: initialLang
    };

    try {
      localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile));
    } catch (e) {}

    // 3. Immediately hydrate playHistory if available
    if (serverSession && Array.isArray(serverSession.playHistory) && serverSession.playHistory.length > 0) {
      try {
        const curHist = JSON.parse(localStorage.getItem('aurasound_play_history') || '[]');
        if (curHist.length === 0) {
          localStorage.setItem('aurasound_play_history', JSON.stringify(serverSession.playHistory));
        }
      } catch (e) {}
    }

    // 4. Load User-Isolated Favorites & Playlists immediately with real userKey
    this.favorites = (serverSession && Array.isArray(serverSession.favorites) && serverSession.favorites.length > 0)
      ? serverSession.favorites
      : this.loadFavorites();
    this.playlists = this.loadPlaylists();

    this.currentPlaylistDetail = null;
    this.trackToAddToPlaylist = null;
    this.nativeAudio = null;
    this.currentAudioMode = 'native'; // 'native' (full DSP EQ) | 'yt' (iframe fallback)
    this.activeTab = 'home';
    this.networkInfo = null;
    this.playlistCurrentPage = 1;
    this.playlistPageSize = 10;
    this.albumCurrentPage = 1;
    this.albumPageSize = 10;
    this.currentSearchFilter = 'all';
    this.lastSearchQuery = '';
    this.isShuffle = false;
    this.repeatMode = 'off'; // 'off' | 'all' | 'one'
    this.isMuted = false;
    this.lastVolume = 1.0;
    this.queueMode = 'collection'; // 'collection' | 'single-radio'
    this.radioSeedTrack = null;
    this._radioFetchSeq = 0;
    this._radioFetchPromise = null;
    this._radioAbortController = null;
    this._radioExtendInFlight = false;
    this._relatedTrackCache = new Map();

    try { this.initElements(); } catch (e) { console.error('Error initializing elements:', e); }
    try { this.initGoogleAuth(); } catch (e) { console.error('Error initializing google auth:', e); }
    try { this.initProfile(); } catch (e) { console.error('Error initializing profile:', e); }
    try { this.restorePlaybackState(); } catch (e) { console.error('Error restoring playback state:', e); }
    try { this.initAudioElement(); } catch (e) { console.error('Error initializing audio element:', e); }
    try { this.initEventListeners(); } catch (e) { console.error('Error initializing event listeners:', e); }
    try { this.initMobileUX(); } catch (e) { console.error('Error initializing mobile UX:', e); }
    try { this.initTasteOnboarding(); } catch (e) { console.error('Error initializing taste onboarding:', e); }
    try { this.loadYTMHome('all'); } catch (e) { console.error('Error loading YTM Home:', e); }
    try { this.syncPlaylistsFromServer(); } catch (e) { console.error('Error syncing playlists:', e); }
    try { this.syncFavoritesFromDb(); } catch (e) { console.error('Error syncing favorites from db:', e); }
    try { this.fetchNetworkInfo(); } catch (e) { console.error('Error fetching network info:', e); }
    try { this.checkPWAInstall(); } catch (e) { console.error('Error checking PWA install:', e); }
    try { this.initEntranceAnimation(); } catch (e) { console.error('Error in entrance animation:', e); }
    try { this.initSmartNetworkAndLifecycle(); } catch (e) { console.error('Error in smart network lifecycle:', e); }
    try { this.setupOfflineNetworkHandling(); } catch (e) { console.error('Error setting up offline mode:', e); }
    try { if (window.auraRewind) window.auraRewind.init(this); } catch (e) { console.error('Error initializing Aura Rewind:', e); }
  }

  initElements() {
    this.playPauseBtn = document.getElementById('play-pause-btn');
    this.prevBtn = document.getElementById('prev-btn');
    this.nextBtn = document.getElementById('next-btn');
    this.shuffleBtn = document.getElementById('btn-shuffle');
    this.repeatBtn = document.getElementById('btn-repeat');
    this.repeatBadge = document.querySelector('#btn-repeat .repeat-badge');
    this.cinemaRepeatBtn = document.getElementById('cinema-btn-repeat');
    this.cinemaRepeatBadge = document.querySelector('#cinema-btn-repeat .repeat-badge');
    this.volumeBtn = document.getElementById('volume-icon-btn');
    this.volumeIconHigh = document.getElementById('volume-icon-high');
    this.volumeIconMuted = document.getElementById('volume-icon-muted');
    this.playerMiniVinyl = document.querySelector('.player-mini-vinyl');
    this.playerVinylLabelImg = document.getElementById('player-vinyl-label-img');
    this.progressBar = document.getElementById('progress-bar');
    this.currentTimeEl = document.getElementById('current-time');
    this.durationEl = document.getElementById('duration-time');
    this.volumeSlider = document.getElementById('volume-slider');
    this.volumeGroup = document.getElementById('player-volume-group');
    this.volumePopover = document.getElementById('volume-popover');
    this.volumePopoverSlider = document.getElementById('volume-popover-slider');
    this.volumePopoverPct = document.getElementById('volume-popover-pct');
    this.volumePopoverMuteBtn = document.getElementById('btn-volume-popover-mute');
    this.playerThumb = document.getElementById('player-thumb');
    this.playerTitle = document.getElementById('player-title');
    this.playerArtist = document.getElementById('player-artist');
    this.badgeSource = document.getElementById('badge-source');
    this.badgeSourceText = document.getElementById('badge-source-text');
    this.visualizerCanvas = document.getElementById('visualizer-canvas');

    // Studio Cinema elements
    this.cinemaModal = document.getElementById('modal-studio-cinema');
    this.btnOpenCinema = document.getElementById('btn-open-cinema');
    this.btnCloseCinema = document.getElementById('btn-close-cinema');
    this.cinemaVisCanvas = document.getElementById('cinema-visualizer-canvas');
    this.cinemaTitle = document.getElementById('cinema-track-title');
    this.cinemaArtist = document.getElementById('cinema-track-artist');
    this.cinemaVinylThumb = document.getElementById('cinema-vinyl-thumb');
    this.cinemaTurntableDeck = document.querySelector('.cinema-turntable-deck');
    this.cinemaLyricsStream = document.getElementById('cinema-lyrics-stream');
    this.braccatoLyricsEl = document.getElementById('braccato-lyrics-view');
    this.cinemaLyricsBadge = document.getElementById('cinema-lyrics-badge');
    this.cinemaProgressBar = document.getElementById('cinema-progress-bar');
    this.cinemaTimeCurrent = document.getElementById('cinema-time-current');
    this.cinemaTimeDuration = document.getElementById('cinema-time-duration');
    this.cinemaBtnPlay = document.getElementById('cinema-btn-play');
    this.cinemaBtnPrev = document.getElementById('cinema-btn-prev');
    this.cinemaBtnNext = document.getElementById('cinema-btn-next');
    this.cinemaBtnFav = document.getElementById('cinema-btn-fav');
    this.btnToggleCinemaVis = document.getElementById('btn-toggle-cinema-vis');
    this.isCinemaVisHidden = false;
    this.btnToggleRomaji = document.getElementById('btn-toggle-romaji');
    this.isRomajiEnabled = localStorage.getItem('aurasound_romaji_enabled') !== 'false';
    this.cinemaLyricsSizePresets = [
      { id: 's', label: 'S', scale: 0.85, desc: 'Kecil' },
      { id: 'm', label: 'M', scale: 1.0, desc: 'Normal' },
      { id: 'l', label: 'L', scale: 1.28, desc: 'Besar' },
      { id: 'xl', label: 'XL', scale: 1.6, desc: 'Sangat Besar' },
      { id: 'tv', label: 'TV', scale: 2.0, desc: 'TV Jumbo' }
    ];
    this.btnLyricsSizeDown = document.getElementById('btn-lyrics-size-down');
    this.btnLyricsSizeCycle = document.getElementById('btn-lyrics-size-cycle');
    this.btnLyricsSizeUp = document.getElementById('btn-lyrics-size-up');
    this.btnAmbientSizeDown = document.getElementById('btn-ambient-size-down');
    this.btnAmbientSizeCycle = document.getElementById('btn-ambient-size-cycle');
    this.btnAmbientSizeUp = document.getElementById('btn-ambient-size-up');
    this.cinemaLyricsSize = (() => {
      try {
        const saved = localStorage.getItem('aurasound_cinema_lyrics_size');
        if (saved && ['s', 'm', 'l', 'xl', 'tv'].includes(saved)) return saved;
      } catch (e) {}
      return 'm';
    })();
    this.cinemaLeadInDots = document.getElementById('cinema-lead-in-dots');
    this.currentLyricsLang = null;
    this.currentHasRomaji = false;
    this.currentLyricsData = [];
    this.activeLyricIdx = -1;
    this.lastScrolledLyricIdx = -1;
    this.currentLyricsTrackId = null;
    this.currentLeadingSilence = 0;
    this.hasWordSync = false;
    this.manualLyricsOffsetSec = 0;
    this.btnLyricsOffsetMinus = document.getElementById('btn-lyrics-offset-minus');
    this.btnLyricsOffsetVal = document.getElementById('btn-lyrics-offset-val');
    this.btnLyricsOffsetPlus = document.getElementById('btn-lyrics-offset-plus');
    this.btnLyricsRefresh = document.getElementById('btn-lyrics-refresh');

    // Cinema Motion Lyrics Mode (Verci-style word animation)
    this.btnToggleCinemaMotion = document.getElementById('btn-toggle-cinema-motion');
    this.cinemaMotionBar = document.getElementById('cinema-motion-bar');
    this.cinemaMotionStage = document.getElementById('cinema-motion-stage');
    this.cinemaMotionCanvas = document.getElementById('cinema-motion-canvas');
    this.cinemaMotionDom = document.getElementById('cinema-motion-dom');
    this.btnMotionStageExpand = document.getElementById('btn-motion-stage-expand');
    this.isCinemaMotionMode = localStorage.getItem('aurasound_cinema_motion_mode') === 'true';
    this.isMotionFullStage = localStorage.getItem('aurasound_cinema_motion_full') === 'true';
    this.motionLyricsEngine = (typeof window.MotionLyricsEngine === 'function')
      ? new window.MotionLyricsEngine({
          stageEl: this.cinemaMotionStage,
          canvasEl: this.cinemaMotionCanvas,
          domEl: this.cinemaMotionDom,
          onSeek: (t) => this.seekToTimestamp(t)
        })
      : null;

    // Cinema Ambient Stage Mode (Desktop / Laptop Only, Weyv-inspired)
    this.btnToggleCinemaAmbient = document.getElementById('btn-toggle-cinema-ambient');
    this.btnExitCinemaAmbient = document.getElementById('btn-exit-cinema-ambient');
    this.btnAmbientToMotion = document.getElementById('btn-ambient-to-motion');
    this.cinemaAmbientHeaderPills = document.getElementById('cinema-ambient-header-pills');
    this.cinemaAmbientBar = document.getElementById('cinema-ambient-bar');
    this.cinemaAmbientStage = document.getElementById('cinema-ambient-stage');
    this.btnAmbientClockToggle = document.getElementById('btn-ambient-clock-toggle');
    this.btnAmbientEdgeToggle = document.getElementById('btn-ambient-edge-toggle');
    this.btnAmbientRomajiToggle = document.getElementById('btn-ambient-romaji-toggle');
    this.isCinemaAmbientMode = (typeof window !== 'undefined' && window.innerWidth > 768)
      && localStorage.getItem('aurasound_cinema_ambient_mode') === 'true';
    this.ambientStageEngine = (typeof window.AmbientStageEngine === 'function')
      ? new window.AmbientStageEngine({
          stageEl: this.cinemaAmbientStage,
          coverBgEl: document.getElementById('cinema-ambient-cover-bg'),
          bgCanvas: document.getElementById('cinema-ambient-bg-canvas'),
          wheelCanvas: document.getElementById('cinema-ambient-wheel-canvas'),
          lyricsEl: document.getElementById('cinema-ambient-lyrics'),
          clockEl: document.getElementById('cinema-ambient-clock'),
          getPlaybackTime: () => this.getCurrentPlaybackTime(),
          getPlaybackDuration: () => this.getAmbientTrackDuration(),
          getIsPlaying: () => this.isPlayingState(),
          getQueueSongs: () => this.getAmbientQueueTracks(),
          onSelectSong: (song) => this.playAmbientWheelSong(song),
          onTogglePlay: () => this.togglePlay(),
          onSeek: (t) => this.seekToTimestamp(t)
        })
      : null;
  }

  checkCleanReset() {
    // Permanently disabled: user login & profile MUST NEVER be reset on restart
  }

  // ==========================================
  // ENTRANCE SPLASH & ONBOARDING FLOW (Splash -> Google Login -> Taste Selection)
  // ==========================================
  initEntranceAnimation() {
    const splash = document.getElementById('app-splash-screen');
    if (!splash) {
      this.triggerPostSplashFlow();
      return;
    }

    // Fast, clean, elegant exit (600ms)
    setTimeout(() => {
      splash.classList.add('splash-hiding');
    }, 600);

    setTimeout(() => {
      splash.style.display = 'none';
      this.triggerPostSplashFlow();
    }, 950);
  }

  async triggerPostSplashFlow() {
    if (!this.currentUser || !this.currentUser.email) {
      await this.restoreSessionFromServer();
    }

    // User is logged in -> NEVER popup Google modal or Selera Musik modal on startup!
    if (this.currentUser && this.currentUser.email) {
      const modal = document.getElementById('modal-google-auth');
      if (modal) modal.classList.remove('active');
      const tasteModal = document.getElementById('modal-taste-onboarding');
      if (tasteModal) tasteModal.classList.remove('active');
      try {
        localStorage.setItem('aurasound_taste_completed', 'true');
        localStorage.setItem('aurasound_login_dismissed', 'true');
      } catch (e) {}
      return;
    }

    // Only if user is NOT logged in and hasn't dismissed login
    const isLoginDismissed = localStorage.getItem('aurasound_login_dismissed');
    if (!isLoginDismissed) {
      this.openGoogleLoginModal();
    }
  }

  closeGoogleLoginModal() {
    try {
      localStorage.setItem('aurasound_login_dismissed', 'true');
    } catch (e) {}
    const modal = document.getElementById('modal-google-auth');
    if (modal) modal.classList.remove('active');
  }

  dismissGoogleModalToTaste() {
    try {
      localStorage.setItem('aurasound_login_dismissed', 'true');
    } catch (e) {}
    const modal = document.getElementById('modal-google-auth');
    if (modal) modal.classList.remove('active');
    const isTasteCompleted = localStorage.getItem('aurasound_taste_completed');
    if (!isTasteCompleted) {
      setTimeout(() => {
        this.openTasteModal();
      }, 350);
    }
  }

  getUserKey() {
    if (this.currentUser && this.currentUser.email) {
      return this.currentUser.email.toLowerCase();
    }
    return this.getDeviceId();
  }

  initGoogleAuth() {
    if (!this.currentUser || !this.currentUser.email) {
      try {
        this.currentUser = (typeof window !== 'undefined' && window.__AURASOUND_SERVER_SESSION__) 
          ? window.__AURASOUND_SERVER_SESSION__ 
          : JSON.parse(localStorage.getItem('aurasound_google_user') || 'null');
      } catch (e) {
        this.currentUser = null;
      }
    }

    if (this.currentUser && this.currentUser.email) {
      this.syncUserFromDb();
    } else {
      // Restore persistent session from server disk if not already loaded
      this.restoreSessionFromServer();
    }

    const clientId = '601468560899-3ih48jcehdsiblmv66qlaeb5rto431vd.apps.googleusercontent.com';
    this.googleClientId = clientId;

    const tryInitGsi = () => {
      try {
        if (window.google && window.google.accounts && window.google.accounts.id) {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: (res) => this.handleGoogleCredentialResponse(res),
            auto_select: false
          });
          this.renderGoogleSignInButton();
          return true;
        }
      } catch (e) {
        console.log('GSI initialize info:', e);
      }
      return false;
    };

    if (!tryInitGsi()) {
      let attempts = 0;
      const interval = setInterval(() => {
        attempts++;
        if (tryInitGsi() || attempts >= 20) {
          clearInterval(interval);
        }
      }, 500);
    }

    this.syncGoogleUI();
  }

  renderGoogleSignInButton() {
    try {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        const btnContainer = document.getElementById('google-official-btn');
        if (btnContainer) {
          btnContainer.innerHTML = '';
          window.google.accounts.id.renderButton(btnContainer, {
            theme: 'filled_blue',
            size: 'large',
            shape: 'pill',
            width: 320,
            text: 'signin_with',
            logo_alignment: 'left'
          });
        }
      }
    } catch (e) {
      console.warn('renderGoogleSignInButton error:', e);
    }
  }

  async restoreSessionFromServer() {
    try {
      const res = await fetch('/api/user/session');
      const data = await res.json();
      if (data.success && data.user && data.user.email) {
        this.currentUser = data.user;
        try {
          localStorage.setItem('aurasound_google_user', JSON.stringify({
            email: data.user.email,
            name: data.user.name,
            avatar: data.user.avatar,
            provider: data.user.provider || 'google'
          }));
          localStorage.setItem('aurasound_login_dismissed', 'true');
          localStorage.setItem('aurasound_taste_completed', 'true');
        } catch (e) {}

        this.userProfile = {
          name: data.user.name || this.userProfile?.name || 'User',
          avatar: data.user.avatar || this.userProfile?.avatar || '/images/avatar.jpg',
          lang: data.user.lang || this.userProfile?.lang || 'id'
        };
        try {
          localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile));
        } catch (e) {}

        if (Array.isArray(data.user.favorites)) {
          this.favorites = data.user.favorites;
          try {
            localStorage.setItem(this.getFavsStorageKey(), JSON.stringify(this.favorites));
          } catch (e) {}
          this.updateFavButtonState();
          if (this.activeTab === 'favorites') this.renderFavorites();
        }

        if (Array.isArray(data.user.playHistory) && data.user.playHistory.length > 0) {
          try {
            const localHist = this.getPlayHistory();
            if (!localHist || localHist.length === 0) {
              localStorage.setItem('aurasound_play_history', JSON.stringify(data.user.playHistory));
            }
          } catch (e) {}
        }

        // Immediately refresh user playlists and favorites
        try {
          this.playlists = this.loadPlaylists();
          this.syncPlaylistsFromServer();
          this.syncFavoritesFromDb();
        } catch (e) {}

        this.syncProfileUI();
        this.syncGoogleUI();

        const heroTitleGlow = document.querySelector('.aura-title-glow');
        if (heroTitleGlow) {
          heroTitleGlow.textContent = this.userProfile.name;
        }

        const modal = document.getElementById('modal-google-auth');
        if (modal) modal.classList.remove('active');
        const tasteModal = document.getElementById('modal-taste-onboarding');
        if (tasteModal) tasteModal.classList.remove('active');
      }
    } catch (err) {
      console.warn('restoreSessionFromServer error:', err);
    }
  }

  async syncUserFromDb() {
    if (!this.currentUser || !this.currentUser.email) return;
    try {
      const userKey = this.getUserKey();
      const res = await fetch(`/api/user/profile?userId=${encodeURIComponent(userKey)}`, {
        headers: {
          'x-user-email': this.currentUser.email,
          'x-user-id': userKey,
          'x-device-id': userKey
        }
      });
      const data = await res.json();
      if (data.success && data.user) {
        this.currentUser = { ...this.currentUser, ...data.user };
        const localNameCustom = this.userProfile?.name && this.userProfile.name.trim() && this.userProfile.name.trim() !== 'User';
        const localAvatarIsData = this.userProfile?.avatar && String(this.userProfile.avatar).startsWith('data:image/');
        const serverAvatarIsDeadTmp = data.user.avatar && String(data.user.avatar).includes('/api/user/avatar') && !(window.electronAPI && window.electronAPI.isElectron);
        const resolvedName = localNameCustom ? this.userProfile.name.trim() : (data.user.name || this.userProfile?.name || 'User');
        const resolvedAvatar = localAvatarIsData
          ? this.userProfile.avatar
          : ((!serverAvatarIsDeadTmp && data.user.avatar) ? data.user.avatar : (this.userProfile?.avatar || '/images/avatar.jpg'));
        this.userProfile = {
          name: resolvedName,
          avatar: resolvedAvatar,
          lang: this.userProfile?.lang || data.user.lang || 'id'
        };
        try { localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile)); } catch (_) {}
        if (Array.isArray(data.user.favorites)) {
          this.favorites = data.user.favorites;
          try {
            localStorage.setItem(this.getFavsStorageKey(), JSON.stringify(this.favorites));
          } catch (e) {}
          this.updateFavButtonState();
          if (this.activeTab === 'favorites') this.renderFavorites();
        }
        if (Array.isArray(data.user.playHistory) && data.user.playHistory.length > 0) {
          try {
            const localHist = this.getPlayHistory();
            if (!localHist || localHist.length === 0) {
              localStorage.setItem('aurasound_play_history', JSON.stringify(data.user.playHistory));
            }
          } catch (e) {}
        }
        this.syncProfileUI();
        this.syncGoogleUI();
        if (window.auraRewind) window.auraRewind.onUserChanged();
      }
    } catch (e) {
      console.warn('syncUserFromDb warning:', e);
    }
  }

  async syncFavoritesFromDb() {
    try {
      const userKey = this.getUserKey();
      const res = await fetch(`/api/user/favorites?userId=${encodeURIComponent(userKey)}`, {
        headers: {
          'x-user-email': this.currentUser?.email || '',
          'x-user-id': userKey,
          'x-device-id': userKey
        }
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.favorites)) {
        if (data.favorites.length === 0 && Array.isArray(this.favorites) && this.favorites.length > 0) {
          // Server was reset on redeploy; restore local favorites to server
          fetch('/api/user/favorites/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-user-email': this.currentUser?.email || '',
              'x-user-id': userKey,
              'x-device-id': userKey
            },
            body: JSON.stringify({ userId: userKey, favorites: this.favorites })
          }).catch(e => console.warn('Restore favorites error:', e));
        } else if (data.favorites.length > 0) {
          // Smart merge favorites by id
          const favMap = new Map();
          for (const f of (this.favorites || [])) {
            if (f && f.id) favMap.set(f.id, f);
          }
          for (const f of data.favorites) {
            if (f && f.id) favMap.set(f.id, f);
          }
          this.favorites = Array.from(favMap.values());
          try {
            localStorage.setItem(this.getFavsStorageKey(), JSON.stringify(this.favorites));
            localStorage.setItem('aurasound_favorites_backup', JSON.stringify(this.favorites));
          } catch (e) {}
          this.updateFavButtonState();
          if (this.activeTab === 'favorites') this.renderFavorites();
        }
      }
    } catch (e) {
      console.warn('syncFavoritesFromDb error:', e);
    }
  }

  handleGoogleCredentialResponse(response) {
    try {
      if (!response || !response.credential) return;
      const base64Url = response.credential.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(atob(base64).split('').map(c => {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      const payload = JSON.parse(jsonPayload);
      if (payload && payload.email) {
        this.loginWithGoogle({
          email: payload.email,
          name: payload.name || payload.email.split('@')[0],
          avatar: payload.picture || `https://unavatar.io/google/${payload.email}`,
          provider: 'google',
          googleId: payload.sub
        });
      }
    } catch (err) {
      console.error('Error parsing Google credential:', err);
    }
  }

  submitQuickGoogleLogin() {
    const emailInput = document.getElementById('google-input-email');
    const nameInput = document.getElementById('google-input-name');
    if (!emailInput || !emailInput.value.trim()) {
      this.showToast('Silakan masukkan email Google (Gmail) Anda', 'error');
      return;
    }
    const email = emailInput.value.trim().toLowerCase();
    if (!email.includes('@') || !email.includes('.')) {
      this.showToast('Format email tidak valid. Masukkan email Gmail Anda.', 'error');
      return;
    }

    let name = nameInput ? nameInput.value.trim() : '';
    if (!name) {
      const rawUser = email.split('@')[0];
      name = rawUser.charAt(0).toUpperCase() + rawUser.slice(1);
    }

    const googleUser = {
      email,
      name,
      avatar: `https://unavatar.io/google/${email}`,
      provider: 'google',
      loggedInAt: Date.now()
    };

    this.loginWithGoogle(googleUser);
  }

  async loginWithGoogle(googleUser) {
    if (!googleUser || !googleUser.email) return;

    this.currentUser = googleUser;
    try {
      localStorage.setItem('aurasound_google_user', JSON.stringify({
        email: googleUser.email,
        name: googleUser.name,
        avatar: googleUser.avatar,
        provider: 'google'
      }));
      localStorage.setItem('aurasound_last_google_email', googleUser.email);
      localStorage.setItem('aurasound_last_google_name', googleUser.name || googleUser.email.split('@')[0]);
      localStorage.setItem('aurasound_login_dismissed', 'true');
    } catch (e) {}

    this.userProfile = {
      name: googleUser.name || 'User',
      avatar: googleUser.avatar || '/images/avatar.jpg',
      lang: this.userProfile?.lang || 'id'
    };
    try {
      localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile));
    } catch (e) {}

    // Persist & sync into Server Database
    try {
      const res = await fetch('/api/user/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: googleUser.email,
          name: googleUser.name,
          avatar: googleUser.avatar,
          provider: googleUser.provider || 'google',
          googleId: googleUser.googleId
        })
      });
      const data = await res.json();
      if (data.success && data.user) {
        this.currentUser = data.user;
        this.userProfile = {
          name: data.user.name || googleUser.name || 'User',
          avatar: data.user.avatar || googleUser.avatar || '/images/avatar.jpg',
          lang: data.user.lang || this.userProfile?.lang || 'id'
        };
        if (Array.isArray(data.user.favorites)) {
          this.favorites = data.user.favorites;
          try {
            localStorage.setItem(this.getFavsStorageKey(), JSON.stringify(this.favorites));
          } catch (e) {}
        }
      }
    } catch (err) {
      console.warn('Sync login to server DB error:', err);
    }

    // Reload user-isolated playlists from server
    this.playlists = this.loadPlaylists();
    this.syncPlaylistsFromServer();

    this.syncProfileUI();
    this.syncGoogleUI();

    const modal = document.getElementById('modal-google-auth');
    if (modal) modal.classList.remove('active');

    const heroTitleGlow = document.querySelector('.aura-title-glow');
    if (heroTitleGlow) {
      heroTitleGlow.textContent = this.userProfile.name;
    }

    if (this.activeTab === 'favorites') {
      this.renderFavorites();
    } else if (this.activeTab === 'playlists') {
      this.renderPlaylists();
    }

    this.showToast(this.userProfile?.lang === 'en'
      ? `Logged in as ${this.userProfile.name} (${googleUser.email})! ✅`
      : `Akun Google aktif: ${this.userProfile.name} (${googleUser.email})! ✅`, 'success');

    // Step 3: Seamless transition to Pilih Selera Musik ONLY if not already completed
    const isTasteDone = localStorage.getItem('aurasound_taste_completed');
    if (!isTasteDone) {
      setTimeout(() => {
        this.openTasteModal();
      }, 400);
    }
  }

  logoutGoogle() {
    const isEn = this.userProfile?.lang === 'en';
    const msg = isEn ? 'Are you sure you want to log out of your Google account?' : 'Yakin ingin keluar dari akun Google ini?';
    if (!confirm(msg)) return;

    fetch('/api/user/logout', { method: 'POST' }).catch(() => {});

    try {
      localStorage.removeItem('aurasound_google_user');
    } catch (e) {}
    this.currentUser = null;

    this.userProfile = {
      name: 'User',
      avatar: '/images/avatar.jpg',
      lang: this.userProfile?.lang || 'id'
    };
    try {
      localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile));
    } catch (e) {}

    this.favorites = this.loadFavorites();
    this.playlists = this.loadPlaylists();
    this.syncPlaylistsFromServer();
    if (window.auraRewind) window.auraRewind.onUserChanged();

    this.syncProfileUI();
    this.syncGoogleUI();

    const modal = document.getElementById('modal-google-auth');
    if (modal) modal.classList.remove('active');

    if (this.activeTab === 'favorites') {
      this.renderFavorites();
    } else if (this.activeTab === 'playlists') {
      this.renderPlaylists();
    }

    this.showToast(isEn ? 'Logged out from Google account' : 'Berhasil keluar dari akun Google', 'info');
  }

  syncGoogleUI() {
    const btnGoogleLogin = document.getElementById('btn-google-login');
    const googleLoginBtnText = document.getElementById('google-login-btn-text');
    const googleBadgeDot = document.getElementById('google-verified-badge');
    const activeCard = document.getElementById('google-active-user-card');
    const loginOptions = document.getElementById('google-login-options');
    const activeName = document.getElementById('google-active-name');
    const activeEmail = document.getElementById('google-active-email');
    const activeAvatar = document.getElementById('google-active-avatar');
    const profileGoogleEmail = document.getElementById('profile-google-email-text');
    const topUserAvatar = document.getElementById('top-user-avatar');
    const isMobile = window.innerWidth <= 768;

    if (this.currentUser && this.currentUser.email) {
      document.body.classList.add('user-logged-in');
      const displayName = this.currentUser.name || this.currentUser.email.split('@')[0];
      const customAvatar = (this.userProfile?.avatar && this.userProfile.avatar !== '/images/avatar.jpg')
        ? this.userProfile.avatar
        : null;
      const displayAvatar = customAvatar || this.currentUser.avatar || '/images/avatar.jpg';

      if (btnGoogleLogin) {
        btnGoogleLogin.title = `Akun Google: ${this.currentUser.email}`;
        btnGoogleLogin.classList.add('google-logged-in');
      }
      if (googleLoginBtnText) {
        googleLoginBtnText.textContent = displayName;
      }
      if (googleBadgeDot) {
        googleBadgeDot.style.display = 'block';
        googleBadgeDot.title = `Akun Google Aktif: ${this.currentUser.email}`;
      }
      if (topUserAvatar) {
        topUserAvatar.src = displayAvatar;
        topUserAvatar.onerror = () => { topUserAvatar.src = '/images/avatar.jpg'; };
      }
      if (activeCard) activeCard.style.display = 'block';
      if (loginOptions) loginOptions.style.display = 'none';
      if (activeName) activeName.textContent = displayName;
      if (activeEmail) activeEmail.textContent = this.currentUser.email;
      if (activeAvatar) {
        activeAvatar.src = displayAvatar;
        activeAvatar.onerror = () => { activeAvatar.src = '/images/avatar.jpg'; };
      }
      if (profileGoogleEmail) {
        profileGoogleEmail.textContent = this.currentUser.email;
      }
    } else {
      document.body.classList.remove('user-logged-in');
      if (btnGoogleLogin) {
        btnGoogleLogin.title = 'Masuk dengan Akun Google Anda';
        btnGoogleLogin.classList.remove('google-logged-in');
      }
      if (googleLoginBtnText) {
        googleLoginBtnText.textContent = isMobile ? 'Masuk' : 'Masuk Google';
      }
      if (googleBadgeDot) {
        googleBadgeDot.style.display = 'none';
      }
      if (topUserAvatar) {
        topUserAvatar.src = this.userProfile?.avatar || '/images/avatar.jpg';
        topUserAvatar.onerror = () => { topUserAvatar.src = '/images/avatar.jpg'; };
      }
      if (activeCard) activeCard.style.display = 'none';
      if (loginOptions) loginOptions.style.display = 'block';
      if (profileGoogleEmail) {
        profileGoogleEmail.textContent = 'Akun Google Belum Masuk';
      }
    }
  }

  handleProfileBadgeClick() {
    this.openProfileModal();
  }

  quickResumeLastAccount() {
    const email = localStorage.getItem('aurasound_last_google_email');
    const name = localStorage.getItem('aurasound_last_google_name') || (email ? email.split('@')[0] : 'User');
    if (email) {
      this.loginWithGoogle({
        email,
        name,
        avatar: `https://unavatar.io/google/${email}`,
        provider: 'google'
      });
    }
  }

  openGoogleLoginModal() {
    this.syncGoogleUI();
    this.renderGoogleSignInButton();

    // Check for last saved Google email for 1-Tap quick resume
    const lastEmail = localStorage.getItem('aurasound_last_google_email');
    const lastName = localStorage.getItem('aurasound_last_google_name') || (lastEmail ? lastEmail.split('@')[0] : '');
    const resumeBox = document.getElementById('google-recent-account-chip');
    if (resumeBox) {
      if (lastEmail && (!this.currentUser || !this.currentUser.email)) {
        resumeBox.style.display = 'block';
        const recentName = document.getElementById('recent-account-name');
        const recentEmail = document.getElementById('recent-account-email');
        const recentAvatar = document.getElementById('recent-account-avatar');
        if (recentName) recentName.textContent = lastName;
        if (recentEmail) recentEmail.textContent = lastEmail;
        if (recentAvatar) recentAvatar.src = `https://unavatar.io/google/${lastEmail}`;
      } else {
        resumeBox.style.display = 'none';
      }
    }

    const emailInput = document.getElementById('google-input-email');
    if (emailInput && !emailInput.value && lastEmail) {
      emailInput.value = lastEmail;
    }
    const nameInput = document.getElementById('google-input-name');
    if (nameInput && !nameInput.value && lastName) {
      nameInput.value = lastName;
    }

    const modal = document.getElementById('modal-google-auth');
    if (modal) modal.classList.add('active');
  }

  promptGoogleSwitch() {
    const activeCard = document.getElementById('google-active-user-card');
    const loginOptions = document.getElementById('google-login-options');
    const resumeBox = document.getElementById('google-recent-account-chip');
    if (resumeBox) resumeBox.style.display = 'none';
    if (activeCard) activeCard.style.display = 'none';
    if (loginOptions) {
      loginOptions.style.display = 'block';
      this.renderGoogleSignInButton();
      const emailInput = document.getElementById('google-input-email');
      if (emailInput) {
        emailInput.value = '';
        emailInput.focus();
      }
    }
  }

  openProfileModal() {
    this.tempAvatarDataUrl = null;
    this.syncProfileUI();
    this.syncGoogleUI();
    const modal = document.getElementById('modal-profile');
    if (modal) modal.classList.add('active');
  }

  compressAvatarImage(file, maxSize = 320) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
      reader.onload = (ev) => {
        const rawDataUrl = ev.target?.result;
        if (!rawDataUrl || typeof rawDataUrl !== 'string') {
          return reject(new Error('Data gambar kosong'));
        }
        const img = new Image();
        img.onload = () => {
          try {
            let { width, height } = img;
            if (!width || !height) return resolve(rawDataUrl);
            if (width > maxSize || height > maxSize) {
              const scale = Math.min(maxSize / width, maxSize / height);
              width = Math.max(1, Math.round(width * scale));
              height = Math.max(1, Math.round(height * scale));
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve(rawDataUrl);
            ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL('image/jpeg', 0.82);
            resolve(compressed && compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
          } catch (canvasErr) {
            resolve(rawDataUrl);
          }
        };
        img.onerror = () => resolve(rawDataUrl);
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  initProfile() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem('aurasound_user_profile') || 'null');
    } catch (e) {}

    const isDefaultSaved = !saved || ((!saved.name || saved.name === 'User') && (!saved.avatar || saved.avatar === '/images/avatar.jpg'));
    if (isDefaultSaved && window.AuraSoundAndroid && typeof window.AuraSoundAndroid.loadUserProfileBackup === 'function') {
      try {
        const rawBackup = window.AuraSoundAndroid.loadUserProfileBackup();
        if (rawBackup) {
          const parsedBackup = JSON.parse(rawBackup);
          if (parsedBackup && (parsedBackup.name || parsedBackup.avatar)) {
            saved = parsedBackup;
            try { localStorage.setItem('aurasound_user_profile', JSON.stringify(parsedBackup)); } catch (_) {}
          }
        }
      } catch (_) {}
    }

    const isDesktop = Boolean(window.electronAPI && window.electronAPI.isElectron);
    const savedAvatar = saved?.avatar;
    const currentAvatar = this.currentUser?.avatar;
    let finalAvatar = '/images/avatar.jpg';
    if (savedAvatar && savedAvatar.startsWith('data:image/')) {
      finalAvatar = savedAvatar;
    } else if (savedAvatar && savedAvatar !== '/images/avatar.jpg' && !savedAvatar.includes('unavatar.io') && (isDesktop || !savedAvatar.includes('/api/user/avatar'))) {
      finalAvatar = savedAvatar;
    } else if (currentAvatar && !currentAvatar.includes('unavatar.io') && (isDesktop || !currentAvatar.includes('/api/user/avatar'))) {
      finalAvatar = currentAvatar;
    } else if (savedAvatar) {
      finalAvatar = savedAvatar;
    } else if (currentAvatar) {
      finalAvatar = currentAvatar;
    }

    const savedNameTrimmed = (saved && typeof saved.name === 'string') ? saved.name.trim() : '';
    const activeName = (savedNameTrimmed && savedNameTrimmed !== 'User')
      ? savedNameTrimmed
      : ((this.currentUser && this.currentUser.name) ? this.currentUser.name : (savedNameTrimmed || 'User'));

    this.userProfile = {
      name: activeName,
      avatar: finalAvatar,
      lang: saved?.lang || 'id'
    };

    this.tempAvatarDataUrl = null;

    this.syncProfileUI();
    this.syncGoogleUI();
    this.applyLanguage(this.userProfile.lang, false);
  }

  syncProfileUI() {
    if (!this.userProfile) return;
    const isEn = this.userProfile.lang === 'en';

    // Top bar badge
    const badgeImg = document.querySelector('#btn-profile-badge img');
    if (badgeImg && this.userProfile.avatar) {
      badgeImg.src = this.userProfile.avatar;
      badgeImg.onerror = () => { badgeImg.src = '/images/avatar.jpg'; };
    }
    const badge = document.getElementById('btn-profile-badge');
    if (badge) {
      badge.title = `${isEn ? 'User Profile' : 'Profil Akun'}: ${this.userProfile.name}`;
    }

    // Modal elements
    const previewImg = document.getElementById('profile-preview-img');
    if (previewImg && this.userProfile.avatar) {
      previewImg.src = this.userProfile.avatar;
      previewImg.onerror = () => { previewImg.src = '/images/avatar.jpg'; };
    }
    const nameInput = document.getElementById('profile-input-name');
    if (nameInput) {
      nameInput.value = this.userProfile.name;
    }

    // Direct real-time update of Home Hero Soundstage Greeting
    const heroTitleGlow = document.querySelector('.aura-title-glow');
    if (heroTitleGlow) {
      heroTitleGlow.textContent = this.userProfile.name;
    }

    // Language pills
    const pillId = document.getElementById('lang-pill-id');
    const pillEn = document.getElementById('lang-pill-en');
    const radioId = document.querySelector('input[name="app-language"][value="id"]');
    const radioEn = document.querySelector('input[name="app-language"][value="en"]');

    if (isEn) {
      if (pillId) pillId.classList.remove('active');
      if (pillEn) pillEn.classList.add('active');
      if (radioEn) radioEn.checked = true;
    } else {
      if (pillId) pillId.classList.add('active');
      if (pillEn) pillEn.classList.remove('active');
      if (radioId) radioId.checked = true;
    }
  }

  applyLanguage(lang, triggerRerender = true) {
    try {
      const isEn = (lang === 'en');
      if (this.userProfile) {
        this.userProfile.lang = lang;
      }

      // Helper to safely set text content
      const setText = (target, idText, enText) => {
        if (!target) return;
        let elements = [];
        if (typeof target === 'string') {
          try {
            elements = Array.from(document.querySelectorAll(target));
          } catch (e) {
            elements = [];
          }
        } else if ((typeof Element !== 'undefined' && target instanceof Element) || (target && target.nodeType === 1)) {
          elements = [target];
        } else if (target && (Array.isArray(target) || typeof target.forEach === 'function')) {
          elements = Array.from(target);
        }
        elements.forEach(el => {
          if (el) el.textContent = isEn ? enText : idText;
        });
      };

      // Helper to set text node inside an element with icons and optional inner span
      const setNodeText = (target, idText, enText) => {
        if (!target) return;
        let elements = [];
        if (typeof target === 'string') {
          try {
            elements = Array.from(document.querySelectorAll(target));
          } catch (e) {
            elements = [];
          }
        } else if ((typeof Element !== 'undefined' && target instanceof Element) || (target && target.nodeType === 1)) {
          elements = [target];
        } else if (target && (Array.isArray(target) || typeof target.forEach === 'function')) {
          elements = Array.from(target);
        }
        elements.forEach(el => {
          if (!el) return;
          const span = el.querySelector('span:not(.badge):not(.pill):not(.dot):not([class*="dot"]):not([class*="icon"]):not(.subtab-count-badge)');
          if (span) {
            span.textContent = isEn ? enText : idText;
            return;
          }
          if (el.childNodes) {
            el.childNodes.forEach(child => {
              const isText = child && (child.nodeType === 3 || (typeof Node !== 'undefined' && child.nodeType === Node.TEXT_NODE));
              if (isText && child.textContent && child.textContent.trim()) {
                child.textContent = isEn ? enText : idText;
              }
            });
          }
        });
      };

      // 1. Navigation Text (Sidebar & Mobile Nav)
      setNodeText('.nav-link[data-tab="home"], .mobile-nav-item[data-tab="home"]', 'Beranda', 'Home');
      setNodeText('.nav-link[data-tab="suno"], .mobile-nav-item[data-tab="suno"]', 'Suno AI', 'Suno AI');
      setNodeText('.nav-link[data-tab="playlists"]', 'Playlist Saya', 'My Playlists');
      setNodeText('.mobile-nav-item[data-tab="playlists"]', 'Playlist', 'Playlists');
      setNodeText('.nav-link[data-tab="favorites"]', 'Lagu Favorit', 'Liked Songs');
      setNodeText('.mobile-nav-item[data-tab="favorites"]', 'Favorit', 'Favorites');
      setNodeText('.mobile-nav-item[data-tab="search"]', 'Cari', 'Search');
      setNodeText('.mobile-nav-item[onclick*="modal-connect"]', 'HP Sync', 'Phone Sync');
      setNodeText('.nav-section-title', 'Menu Utama', 'Main Menu');
      setNodeText('#btn-pwa-install', 'Pasang Aplikasi', 'Install App');

      // 2. Search Bar & Top Bar
      const searchInput = document.getElementById('search-input');
      if (searchInput) {
        searchInput.placeholder = isEn ? 'Search songs, albums, artists, podcasts...' : 'Cari lagu, album, artis, podcast...';
      }
      const searchPageInput = document.getElementById('search-page-input');
      if (searchPageInput) {
        searchPageInput.placeholder = isEn ? 'Search songs, albums, artists, podcasts...' : 'Cari lagu, album, artis, podcast...';
      }
      const searchBtn = document.getElementById('search-btn');
      if (searchBtn) {
        searchBtn.title = isEn ? 'Search' : 'Cari';
      }
      const btnSearchClear = document.getElementById('btn-search-clear');
      if (btnSearchClear) {
        btnSearchClear.title = isEn ? 'Clear text' : 'Hapus teks';
      }
      const btnTopConnect = document.getElementById('btn-top-connect');
      if (btnTopConnect) {
        btnTopConnect.title = isEn ? 'Connect to Phone (Wi-Fi)' : 'Hubungkan ke HP (Wi-Fi)';
      }
      const btnTopTaste = document.getElementById('btn-top-taste');
      if (btnTopTaste) {
        btnTopTaste.title = isEn ? 'Personalize Music Taste' : 'Personalisasi Selera Musik';
      }
      setText('.top-taste-label', 'Selera Musik', 'Music Taste');
      const btnGoogleLogin = document.getElementById('btn-google-login');
      if (btnGoogleLogin) {
        btnGoogleLogin.title = isEn ? 'Sign in with Google Account' : 'Masuk dengan Akun Google Anda';
      }
      if (!this.currentUser || !this.currentUser.email) {
        setText('#google-login-btn-text', 'Masuk Google', 'Sign In');
      }
      const btnTopMobileSearch = document.getElementById('btn-top-mobile-search');
      if (btnTopMobileSearch) {
        btnTopMobileSearch.title = isEn ? 'Search Music & Artists' : 'Cari Lagu & Artis';
      }
      const testBtn = document.getElementById('btn-test-dsp-label');
      if (testBtn && !this.isDspTesting) {
        testBtn.textContent = isEn ? 'Test DSP Audio' : 'Tes Audio DSP';
      }
      const badge = document.getElementById('btn-profile-badge');
      if (badge) {
        badge.title = `${isEn ? 'User Profile' : 'Profil Akun'}: ${this.userProfile?.name || 'User'}`;
      }

      // 3. Mood Chips
      const allChip = document.querySelector('.ytm-chip[data-mood="all"]');
      if (allChip) allChip.textContent = isEn ? 'All' : 'Semua';
      const relaxChip = document.querySelector('.ytm-chip[data-mood="relax"]');
      if (relaxChip) relaxChip.textContent = isEn ? '☕ Relax & Chill' : '☕ Santai & Relax';

      // 4. Profile Modal Elements
      setText('#profile-modal-title', 'Profil Akun', 'User Profile');
      setText('#profile-modal-desc', 'Kelola profil pribadi dan preferensi bahasa Anda.', 'Manage your personal profile and language preferences.');
      setText('#label-profile-name', 'Nama Pengguna', 'Display Name');
      const profileNameInput = document.getElementById('profile-input-name');
      if (profileNameInput) {
        profileNameInput.placeholder = isEn ? 'Enter your name' : 'Masukkan nama Anda';
      }
      setText('#label-profile-lang', 'Pilih Bahasa', 'App Language');
      setText('#label-change-photo', 'Pilih Foto Baru', 'Choose New Photo');
      setText('#btn-save-profile', 'Simpan Perubahan', 'Save Changes');
      const avatarTriggerWrap = document.getElementById('profile-avatar-trigger');
      if (avatarTriggerWrap) {
        avatarTriggerWrap.title = isEn ? 'Click to change profile picture' : 'Klik untuk ganti foto profil';
      }
      const pillId = document.getElementById('lang-pill-id');
      const pillEn = document.getElementById('lang-pill-en');
      const radioId = document.querySelector('input[name="app-language"][value="id"]');
      const radioEn = document.querySelector('input[name="app-language"][value="en"]');
      if (pillId) pillId.classList.toggle('active', !isEn);
      if (pillEn) pillEn.classList.toggle('active', isEn);
      if (radioId) radioId.checked = !isEn;
      if (radioEn) radioEn.checked = isEn;

      // 5. Search View State
      const searchDisplay = document.getElementById('search-query-display');
      if (searchDisplay) {
        const cur = searchDisplay.textContent || '';
        if (!cur || cur.startsWith('Hasil') || cur.startsWith('Results') || cur.startsWith('Search')) {
          if (searchInput && searchInput.value.trim()) {
            searchDisplay.textContent = isEn ? `Results for: "${searchInput.value.trim()}"` : `Hasil untuk: "${searchInput.value.trim()}"`;
          } else {
            searchDisplay.textContent = isEn ? 'Search Results' : 'Hasil Pencarian';
          }
        }
      }
      const searchEmptyTitle = document.querySelector('#search-results .empty-state h3');
      const searchEmptyP = document.querySelector('#search-results .empty-state p');
      if (searchEmptyTitle) {
        searchEmptyTitle.textContent = isEn ? 'Start Searching Music' : 'Mulai Cari Musik';
      }
      if (searchEmptyP) {
        searchEmptyP.textContent = isEn ? 'Type a song title or artist name in the search bar above.' : 'Ketik judul lagu atau nama penyanyi di kolom pencarian di atas.';
      }

      // Search Filter Pills
      setText('.search-filter-pill[data-filter="all"] .filter-pill-label', 'Semua', 'All');
      setText('.search-filter-pill[data-filter="official"] .filter-pill-label', 'Official', 'Official');
      setText('.search-filter-pill[data-filter="nonofficial"] .filter-pill-label', 'Cover & Remix', 'Covers & Remixes');

      // 6. Favorites View
      const favTitle = document.querySelector('#view-favorites .section-title');
      if (favTitle) favTitle.textContent = isEn ? 'Liked Songs Collection' : 'Koleksi Lagu Favorit';
      const favEmptyTitle = document.querySelector('#favorites-list .empty-state h3');
      const favEmptyP = document.querySelector('#favorites-list .empty-state p');
      if (favEmptyTitle) favEmptyTitle.textContent = isEn ? 'No liked songs yet' : 'Belum ada lagu favorit';
      if (favEmptyP) favEmptyP.textContent = isEn ? 'Click the heart button on songs you like to collect them here.' : 'Klik tombol hati pada lagu yang Anda sukai untuk mengumpulkannya di sini.';

      // 7. Playlists View
      const plTitle = document.querySelector('#view-playlists .section-title');
      if (plTitle) plTitle.textContent = isEn ? 'My Playlists' : 'Playlist Akun Saya';
      const plDesc = document.querySelector('#view-playlists .section-header p');
      if (plDesc) plDesc.textContent = isEn ? 'Manage your Spotify & YouTube Music playlists and build personal collections.' : 'Kelola playlist Spotify & YouTube Music akun Anda dan buat koleksi lagu pribadi.';
      setNodeText('#btn-open-import-playlist', '+ Impor Playlist & Album', '+ Import Playlist & Album');
      setNodeText('button[onclick*="modal-create-playlist"]', '+ Buat Playlist Baru', '+ Create New Playlist');

      // 8. Suno AI Studio View
      setNodeText('#btn-subtab-create', 'Studio Buat Lagu', 'Create Song Studio');
      const librarySubtab = document.getElementById('btn-subtab-library');
      if (librarySubtab) {
        const countBadge = document.getElementById('suno-library-count-badge');
        const count = countBadge ? countBadge.textContent : '0';
        librarySubtab.innerHTML = `<span>${isEn ? 'My Created Songs Library' : 'Koleksi Lagu Buatan Saya'}</span><span id="suno-library-count-badge" class="subtab-count-badge">${count}</span>`;
      }
      const sunoConnStatus = document.getElementById('suno-connection-status-text');
      if (sunoConnStatus) {
        sunoConnStatus.textContent = isEn ? 'Ready to generate full songs with vocals & instruments' : 'Siap membuat lagu lengkap dengan vokal & instrumen';
      }
      const btnSunoDisconnect = document.getElementById('btn-suno-disconnect');
      if (btnSunoDisconnect) {
        btnSunoDisconnect.textContent = isEn ? 'Disconnect' : 'Putuskan Koneksi';
        btnSunoDisconnect.title = isEn ? 'Disconnect current session' : 'Putuskan koneksi saat ini dan kembali ke Auto-Engine';
      }
      const sunoCreditsPill = document.getElementById('suno-credits-pill');
      if (sunoCreditsPill && sunoCreditsPill.textContent.includes('Kredit')) {
        sunoCreditsPill.textContent = isEn ? '50 Credits (5 Daily Songs)' : '50 Kredit (5 Lagu Hari Ini)';
      }
      setNodeText('#btn-suno-settings', '🔗 Hubungkan Akun Suno', '🔗 Connect Suno Account');
      const sunoPanels = document.querySelectorAll('.suno-panel');
      if (sunoPanels[0]) {
        setNodeText(sunoPanels[0].querySelector('.suno-panel-title'), 'Buat Lagu Baru dengan AI', 'Create New Song with AI');
        const sub = sunoPanels[0].querySelector('.suno-panel-subtitle');
        if (sub) sub.textContent = isEn ? 'Generate complete songs with instruments and vocals for free.' : 'Hasilkan lagu lengkap dengan instrumen dan vokal secara gratis.';
      }
      setText('label[for="suno-title"]', 'Judul Lagu (Opsional)', 'Song Title (Optional)');
      const sunoTitleInput = document.getElementById('suno-title');
      if (sunoTitleInput) sunoTitleInput.placeholder = isEn ? 'e.g.: Midnight Neon Highway' : 'Contoh: Senja di Pelabuhan';
      setText('label[for="suno-tags"]', 'Genre & Style Musik', 'Music Genre & Style');
      const sunoTagsInput = document.getElementById('suno-tags');
      if (sunoTagsInput) sunoTagsInput.placeholder = isEn ? 'e.g.: Dream pop, nostalgic acoustic, emotional vocal' : 'Contoh: Indonesian pop, nostalgic acoustic, emotional vocal';
      setText('label[for="suno-prompt"]', 'Deskripsi Tema / Lirik Custom', 'Custom Lyrics / Theme Description');
      const sunoPrompt = document.getElementById('suno-prompt');
      if (sunoPrompt) {
        sunoPrompt.placeholder = isEn
          ? "Write your own lyrics or prompt the AI: 'A mellow song about late night memories in the rain...'"
          : "Tulis lirik Anda sendiri atau beri tahu AI: 'Lagu tenang tentang kenangan masa kecil di tengah hujan rintik-rintik...'";
      }
      const instrumentalSpan = document.querySelector('.form-checkbox-wrapper span');
      if (instrumentalSpan) instrumentalSpan.textContent = isEn ? 'Instrumental Only (No Vocals)' : 'Musik Instrumental Saja (Tanpa Vokal)';
      setNodeText('#suno-generate-btn', 'Generate Lagu dengan Suno AI', 'Generate Song with Suno AI');
      if (sunoPanels[1]) {
        setNodeText(sunoPanels[1].querySelector('.suno-panel-title'), 'Daftar Lagu Hasil Suno AI', 'Generated AI Songs Library');
        const sub = sunoPanels[1].querySelector('.suno-panel-subtitle');
        if (sub) sub.textContent = isEn ? 'Created songs are saved automatically and ready to play.' : 'Lagu yang telah dibuat otomatis tersimpan dan siap diputar kapan saja.';
      }

      // Taste Modal (Selera Musik) Texts
      setText('.taste-skip-label', 'Lewati', 'Skip');
      setText('.taste-modal-title', 'Pilih Selera Musik Kamu 🎧', 'Choose Your Music Taste 🎧');
      setText('.taste-modal-desc', 'Pilih genre dan suasana favoritmu agar sistem kami dapat meracik beranda lagu, stasiun radio, dan playlist personal khusus untukmu!', 'Select your favorite genres and vibe so our system can craft personal home shelves, radio stations, and curated playlists just for you!');
      setText('.taste-field-group:nth-child(1) .taste-field-label span:last-child', 'Nama Panggilan Kamu', 'Your Nickname');
      const tasteInputName = document.getElementById('taste-input-name');
      if (tasteInputName) {
        tasteInputName.placeholder = isEn ? 'e.g.: Alex, Sarah, David...' : 'Contoh: Devod, Rian, Maya...';
      }
      setText('.taste-field-group:nth-child(2) .taste-field-label span:last-child', 'Pilih Genre Favoritmu', 'Choose Your Favorite Genres');
      setText('.taste-field-group:nth-child(3) .taste-field-label span:last-child', 'Vibe / Suasana Hati Utama', 'Main Vibe / Mood');
      setText('#btn-submit-taste-text', 'Personalisasi Musik Saya Sekarang', 'Personalize My Music Now');
      setText('#btn-skip-taste', '✕ Lewati Setup (Biarkan Beranda Bersih)', '✕ Skip Setup (Keep Home Clean)');

      // 9. Persistent Bottom Player Bar Tooltips
      const playerTitleEl = document.getElementById('player-title');
      if (playerTitleEl && (playerTitleEl.textContent === 'Pilih Lagu untuk Diputar' || playerTitleEl.textContent === 'Select a Song to Play')) {
        playerTitleEl.textContent = isEn ? 'Select a Song to Play' : 'Pilih Lagu untuk Diputar';
      }
      const playerFavBtn = document.getElementById('player-fav-btn');
      if (playerFavBtn) playerFavBtn.title = isEn ? 'Like (Favorite Song)' : 'Favorit (Suka Lagu)';
      const btnShuffle = document.getElementById('btn-shuffle');
      if (btnShuffle) btnShuffle.title = isEn ? 'Shuffle' : 'Acak Lagu (Shuffle)';
      const prevBtn = document.getElementById('prev-btn');
      if (prevBtn) prevBtn.title = isEn ? 'Previous' : 'Sebelumnya';
      const playPauseBtn = document.getElementById('play-pause-btn');
      if (playPauseBtn) playPauseBtn.title = isEn ? 'Play / Pause' : 'Putar / Jeda';
      const nextBtn = document.getElementById('next-btn');
      if (nextBtn) nextBtn.title = isEn ? 'Next' : 'Berikutnya';
      const btnRepeat = document.getElementById('btn-repeat');
      if (btnRepeat) btnRepeat.title = isEn ? 'Repeat Song / Queue' : 'Ulangi Lagu (Repeat)';
      const cinemaBtnRepeat = document.getElementById('cinema-btn-repeat');
      if (cinemaBtnRepeat) cinemaBtnRepeat.title = isEn ? 'Repeat Song / Queue' : 'Ulangi Lagu (Repeat)';
      const specBezel = document.querySelector('.player-spectrum-bezel');
      if (specBezel) specBezel.title = isEn ? 'Real-Time Frequency Spectrum Visualizer' : 'Visualizer Spektrum Frekuensi Real-Time';
      const cinemaOpenBtn = document.getElementById('btn-open-cinema');
      if (cinemaOpenBtn) cinemaOpenBtn.title = isEn ? 'Studio Cinema & Fullscreen Visualizer' : 'Mode Panggung Studio & Visualizer Layar Penuh';
      const toggleEqBtn = document.getElementById('btn-toggle-eq');
      if (toggleEqBtn) toggleEqBtn.title = isEn ? 'Audio DSP Equalizer (Dolby & Nahimic)' : 'Audio DSP Equalizer (Dolby & Nahimic)';
      const volIconBtn = document.getElementById('volume-icon-btn');
      if (volIconBtn) volIconBtn.title = isEn ? 'Adjust Volume' : 'Atur Volume';

      // 10. Studio Cinema Modal Tooltips & Text
      const cinemaTrackTitle = document.getElementById('cinema-track-title');
      if (cinemaTrackTitle && (cinemaTrackTitle.textContent === 'Pilih Lagu untuk Diputar' || cinemaTrackTitle.textContent === 'Select a Song to Play')) {
        cinemaTrackTitle.textContent = isEn ? 'Select a Song to Play' : 'Pilih Lagu untuk Diputar';
      }
      const cinemaHint = document.querySelector('.cinema-canvas-hint');
      if (cinemaHint) cinemaHint.textContent = isEn ? '💡 Click canvas to switch real-time visualizer styles' : '💡 Klik canvas untuk mengganti gaya visualizer real-time';
      const cinemaClose = document.getElementById('btn-close-cinema');
      if (cinemaClose) cinemaClose.title = isEn ? 'Close Studio Cinema (ESC)' : 'Tutup Studio Cinema (ESC)';
      const cinemaShuffle = document.getElementById('cinema-btn-shuffle');
      if (cinemaShuffle) cinemaShuffle.title = isEn ? 'Shuffle' : 'Acak (Shuffle)';
      const cinemaPrev = document.getElementById('cinema-btn-prev');
      if (cinemaPrev) cinemaPrev.title = isEn ? 'Previous' : 'Sebelumnya';
      const cinemaPlay = document.getElementById('cinema-btn-play');
      if (cinemaPlay) cinemaPlay.title = isEn ? 'Play / Pause' : 'Putar / Jeda';
      const cinemaNext = document.getElementById('cinema-btn-next');
      if (cinemaNext) cinemaNext.title = isEn ? 'Next' : 'Berikutnya';
      const cinemaFav = document.getElementById('cinema-btn-fav');
      if (cinemaFav) cinemaFav.title = isEn ? 'Like This Song' : 'Suka Lagu Ini';
      const lyricsNote = document.querySelector('.lyrics-loading-note');
      if (lyricsNote) lyricsNote.textContent = isEn ? 'Loading lyrics & rhythm...' : 'Memuat lirik & ritme lagu...';

      // 11. Equalizer Drawer Texts
      const eqCurveTitle = document.querySelector('.eq-curve-title');
      if (eqCurveTitle) eqCurveTitle.textContent = isEn ? 'Real-Time Frequency Response' : 'Respon Frekuensi Real-Time';
      const cinemaEqCurveTitle = document.querySelector('.cinema-eq-curve-title');
      if (cinemaEqCurveTitle) cinemaEqCurveTitle.textContent = isEn ? 'Real-Time Frequency Response' : 'Respon Frekuensi Real-Time';

      const limiterBadges = document.querySelectorAll('.limiter-badge, .cinema-limiter-badge');
      limiterBadges.forEach(badge => {
        badge.title = isEn ? 'Master Brickwall Limiter prevents digital audio distortion' : 'Master Brickwall Limiter mencegah distorsi audio digital';
        const dot = badge.querySelector('.limiter-dot');
        if (dot) dot.textContent = ''; // Ensure dot stays clean with no inner text
        const textSpan = badge.querySelector('.limiter-text');
        if (textSpan) {
          textSpan.textContent = isEn ? 'Studio Limiter: Active' : 'Studio Limiter: Aktif';
        } else {
          setNodeText(badge, 'Studio Limiter: Aktif', 'Studio Limiter: Active');
        }
      });
      try {
        if (typeof this.updateEqStatusBanner === 'function') {
          this.updateEqStatusBanner();
        }
      } catch (e) {
        console.warn('updateEqStatusBanner warning:', e);
      }

      // 12. Modals (Connect, Token, Import, Create, Add)
      const connectModalTitle = document.querySelector('#modal-connect .modal-title');
      if (connectModalTitle) connectModalTitle.textContent = isEn ? 'Open on Your Mobile Phone 📱' : 'Buka di Handphone Anda 📱';
      const connectModalDesc = document.querySelector('#modal-connect .modal-desc');
      if (connectModalDesc) connectModalDesc.textContent = isEn ? 'Point your phone camera at the QR code below (make sure phone and laptop are on the same Wi-Fi).' : 'Arahkan kamera HP Anda ke QR Code di bawah (pastikan HP dan laptop terhubung ke Wi-Fi yang sama).';
      const connectTip = document.querySelector('#modal-connect p[style*="font-size: 0.78rem"]');
      if (connectTip) {
        connectTip.textContent = isEn
          ? '💡 On your mobile phone, you can tap "Add to Home Screen" to use it as a native app.'
          : '💡 Di HP, Anda bisa klik tombol "Tambahkan ke Layar Utama" (Add to Home Screen) agar bisa dipakai seperti aplikasi asli.';
      }

      const tokenModalTitle = document.querySelector('#modal-token .modal-title');
      if (tokenModalTitle) tokenModalTitle.textContent = isEn ? 'Connect Suno AI 🎵' : 'Hubungkan Suno AI 🎵';
      const tokenModalDesc = document.querySelector('#modal-token .modal-desc');
      if (tokenModalDesc) tokenModalDesc.textContent = isEn ? 'Select your connection method to Suno AI to generate studio-quality neural music:' : 'Pilih metode koneksi ke Suno AI untuk membuat musik neural berkualitas studio:';
      const autoLoginBtn = document.getElementById('btn-start-auto-login');
      if (autoLoginBtn) {
        if (window.AuraSoundAndroid) {
          autoLoginBtn.innerHTML = isEn ? '🚀 Sign In with Google (Suno.com)' : '🚀 Hubungkan Akun Suno (Login Google)';
        } else {
          autoLoginBtn.innerHTML = isEn ? '🚀 Open Window & Sign In to Suno' : '🚀 Buka Jendela & Login ke Suno';
        }
      }

      const importModalTitle = document.querySelector('#modal-import-playlist .modal-title');
      if (importModalTitle) importModalTitle.textContent = isEn ? 'Import Playlist & Album 📥' : 'Impor Playlist & Album 📥';
      const importModalDesc = document.querySelector('#modal-import-playlist .modal-desc');
      if (importModalDesc) importModalDesc.innerHTML = isEn ? 'Paste playlist or album link from <strong>Spotify</strong> or <strong>YouTube Music</strong>.' : 'Tempel tautan / URL playlist maupun album dari <strong>Spotify</strong> atau <strong>YouTube Music</strong>.';
      const importGuide = document.querySelector('#modal-import-playlist div[style*="background"]');
      if (importGuide) {
        importGuide.innerHTML = isEn
          ? `<strong>💡 How to copy playlist link:</strong><br>
             • <strong>Spotify:</strong> Open Spotify -> Playlist/Album -> Tap <strong>Share</strong> -> choose <strong>Copy Link</strong>.<br>
             • <strong>YouTube Music:</strong> Open Playlist -> Tap <strong>Share</strong> -> choose <strong>Copy Link</strong>.<br>
             • <em>Note:</em> Playlist will be saved automatically to your Playlists tab with high-res cover art!`
          : `<strong>💡 Cara salin link:</strong><br>
             • <strong>Spotify:</strong> Buka Spotify -> Buka Playlist/Album -> Klik <strong>Bagikan (Share)</strong> -> <strong>Salin Tautan</strong>.<br>
             • <strong>YouTube Music:</strong> Buka Playlist -> Klik <strong>Bagikan (Share)</strong> -> <strong>Salin Link</strong>.<br>
             • <em>Tips:</em> Playlist akan otomatis tersimpan di tab Playlist kamu dengan cover art resolusi tinggi!`;
      }
      setText('label[for="input-playlist-url"]', 'URL / Link Playlist atau Album', 'Playlist or Album URL / Link');
      setText('#btn-submit-import', 'Mulai Impor Lagu', 'Start Importing Songs');

      const createModalTitle = document.querySelector('#modal-create-playlist .modal-title');
      if (createModalTitle) createModalTitle.textContent = isEn ? 'Create New Playlist 📁' : 'Buat Playlist Baru 📁';
      const createModalDesc = document.querySelector('#modal-create-playlist .modal-desc');
      if (createModalDesc) createModalDesc.textContent = isEn ? 'Give a name to your new custom playlist.' : 'Beri nama untuk daftar putar kustom Anda.';
      setText('label[for="input-playlist-name"]', 'Nama Playlist', 'Playlist Name');
      const createPlInput = document.getElementById('input-playlist-name');
      if (createPlInput) createPlInput.placeholder = isEn ? 'e.g.: Chill Focus, Midnight Lo-Fi, etc.' : 'Contoh: Lagu Kerja Santai, Lofi Malam, dll';
      const createPlBtn = document.querySelector('#modal-create-playlist button[type="submit"]');
      if (createPlBtn) createPlBtn.textContent = isEn ? 'Create Playlist' : 'Buat Playlist';

      const addPlTitle = document.querySelector('#modal-add-to-playlist .modal-title');
      if (addPlTitle) addPlTitle.textContent = isEn ? 'Add to Playlist ➕' : 'Tambah ke Playlist ➕';
      const addPlDesc = document.querySelector('#modal-add-to-playlist .modal-desc');
      if (addPlDesc) addPlDesc.textContent = isEn ? 'Select the playlist where you want to save this song:' : 'Pilih playlist tempat Anda ingin menyimpan lagu ini:';

      // 13. Dynamic Re-renders for Active Views
      if (triggerRerender) {
        if (this.currentAlbumDetail) {
          if (this.currentAlbumDetail.id === 'liked-music') {
            this.openLikedMusicDetail();
          } else {
            this.openHomeAlbumDetail(this.currentAlbumDetail.id);
          }
        } else if (this.activeTab === 'home' || !this.activeTab) {
          if (typeof this.renderHomeForSkippedUser === 'function') {
            this.renderHomeForSkippedUser();
          } else if (this.cachedSections) {
            this.renderYTMFullHome(this.cachedSections, this.cachedUser);
          }
        }

        if (this.activeTab === 'playlists') {
          this.renderPlaylists();
        } else if (this.activeTab === 'favorites') {
          this.renderFavorites();
        } else if (this.activeTab === 'suno') {
          if (window.sunoStudio) {
            if (typeof window.sunoStudio.renderCreations === 'function') {
              window.sunoStudio.renderCreations();
            }
            if (typeof window.sunoStudio.renderRecentPreview === 'function') {
              window.sunoStudio.renderRecentPreview();
            }
          }
        }
      }
    } catch (err) {
      console.warn('Error in applyLanguage:', err);
    }
  }

  initAudioElement() {
    this.nativeAudio = new Audio();
    this.nativeAudio.crossOrigin = 'anonymous';
    this.nativeAudio.preload = 'metadata'; // Smart Progressive Buffering

    // Hook Web Audio Engine to Native Audio Element for Suno AI & Local audio
    if (window.audioEngine) {
      window.audioEngine.init(this.nativeAudio);
      if (this.visualizerCanvas) {
        window.audioEngine.setupVisualizer(this.visualizerCanvas);
      }
      this.updateEqStatusBanner();
    }

    // Native audio events
    this.nativeAudio.addEventListener('timeupdate', () => {
      if (this.currentAudioMode === 'native' || this.currentTrack?.type === 'suno' || this.currentTrack?.type === 'local') {
        const cur = this.nativeAudio.currentTime;
        const rawDur = this.nativeAudio.duration;
        const dur = (rawDur && isFinite(rawDur) && rawDur > 0)
          ? rawDur
          : (Number(this.currentTrack?.seconds) || this.parseDuration(this.currentTrack?.duration) || 1);
        this.updateProgress(cur, dur);

        // Safety fallback cache ONLY on Wi-Fi when track didn't use Single-Stream Capture (never double-fetch on cellular!)
        if (cur > 12 && this.currentTrack && !this.currentTrack._cacheTriggered && !this._isPlayingFromCache && !this._isSingleStreamActive && this.isOnWifiConnection()) {
          this.currentTrack._cacheTriggered = true;
          this.cacheCurrentTrackInBackground(this.currentTrack);
        }

        if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.updatePlaybackProgress === 'function') {
          if (!this._lastAndroidAudioSync || Date.now() - this._lastAndroidAudioSync > 2500) {
            this._lastAndroidAudioSync = Date.now();
            window.AuraSoundAndroid.updatePlaybackProgress(Math.round(cur * 1000), Math.round(dur * 1000), !this.nativeAudio.paused);
          }
        }
        if (!this._lastStateSaveTime || Date.now() - this._lastStateSaveTime > 3000) {
          this._lastStateSaveTime = Date.now();
          this.persistPlaybackState();
        }
      }
    });

    const setBufferingState = (isBuffering) => {
      this._isNativeBuffering = Boolean(isBuffering);
      document.body.classList.toggle('audio-is-buffering', isBuffering);
      const playOrbs = document.querySelectorAll('.btn-play-orb, .cinema-play-orb');
      playOrbs.forEach(orb => orb.classList.toggle('is-buffering', isBuffering));
    };

    this.nativeAudio.addEventListener('loadstart', () => setBufferingState(true));
    this.nativeAudio.addEventListener('waiting', () => setBufferingState(true));
    this.nativeAudio.addEventListener('playing', () => setBufferingState(false));

    this.nativeAudio.addEventListener('canplay', () => {
      setBufferingState(false);
      if (this._pendingSeekTime && this._pendingSeekTime > 0) {
        const seek = this._pendingSeekTime;
        this._pendingSeekTime = 0;
        try {
          this.nativeAudio.currentTime = seek;
        } catch (e) {}
      }
    });

    this.nativeAudio.addEventListener('loadedmetadata', () => {
      if (this.currentTrack && this.nativeAudio.duration && !isNaN(this.nativeAudio.duration)) {
        const actualDur = Math.round(this.nativeAudio.duration);
        const initialDur = Number(this.currentTrack.seconds) || this.parseDuration(this.currentTrack.duration) || 0;
        if (initialDur > 0 && Math.abs(actualDur - initialDur) > 2) {
          console.log(`[Audio] Loaded metadata duration mismatch: initial=${initialDur}s, actual=${actualDur}s. Refreshing lyrics...`);
          this.currentTrack.seconds = actualDur;
          this.renderCinemaLyrics(this.currentTrack, actualDur, true);
        }
      }
    });

    this.nativeAudio.addEventListener('ended', () => {
      setBufferingState(false);
      if (window.auraRewind && this.currentTrack) window.auraRewind.onTrackComplete(this.currentTrack);
      this.playNext();
    });

    this.nativeAudio.addEventListener('play', () => {
      setBufferingState(false);
      this.updatePlayState(true);
      if (window.audioEngine) {
        window.audioEngine.isSimulatedVisualizer = false;
        window.audioEngine.resume();
      }
    });

    this.nativeAudio.addEventListener('pause', () => {
      setBufferingState(false);
      this.updatePlayState(false);
    });

    this.nativeAudio.addEventListener('error', () => {
      setBufferingState(false);
    });

    // YouTube Player Callbacks
    if (window.ytPlayer) {
      window.ytPlayer.onProgressCallback = (current, duration) => {
        if (this.currentAudioMode !== 'native' && (!this.currentTrack || this.currentTrack.type === 'youtube' || (this.currentTrack.type !== 'suno' && this.currentTrack.type !== 'local'))) {
          this.updateProgress(current, duration);
          if (this.currentTrack && duration > 0 && (!this._lastYtDurationChecked || this._pendingYtLyricsRefresh)) {
            const forceLyricsSync = Boolean(this._pendingYtLyricsRefresh);
            this._lastYtDurationChecked = true;
            this._pendingYtLyricsRefresh = false;
            const actualDur = Math.round(duration);
            const initialDur = Number(this.currentTrack.seconds) || this.parseDuration(this.currentTrack.duration) || 0;
            if (forceLyricsSync || (initialDur > 0 && Math.abs(actualDur - initialDur) > 2)) {
              console.log(`[YouTube] Syncing lyrics with YT duration=${actualDur}s (initial=${initialDur}s, forced=${forceLyricsSync})...`);
              this.currentTrack.seconds = actualDur;
              this.renderCinemaLyrics(this.currentTrack, actualDur, true);
            }
          }
          if (!this._lastStateSaveTime || Date.now() - this._lastStateSaveTime > 3000) {
            this._lastStateSaveTime = Date.now();
            this.persistPlaybackState();
          }
        }
      };

      window.ytPlayer.onStateChangeCallback = (isPlaying) => {
        if (this.currentAudioMode !== 'native') {
          this.updatePlayState(isPlaying);
        }
      };
    }
  }

  initEventListeners() {
    // Save playback state when window closes or unloads
    window.addEventListener('beforeunload', () => {
      if (window.auraRewind) window.auraRewind.flushCurrentSession(true);
      this.persistPlaybackState();
    });
    window.addEventListener('pagehide', () => {
      if (window.auraRewind) window.auraRewind.flushCurrentSession(true);
      this.persistPlaybackState();
    });

    // Navigation Tabs
    document.querySelectorAll('.nav-link').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const tab = link.getAttribute('data-tab');
        this.switchTab(tab);
      });
    });

    // Search Inputs (Top Bar & Dedicated Page Hero)
    const searchForm = document.getElementById('search-form');
    const searchInput = document.getElementById('search-input');
    const searchBtn = document.getElementById('search-btn');
    const searchClearBtn = document.getElementById('btn-search-clear');

    const searchPageForm = document.getElementById('search-page-form');
    const searchPageInput = document.getElementById('search-page-input');
    const searchPageBtn = document.getElementById('search-page-btn');
    const searchPageClearBtn = document.getElementById('btn-search-page-clear');

    // Dynamically enforce type='text' with inputmode='text' to completely eliminate native browser blue 'x'
    [searchInput, searchPageInput].forEach(inp => {
      if (inp) {
        try {
          inp.type = 'text';
          inp.setAttribute('inputmode', 'text');
          inp.setAttribute('enterkeyhint', 'search');
          inp.removeAttribute('role');
        } catch (e) {}
      }
    });

    const executeSearch = (rawQuery) => {
      const q = (rawQuery !== undefined ? rawQuery : (searchInput ? searchInput.value : '')).trim();
      if (!q) return;

      // Sync both input fields
      if (searchInput && searchInput.value !== q) searchInput.value = q;
      if (searchPageInput && searchPageInput.value !== q) searchPageInput.value = q;

      // Hide mobile keyboard immediately to reveal search results
      if (searchInput) searchInput.blur();
      if (searchPageInput) searchPageInput.blur();

      this.switchTab('search');
      this.searchMusic(q);
    };

    const updateClearButtons = (val) => {
      const hasText = Boolean(val && val.trim().length > 0);
      if (searchClearBtn) searchClearBtn.style.display = hasText ? 'flex' : 'none';
      if (searchPageClearBtn) searchPageClearBtn.style.display = hasText ? 'flex' : 'none';
    };

    // 1. Top Bar Search Form & Input
    if (searchForm) {
      searchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        executeSearch(searchInput ? searchInput.value : '');
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        if (searchPageInput && searchPageInput.value !== searchInput.value) {
          searchPageInput.value = searchInput.value;
        }
        updateClearButtons(searchInput.value);
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.keyCode === 13) {
          e.preventDefault();
          executeSearch(searchInput.value);
        }
      });
    }

    if (searchBtn) {
      searchBtn.addEventListener('click', (e) => {
        e.preventDefault();
        executeSearch(searchInput ? searchInput.value : '');
      });
    }

    if (searchClearBtn) {
      searchClearBtn.addEventListener('click', () => {
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        if (searchPageInput) searchPageInput.value = '';
        updateClearButtons('');
      });
    }

    // 2. In-Page Search Hero (Search Tab)
    if (searchPageForm) {
      searchPageForm.addEventListener('submit', (e) => {
        e.preventDefault();
        executeSearch(searchPageInput ? searchPageInput.value : '');
      });
    }

    if (searchPageInput) {
      searchPageInput.addEventListener('input', () => {
        if (searchInput && searchInput.value !== searchPageInput.value) {
          searchInput.value = searchPageInput.value;
        }
        updateClearButtons(searchPageInput.value);
      });
      searchPageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.keyCode === 13) {
          e.preventDefault();
          executeSearch(searchPageInput.value);
        }
      });
    }

    if (searchPageClearBtn) {
      searchPageClearBtn.addEventListener('click', () => {
        if (searchPageInput) {
          searchPageInput.value = '';
          searchPageInput.focus();
        }
        if (searchInput) searchInput.value = '';
        updateClearButtons('');
      });
    }

    // Player Controls
    if (this.playPauseBtn) {
      this.playPauseBtn.addEventListener('click', () => this.togglePlay());
    }
    if (this.prevBtn) {
      this.prevBtn.addEventListener('click', () => this.playPrev());
    }
    if (this.nextBtn) {
      this.nextBtn.addEventListener('click', () => this.playNext());
    }

    // Shuffle & Repeat
    if (this.shuffleBtn) {
      this.shuffleBtn.addEventListener('click', () => this.toggleShuffle());
    }
    if (this.repeatBtn) {
      this.repeatBtn.addEventListener('click', () => this.toggleRepeat());
    }

    // Progress Bar scrub with dynamic gradient fill
    if (this.progressBar) {
      this.progressBar.addEventListener('input', (e) => {
        const seekTime = parseFloat(e.target.value);
        const max = parseFloat(this.progressBar.max) || 1;
        const pct = Math.min(100, Math.max(0, (seekTime / max) * 100));
        this.progressBar.style.setProperty('--seek-pct', `${pct.toFixed(2)}%`);
        if (this.currentTimeEl) {
          this.currentTimeEl.textContent = this.formatTime(seekTime);
        }
        if (this.currentAudioMode === 'native' || this.currentTrack?.type === 'suno' || this.currentTrack?.type === 'local') {
          if (this.nativeAudio) this.nativeAudio.currentTime = seekTime;
        } else {
          if (window.ytPlayer) window.ytPlayer.seekTo(seekTime);
        }
      });
    }

    // Volume Control Popover & Sliders (klik ikon volume untuk buka panel kontrol, bukan langsung mute)
    const setPopoverOpen = (open) => {
      if (!this.volumePopover) return;
      this.volumePopover.classList.toggle('open', open);
      this.volumePopover.setAttribute('aria-hidden', open ? 'false' : 'true');
    };

    if (this.volumeBtn) {
      this.volumeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.volumePopover) {
          setPopoverOpen(!this.volumePopover.classList.contains('open'));
        } else {
          this.toggleMute();
        }
      });
    }

    const bindVolumeSlider = (sliderEl) => {
      if (!sliderEl) return;
      sliderEl.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.setVolumeLevel(val / 100);
      });
      sliderEl.style.setProperty('--vol-pct', `${sliderEl.value}%`);
    };
    bindVolumeSlider(this.volumeSlider);
    bindVolumeSlider(this.volumePopoverSlider);

    const stepVolume = (deltaPct) => {
      const currentPct = parseFloat(this.volumeSlider ? this.volumeSlider.value : 100) || 0;
      const nextPct = Math.max(0, Math.min(100, currentPct + deltaPct));
      if (nextPct > 0) this.lastVolume = nextPct / 100;
      this.setVolumeLevel(nextPct / 100);
    };

    const btnVolDown = document.getElementById('btn-volume-down');
    const btnVolUp = document.getElementById('btn-volume-up');
    if (btnVolDown) btnVolDown.addEventListener('click', () => stepVolume(-5));
    if (btnVolUp) btnVolUp.addEventListener('click', () => stepVolume(5));
    if (this.volumePopoverMuteBtn) {
      this.volumePopoverMuteBtn.addEventListener('click', () => this.toggleMute());
    }

    if (this.volumeGroup) {
      this.volumeGroup.addEventListener('wheel', (e) => {
        e.preventDefault();
        stepVolume(e.deltaY < 0 ? 5 : -5);
      }, { passive: false });
    }

    document.addEventListener('click', (e) => {
      if (this.volumePopover && this.volumePopover.classList.contains('open')) {
        if (this.volumeGroup && !this.volumeGroup.contains(e.target)) {
          setPopoverOpen(false);
        }
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    });

    // Favorite Button in Player Bar
    const favBtn = document.getElementById('player-fav-btn');
    if (favBtn) {
      favBtn.addEventListener('click', (e) => {
        if (this.currentTrack) {
          this.toggleFavorite(this.currentTrack, e);
        }
      });
    }

    // Modal Triggers
    const topConnectBtn = document.getElementById('btn-top-connect');
    const closeConnectBtn = document.getElementById('btn-close-connect');
    const connectModal = document.getElementById('modal-connect');

    if (topConnectBtn && connectModal) {
      topConnectBtn.addEventListener('click', () => connectModal.classList.add('active'));
    }
    if (closeConnectBtn && connectModal) {
      closeConnectBtn.addEventListener('click', () => connectModal.classList.remove('active'));
    }

    const aboutVersionEl = document.getElementById('about-app-version');
    if (aboutVersionEl) {
      fetch('/version.json?_t=' + Date.now())
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          if (!data) return;
          const isNativeAndroid = !!(window.AuraSoundAndroid || (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()));
          const ver = isNativeAndroid
            ? (data.android && data.android.versionName)
            : (data.desktop && data.desktop.version) || data.version;
          if (ver) aboutVersionEl.textContent = 'v' + String(ver).replace(/^v/i, '');
        })
        .catch(() => {});
    }

    // Studio Cinema Fullscreen Modal Triggers
    if (this.btnOpenCinema) {
      this.btnOpenCinema.addEventListener('click', () => this.openStudioCinema());
    }
    const playerTrackInfo = document.querySelector('.player-track-info');
    if (playerTrackInfo) {
      playerTrackInfo.addEventListener('click', () => this.openStudioCinema());
    }
    const playerThumbWrapEl = document.getElementById('player-thumb-wrap');
    if (playerThumbWrapEl) {
      playerThumbWrapEl.addEventListener('click', () => this.openStudioCinema());
    }
    if (this.btnCloseCinema) {
      this.btnCloseCinema.addEventListener('click', () => this.closeStudioCinema());
    }

    // Visualizer Visibility Toggle (Visualizer vs Fullscreen Karaoke)
    if (this.btnToggleCinemaVis) {
      this.btnToggleCinemaVis.addEventListener('click', () => this.toggleCinemaVisualizer());
    }

    // Romaji / Pinyin Visibility Toggle (Cinema Lyrics)
    if (this.btnToggleRomaji) {
      this.btnToggleRomaji.addEventListener('click', () => this.toggleRomaji());
    }

    // Lyrics Text Size Zoom Controls (S / M / L / XL / TV for Laptop & Mobile)
    if (this.btnLyricsSizeDown) {
      this.btnLyricsSizeDown.addEventListener('click', () => this.stepCinemaLyricsSize(-1));
    }
    if (this.btnLyricsSizeUp) {
      this.btnLyricsSizeUp.addEventListener('click', () => this.stepCinemaLyricsSize(1));
    }
    if (this.btnLyricsSizeCycle) {
      this.btnLyricsSizeCycle.addEventListener('click', () => this.cycleCinemaLyricsSize());
    }
    if (this.btnAmbientSizeDown) {
      this.btnAmbientSizeDown.addEventListener('click', () => this.stepCinemaLyricsSize(-1));
    }
    if (this.btnAmbientSizeUp) {
      this.btnAmbientSizeUp.addEventListener('click', () => this.stepCinemaLyricsSize(1));
    }
    if (this.btnAmbientSizeCycle) {
      this.btnAmbientSizeCycle.addEventListener('click', () => this.cycleCinemaLyricsSize());
    }
    this.applyCinemaLyricsSizeUI(false);

    // Motion Lyrics Mode Toggle & Style Picker (Cinema)
    if (this.btnToggleCinemaMotion) {
      this.btnToggleCinemaMotion.addEventListener('click', () => this.toggleCinemaMotionMode());
    }
    if (this.btnMotionStageExpand) {
      this.btnMotionStageExpand.addEventListener('click', () => this.toggleMotionFullStage());
    }
    document.querySelectorAll('.motion-style-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        const styleId = pill.getAttribute('data-motion-style');
        if (styleId) this.setCinemaMotionStyle(styleId);
      });
    });
    window.addEventListener('resize', () => {
      if (this.isCinemaMotionMode && this.motionLyricsEngine) {
        this.motionLyricsEngine.resizeCanvas();
        this.motionLyricsEngine.render(this.getCurrentPlaybackTime(), this.activeLyricIdx, {
          showRomaji: this.isRomajiEnabled
        });
      }
      if (this.isCinemaAmbientMode) {
        if (window.innerWidth <= 768) {
          this.applyCinemaMotionUI();
        } else if (this.ambientStageEngine) {
          this.ambientStageEngine.resizeCanvases();
        }
      }
    });

    // Cinema Ambient Stage Mode Controls (Desktop Only)
    if (this.btnToggleCinemaAmbient) {
      this.btnToggleCinemaAmbient.addEventListener('click', () => this.toggleCinemaAmbientMode(true));
    }
    if (this.btnExitCinemaAmbient) {
      this.btnExitCinemaAmbient.addEventListener('click', () => this.toggleCinemaAmbientMode(false));
    }
    if (this.btnAmbientToMotion) {
      this.btnAmbientToMotion.addEventListener('click', () => {
        this.isCinemaAmbientMode = false;
        try { localStorage.setItem('aurasound_cinema_ambient_mode', 'false'); } catch (e) {}
        this.isCinemaMotionMode = true;
        try { localStorage.setItem('aurasound_cinema_motion_mode', 'true'); } catch (e) {}
        this.applyCinemaMotionUI();
        if (this.motionLyricsEngine) {
          this.motionLyricsEngine.setTrack(this.currentTrack, this.currentLyricsData);
          if (this.isPlaying && !this._lyricsSyncRaf && !this._isAppInBackground) {
            this.startLyricsSyncLoop();
          }
          requestAnimationFrame(() => {
            if (!this.motionLyricsEngine) return;
            this.motionLyricsEngine.resizeCanvas();
            this.updateActiveLyricsLine(this.getCurrentPlaybackTime());
          });
        }
      });
    }
    document.querySelectorAll('[data-amb-lyric]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-amb-lyric');
        if (id && this.ambientStageEngine) {
          this.ambientStageEngine.setLyricStyle(id);
          this.syncAmbientControlPills();
        }
      });
    });
    document.querySelectorAll('[data-amb-viz]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-amb-viz');
        if (id && this.ambientStageEngine) {
          this.ambientStageEngine.setVizStyle(id);
          this.syncAmbientControlPills();
        }
      });
    });
    document.querySelectorAll('[data-amb-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-amb-theme');
        if (id && this.ambientStageEngine) {
          this.ambientStageEngine.setTheme(id);
          this.syncAmbientControlPills();
        }
      });
    });
    if (this.btnAmbientClockToggle) {
      this.btnAmbientClockToggle.addEventListener('click', () => {
        if (this.ambientStageEngine) {
          this.ambientStageEngine.toggleClock();
          this.syncAmbientControlPills();
        }
      });
    }
    if (this.btnAmbientEdgeToggle) {
      this.btnAmbientEdgeToggle.addEventListener('click', () => {
        if (this.ambientStageEngine) {
          this.ambientStageEngine.toggleEdgeGlow();
          this.syncAmbientControlPills();
        }
      });
    }
    if (this.btnAmbientRomajiToggle) {
      this.btnAmbientRomajiToggle.addEventListener('click', () => this.toggleRomaji());
    }

    if (this.btnLyricsRefresh) {
      this.btnLyricsRefresh.addEventListener('click', () => {
        if (this.currentTrack) {
          delete this.currentTrack._parsedLyrics;
          delete this.currentTrack._cachedForTrackId;
          this.renderCinemaLyrics(this.currentTrack, null, true);
        }
      });
    }

    // Visualizer Mode Switchers (Cinema)
    document.querySelectorAll('.vis-mode-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('.vis-mode-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        const mode = chip.getAttribute('data-vismode') || 'spectrum';
        if (window.audioEngine) window.audioEngine.setCinemaVisMode(mode);
      });
    });

    if (this.cinemaVisCanvas) {
      this.cinemaVisCanvas.addEventListener('click', () => {
        if (window.audioEngine) {
          const newMode = window.audioEngine.cycleCinemaVisMode();
          document.querySelectorAll('.vis-mode-chip').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-vismode') === newMode);
          });
        }
      });
    }

    // Cinema Dock Playback Controls
    const cinemaShuffle = document.getElementById('cinema-btn-shuffle');
    if (cinemaShuffle) {
      cinemaShuffle.addEventListener('click', () => {
        this.toggleShuffle();
        cinemaShuffle.classList.toggle('active', this.isShuffle);
      });
    }
    if (this.cinemaBtnPlay) {
      this.cinemaBtnPlay.addEventListener('click', () => this.togglePlay());
    }
    if (this.cinemaBtnPrev) {
      this.cinemaBtnPrev.addEventListener('click', () => this.playPrev());
    }
    if (this.cinemaBtnNext) {
      this.cinemaBtnNext.addEventListener('click', () => this.playNext());
    }
    if (this.cinemaRepeatBtn) {
      this.cinemaRepeatBtn.addEventListener('click', () => this.toggleRepeat());
    }
    if (this.cinemaBtnFav) {
      this.cinemaBtnFav.addEventListener('click', (e) => {
        if (this.currentTrack) {
          this.toggleFavorite(this.currentTrack, e);
        }
      });
    }

    // Cinema Progress Bar scrubbing
    if (this.cinemaProgressBar) {
      this.cinemaProgressBar.addEventListener('input', (e) => {
        const seekTime = parseFloat(e.target.value);
        const max = parseFloat(this.cinemaProgressBar.max) || 1;
        const pct = Math.min(100, Math.max(0, (seekTime / max) * 100));
        this.cinemaProgressBar.style.setProperty('--seek-pct', `${pct.toFixed(2)}%`);
        if (this.cinemaTimeCurrent) {
          this.cinemaTimeCurrent.textContent = this.formatTime(seekTime);
        }
        if (this.progressBar) {
          this.progressBar.value = seekTime;
          this.progressBar.style.setProperty('--seek-pct', `${pct.toFixed(2)}%`);
        }
        if (this.currentTimeEl) {
          this.currentTimeEl.textContent = this.formatTime(seekTime);
        }
        if (this.currentAudioMode === 'native' || this.currentTrack?.type === 'suno' || this.currentTrack?.type === 'local') {
          if (this.nativeAudio) this.nativeAudio.currentTime = seekTime;
        } else {
          if (window.ytPlayer) window.ytPlayer.seekTo(seekTime);
        }
      });
    }

    // Interactive Sing-Along Lyrics Click-to-Seek & Touch Awareness
    if (this.cinemaLyricsStream) {
      this.cinemaLyricsStream.addEventListener('click', (e) => {
        this._userIsScrollingCinema = false;
        const line = e.target.closest('.cinema-lyric-line');
        if (!line) return;
        const timeSec = parseFloat(line.getAttribute('data-time'));
        if (!isNaN(timeSec)) {
          this.seekToTimestamp(timeSec);
        }
      });

      const onUserScrollStart = () => {
        this._userIsScrollingCinema = true;
        if (this._userScrollCinemaTimeout) clearTimeout(this._userScrollCinemaTimeout);
        this._userScrollCinemaTimeout = setTimeout(() => {
          this._userIsScrollingCinema = false;
        }, 3000);
      };

      this.cinemaLyricsStream.addEventListener('touchstart', onUserScrollStart, { passive: true });
      this.cinemaLyricsStream.addEventListener('wheel', onUserScrollStart, { passive: true });
    }

    if (this.braccatoLyricsEl) {
      if (this.braccatoLyricsEl.theme !== AURASOUND_BETTER_LYRICS_THEME) {
        this.braccatoLyricsEl.theme = AURASOUND_BETTER_LYRICS_THEME;
      }
      this.braccatoLyricsEl.addEventListener('braccato:line-click', (e) => {
        if (e && e.detail && typeof e.detail.timeS === 'number') {
          this.seekToTimestamp(e.detail.timeS);
        }
      });
    }

    // Keyboard shortcuts for Studio Cinema (Escape to close)
    window.addEventListener('keydown', (e) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) return;

      if (this.cinemaModal && this.cinemaModal.classList.contains('active')) {
        if (e.key === 'Escape') {
          this.closeStudioCinema();
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !this.isCinemaMotionMode) {
          if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            this.stepCinemaLyricsSize(1);
          } else if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            this.stepCinemaLyricsSize(-1);
          } else if (e.key === '0') {
            e.preventDefault();
            this.setCinemaLyricsSize('m');
          }
        }
      }
    });

    // Android hardware/gesture back button handler to gracefully close Studio Cinema
    window.addEventListener('popstate', (e) => {
      if (this.cinemaModal && this.cinemaModal.classList.contains('active')) {
        this.closeStudioCinema(true);
      }
    });

    // Initialize rich micro-animations & parallax
    this.initInteractiveInteractions();

    // YouTube Music Mood Filter Chips + Smooth Horizontal Scroll (Drag, Wheel & Arrows)
    const chipsContainer = document.getElementById('ytm-mood-chips');
    const chipsPrevBtn = document.getElementById('btn-chips-prev');
    const chipsNextBtn = document.getElementById('btn-chips-next');
    let suppressChipClick = false;

    const updateChipsNav = () => {
      if (!chipsContainer) return;
      const maxScroll = Math.max(0, chipsContainer.scrollWidth - chipsContainer.clientWidth);
      if (chipsPrevBtn) {
        chipsPrevBtn.classList.toggle('is-hidden', chipsContainer.scrollLeft <= 6);
      }
      if (chipsNextBtn) {
        chipsNextBtn.classList.toggle('is-hidden', maxScroll <= 6 || chipsContainer.scrollLeft >= maxScroll - 6);
      }
    };

    if (chipsContainer) {
      let isPointerDown = false;
      let startX = 0;
      let startScrollLeft = 0;
      let hasDragged = false;

      chipsContainer.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        isPointerDown = true;
        hasDragged = false;
        startX = e.clientX;
        startScrollLeft = chipsContainer.scrollLeft;
      });

      window.addEventListener('mousemove', (e) => {
        if (!isPointerDown) return;
        const dx = e.clientX - startX;
        if (!hasDragged && Math.abs(dx) > 5) {
          hasDragged = true;
          chipsContainer.classList.add('is-dragging');
        }
        if (hasDragged) {
          chipsContainer.scrollLeft = startScrollLeft - dx;
        }
      });

      const endChipDrag = () => {
        if (!isPointerDown) return;
        isPointerDown = false;
        chipsContainer.classList.remove('is-dragging');
        if (hasDragged) {
          suppressChipClick = true;
          setTimeout(() => { suppressChipClick = false; }, 60);
        }
      };
      window.addEventListener('mouseup', endChipDrag);
      window.addEventListener('blur', endChipDrag);

      chipsContainer.addEventListener('wheel', (e) => {
        if (chipsContainer.scrollWidth <= chipsContainer.clientWidth) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          chipsContainer.scrollLeft += e.deltaY;
        }
      }, { passive: false });

      chipsContainer.addEventListener('scroll', updateChipsNav, { passive: true });
      window.addEventListener('resize', updateChipsNav, { passive: true });

      if (chipsPrevBtn) {
        chipsPrevBtn.addEventListener('click', () => {
          chipsContainer.scrollBy({ left: -260, behavior: 'smooth' });
        });
      }
      if (chipsNextBtn) {
        chipsNextBtn.addEventListener('click', () => {
          chipsContainer.scrollBy({ left: 260, behavior: 'smooth' });
        });
      }

      requestAnimationFrame(updateChipsNav);
      setTimeout(updateChipsNav, 150);
    }

    document.querySelectorAll('.ytm-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        if (suppressChipClick) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        document.querySelectorAll('.ytm-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        try {
          chip.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
        } catch (_) {}
        const mood = chip.getAttribute('data-mood') || 'all';
        this.loadYTMHome(mood);
      });
    });

    // Equalizer Drawer Toggle
    const eqBtn = document.getElementById('btn-toggle-eq');
    const eqDrawer = document.getElementById('eq-drawer');
    const closeEqBtn = document.getElementById('btn-close-eq');

    if (eqBtn && eqDrawer) {
      eqBtn.addEventListener('click', () => {
        const isActive = eqDrawer.classList.toggle('active');
        if (isActive && window.audioEngine) {
          // Sync curve canvas size & render
          const canvas = document.getElementById('eq-curve-canvas');
          if (canvas) {
            const rect = canvas.getBoundingClientRect();
            if (rect.width > 50) {
              canvas.width = rect.width * (window.devicePixelRatio || 1);
              canvas.height = (rect.height || 75) * (window.devicePixelRatio || 1);
            }
          }
          window.audioEngine.drawEqCurve();
          this.updateEqStatusBanner();
        }
        if (window.audioEngine) {
          window.audioEngine.syncOrbitRadarLoop();
        }
      });
    }
    if (closeEqBtn && eqDrawer) {
      closeEqBtn.addEventListener('click', () => {
        eqDrawer.classList.remove('active');
        if (window.audioEngine) window.audioEngine.syncOrbitRadarLoop();
      });
    }

    // EQ Preset Buttons
    document.querySelectorAll('.preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const preset = btn.getAttribute('data-preset');
        window.audioEngine.applyPreset(preset);
        this.showToast(`Preset "${btn.textContent.trim()}" diaktifkan!`, 'info');
      });
    });

    // Bass Boost Slider
    const bassSlider = document.getElementById('bass-boost-slider');
    if (bassSlider) {
      bassSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        window.audioEngine.setBassBoost(val);
        const label = document.getElementById('bass-boost-val');
        if (label) label.textContent = `+${val} dB`;
      });
    }

    // 3D Spatial Soundstage Slider
    const spatialSlider = document.getElementById('spatial-width-slider');
    if (spatialSlider) {
      spatialSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        const widthMult = val / 100;
        window.audioEngine.setSpatialWidth(widthMult);
        const label = document.getElementById('spatial-width-val');
        if (label) {
          label.textContent = val === 100 ? '100%' : (val > 100 ? `${val}% 3D` : `${val}% Mono`);
        }
      });
    }

    // Live DSP Audio Tester Button
    const testDspBtn = document.getElementById('btn-test-dsp');
    if (testDspBtn) {
      testDspBtn.addEventListener('click', () => {
        if (this.isDspTesting) {
          this.stopDspTest();
        } else {
          this.startDspTest();
        }
      });
    }

    // Studio Cinema Equalizer Toggle & Controls
    const cinemaEqDrawer = document.getElementById('cinema-eq-drawer');
    const btnCinemaOpenDsp = document.getElementById('btn-cinema-open-dsp');
    if (btnCinemaOpenDsp) {
      try { btnCinemaOpenDsp.remove(); } catch (e) {}
    }
    const btnCinemaEq = document.getElementById('cinema-btn-eq');
    const btnCloseCinemaEq = document.getElementById('btn-close-cinema-eq');

    const toggleCinemaEq = () => {
      if (!cinemaEqDrawer) return;
      const isActive = cinemaEqDrawer.classList.toggle('active');
      if (isActive) {
        if (window.audioEngine) {
          const canvas = document.getElementById('cinema-eq-curve-canvas');
          if (canvas) {
            const rect = canvas.getBoundingClientRect();
            if (rect.width > 50) {
              canvas.width = rect.width * (window.devicePixelRatio || 1);
              canvas.height = (rect.height || 75) * (window.devicePixelRatio || 1);
            }
          }
          window.audioEngine.drawEqCurve();
        }
      }
      if (window.audioEngine) {
        window.audioEngine.syncOrbitRadarLoop();
      }
    };

    if (btnCinemaOpenDsp) {
      btnCinemaOpenDsp.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleCinemaEq();
      });
    }

    if (btnCinemaEq) {
      btnCinemaEq.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleCinemaEq();
      });
    }

    if (btnCloseCinemaEq) {
      btnCloseCinemaEq.addEventListener('click', (e) => {
        e.stopPropagation();
        if (cinemaEqDrawer) cinemaEqDrawer.classList.remove('active');
        if (window.audioEngine) window.audioEngine.syncOrbitRadarLoop();
      });
    }

    // Studio Cinema EQ Preset Buttons
    document.querySelectorAll('.cinema-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const preset = btn.getAttribute('data-preset');
        if (window.audioEngine) {
          window.audioEngine.applyPreset(preset);
          this.showToast(`Preset "${btn.textContent.trim()}" diaktifkan! 🎧`, 'info');
        }
      });
    });

    // Studio Cinema Bass Boost Slider
    const cinemaBassSlider = document.getElementById('cinema-bass-boost-slider');
    if (cinemaBassSlider) {
      cinemaBassSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (window.audioEngine) {
          window.audioEngine.setBassBoost(val);
        }
      });
    }

    // Studio Cinema 3D Spatial Soundstage Slider
    const cinemaSpatialSlider = document.getElementById('cinema-spatial-width-slider');
    if (cinemaSpatialSlider) {
      cinemaSpatialSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (window.audioEngine) {
          window.audioEngine.setSpatialWidth(val / 100);
        }
      });
    }

    // Studio Cinema 10-Band Sliders
    for (let idx = 0; idx < 10; idx++) {
      const slider = document.getElementById(`cinema-eq-slider-${idx}`);
      if (slider) {
        slider.addEventListener('input', (e) => {
          if (window.audioEngine) {
            window.audioEngine.setBandGain(idx, parseFloat(e.target.value));
          }
        });
      }
    }

    // Spatial Orbit Audio (8D / 10D / 16D) Controls & Desktop Interactive Radar
    if (window.audioEngine) {
      if (window.audioEngine.isMobile && document.body) {
        document.body.classList.add('orbit-no-visual');
      }

      document.querySelectorAll('.orbit-mode-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const mode = btn.getAttribute('data-orbit-mode') || 'off';
          window.audioEngine.setOrbitMode(mode);
          if (mode !== 'off') {
            this.showToast(`🎧 Mode ${mode.toUpperCase()} Orbit aktif (disarankan pakai headphone)`, 'info');
          } else {
            this.showToast('Spatial Orbit dimatikan', 'info');
          }
        });
      });

      document.querySelectorAll('.orbit-speed-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const speed = btn.getAttribute('data-orbit-speed') || 'normal';
          window.audioEngine.setOrbitSpeed(speed);
        });
      });

      ['eq-orbit-auto-btn', 'cinema-orbit-auto-btn'].forEach(id => {
        const autoBtn = document.getElementById(id);
        if (autoBtn) {
          autoBtn.addEventListener('click', () => {
            window.audioEngine.resumeAutoOrbit();
          });
        }
      });

      if (!window.audioEngine.isMobile) {
        const bindOrbitRadarDrag = (canvasEl) => {
          if (!canvasEl) return;
          let dragging = false;
          const updatePosFromEvent = (e) => {
            const rect = canvasEl.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const radius = (rect.width * 0.41) * 0.88;
            const nx = (e.clientX - (rect.left + rect.width * 0.5)) / radius;
            const nz = (e.clientY - (rect.top + rect.height * 0.5)) / radius;
            window.audioEngine.setOrbitManualPosition(nx, nz);
          };
          canvasEl.addEventListener('pointerdown', (e) => {
            dragging = true;
            try { canvasEl.setPointerCapture(e.pointerId); } catch (_) {}
            updatePosFromEvent(e);
          });
          canvasEl.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            updatePosFromEvent(e);
          });
          const endDrag = (e) => {
            if (!dragging) return;
            dragging = false;
            try { canvasEl.releasePointerCapture(e.pointerId); } catch (_) {}
          };
          canvasEl.addEventListener('pointerup', endDrag);
          canvasEl.addEventListener('pointercancel', endDrag);
        };

        bindOrbitRadarDrag(document.getElementById('eq-orbit-radar'));
        bindOrbitRadarDrag(document.getElementById('cinema-orbit-radar'));

        if (typeof MutationObserver !== 'undefined') {
          const drawerObserver = new MutationObserver(() => {
            window.audioEngine.syncOrbitRadarLoop();
          });
          [eqDrawer, cinemaEqDrawer].forEach(d => {
            if (d) drawerObserver.observe(d, { attributes: true, attributeFilter: ['class'] });
          });
        }
      }

      window.audioEngine.syncOrbitUi();
    }

    // Segmented Tab Switching inside EQ Drawers (Equalizer vs Spatial 8D/10D/16D)
    document.querySelectorAll('.eq-seg-tab').forEach(tabBtn => {
      tabBtn.addEventListener('click', () => {
        const drawerKey = tabBtn.getAttribute('data-eq-drawer');
        const targetTab = tabBtn.getAttribute('data-eq-tab');
        if (!drawerKey || !targetTab) return;

        document.querySelectorAll(`.eq-seg-tab[data-eq-drawer="${drawerKey}"]`).forEach(btn => {
          const isMatch = btn === tabBtn;
          btn.classList.toggle('active', isMatch);
          btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
        });

        document.querySelectorAll(`.eq-tab-pane[data-eq-drawer="${drawerKey}"]`).forEach(pane => {
          pane.classList.toggle('active', pane.getAttribute('data-eq-pane') === targetTab);
        });

        if (window.audioEngine) {
          if (targetTab === 'eq') {
            window.audioEngine.drawEqCurve();
          }
          window.audioEngine.syncOrbitRadarLoop();
        }
      });
    });

    // Suno AI Form submission
    const sunoForm = document.getElementById('suno-form');
    if (sunoForm) {
      sunoForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const title = document.getElementById('suno-title').value.trim();
        const tags = document.getElementById('suno-tags').value.trim();
        const prompt = document.getElementById('suno-prompt').value.trim();
        const instrumental = document.getElementById('suno-instrumental').checked;

        window.sunoStudio.generateSong({
          title,
          tags,
          prompt,
          make_instrumental: instrumental,
          model: 'v6-mini'
        });
      });
    }

    // Quick tag chips in Suno AI
    document.querySelectorAll('.tag-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const tag = chip.getAttribute('data-tag');
        const tagsInput = document.getElementById('suno-tags');
        if (tagsInput) {
          if (tagsInput.value.length > 0 && !tagsInput.value.includes(tag)) {
            tagsInput.value += `, ${tag}`;
          } else if (!tagsInput.value.includes(tag)) {
            tagsInput.value = tag;
          }
        }
      });
    });

    // Playlist Import Form
    const formImportPl = document.getElementById('form-import-playlist');
    if (formImportPl) {
      formImportPl.addEventListener('submit', (e) => {
        e.preventDefault();
        const url = document.getElementById('input-playlist-url').value.trim();
        if (url) {
          this.importPlaylist(url);
        }
      });
    }

    // Playlist Create Form
    const formCreatePl = document.getElementById('form-create-playlist');
    if (formCreatePl) {
      formCreatePl.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('input-playlist-name').value.trim();
        if (name) {
          this.createCustomPlaylist(name);
        }
      });
    }

    // Modal Profile Settings
    const modalProfile = document.getElementById('modal-profile');
    const closeProfileBtn = document.getElementById('btn-close-profile');
    const avatarTrigger = document.getElementById('profile-avatar-trigger');
    const btnTriggerAvatar = document.getElementById('btn-trigger-avatar-file');
    const avatarInput = document.getElementById('profile-avatar-input');
    const pillId = document.getElementById('lang-pill-id');
    const pillEn = document.getElementById('lang-pill-en');
    const radioId = document.querySelector('input[name="app-language"][value="id"]');
    const radioEn = document.querySelector('input[name="app-language"][value="en"]');
    const formProfile = document.getElementById('form-profile');

    const saveCurrentProfile = () => {
      const nameInput = document.getElementById('profile-input-name');
      const newName = (nameInput && nameInput.value.trim()) || 'User';
      const selectedRadio = document.querySelector('input[name="app-language"]:checked');
      const newLang = selectedRadio ? selectedRadio.value : (this.userProfile?.lang || 'id');

      this.userProfile.name = newName;
      this.userProfile.lang = newLang;
      if (this.tempAvatarDataUrl) {
        this.userProfile.avatar = this.tempAvatarDataUrl;
        this.tempAvatarDataUrl = null;
      }

      if (this.currentUser) {
        this.currentUser.name = newName;
        this.currentUser.avatar = this.userProfile.avatar;
        try {
          localStorage.setItem('aurasound_google_user', JSON.stringify(this.currentUser));
        } catch (e) {}
      }

      try {
        localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile));
      } catch (err) {
        console.warn('Failed to save user profile:', err);
      }

      // Permanent native backup on Android APK so profile never resets on WebView update/clear
      if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.saveUserProfileBackup === 'function') {
        try {
          window.AuraSoundAndroid.saveUserProfileBackup(JSON.stringify({
            name: this.userProfile.name,
            avatar: this.userProfile.avatar,
            lang: this.userProfile.lang,
            updatedAt: Date.now()
          }));
        } catch (_) {}
      }

      // Persist to Server Database
      try {
        const userKey = this.getUserKey();
        fetch('/api/user/profile', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-email': this.currentUser?.email || '',
            'x-user-id': userKey,
            'x-device-id': userKey
          },
          body: JSON.stringify({
            name: newName,
            avatar: this.userProfile.avatar,
            lang: newLang,
            userKey
          })
        }).then(async (res) => {
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          return res.json();
        }).then(data => {
          if (data && data.success && data.user && data.user.avatar) {
            const isDesktop = Boolean(window.electronAPI && window.electronAPI.isElectron);
            const serverAv = String(data.user.avatar);
            const localIsData = this.userProfile?.avatar && String(this.userProfile.avatar).startsWith('data:image/');
            // On mobile/web (Vercel serverless), keep compact local data:image/ URL instead of ephemeral /tmp /api/user/avatar
            if (isDesktop || !(localIsData && serverAv.includes('/api/user/avatar'))) {
              this.userProfile.avatar = serverAv;
              if (this.currentUser) {
                this.currentUser.avatar = serverAv;
                try { localStorage.setItem('aurasound_google_user', JSON.stringify(this.currentUser)); } catch (e) {}
              }
              try { localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile)); } catch (e) {}
              this.syncProfileUI();
              this.syncGoogleUI();
            }
          }
        }).catch(err => {
          console.warn('Save profile to DB warning:', err);
        });
      } catch (e) {}

      this.syncProfileUI();
      this.syncGoogleUI();
      this.applyLanguage(newLang, true);

      // Instantly update any greeting titles currently in DOM
      const heroTitleGlow = document.querySelector('.aura-title-glow');
      if (heroTitleGlow) {
        heroTitleGlow.textContent = newName;
      }
      if (this.activeTab === 'home' || !this.activeTab) {
        if (typeof this.renderHomeForSkippedUser === 'function') {
          this.renderHomeForSkippedUser();
        } else if (this.cachedSections) {
          this.renderYTMFullHome(this.cachedSections, this.cachedUser);
        }
      }

      if (modalProfile) modalProfile.classList.remove('active');
      this.showToast(newLang === 'en' ? `Profile saved: ${newName}! ✅` : `Profil tersimpan: ${newName}! ✅`, 'success');
    };

    const closeProfileModalOrSave = () => {
      const nameInput = document.getElementById('profile-input-name');
      const hasNameChange = Boolean(nameInput && nameInput.value.trim() && nameInput.value.trim() !== this.userProfile.name);
      const hasPhotoChange = Boolean(this.tempAvatarDataUrl);
      if (hasNameChange || hasPhotoChange) {
        saveCurrentProfile();
      } else {
        if (modalProfile) modalProfile.classList.remove('active');
        this.tempAvatarDataUrl = null;
      }
    };

    if (closeProfileBtn && modalProfile) {
      closeProfileBtn.addEventListener('click', closeProfileModalOrSave);
    }

    if (modalProfile) {
      modalProfile.addEventListener('click', (e) => {
        if (e.target === modalProfile) {
          closeProfileModalOrSave();
        }
      });
    }

    if (avatarInput) {
      const openAvatarPicker = (e) => {
        e.preventDefault();
        e.stopPropagation();
        avatarInput.click();
      };
      if (avatarTrigger) avatarTrigger.addEventListener('click', openAvatarPicker);
      if (btnTriggerAvatar) btnTriggerAvatar.addEventListener('click', openAvatarPicker);

      avatarInput.addEventListener('change', async (e) => {
        const inputEl = e.target;
        const file = inputEl.files && inputEl.files[0];
        if (!file) return;

        const isEn = this.userProfile?.lang === 'en';
        const isImageMime = !file.type || file.type.startsWith('image/') || file.type === 'application/octet-stream';
        const isImageExt = !file.name || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(file.name) || !file.name.includes('.');
        if (!isImageMime && !isImageExt) {
          inputEl.value = '';
          this.showToast(isEn ? 'Please choose a valid image file' : 'Silakan pilih file gambar yang valid', 'error');
          return;
        }
        if (file.size > 20 * 1024 * 1024) {
          inputEl.value = '';
          this.showToast(isEn ? 'Image size is too large (max 20MB)' : 'Ukuran foto terlalu besar (maksimal 20MB)', 'error');
          return;
        }
        try {
          const dataUrl = await this.compressAvatarImage(file, 320);
          this.tempAvatarDataUrl = dataUrl;
          const previewImg = document.getElementById('profile-preview-img');
          if (previewImg) previewImg.src = dataUrl;
          this.showToast(isEn ? 'Photo selected — click Save Changes to apply' : 'Foto dipilih — klik Simpan Perubahan untuk menerapkan', 'info');
        } catch (err) {
          console.error('Avatar load error:', err);
          this.showToast(isEn ? 'Failed to load selected image' : 'Gagal memuat foto yang dipilih', 'error');
        } finally {
          // Reset value AFTER reading so mobile WebView doesn't invalidate the File handle prematurely
          inputEl.value = '';
        }
      });
    }

    const setLanguageLive = (targetLang) => {
      if (!this.userProfile) {
        this.userProfile = { name: 'User', avatar: '/images/avatar.jpg', lang: 'id' };
      }
      this.userProfile.lang = targetLang;
      if (radioId) radioId.checked = (targetLang === 'id');
      if (radioEn) radioEn.checked = (targetLang === 'en');
      if (pillId) pillId.classList.toggle('active', targetLang === 'id');
      if (pillEn) pillEn.classList.toggle('active', targetLang === 'en');

      try {
        localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile));
      } catch (e) {}

      // Persist to server database
      try {
        const userKey = this.getUserKey();
        fetch('/api/user/profile', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-email': this.currentUser?.email || '',
            'x-user-id': userKey,
            'x-device-id': userKey
          },
          body: JSON.stringify({
            name: this.userProfile.name,
            avatar: this.userProfile.avatar,
            lang: targetLang,
            userKey
          })
        }).catch(() => {});
      } catch (e) {}

      this.applyLanguage(targetLang, true);
      this.showToast(targetLang === 'en' ? 'Language switched to English 🇬🇧' : 'Bahasa dialihkan ke Indonesia 🇮🇩', 'info');
    };

    this.setLanguageLive = setLanguageLive;

    if (pillId) {
      pillId.addEventListener('click', (e) => {
        e.preventDefault();
        setLanguageLive('id');
      });
    }

    if (pillEn) {
      pillEn.addEventListener('click', (e) => {
        e.preventDefault();
        setLanguageLive('en');
      });
    }

    if (radioId) {
      radioId.addEventListener('change', () => {
        if (radioId.checked) setLanguageLive('id');
      });
    }

    if (radioEn) {
      radioEn.addEventListener('change', () => {
        if (radioEn.checked) setLanguageLive('en');
      });
    }

    if (formProfile) {
      formProfile.addEventListener('submit', (e) => {
        e.preventDefault();
        saveCurrentProfile();
      });
    }
  }

  initInteractiveInteractions() {
    // On mobile touch devices, disable mousemove parallax and 3D card tilt to conserve GPU/battery and maintain 120 FPS
    if (('ontouchstart' in window) || window.innerWidth <= 768) {
      return;
    }

    // 1. Fluid Ambient Aurora Mesh Cursor Parallax on Beranda
    const ambientMeshEl = document.getElementById('aura-ambient-mesh');
    const cinemaModalEl = this.cinemaModal;
    let mouseMoveRaf = null;
    window.addEventListener('mousemove', (e) => {
      if (!ambientMeshEl || mouseMoveRaf || (cinemaModalEl && cinemaModalEl.classList.contains('active'))) return;
      mouseMoveRaf = requestAnimationFrame(() => {
        const xPct = (e.clientX / window.innerWidth) * 100;
        const yPct = (e.clientY / window.innerHeight) * 100;
        ambientMeshEl.style.setProperty('--mouse-x', `${xPct.toFixed(1)}%`);
        ambientMeshEl.style.setProperty('--mouse-y', `${yPct.toFixed(1)}%`);
        mouseMoveRaf = null;
      });
    }, { passive: true });

    // 2. Interactive 3D Card Tilt with Specular Dynamic Reflection
    const cardSelectors = '.aura-spotlight-card, .aura-bento-card, .aura-vinyl-card, .aura-cinema-card, .aura-mix-modern-card, .aura-resonance-tile, .modern-card, .quick-card, .explore-genre-card';
    let currentTiltedCard = null;
    let currentTiltedRect = null;
    let tiltRaf = null;
    let isScrollingView = false;
    let scrollPauseTimer = null;

    const viewsContainer = document.querySelector('.views-container');
    if (viewsContainer) {
      viewsContainer.addEventListener('scroll', () => {
        isScrollingView = true;
        if (currentTiltedCard) {
          currentTiltedCard.style.transform = '';
          currentTiltedCard.style.removeProperty('--glare-x');
          currentTiltedCard.style.removeProperty('--glare-y');
          currentTiltedCard = null;
          currentTiltedRect = null;
        }
        clearTimeout(scrollPauseTimer);
        scrollPauseTimer = setTimeout(() => { isScrollingView = false; }, 160);
      }, { passive: true });
    }

    document.addEventListener('mousemove', (e) => {
      if (isScrollingView || (cinemaModalEl && cinemaModalEl.classList.contains('active'))) return;
      const card = e.target.closest(cardSelectors);
      if (!card) {
        if (currentTiltedCard) {
          currentTiltedCard.style.transform = '';
          currentTiltedCard.style.removeProperty('--glare-x');
          currentTiltedCard.style.removeProperty('--glare-y');
          currentTiltedCard = null;
          currentTiltedRect = null;
        }
        return;
      }

      if (currentTiltedCard !== card) {
        if (currentTiltedCard) {
          currentTiltedCard.style.transform = '';
          currentTiltedCard.style.removeProperty('--glare-x');
          currentTiltedCard.style.removeProperty('--glare-y');
        }
        currentTiltedCard = card;
        currentTiltedRect = card.getBoundingClientRect();
      }

      if (tiltRaf) return;
      const latestX = e.clientX;
      const latestY = e.clientY;
      tiltRaf = requestAnimationFrame(() => {
        if (currentTiltedCard && currentTiltedRect && currentTiltedRect.width > 0 && currentTiltedRect.height > 0) {
          const rect = currentTiltedRect;
          const x = latestX - rect.left;
          const y = latestY - rect.top;
          const centerX = rect.width / 2;
          const centerY = rect.height / 2;
          const rotX = ((y - centerY) / centerY) * -5.5;
          const rotY = ((x - centerX) / centerX) * 5.5;
          const glareX = (x / rect.width) * 100;
          const glareY = (y / rect.height) * 100;

          currentTiltedCard.style.transform = `perspective(900px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateY(-3px) scale3d(1.012, 1.012, 1.012)`;
          currentTiltedCard.style.setProperty('--glare-x', `${glareX.toFixed(1)}%`);
          currentTiltedCard.style.setProperty('--glare-y', `${glareY.toFixed(1)}%`);
        }
        tiltRaf = null;
      });
    }, { passive: true });

    document.addEventListener('mouseleave', () => {
      if (currentTiltedCard) {
        currentTiltedCard.style.transform = '';
        currentTiltedCard.style.removeProperty('--glare-x');
        currentTiltedCard.style.removeProperty('--glare-y');
        currentTiltedCard = null;
      }
    });

    // 3. Tactile Ripple Effect on Interactive Controls & Sidebar Navigation
    document.addEventListener('click', (e) => {
      const target = e.target.closest('.interactive-btn, .nav-link, .ytm-chip, .btn-primary, .btn-secondary, .tag-chip, .preset-btn, .vis-mode-chip, .cinema-ctrl-btn, .cinema-dock-play, .aura-btn-hero-primary, .aura-btn-hero-glass, .aura-btn-hero-outline');
      if (!target) return;

      const rect = target.getBoundingClientRect();
      const circle = document.createElement('span');
      const diameter = Math.max(rect.width, rect.height) * 1.4;
      const radius = diameter / 2;

      circle.style.width = circle.style.height = `${diameter}px`;
      circle.style.left = `${e.clientX - rect.left - radius}px`;
      circle.style.top = `${e.clientY - rect.top - radius}px`;
      circle.className = 'interactive-ripple';

      const existing = target.querySelector('.interactive-ripple');
      if (existing) existing.remove();

      target.appendChild(circle);
      setTimeout(() => circle.remove(), 650);
    });
  }

  playLikedRadio() {
    // Invalidate cached album so it rebuilds fresh with current favorites
    if (this.homeAlbums) {
      delete this.homeAlbums['mix-liked-radio'];
    }
    this.playHomeAlbum('mix-liked-radio', false);
  }

  syncFavoritesCountAndViews() {
    const count = this.favorites ? this.favorites.length : 0;

    // 1. Update Hero button text
    const heroFavText = document.getElementById('hero-fav-count-text');
    if (heroFavText) {
      heroFavText.textContent = `Radio Favorit (${count})`;
    }

    // 2. Update Bento Pod stat count
    const bentoLikedCount = document.getElementById('bento-liked-count');
    if (bentoLikedCount) {
      bentoLikedCount.textContent = count;
    }

    // 3. Clear cached radio album so next click immediately regenerates with new favorites
    if (this.homeAlbums) {
      delete this.homeAlbums['mix-liked-radio'];
    }

    // 4. Update Favorites Tab if active
    if (this.activeTab === 'favorites') {
      this.renderFavorites();
    }

    // 5. Update Home Liked Music detail view if currently open
    const detailView = document.getElementById('home-album-detail-view');
    if (detailView && detailView.style.display !== 'none') {
      if (this.currentAlbumDetail?.id === 'liked-music') {
        const isEn = this.userProfile?.lang === 'en';
        const metaCount = document.getElementById('home-album-meta-count');
        if (metaCount) metaCount.textContent = `${count} ${isEn ? 'Songs' : 'Lagu'}`;
        const tracksCount = document.getElementById('home-album-tracks-count');
        if (tracksCount) tracksCount.textContent = `${isEn ? 'Liked Songs List' : 'Daftar Lagu Disukai'} (${count})`;

        this.currentAlbumDetail.tracks = this.favorites || [];
        this.renderPaginatedAlbumTracks(this.albumCurrentPage);
      } else if (this.currentAlbumDetail?.id === 'mix-liked-radio') {
        // Auto-refresh the Liked Radio view!
        this.openHomeAlbumDetail('mix-liked-radio');
      }
    }
  }

  spawnHeartBurst(clientX, clientY) {
    const count = 10;
    const icons = ['❤️', '💖', '🎵', '🎶', '💫'];
    for (let i = 0; i < count; i++) {
      const particle = document.createElement('span');
      particle.className = 'heart-burst-particle';
      particle.textContent = icons[Math.floor(Math.random() * icons.length)];

      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const dist = 36 + Math.random() * 48;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 28;

      particle.style.setProperty('--dx', `${dx.toFixed(1)}px`);
      particle.style.setProperty('--dy', `${dy.toFixed(1)}px`);
      particle.style.setProperty('--r', `${(Math.random() * 60 - 30).toFixed(0)}deg`);
      particle.style.left = `${clientX}px`;
      particle.style.top = `${clientY}px`;
      particle.style.fontSize = `${13 + Math.floor(Math.random() * 9)}px`;

      document.body.appendChild(particle);
      setTimeout(() => particle.remove(), 900);
    }
  }

  openStudioCinema() {
    if (!this.cinemaModal) return;
    const dspChip = document.getElementById('btn-cinema-open-dsp');
    if (dspChip) {
      try { dspChip.remove(); } catch (e) {}
    }
    this.cinemaModal.classList.add('active');
    document.body.classList.add('cinema-mode-active');
    this.applyCinemaLyricsSizeUI(false);

    // Android Back Button / Gesture support via history state
    try {
      if (!window.history.state || window.history.state.modal !== 'cinema') {
        window.history.pushState({ modal: 'cinema' }, '');
      }
    } catch (e) {}

    if (window.audioEngine) {
      if (this.cinemaVisCanvas && !this._cinemaVisInitialized) {
        window.audioEngine.setupCinemaVisualizer(this.cinemaVisCanvas);
        this._cinemaVisInitialized = true;
      } else if (typeof window.audioEngine.syncCinemaCanvasSize === 'function') {
        window.audioEngine.syncCinemaCanvasSize();
      }
      // Re-sync after modal open transform transition (scale 0.97 -> 1) finishes
      setTimeout(() => {
        if (window.audioEngine && typeof window.audioEngine.syncCinemaCanvasSize === 'function') {
          window.audioEngine.syncCinemaCanvasSize();
        }
        if (this.isCinemaMotionMode && this.motionLyricsEngine) {
          this.motionLyricsEngine.resizeCanvas();
          this.motionLyricsEngine.render(this.getCurrentPlaybackTime(), this.activeLyricIdx, {
            showRomaji: this.isRomajiEnabled
          });
        }
        if (this.isCinemaAmbientMode && this.ambientStageEngine) {
          this.ambientStageEngine.resizeCanvases();
        }
      }, 420);

      // Sync active DSP preset label & buttons
      const labelNames = {
        dolby: 'Dolby Atmos',
        nahimic: 'Nahimic Sound',
        bassHeavy: 'Bass Boost',
        bass: 'Bass Boost',
        vocal: 'Vocal Presence',
        electronic: 'EDM Synth',
        club: 'EDM Synth',
        flat: 'Flat Natural'
      };
      const curPreset = window.audioEngine.activePresetName || 'dolby';
      const chipText = document.getElementById('cinema-active-dsp-name');
      if (chipText) {
        chipText.textContent = labelNames[curPreset] || curPreset;
      }

      document.querySelectorAll('.cinema-preset-btn').forEach(btn => {
        const p = btn.getAttribute('data-preset');
        btn.classList.toggle('active', p === curPreset || (curPreset === 'bassHeavy' && p === 'bass') || (curPreset === 'electronic' && p === 'club'));
      });

      // Synchronize curve canvas sizing & render
      setTimeout(() => {
        const canvas = document.getElementById('cinema-eq-curve-canvas');
        if (canvas) {
          const rect = canvas.getBoundingClientRect();
          if (rect.width > 50) {
            canvas.width = rect.width * (window.devicePixelRatio || 1);
            canvas.height = (rect.height || 75) * (window.devicePixelRatio || 1);
          }
        }
        window.audioEngine.drawEqCurve();
      }, 120);
    }

    this.syncCinemaTrackInfo();
    this.applyCinemaMotionUI();
    this.updatePlayState(this.isPlayingState());
  }

  closeStudioCinema(fromPopState = false) {
    if (!this.cinemaModal) return;
    this.cinemaModal.classList.remove('active');
    document.body.classList.remove('cinema-mode-active');
    if (this.ambientStageEngine) {
      this.ambientStageEngine.stop();
    }
    this.applyCinemaMotionUI();
    const cinemaEqDrawer = document.getElementById('cinema-eq-drawer');
    if (cinemaEqDrawer) cinemaEqDrawer.classList.remove('active');

    // Sync history state if user clicked on-screen close button ✕
    if (!fromPopState) {
      try {
        if (window.history.state && window.history.state.modal === 'cinema') {
          window.history.back();
        }
      } catch (e) {}
    }
  }

  toggleCinemaVisualizer() {
    this.isCinemaVisHidden = !this.isCinemaVisHidden;
    if (this.cinemaModal) {
      this.cinemaModal.classList.toggle('cinema-vis-hidden', this.isCinemaVisHidden);
    }
    if (this.btnToggleCinemaVis) {
      this.btnToggleCinemaVis.classList.toggle('active-karaoke', this.isCinemaVisHidden);
      const label = this.btnToggleCinemaVis.querySelector('.vis-toggle-label');
      if (label) {
        label.textContent = this.isCinemaVisHidden ? '🎤 Karaoke Fokus (Visualizer OFF)' : 'Visualizer: ON';
      }
    }
    if (!this.isCinemaVisHidden && window.audioEngine && this.cinemaVisCanvas) {
      setTimeout(() => {
        if (!this._cinemaVisInitialized) {
          window.audioEngine.setupCinemaVisualizer(this.cinemaVisCanvas);
          this._cinemaVisInitialized = true;
        } else if (typeof window.audioEngine.syncCinemaCanvasSize === 'function') {
          window.audioEngine.syncCinemaCanvasSize();
        }
      }, 60);
    }
  }

  toggleRomaji() {
    this.isRomajiEnabled = !this.isRomajiEnabled;
    try {
      localStorage.setItem('aurasound_romaji_enabled', String(this.isRomajiEnabled));
    } catch (e) {}
    this.updateRomajiUI();
  }

  updateRomajiUI() {
    const panel = document.getElementById('cinema-lyrics-panel');
    if (panel) {
      panel.classList.toggle('hide-romaji', !this.isRomajiEnabled);
    }
    if (this.btnToggleRomaji) {
      this.btnToggleRomaji.classList.toggle('active', this.isRomajiEnabled);
      const label = this.btnToggleRomaji.querySelector('.romaji-chip-label');
      if (label) {
        let langName = 'Romaji';
        if (this.currentLyricsLang === 'ko') langName = 'Romaja';
        else if (this.currentLyricsLang === 'zh') langName = 'Pinyin';
        label.textContent = `${langName}: ${this.isRomajiEnabled ? 'ON' : 'OFF'}`;
      }
    }
    if (this.isCinemaMotionMode && this.motionLyricsEngine) {
      this.motionLyricsEngine.render(this.getCurrentPlaybackTime(), this.activeLyricIdx, {
        showRomaji: this.isRomajiEnabled
      });
    }
    if (this.ambientStageEngine) {
      this.ambientStageEngine.showRomaji = this.isRomajiEnabled;
      this.ambientStageEngine._lastLyricsSig = '';
    }
    if (this.btnAmbientRomajiToggle) {
      this.btnAmbientRomajiToggle.classList.toggle('active', this.isRomajiEnabled);
    }
  }

  setCinemaLyricsSize(sizeId, recenter = true) {
    const presets = this.cinemaLyricsSizePresets || [];
    const valid = presets.find(p => p.id === sizeId);
    this.cinemaLyricsSize = valid ? valid.id : 'm';
    try {
      localStorage.setItem('aurasound_cinema_lyrics_size', this.cinemaLyricsSize);
    } catch (e) {}
    this.applyCinemaLyricsSizeUI(recenter);
  }

  stepCinemaLyricsSize(delta) {
    const presets = this.cinemaLyricsSizePresets || [];
    if (presets.length === 0) return;
    const curIdx = Math.max(0, presets.findIndex(p => p.id === this.cinemaLyricsSize));
    const nextIdx = Math.max(0, Math.min(presets.length - 1, curIdx + delta));
    if (nextIdx !== curIdx) {
      this.setCinemaLyricsSize(presets[nextIdx].id, true);
    }
  }

  cycleCinemaLyricsSize() {
    const presets = this.cinemaLyricsSizePresets || [];
    if (presets.length === 0) return;
    const curIdx = Math.max(0, presets.findIndex(p => p.id === this.cinemaLyricsSize));
    const nextIdx = (curIdx + 1) % presets.length;
    this.setCinemaLyricsSize(presets[nextIdx].id, true);
  }

  applyCinemaLyricsSizeUI(recenter = false) {
    const presets = this.cinemaLyricsSizePresets || [];
    const curIdx = Math.max(0, presets.findIndex(p => p.id === this.cinemaLyricsSize));
    const preset = presets[curIdx] || { id: 'm', label: 'M', scale: 1.0, desc: 'Normal' };

    const panel = document.getElementById('cinema-lyrics-panel');
    if (panel) {
      panel.style.setProperty('--cinema-lyric-scale', String(preset.scale));
      panel.setAttribute('data-lyrics-size', preset.id);
    }
    const ambientLyrics = document.getElementById('cinema-ambient-lyrics');
    if (ambientLyrics) {
      ambientLyrics.setAttribute('data-lyrics-size', preset.id);
    }
    const titleText = `Ukuran Lirik: ${preset.desc} (${preset.label}) — klik untuk ganti`;
    if (this.btnLyricsSizeCycle) {
      this.btnLyricsSizeCycle.textContent = preset.label;
      this.btnLyricsSizeCycle.title = titleText;
      this.btnLyricsSizeCycle.classList.toggle('is-zoomed', preset.id !== 'm');
      this.btnLyricsSizeCycle.classList.toggle('is-tv', preset.id === 'tv');
    }
    if (this.btnLyricsSizeDown) {
      this.btnLyricsSizeDown.disabled = curIdx <= 0;
    }
    if (this.btnLyricsSizeUp) {
      this.btnLyricsSizeUp.disabled = curIdx >= presets.length - 1;
    }
    if (this.btnAmbientSizeCycle) {
      this.btnAmbientSizeCycle.textContent = preset.label;
      this.btnAmbientSizeCycle.title = titleText;
      this.btnAmbientSizeCycle.classList.toggle('is-zoomed', preset.id !== 'm');
      this.btnAmbientSizeCycle.classList.toggle('is-tv', preset.id === 'tv');
    }
    if (this.btnAmbientSizeDown) {
      this.btnAmbientSizeDown.disabled = curIdx <= 0;
    }
    if (this.btnAmbientSizeUp) {
      this.btnAmbientSizeUp.disabled = curIdx >= presets.length - 1;
    }
    if (recenter && !this.isCinemaAmbientMode && this.cinemaLyricsStream && this.activeLyricIdx >= 0) {
      requestAnimationFrame(() => {
        const stream = this.cinemaLyricsStream;
        if (!stream) return;
        const targetLine = stream.querySelector(`.cinema-lyric-line[data-idx="${this.activeLyricIdx}"]`);
        if (targetLine) {
          const targetScroll = Math.max(0, targetLine.offsetTop - (stream.clientHeight * 0.36) + (targetLine.offsetHeight / 2));
          stream.scrollTo({ top: targetScroll, behavior: 'smooth' });
        }
      });
    }
  }

  toggleCinemaMotionMode() {
    this.isCinemaMotionMode = !this.isCinemaMotionMode;
    if (this.isCinemaMotionMode && this.isCinemaAmbientMode) {
      this.isCinemaAmbientMode = false;
      try { localStorage.setItem('aurasound_cinema_ambient_mode', 'false'); } catch (e) {}
    }
    try {
      localStorage.setItem('aurasound_cinema_motion_mode', String(this.isCinemaMotionMode));
    } catch (e) {}
    this.applyCinemaMotionUI();

    if (this.isCinemaMotionMode && this.motionLyricsEngine) {
      this.motionLyricsEngine.setTrack(this.currentTrack, this.currentLyricsData);
      if (this.isPlaying && !this._lyricsSyncRaf && !this._isAppInBackground) {
        this.startLyricsSyncLoop();
      }
      requestAnimationFrame(() => {
        if (!this.motionLyricsEngine) return;
        this.motionLyricsEngine.resizeCanvas();
        this.updateActiveLyricsLine(this.getCurrentPlaybackTime());
      });
    } else {
      this.lastScrolledLyricIdx = -1;
      const curActive = this.activeLyricIdx;
      this.activeLyricIdx = -2;
      this.updateActiveLyricsLine(this.getCurrentPlaybackTime());
      if (curActive >= 0) {
        this.lastScrolledLyricIdx = -1;
      }
    }
  }

  setCinemaMotionStyle(styleId) {
    if (!this.motionLyricsEngine) return;
    this.motionLyricsEngine.setStyle(styleId);
    this.applyCinemaMotionUI();
    this.motionLyricsEngine.resizeCanvas();
    this.motionLyricsEngine.render(this.getCurrentPlaybackTime(), this.activeLyricIdx, {
      showRomaji: this.isRomajiEnabled
    });
  }

  toggleMotionFullStage() {
    this.isMotionFullStage = !this.isMotionFullStage;
    try {
      localStorage.setItem('aurasound_cinema_motion_full', String(this.isMotionFullStage));
    } catch (e) {}
    this.applyCinemaMotionUI();

    if (this.isCinemaMotionMode && this.motionLyricsEngine) {
      setTimeout(() => {
        if (!this.motionLyricsEngine) return;
        this.motionLyricsEngine.resizeCanvas();
        this.motionLyricsEngine.render(this.getCurrentPlaybackTime(), this.activeLyricIdx, {
          showRomaji: this.isRomajiEnabled
        });
      }, 60);
    }
  }

  toggleCinemaAmbientMode(forceState) {
    if (typeof window !== 'undefined' && window.innerWidth <= 768) return;
    const nextState = typeof forceState === 'boolean' ? forceState : !this.isCinemaAmbientMode;
    this.isCinemaAmbientMode = nextState;
    if (nextState && this.isCinemaMotionMode) {
      this.isCinemaMotionMode = false;
      try { localStorage.setItem('aurasound_cinema_motion_mode', 'false'); } catch (e) {}
    }
    try {
      localStorage.setItem('aurasound_cinema_ambient_mode', String(this.isCinemaAmbientMode));
    } catch (e) {}
    this.applyCinemaMotionUI();
    if (this.isCinemaAmbientMode && this.ambientStageEngine) {
      this.ambientStageEngine.showRomaji = this.isRomajiEnabled;
      this.ambientStageEngine.setTrack(this.currentTrack, this.currentLyricsData);
      requestAnimationFrame(() => {
        if (this.ambientStageEngine && this.isCinemaAmbientMode) {
          this.ambientStageEngine.resizeCanvases();
          this.ambientStageEngine.start();
        }
      });
    } else if (this.ambientStageEngine) {
      this.ambientStageEngine.stop();
    }
  }

  syncAmbientControlPills() {
    if (!this.ambientStageEngine) return;
    const eng = this.ambientStageEngine;
    document.querySelectorAll('[data-amb-lyric]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-amb-lyric') === eng.lyricStyle);
    });
    document.querySelectorAll('[data-amb-viz]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-amb-viz') === eng.vizStyle);
    });
    document.querySelectorAll('[data-amb-theme]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-amb-theme') === eng.themeId);
    });
    if (this.btnAmbientClockToggle) {
      this.btnAmbientClockToggle.classList.toggle('active', Boolean(eng.showClock));
    }
    if (this.btnAmbientEdgeToggle) {
      this.btnAmbientEdgeToggle.classList.toggle('active', Boolean(eng.showEdgeGlow));
    }
    if (this.btnAmbientRomajiToggle) {
      this.btnAmbientRomajiToggle.style.display = this.currentHasRomaji ? 'inline-flex' : 'none';
      this.btnAmbientRomajiToggle.classList.toggle('active', Boolean(this.isRomajiEnabled));
    }
    this.applyCinemaLyricsSizeUI(false);
  }

  getAmbientTrackDuration() {
    const isNative = (this.currentAudioMode === 'native' || this.currentTrack?.type === 'suno' || this.currentTrack?.type === 'local');
    if (isNative && this.nativeAudio && isFinite(this.nativeAudio.duration) && this.nativeAudio.duration > 0) {
      return this.nativeAudio.duration;
    }
    if (!isNative && window.ytPlayer?.player && typeof window.ytPlayer.player.getDuration === 'function') {
      try {
        const d = window.ytPlayer.player.getDuration();
        if (isFinite(d) && d > 0) return d;
      } catch (e) {}
    }
    return Number(this.currentTrack?.seconds) || this.parseDuration(this.currentTrack?.duration) || 180;
  }

  getAmbientQueueTracks() {
    const out = [];
    if (this.currentTrack) {
      out.push({
        id: this.currentTrack.id || this.currentTrack.videoId || '',
        title: this.currentTrack.title || 'AuraSound Music',
        artist: this.cleanArtistName(this.currentTrack.artist || 'AuraSound'),
        thumbnail: this.currentTrack.thumbnail || '/images/supermix.jpg',
        queueIdx: this.queueIndex,
        key: 'now_' + (this.currentTrack.id || this.currentTrack.title || ''),
        now: true
      });
    }
    const q = Array.isArray(this.queue) ? this.queue : [];
    if (q.length > 1) {
      const baseIdx = (typeof this.queueIndex === 'number' && this.queueIndex >= 0 && this.queueIndex < q.length) ? this.queueIndex : 0;
      const limit = Math.min(3, q.length - 1);
      for (let offset = 1; offset <= limit; offset++) {
        const idx = (baseIdx + offset) % q.length;
        const item = q[idx];
        if (!item) continue;
        out.push({
          id: item.id || item.videoId || '',
          title: item.title || 'Track',
          artist: this.cleanArtistName(item.artist || ''),
          thumbnail: item.thumbnail || '/images/supermix.jpg',
          queueIdx: idx,
          key: 'q_' + idx + '_' + (item.id || item.title || ''),
          now: false
        });
      }
    }
    return out;
  }

  playAmbientWheelSong(song) {
    if (!song || song.now) return;
    const q = Array.isArray(this.queue) ? this.queue : [];
    if (typeof song.queueIdx === 'number' && q[song.queueIdx]) {
      this.queueIndex = song.queueIdx;
      const nextTrack = q[this.queueIndex];
      this.playTrack(nextTrack);
      if (this.queueMode === 'single-radio' && q.length - 1 - this.queueIndex <= 2 && nextTrack && nextTrack.type !== 'suno' && nextTrack.type !== 'local') {
        this.fetchAndPopulateRelatedQueue(nextTrack, this._radioFetchSeq, { extend: true });
      }
    }
  }

  applyCinemaMotionUI() {
    const isDesktop = typeof window === 'undefined' || window.innerWidth > 768;
    const cinemaOpen = Boolean(this.cinemaModal && this.cinemaModal.classList.contains('active'));
    const ambientOn = isDesktop && cinemaOpen && Boolean(this.isCinemaAmbientMode);
    const hasLyrics = Array.isArray(this.currentLyricsData) && this.currentLyricsData.length > 0;
    const motionOn = !ambientOn && Boolean(this.isCinemaMotionMode);
    const showStage = motionOn && hasLyrics;

    if (!cinemaOpen) {
      document.body.classList.remove('cinema-mode-active');
    }

    if (this.cinemaModal) {
      this.cinemaModal.classList.toggle('cinema-ambient-active', ambientOn);
      this.cinemaModal.classList.toggle('cinema-motion-active', motionOn);
      this.cinemaModal.classList.toggle('cinema-motion-stage-open', showStage);
      this.cinemaModal.classList.toggle('cinema-motion-full', motionOn && this.isMotionFullStage);
    }
    if (this.btnToggleCinemaAmbient) {
      this.btnToggleCinemaAmbient.classList.toggle('active', ambientOn);
      this.btnToggleCinemaAmbient.setAttribute('aria-pressed', String(ambientOn));
    }
    if (this.cinemaAmbientHeaderPills) {
      this.cinemaAmbientHeaderPills.style.display = ambientOn ? 'inline-flex' : 'none';
    }
    if (this.cinemaAmbientBar) {
      this.cinemaAmbientBar.style.display = ambientOn ? 'flex' : 'none';
    }
    if (this.cinemaAmbientStage) {
      this.cinemaAmbientStage.style.display = ambientOn ? 'block' : 'none';
    }
    if (this.ambientStageEngine) {
      if (ambientOn && cinemaOpen) {
        this.ambientStageEngine.showRomaji = this.isRomajiEnabled;
        this.syncAmbientControlPills();
        this.ambientStageEngine.start();
      } else {
        this.ambientStageEngine.stop();
      }
    }
    if (this.btnToggleCinemaMotion) {
      this.btnToggleCinemaMotion.classList.toggle('active', motionOn);
      this.btnToggleCinemaMotion.setAttribute('aria-pressed', String(motionOn));
    }
    if (this.cinemaMotionBar) {
      this.cinemaMotionBar.style.display = motionOn ? 'flex' : 'none';
    }
    if (this.btnMotionStageExpand) {
      this.btnMotionStageExpand.classList.toggle('active', this.isMotionFullStage);
      this.btnMotionStageExpand.textContent = this.isMotionFullStage ? 'Split' : 'Full';
    }
    if (this.cinemaLyricsStream) {
      this.cinemaLyricsStream.style.display = showStage ? 'none' : '';
    }
    if (this.cinemaMotionStage) {
      this.cinemaMotionStage.style.display = showStage ? 'flex' : 'none';
    }

    const activeStyle = this.motionLyricsEngine ? this.motionLyricsEngine.style : 'kinetic';
    const pillsWrap = document.getElementById('cinema-motion-pills');
    const motionBar = document.getElementById('cinema-motion-bar');
    const lyricsPanel = document.getElementById('cinema-lyrics-panel');
    const splitWrap = lyricsPanel ? lyricsPanel.parentElement : null;
    const cinemaStage = splitWrap ? splitWrap.parentElement : null;
    [this.cinemaModal, cinemaStage, splitWrap, lyricsPanel, motionBar, this.cinemaMotionStage, this.cinemaMotionDom].forEach(el => {
      if (el && el.scrollLeft) el.scrollLeft = 0;
    });
    document.querySelectorAll('.motion-style-pill').forEach(pill => {
      const isAct = pill.getAttribute('data-motion-style') === activeStyle;
      pill.classList.toggle('active', isAct);
      if (isAct && motionOn && pillsWrap && window.innerWidth <= 768) {
        const pLeft = pill.offsetLeft;
        const pRight = pLeft + pill.offsetWidth;
        const vLeft = pillsWrap.scrollLeft;
        const vRight = vLeft + pillsWrap.clientWidth;
        if (pLeft < vLeft + 8 || pRight > vRight - 8) {
          const targetLeft = Math.max(0, pLeft - (pillsWrap.clientWidth - pill.offsetWidth) / 2);
          pillsWrap.scrollTo({ left: targetLeft, behavior: 'smooth' });
        }
      }
    });
  }

  isPlayingState() {
    if (this.currentAudioMode === 'native' || this.currentTrack?.type === 'suno' || this.currentTrack?.type === 'local') {
      return this.nativeAudio && !this.nativeAudio.paused;
    }
    if (window.ytPlayer) {
      if (typeof window.ytPlayer.isPlayingState === 'function') {
        return window.ytPlayer.isPlayingState();
      }
      return Boolean(window.ytPlayer.isPlaying);
    }
    return false;
  }

  isPromptInstructionText(text) {
    if (!text || typeof text !== 'string') return false;
    const t = text.toLowerCase();
    const signals = [
      'vocal arrangement', 'instruments:', 'instrument:', 'begin with', 'gradually introduce',
      'orchestral choir', 'french horns', 'female lead vocalist', 'grand mixed',
      'timpani', 'no rock', 'no rap', 'no electronic', 'soundtrack', 'delicate piano',
      'magical bells', 'bpm', 'tempo', 'acoustic guitar, warm', 'cinematic fantasy'
    ];
    let matches = 0;
    for (const s of signals) {
      if (t.includes(s)) matches++;
    }
    return matches >= 2 || t.includes('vocal arrangement:') || t.includes('instruments:');
  }

  cleanArtistName(artist) {
    if (!artist) return 'AuraSound';
    return artist
      .replace(/\s*•\s*(?:official\s*(?:music\s*video|video|audio|mv)?|mv|video|audio).*/gi, '')
      .replace(/\s*-\s*(?:topic|official|vevo|records|entertainment).*/gi, '')
      .replace(/\s*[\(\[\{](?:official\s*(?:music\s*video|video|audio|mv)?|mv|video|audio|hd|4k)[\)\]\}]/gi, '')
      .replace(/\b(?:official\s*music\s*video|official\s*mv|official\s*audio|official\s*video)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || artist;
  }

  syncCinemaTrackInfo() {
    if (!this.currentTrack) return;
    if (this.cinemaTitle) this.cinemaTitle.textContent = this.currentTrack.title;
    if (this.cinemaArtist) {
      this.cinemaArtist.innerHTML = this.renderArtistLinks(this.cleanArtistName(this.currentTrack.artist));
    }
    if (this.cinemaVinylThumb) {
      window.setAuraThumbSrc(this.cinemaVinylThumb, this.currentTrack);
    }
    if (this.cinemaBtnFav) {
      const isFav = this.isFavorited(this.currentTrack.id);
      this.cinemaBtnFav.classList.toggle('active', isFav);
      const svg = this.cinemaBtnFav.querySelector('svg');
      if (svg) {
        svg.setAttribute('fill', isFav ? '#10b981' : 'none');
        svg.setAttribute('stroke', isFav ? '#10b981' : 'currentColor');
      }
    }
    if (this.ambientStageEngine) {
      this.ambientStageEngine.setTrack(this.currentTrack, this.currentLyricsData);
    }
    this.renderCinemaLyrics(this.currentTrack);
  }

  alignSunoLyricsByStructure(candidateText, duration = 180) {
    if (!candidateText || typeof candidateText !== 'string') return [];

    const rawLines = candidateText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const lrcRegex = /^\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]\s*(.*)$/;
    let lrcMatchCount = 0;
    for (const line of rawLines) {
      if (lrcRegex.test(line)) lrcMatchCount++;
    }

    // 1. If text contains standard LRC timestamps, parse directly
    if (lrcMatchCount >= 2) {
      const parsed = [];
      let currentSection = '';
      for (let i = 0; i < rawLines.length; i++) {
        const line = rawLines[i];
        const match = line.match(lrcRegex);
        if (match) {
          const m = parseInt(match[1], 10);
          const s = parseFloat(match[2]);
          const time = Math.round((m * 60 + s) * 100) / 100;
          let text = match[3].trim();
          const secMatch = text.match(/^\[([^\]]+)\]\s*(.*)$/);
          if (secMatch) {
            currentSection = secMatch[1].trim();
            text = secMatch[2].trim();
          }
          if (text) {
            parsed.push({ time, text, section: currentSection });
          }
        } else if (line.startsWith('[') && line.endsWith(']')) {
          currentSection = line.replace(/[\[\]]/g, '').trim();
        }
      }

      // Assign realistic endTimes
      for (let i = 0; i < parsed.length; i++) {
        const next = parsed[i + 1];
        if (next) {
          const lineGap = next.time - parsed[i].time;
          parsed[i].endTime = Math.round((parsed[i].time + Math.min(lineGap - 0.2, Math.max(2.5, lineGap * 0.88))) * 100) / 100;
        } else {
          parsed[i].endTime = Math.round((parsed[i].time + 5.0) * 100) / 100;
        }
      }

      if (parsed.length > 0) return parsed;
    }

    // 2. Intelligent Musical Structure Aligner for Raw Suno Lyrics
    const sections = [];
    let currentSection = { name: '', type: 'verse', lines: [] };

    const detectSectionType = (name) => {
      const n = (name || '').toLowerCase();
      if (n.includes('intro')) return 'intro';
      if (n.includes('pre-chorus') || n.includes('pre chorus')) return 'pre_chorus';
      if (n.includes('chorus') || n.includes('refrain') || n.includes('hook')) return 'chorus';
      if (n.includes('bridge') || n.includes('trans')) return 'bridge';
      if (n.includes('outro') || n.includes('ending') || n.includes('fade')) return 'outro';
      if (n.includes('solo') || n.includes('drop') || n.includes('break')) return 'interlude';
      if (n.includes('verse')) return 'verse';
      return 'verse';
    };

    for (const line of rawLines) {
      if (line.startsWith('[') && line.endsWith(']')) {
        const header = line.replace(/[\[\]]/g, '').trim();
        if (currentSection.lines.length > 0) {
          sections.push(currentSection);
        }
        currentSection = {
          name: header,
          type: detectSectionType(header),
          lines: []
        };
        continue;
      }
      currentSection.lines.push(line);
    }
    if (currentSection.lines.length > 0) {
      sections.push(currentSection);
    }

    if (sections.length === 0) return [];

    const totalSec = Math.max(30, duration);
    const introLead = Math.min(14, Math.max(6, Math.round(totalSec * 0.045)));
    const outroTail = Math.min(20, Math.max(6, Math.round(totalSec * 0.065)));
    const vocalWindow = Math.max(15, totalSec - introLead - outroTail);

    const weights = {
      intro: 4.0,
      verse: 4.8,
      pre_chorus: 4.0,
      chorus: 5.2,
      bridge: 6.0,
      interlude: 4.0,
      outro: 4.6
    };

    const gaps = {
      after_chorus: 6.0,
      after_verse: 2.0,
      after_pre_chorus: 1.0,
      after_bridge: 3.0,
      after_interlude: 2.0,
      default: 1.5
    };

    let totalWeightedUnits = 0;
    let totalFixedGaps = 0;

    sections.forEach((sec, sIdx) => {
      const lineWeight = weights[sec.type] || 4.8;
      sec.weight = sec.lines.reduce((acc, l) => {
        const lenFactor = Math.min(1.25, Math.max(0.75, l.length / 32));
        return acc + (lineWeight * lenFactor);
      }, 0);
      totalWeightedUnits += sec.weight;

      if (sIdx < sections.length - 1) {
        let gap = gaps.default;
        if (sec.type === 'chorus') gap = gaps.after_chorus;
        else if (sec.type === 'verse') gap = gaps.after_verse;
        else if (sec.type === 'pre_chorus') gap = gaps.after_pre_chorus;
        else if (sec.type === 'bridge') gap = gaps.after_bridge;
        sec.postGap = gap;
        totalFixedGaps += gap;
      } else {
        sec.postGap = 0;
      }
    });

    const availableVocalTime = Math.max(10, vocalWindow - totalFixedGaps);
    const timePerUnit = availableVocalTime / Math.max(1, totalWeightedUnits);

    const result = [];
    let currentTime = introLead;

    sections.forEach((sec) => {
      const secDuration = sec.weight * timePerUnit;
      let secElapsed = 0;

      sec.lines.forEach((lineText) => {
        const lenFactor = Math.min(1.25, Math.max(0.75, lineText.length / 32));
        const lineUnit = (weights[sec.type] || 4.8) * lenFactor;
        const lineDuration = lineUnit * timePerUnit;

        const lyricTimestamp = Math.round((currentTime + secElapsed) * 10) / 10;
        const endTime = Math.round((lyricTimestamp + Math.max(1.8, lineDuration * 0.9)) * 10) / 10;

        result.push({
          time: lyricTimestamp,
          endTime: endTime,
          text: lineText,
          section: sec.name || ''
        });

        secElapsed += lineDuration;
      });

      currentTime += secDuration + (sec.postGap || 0);
    });

    return result;
  }

  hydrateSunoTrack(track) {
    if (!track) return track;
    const id = track.id || '';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const hasSunoMedia = /suno\.ai|cloudfront\.net\/1\/clip\//i.test(`${track.thumbnail || ''} ${track.audio_url || ''}`);
    const creations = (window.sunoStudio && Array.isArray(window.sunoStudio.creations))
      ? window.sunoStudio.creations
      : [];
    const matchedClip = creations.find(c => c && c.id === id);

    if (track.type === 'suno' || matchedClip || hasSunoMedia || isUuid) {
      track.type = 'suno';
      if (matchedClip) {
        if (!track.lyrics && matchedClip.lyrics) track.lyrics = matchedClip.lyrics;
        if (!track.syncedLyrics && (matchedClip.syncedLyrics || matchedClip.lyrics_synced)) {
          track.syncedLyrics = matchedClip.syncedLyrics || matchedClip.lyrics_synced;
        }
        if (!track.lyrics_synced && (matchedClip.lyrics_synced || matchedClip.syncedLyrics)) {
          track.lyrics_synced = matchedClip.lyrics_synced || matchedClip.syncedLyrics;
        }
        if (!track.prompt && matchedClip.prompt) track.prompt = matchedClip.prompt;
        if (!track.audio_url && matchedClip.audio_url) track.audio_url = matchedClip.audio_url;
        if (!track.seconds && matchedClip.seconds) track.seconds = matchedClip.seconds;
        if (!track.tags && matchedClip.tags) track.tags = matchedClip.tags;
      }
    }
    return track;
  }

  isAlignedLyricsComplete(parsedLyrics, rawLyricsText) {
    if (!Array.isArray(parsedLyrics) || parsedLyrics.length === 0) return false;
    if (!rawLyricsText || typeof rawLyricsText !== 'string') return true;
    const expectedCount = rawLyricsText
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l =>
        l.length > 0 &&
        !/^\[[^\]]+\]$/.test(l) &&
        !/^\((instrumental|guitar solo|solo|humming|interlude|outro|intro)[^)]*\)$/i.test(l)
      ).length;
    if (expectedCount < 8) return true;
    return parsedLyrics.length >= Math.floor(expectedCount * 0.72);
  }

  async renderCinemaLyrics(track, overrideDuration = null, forceRefresh = false) {
    if (!this.cinemaLyricsStream || !track) return;
    this.hydrateSunoTrack(track);

    const trackId = track.id || track.videoId || track.title;
    const isSameTrack = Boolean(this.currentLyricsTrackId && this.currentLyricsTrackId === trackId);
    if (!isSameTrack) {
      this.activeLyricIdx = -1;
      this.lastScrolledLyricIdx = -1;
      this.currentLyricsData = [];
      this.lyricsAlignPending = false;
      this.applyCinemaMotionUI();
    }
    if (this.cinemaLeadInDots) {
      this.cinemaLeadInDots.style.display = 'none';
    }

    if (this.sunoAlignRetryTimer) {
      clearInterval(this.sunoAlignRetryTimer);
      this.sunoAlignRetryTimer = null;
    }
    this.currentLyricsTrackId = trackId;
    const lyricsReqSeq = (this._lyricsRequestSeq = (this._lyricsRequestSeq || 0) + 1);

    const playingYtId = (this.currentAudioMode === 'yt')
      ? (window.ytPlayer?.player?.getVideoData?.()?.video_id || window.ytPlayer?.currentTrack?.id || track.resolvedStudioId || track.id || track.videoId || '')
      : '';
    const activeVideoId = playingYtId || track.id || track.videoId || '';

    // 1. If lyrics already cached in track instance for the active audio mode & videoId (and not forcing refresh)
    if (!forceRefresh && track._lyricsEngineVersion === 'v85' && track._parsedLyrics && Array.isArray(track._parsedLyrics) && track._parsedLyrics.length > 0 &&
        (!track._cachedForTrackId || track._cachedForTrackId === trackId) &&
        (!track._cachedForAudioMode || track._cachedForAudioMode === this.currentAudioMode) &&
        (!track._cachedForVideoId || track._cachedForVideoId === activeVideoId)) {
      this.currentLyricsData = track._parsedLyrics;
      this.currentLyricsLang = track._lyricsLang || null;
      this.currentHasRomaji = Boolean(track._hasRomaji);
      this.hasWordSync = Boolean(track._hasWordSync);
      this.lyricsAlignPending = Boolean(track._lyricsAlignPending);
      this.displayLyricsList(this.currentLyricsData, track._lyricsType || 'synced', track._lyricsLang, this.currentHasRomaji, this.hasWordSync, track._braccatoLyrics);
      const curTime = this.getCurrentPlaybackTime();
      this.updateActiveLyricsLine(curTime);
      return;
    }

    // 1b. Offline Mode / Downloaded Track Lyrics: load saved lyrics locally (0 network calls!)
    if (window.offlineStorage && trackId && window.offlineStorage.isDownloaded(trackId)) {
      try {
        const savedLyrics = await window.offlineStorage.getLyrics(trackId);
        if (savedLyrics && Array.isArray(savedLyrics.parsedLyrics) && savedLyrics.parsedLyrics.length > 0) {
          if (this.currentLyricsTrackId !== trackId) return;
          this.currentLyricsData = savedLyrics.parsedLyrics;
          this.currentLyricsLang = savedLyrics.lang || null;
          this.currentHasRomaji = Boolean(savedLyrics.hasRomaji);
          this.hasWordSync = Boolean(savedLyrics.hasWordSync);
          track._parsedLyrics = savedLyrics.parsedLyrics;
          track._lyricsType = savedLyrics.type || 'synced';
          track._lyricsLang = savedLyrics.lang || null;
          track._hasRomaji = this.currentHasRomaji;
          track._hasWordSync = this.hasWordSync;
          track._braccatoLyrics = savedLyrics.braccatoLyrics || null;
          track._lyricsEngineVersion = 'v85';
          track._cachedForTrackId = trackId;
          track._cachedForAudioMode = this.currentAudioMode;
          track._cachedForVideoId = activeVideoId;
          this.displayLyricsList(this.currentLyricsData, track._lyricsType, track._lyricsLang, this.currentHasRomaji, this.hasWordSync, track._braccatoLyrics);
          const curTime = this.getCurrentPlaybackTime();
          this.updateActiveLyricsLine(curTime);
          return;
        }
      } catch (_) {}
    }

    // If offline and no saved lyrics found, display clean offline state without failing network calls
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (this.cinemaLyricsBadge) {
        this.cinemaLyricsBadge.style.display = 'inline-flex';
        this.cinemaLyricsBadge.className = 'cinema-lyrics-badge';
        this.cinemaLyricsBadge.textContent = 'MODE OFFLINE';
      }
      this.displayLyricsList([], 'plain');
      return;
    }

    // 2. If it's a Suno AI track, prioritize official neural word-level aligned lyrics from Suno
    if (track.type === 'suno') {
      if (this.cinemaLyricsBadge) {
        this.cinemaLyricsBadge.style.display = 'inline-flex';
        this.cinemaLyricsBadge.className = 'cinema-lyrics-badge loading';
        this.cinemaLyricsBadge.textContent = 'MENSINKRONKAN LIRIK REALTIME...';
      }

      const authHeaders = window.sunoStudio && typeof window.sunoStudio.getAuthHeaders === 'function'
        ? window.sunoStudio.getAuthHeaders()
        : {};

      let wordSyncFound = false;
      let incompleteAlignedBlocked = false;

      try {
        const alignRes = await fetch(`/api/suno/aligned-lyrics/${encodeURIComponent(track.id)}`, {
          headers: authHeaders
        });
        if (alignRes.ok) {
          const alignData = await alignRes.json();
          if (alignData.incompleteAlignedLyrics) {
            incompleteAlignedBlocked = true;
          }
          if (!track.lyrics && alignData.fallbackLyrics) track.lyrics = alignData.fallbackLyrics;
          if (!track.syncedLyrics && alignData.fallbackSyncedLyrics) track.syncedLyrics = alignData.fallbackSyncedLyrics;
          if (!track.prompt && alignData.fallbackPrompt) track.prompt = alignData.fallbackPrompt;
          if (!track.seconds && alignData.seconds) track.seconds = alignData.seconds;

          const alignIsComplete = alignData.found &&
            Array.isArray(alignData.parsedLyrics) &&
            alignData.parsedLyrics.length > 0 &&
            this.isAlignedLyricsComplete(alignData.parsedLyrics, track.lyrics);

          if (!alignIsComplete && alignData.found && Array.isArray(alignData.parsedLyrics) && alignData.parsedLyrics.length > 0) {
            incompleteAlignedBlocked = true;
          }

          if (alignIsComplete) {
            if (this.currentLyricsTrackId !== trackId) return;

            wordSyncFound = true;
            this.currentLyricsData = alignData.parsedLyrics;
            this.hasWordSync = Boolean(alignData.hasWordSync);
            track._parsedLyrics = alignData.parsedLyrics;
            track._lyricsType = 'synced';
            track._hasWordSync = this.hasWordSync;
            track._lyricsEngineVersion = 'v85';
            track._cachedForTrackId = trackId;

            this.displayLyricsList(this.currentLyricsData, 'synced', null, false, this.hasWordSync);
            const curTime = this.getCurrentPlaybackTime();
            this.updateActiveLyricsLine(curTime);
            return;
          }
        }
      } catch (alignErr) {
        console.warn('[Suno] Aligned lyrics fetch error, using structural fallback:', alignErr);
      }

      // Fallback: If neural word-sync is unavailable or incomplete, use structural aligner
      const candidateSynced = (track.syncedLyrics && track.syncedLyrics.trim().length > 0)
        ? track.syncedLyrics
        : (track.lyrics_synced && track.lyrics_synced.trim().length > 0 ? track.lyrics_synced : '');

      const candidateText = (track.lyrics && track.lyrics.trim().length > 0)
        ? track.lyrics
        : ((track.prompt && !this.isPromptInstructionText(track.prompt)) ? track.prompt : '');

      const textToUse = candidateSynced || candidateText;

      if (textToUse && typeof textToUse === 'string') {
        const actualDuration = (overrideDuration && Number(overrideDuration) > 0)
          ? Math.round(Number(overrideDuration))
          : (Number(track.seconds) || this.parseDuration(track.duration) || (this.nativeAudio?.duration ? Math.round(this.nativeAudio.duration) : 0) || (typeof window.audioEngine?.getDuration === 'function' ? Math.round(window.audioEngine.getDuration()) : 0) || 180);

        const parsed = this.alignSunoLyricsByStructure(textToUse, actualDuration);

        if (parsed && parsed.length > 0) {
          this.currentLyricsData = parsed;
          track._parsedLyrics = parsed;
          track._lyricsType = candidateSynced ? 'synced' : 'suno_ai';
          track._hasWordSync = false; // Do NOT permanently lock word-sync cache
          track._lyricsEngineVersion = 'v85';
          track._cachedForTrackId = trackId;
          this.displayLyricsList(this.currentLyricsData, track._lyricsType, null, false, false);
          const curTime = this.getCurrentPlaybackTime();
          this.updateActiveLyricsLine(curTime);

          // Schedule background retry timer every 6 seconds (up to 8 attempts while playing this track)
          if (!wordSyncFound && !incompleteAlignedBlocked && !this.sunoAlignRetryTimer) {
            let retryAttempts = 0;
            this.sunoAlignRetryTimer = setInterval(async () => {
              retryAttempts++;
              if (retryAttempts > 8 || this.currentLyricsTrackId !== trackId) {
                clearInterval(this.sunoAlignRetryTimer);
                this.sunoAlignRetryTimer = null;
                return;
              }
              try {
                const retryHeaders = window.sunoStudio && typeof window.sunoStudio.getAuthHeaders === 'function'
                  ? window.sunoStudio.getAuthHeaders()
                  : {};
                const retryRes = await fetch(`/api/suno/aligned-lyrics/${encodeURIComponent(track.id)}`, {
                  headers: retryHeaders
                });
                if (retryRes.ok) {
                  const retryData = await retryRes.json();
                  if (retryData.incompleteAlignedLyrics) {
                    clearInterval(this.sunoAlignRetryTimer);
                    this.sunoAlignRetryTimer = null;
                    return;
                  }
                  const retryComplete = retryData.found &&
                    Array.isArray(retryData.parsedLyrics) &&
                    retryData.parsedLyrics.length > 0 &&
                    this.isAlignedLyricsComplete(retryData.parsedLyrics, track.lyrics);
                  if (retryComplete) {
                    if (this.currentLyricsTrackId !== trackId) {
                      clearInterval(this.sunoAlignRetryTimer);
                      this.sunoAlignRetryTimer = null;
                      return;
                    }
                    clearInterval(this.sunoAlignRetryTimer);
                    this.sunoAlignRetryTimer = null;

                    this.currentLyricsData = retryData.parsedLyrics;
                    this.hasWordSync = Boolean(retryData.hasWordSync);
                    track._parsedLyrics = retryData.parsedLyrics;
                    track._lyricsType = 'synced';
                    track._hasWordSync = this.hasWordSync;
                    track._lyricsEngineVersion = 'v85';
                    track._cachedForTrackId = trackId;

                    this.displayLyricsList(this.currentLyricsData, 'synced', null, false, this.hasWordSync);
                    const ct = this.getCurrentPlaybackTime();
                    this.updateActiveLyricsLine(ct);
                  }
                }
              } catch (e) {}
            }, 6000);
          }
          return;
        }
      }
    }

    // 3. Show sleek animated loading state
    const loadingBox = document.getElementById('cinema-lyrics-loading');
    const loadingSub = document.getElementById('cinema-lyrics-loading-sub');
    const emptyBox = document.getElementById('cinema-lyrics-empty');
    const noteEl = document.getElementById('lyrics-loading-note');
    const fallbackBox = document.getElementById('cinema-lyrics-fallback');

    if (noteEl) noteEl.style.display = 'none';
    if (emptyBox) emptyBox.style.display = 'none';
    if (fallbackBox) fallbackBox.style.display = 'none';
    if (!this.braccatoLyricsEl) {
      this.braccatoLyricsEl = document.getElementById('braccato-lyrics-view');
    }
    if (this.braccatoLyricsEl) {
      this.braccatoLyricsEl.style.display = 'none';
    }
    if (loadingBox) {
      if (loadingSub) loadingSub.textContent = track.title || '';
      loadingBox.style.display = 'flex';
    }
    if (this.cinemaLyricsBadge) {
      this.cinemaLyricsBadge.style.display = 'inline-flex';
      this.cinemaLyricsBadge.className = 'cinema-lyrics-badge loading';
      this.cinemaLyricsBadge.textContent = 'MENCARI LIRIK...';
    }
    if (this.btnToggleRomaji) {
      this.btnToggleRomaji.style.display = 'none';
    }

    const actualDuration = (overrideDuration && Number(overrideDuration) > 0)
      ? Math.round(Number(overrideDuration))
      : (Number(track.seconds) || this.parseDuration(track.duration) || (this.nativeAudio?.duration ? Math.round(this.nativeAudio.duration) : 0) || (typeof window.audioEngine?.getDuration === 'function' ? Math.round(window.audioEngine.getDuration()) : 0));
    if (actualDuration > 0 && (!track.seconds || forceRefresh)) track.seconds = actualDuration;

    try {
      const isPlayingStudioYt = this.currentAudioMode === 'yt' && Boolean(track.resolvedStudioId && playingYtId === track.resolvedStudioId);
      const isTopicTrack = (typeof track.artist === 'string' && track.artist.toLowerCase().includes('- topic')) ||
                           (typeof track.author === 'string' && track.author.toLowerCase().includes('- topic')) ||
                           (track.source === 'ytmusic') ||
                           isPlayingStudioYt;
      const videoId = activeVideoId;
      const preferStudioParam = (this.currentAudioMode !== 'yt' || isPlayingStudioYt) ? 'true' : 'false';
      const mediaDur = (this.nativeAudio && !isNaN(this.nativeAudio.duration) && this.nativeAudio.duration > 0)
        ? Math.round(this.nativeAudio.duration)
        : (window.ytPlayer && typeof window.ytPlayer.getCurrentTime === 'function' && window.ytPlayer.player && typeof window.ytPlayer.player.getDuration === 'function' ? Math.round(window.ytPlayer.player.getDuration()) : '');

      const queryParams = new URLSearchParams({
        title: track.title || '',
        artist: track.artist || '',
        duration: actualDuration > 0 ? String(actualDuration) : '',
        mediaDuration: mediaDur > 0 ? String(mediaDur) : '',
        videoId: videoId,
        source: track.source || (isTopicTrack ? 'ytmusic' : ''),
        preferStudio: preferStudioParam
      });
      if (forceRefresh) {
        queryParams.set('nocache', '1');
      }

      this._lyricsRequestInFlightTrackId = trackId;
      const res = await fetch(`/api/lyrics?${queryParams.toString()}`);
      if (!res.ok) throw new Error('Network error');
      const data = await res.json();

      // Guard against race conditions if song switched or newer lyrics fetch started
      if (this.currentLyricsTrackId !== trackId || this._lyricsRequestSeq !== lyricsReqSeq) return;
      if (this._lyricsRequestInFlightTrackId === trackId) {
        this._lyricsRequestInFlightTrackId = null;
      }

      if (data.resolvedStudioId) {
        track.resolvedStudioId = data.resolvedStudioId;
        // If playback already fell back to YouTube IFrame on a non-studio (MV) video ID,
        // seamlessly upgrade YouTube playback to the resolved Studio Audio ID so audio & lyrics match 100%.
        const nowYtId = (this.currentAudioMode === 'yt')
          ? (window.ytPlayer?.player?.getVideoData?.()?.video_id || window.ytPlayer?.currentTrack?.id || videoId)
          : '';
        if (this.currentAudioMode === 'yt' && this.currentTrack === track && window.ytPlayer &&
            data.resolvedStudioId.length === 11 && nowYtId && nowYtId !== data.resolvedStudioId) {
          const curPos = this.getCurrentPlaybackTime();
          const resumeAt = (curPos > 1.5 && curPos < 18) ? curPos : 0;
          this._lastYtDurationChecked = false;
          window.ytPlayer.loadAndPlay({ ...track, id: data.resolvedStudioId });
          if (resumeAt > 0 && typeof window.ytPlayer.seekTo === 'function') {
            setTimeout(() => {
              if (this.currentTrack === track && this.currentAudioMode === 'yt') {
                window.ytPlayer.seekTo(resumeAt);
              }
            }, 700);
          }
          this.renderCinemaLyrics(track, overrideDuration, true);
          return;
        }
      } else if (this.currentAudioMode === 'yt' && this.currentTrack === track && preferStudioParam === 'true' && !isPlayingStudioYt) {
        // Audio fell back to YouTube MV while preferStudio=true request was in flight and no Studio ID existed;
        // re-fetch once with preferStudio=false so server applies MV intro offset against mediaDuration.
        this.renderCinemaLyrics(track, overrideDuration, true);
        return;
      }

      this.currentLeadingSilence = Number(data.leadingSilence) || 0;
      this.hasWordSync = Boolean(data.hasWordSync);

      // Primary: Use pre-romanized parsedLyrics if available from server
      if (data.found && data.parsedLyrics && Array.isArray(data.parsedLyrics) && data.parsedLyrics.length > 0) {
        this.currentLyricsData = data.parsedLyrics;
        this.currentLyricsLang = data.detectedLang || null;
        this.currentHasRomaji = Boolean(data.hasRomaji);
        track._parsedLyrics = data.parsedLyrics;
        track._lyricsType = data.syncedLyrics ? 'synced' : 'plain';
        track._lyricsLang = data.detectedLang || null;
        track._hasRomaji = this.currentHasRomaji;
        track._hasWordSync = this.hasWordSync;
        track._cachedForTrackId = trackId;
        track._cachedForAudioMode = this.currentAudioMode;
        track._cachedForVideoId = videoId;
        track._lyricsEngineVersion = 'v84';

        track._braccatoLyrics = data.braccatoLyrics || null;
        this.displayLyricsList(data.parsedLyrics, track._lyricsType, data.detectedLang, this.currentHasRomaji, this.hasWordSync, data.braccatoLyrics);
        const curTime = this.getCurrentPlaybackTime();
        this.updateActiveLyricsLine(curTime);
        return;
      }

      if (data.found && data.syncedLyrics) {
        // Parse LRC format [mm:ss.xx] fallback
        const lrcLines = data.syncedLyrics.split('\n');
        const parsed = [];
        const lrcRegex = /^\[(\d{2}):(\d{2}(?:\.\d+)?)\]\s*(.*)$/;
        for (const line of lrcLines) {
          const match = line.trim().match(lrcRegex);
          if (match) {
            const m = parseInt(match[1], 10);
            const s = parseFloat(match[2]);
            const time = m * 60 + s;
            const text = match[3].trim();
            if (text) {
              parsed.push({ time, text });
            }
          }
        }

        if (parsed.length > 0) {
          this.currentLyricsData = parsed;
          track._parsedLyrics = parsed;
          track._lyricsType = 'synced';
          this.displayLyricsList(parsed, 'synced');
          const curTime = this.getCurrentPlaybackTime();
          this.updateActiveLyricsLine(curTime);
          return;
        }
      }

      if (data.found && data.plainLyrics) {
        // Plain lyrics: spread lines across duration
        const rawLines = data.plainLyrics.split('\n')
          .map(l => l.trim())
          .filter(l => l.length > 0 && !l.startsWith('[') && !l.startsWith('('));
        const dur = this.parseDuration(track.duration) || data.duration || 180;
        const interval = dur / (rawLines.length + 1);
        const parsed = rawLines.map((text, idx) => ({
          time: Math.floor(interval * (idx + 0.6)),
          text
        }));

        this.currentLyricsData = parsed;
        track._parsedLyrics = parsed;
        track._lyricsType = 'plain';
        this.displayLyricsList(parsed, 'plain');
        const curTime = this.getCurrentPlaybackTime();
        this.updateActiveLyricsLine(curTime);
        return;
      }

      if (data.instrumental) {
        if (this.cinemaLyricsBadge) {
          this.cinemaLyricsBadge.className = 'cinema-lyrics-badge info';
          this.cinemaLyricsBadge.textContent = 'INSTRUMENTAL';
        }
        if (this.btnToggleRomaji) this.btnToggleRomaji.style.display = 'none';
        if (this.cinemaLeadInDots) this.cinemaLeadInDots.style.display = 'none';
        if (loadingBox) loadingBox.style.display = 'none';
        if (this.braccatoLyricsEl) this.braccatoLyricsEl.style.display = 'none';
        if (fallbackBox) fallbackBox.style.display = 'none';
        if (emptyBox) {
          emptyBox.innerHTML = `
            <div class="cinema-lyrics-empty-icon">
              <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>
            </div>
            <div class="cinema-lyrics-empty-title">Trek Instrumental</div>
            <div class="cinema-lyrics-empty-desc">Lagu ini tidak memiliki vokal. Nikmati alunan instrumen & resonansi visualizer studio.</div>
          `;
          emptyBox.style.display = 'flex';
        }
        return;
      }

      // No lyrics found
      if (this.cinemaLyricsBadge) {
        this.cinemaLyricsBadge.className = 'cinema-lyrics-badge muted';
        this.cinemaLyricsBadge.textContent = 'TIDAK ADA LIRIK';
      }
      if (this.btnToggleRomaji) this.btnToggleRomaji.style.display = 'none';
      if (this.cinemaLeadInDots) this.cinemaLeadInDots.style.display = 'none';
      if (loadingBox) loadingBox.style.display = 'none';
      if (this.braccatoLyricsEl) this.braccatoLyricsEl.style.display = 'none';
      if (fallbackBox) fallbackBox.style.display = 'none';
      if (emptyBox) {
        emptyBox.innerHTML = `
          <div class="cinema-lyrics-empty-icon">
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
          </div>
          <div class="cinema-lyrics-empty-title">Lirik Belum Tersedia</div>
          <div class="cinema-lyrics-empty-desc">Lirik untuk lagu "<b>${this.escapeHtml(track.title)}</b>" belum terdaftar dalam database sinkronisasi.</div>
        `;
        emptyBox.style.display = 'flex';
      }
    } catch (err) {
      if (this.currentLyricsTrackId !== trackId || this._lyricsRequestSeq !== lyricsReqSeq) return;
      if (this.cinemaLyricsBadge) this.cinemaLyricsBadge.style.display = 'none';
      if (this.btnToggleRomaji) this.btnToggleRomaji.style.display = 'none';
      if (this.cinemaLeadInDots) this.cinemaLeadInDots.style.display = 'none';
      const loadingBox = document.getElementById('cinema-lyrics-loading');
      const emptyBox = document.getElementById('cinema-lyrics-empty');
      const fallbackBox = document.getElementById('cinema-lyrics-fallback');
      if (loadingBox) loadingBox.style.display = 'none';
      if (this.braccatoLyricsEl) this.braccatoLyricsEl.style.display = 'none';
      if (fallbackBox) fallbackBox.style.display = 'none';
      if (emptyBox) {
        emptyBox.innerHTML = `
          <div class="cinema-lyrics-empty-desc">Gagal memuat lirik. Silakan periksa koneksi internet Anda.</div>
        `;
        emptyBox.style.display = 'flex';
      }
    } finally {
      if (this._lyricsRequestSeq === lyricsReqSeq && this._lyricsRequestInFlightTrackId === trackId) {
        this._lyricsRequestInFlightTrackId = null;
      }
    }
  }

  formatToBraccatoLyrics(lines) {
    if (!lines || !Array.isArray(lines) || lines.length === 0) return null;
    return lines.map(item => {
      const startTimeMs = Math.round((item.time || 0) * 1000);
      const endTimeMs = item.endTime ? Math.round(item.endTime * 1000) : (startTimeMs + 3500);
      const durationMs = Math.max(500, endTimeMs - startTimeMs);

      let parts = undefined;
      if (Array.isArray(item.words) && item.words.length > 0) {
        const validWords = item.words.filter(w => w.text && w.text.trim());
        if (validWords.length > 0) {
          parts = validWords.map(w => ({
            startTimeMs: Math.round((w.begin || 0) * 1000),
            durationMs: Math.max(50, Math.round(((w.end || w.begin) - w.begin) * 1000)),
            words: w.trailingSpace ? `${w.text} ` : w.text
          }));
        }
      }

      let timedRomanization = undefined;
      if (Array.isArray(item.romajiWords) && item.romajiWords.length > 0) {
        const validRomaji = item.romajiWords.filter(w => w.text && w.text.trim());
        if (validRomaji.length > 0) {
          timedRomanization = validRomaji.map(w => ({
            startTimeMs: Math.round((w.begin || 0) * 1000),
            durationMs: Math.max(50, Math.round(((w.end || w.begin) - w.begin) * 1000)),
            words: w.trailingSpace ? `${w.text} ` : w.text
          }));
        }
      }

      return {
        startTimeMs,
        durationMs,
        words: item.text || '',
        parts,
        romanization: item.romaji || undefined,
        timedRomanization
      };
    });
  }

  displayLyricsList(lines, type = 'synced', lang = null, hasRomaji = false, hasWordSync = false, braccatoData = null) {
    if (!this.cinemaLyricsStream) return;

    this.currentLyricsLang = lang || this.currentLyricsLang;
    const hasRomajiLines = Boolean(hasRomaji) || (Array.isArray(lines) && lines.some(item => Boolean(item.romaji)));
    this.currentHasRomaji = hasRomajiLines;
    this.hasWordSync = Boolean(hasWordSync) || (Array.isArray(lines) && lines.some(item => Array.isArray(item.words) && item.words.length > 0));

    // Handle Romaji Toggle Chip visibility
    if (this.btnToggleRomaji) {
      if (hasRomajiLines) {
        this.btnToggleRomaji.style.display = 'inline-flex';
        this.updateRomajiUI();
      } else {
        this.btnToggleRomaji.style.display = 'none';
      }
    }

    if (this.cinemaLyricsBadge) {
      this.cinemaLyricsBadge.style.display = 'inline-flex';
      if (type === 'synced') {
        if (this.currentTrack && this.currentTrack.type === 'suno') {
          this.cinemaLyricsBadge.className = 'cinema-lyrics-badge suno';
          this.cinemaLyricsBadge.innerHTML = this.hasWordSync
            ? `<span class="badge-dot pulse"></span> ⚡ SUNO REALTIME WORD SYNC`
            : `<span class="badge-dot pulse"></span> ⚡ SUNO MASTER SYNC`;
        } else if (this.hasWordSync) {
          if (this.currentLyricsLang === 'ja') {
            this.cinemaLyricsBadge.className = 'cinema-lyrics-badge romaji-ja';
            this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> 🇯🇵 BETTER LYRICS • ROMAJI`;
          } else if (this.currentLyricsLang === 'ko') {
            this.cinemaLyricsBadge.className = 'cinema-lyrics-badge romaji-ko';
            this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> 🇰🇷 BETTER LYRICS • ROMAJA`;
          } else if (this.currentLyricsLang === 'zh') {
            this.cinemaLyricsBadge.className = 'cinema-lyrics-badge romaji-zh';
            this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> 🇨🇳 BETTER LYRICS • PINYIN`;
          } else {
            this.cinemaLyricsBadge.className = 'cinema-lyrics-badge synced';
            this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> BETTER LYRICS (TTML)`;
          }
        } else {
          if (this.currentLyricsLang === 'ja') {
            this.cinemaLyricsBadge.className = 'cinema-lyrics-badge romaji-ja';
            this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> 🇯🇵 ROMAJI SYNC`;
          } else if (this.currentLyricsLang === 'ko') {
            this.cinemaLyricsBadge.className = 'cinema-lyrics-badge romaji-ko';
            this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> 🇰🇷 ROMAJA SYNC`;
          } else if (this.currentLyricsLang === 'zh') {
            this.cinemaLyricsBadge.className = 'cinema-lyrics-badge romaji-zh';
            this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> 🇨🇳 PINYIN SYNC`;
          } else {
            this.cinemaLyricsBadge.className = 'cinema-lyrics-badge synced';
            this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> BETTER LYRICS`;
          }
        }
      } else if (type === 'suno_ai') {
        this.cinemaLyricsBadge.className = 'cinema-lyrics-badge suno';
        this.cinemaLyricsBadge.innerHTML = `<span class="badge-dot pulse"></span> ⚡ SUNO AI SYNCED`;
      } else {
        this.cinemaLyricsBadge.className = 'cinema-lyrics-badge plain';
        this.cinemaLyricsBadge.textContent = 'LIRIK TEKS';
      }
    }

    const panel = document.getElementById('cinema-lyrics-panel');
    if (panel) {
      panel.classList.toggle('hide-romaji', !this.isRomajiEnabled);
    }

    const loadingBox = document.getElementById('cinema-lyrics-loading');
    const emptyBox = document.getElementById('cinema-lyrics-empty');
    const noteEl = document.getElementById('lyrics-loading-note');
    const fallbackBox = document.getElementById('cinema-lyrics-fallback');

    if (loadingBox) loadingBox.style.display = 'none';
    if (emptyBox) emptyBox.style.display = 'none';
    if (noteEl) noteEl.style.display = 'none';

    // Primary: Native Liquid Light Better Lyrics Engine (Apple Music Syllable Glow)
    if (this.braccatoLyricsEl) {
      this.braccatoLyricsEl.style.display = 'none';
    }

    if (fallbackBox) {
      fallbackBox.style.display = 'block';
      fallbackBox.innerHTML = lines.map((item, idx) => {
        let mainContent = '';
        if (Array.isArray(item.words) && item.words.length > 0) {
          mainContent = item.words.map((w, wIdx) => {
            const hasSpace = (w.trailingSpace !== false);
            return `<span class="cinema-lyric-word ${hasSpace ? 'has-space' : ''}" data-begin="${w.begin}" data-end="${w.end}">${this.escapeHtml(w.text)}</span>`;
          }).join('');
        } else {
          mainContent = this.escapeHtml(item.text);
        }

        const hasWordSync = (Array.isArray(item.words) && item.words.length > 0) || (Array.isArray(item.romajiWords) && item.romajiWords.length > 0);

        let romajiContent = '';
        if (item.romaji) {
          const rWords = (Array.isArray(item.romajiWords) && item.romajiWords.length > 0)
            ? item.romajiWords
            : (hasWordSync && Array.isArray(item.words) && item.words.some(w => w.romaji)
                ? item.words.map(w => ({ text: w.romaji || w.text, begin: w.begin, end: w.end, trailingSpace: w.trailingSpace }))
                : null);

          if (rWords && rWords.length > 0) {
            romajiContent = `<div class="lyric-romaji-text">` + rWords.map((w, wIdx) => {
              const hasSpace = (w.trailingSpace !== false);
              return `<span class="cinema-lyric-word-romaji ${hasSpace ? 'has-space' : ''}" data-begin="${w.begin}" data-end="${w.end}">${this.escapeHtml(w.text)}</span>`;
            }).join('') + `</div>`;
          } else {
            romajiContent = `<div class="lyric-romaji-text">${this.escapeHtml(item.romaji)}</div>`;
          }
        }

        let sectionBadge = '';
        if (item.section && (!lines[idx - 1] || lines[idx - 1].section !== item.section)) {
          sectionBadge = `<div class="cinema-lyric-section-pill">${this.escapeHtml(item.section)}</div>`;
        }

        return `
          ${sectionBadge}
          <div class="cinema-lyric-line ${item.romaji ? 'has-romaji' : ''} ${hasWordSync ? 'has-word-sync' : ''}" data-idx="${idx}" data-time="${item.time}" title="Klik untuk lompat ke ${this.formatTime(item.time)}">
            <div class="lyric-main-text">${mainContent}</div>
            ${romajiContent}
          </div>
        `;
      }).join('');
    }

    if (this.motionLyricsEngine) {
      this.motionLyricsEngine.setTrack(this.currentTrack, lines);
    }
    if (this.ambientStageEngine) {
      this.ambientStageEngine.showRomaji = this.isRomajiEnabled;
      this.ambientStageEngine.setTrack(this.currentTrack, lines);
      this.syncAmbientControlPills();
    }
    this.applyCinemaMotionUI();
    this.syncDynamicIsland(true);
  }

  getCurrentPlaybackTime() {
    let rawTime = 0;
    const isNative = (this.currentAudioMode === 'native' || this.currentTrack?.type === 'suno' || this.currentTrack?.type === 'local');

    if (isNative && this.nativeAudio) {
      rawTime = this.nativeAudio.currentTime || 0;
      const isNativeWaiting = Boolean(this._isNativeBuffering && this.nativeAudio.readyState < 3);
      // Hanya freeze jika sedang seeking, paused, buffering mid-track, atau audio belum memuat data sama sekali (readyState < 2 dan rawTime === 0)
      if (this.nativeAudio.seeking || this.nativeAudio.paused || isNativeWaiting || (this.nativeAudio.readyState < 2 && rawTime === 0)) {
        this._lastMediaTime = rawTime;
        this._clockAnchorPerf = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        this._lastEmittedPlaybackTime = rawTime;
        return rawTime;
      }
    } else if (window.ytPlayer) {
      rawTime = window.ytPlayer.getCurrentTime() || 0;
      if (!window.ytPlayer.isPlaying || window.ytPlayer._isBuffering) {
        this._lastMediaTime = rawTime;
        this._clockAnchorPerf = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        this._lastEmittedPlaybackTime = rawTime;
        return rawTime;
      }
    }

    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

    if (!this.isPlaying) {
      this._lastMediaTime = rawTime;
      this._clockAnchorPerf = now;
      this._lastEmittedPlaybackTime = rawTime;
      return Math.max(0, rawTime);
    }

    // Better Lyrics Carried-Clock Engine:
    // Update anchor whenever raw media time refreshes (different from previous frame's reading)
    // or when a seek/jump occurred (|rawTime - _lastMediaTime| > 0.6s)
    if (this._lastMediaTime === undefined || this._lastMediaTime !== rawTime || !this._clockAnchorPerf) {
      this._lastMediaTime = rawTime;
      // If the difference between raw media time and our current extrapolated clock is tiny (< 80ms),
      // smoothly absorb it so there is zero micro-stutter
      if (this._clockAnchorPerf && this._lastEmittedPlaybackTime !== undefined && Math.abs(rawTime - this._lastEmittedPlaybackTime) < 0.08) {
        this._clockAnchorMedia = this._lastEmittedPlaybackTime;
      } else {
        this._clockAnchorMedia = rawTime;
      }
      this._clockAnchorPerf = now;
    }

    let computedTime = rawTime;
    // In both Chromium HTMLAudio and YouTube iframe API, smoothly bridge between media polling ticks (100% stutter-free)
    // Safety cap at 1000ms (never prematurely freeze mid-stream between 250ms browser ticks)
    const carriedMs = Math.min(Math.max(now - this._clockAnchorPerf, 0), 1000);
    const rate = (isNative ? this.nativeAudio?.playbackRate : (window.ytPlayer?.getPlaybackRate?.() || 1.0)) || 1.0;
    computedTime = this._clockAnchorMedia + (carriedMs * rate) / 1000;

    // Strict Monotonic Guarantee (Better Lyrics standard):
    // Clock must never move backwards during forward playback unless an explicit user seek occurs (> 0.5s jump)
    if (this._lastEmittedPlaybackTime !== undefined && Math.abs(computedTime - this._lastEmittedPlaybackTime) < 0.5) {
      computedTime = Math.max(this._lastEmittedPlaybackTime, computedTime);
    }
    this._lastEmittedPlaybackTime = computedTime;

    return Math.max(0, computedTime);
  }

  startLyricsSyncLoop() {
    if (this._isAppInBackground || this._lyricsSyncRaf) return;
    const tick = () => {
      if (this.isPlaying) {
        this._lastRafLyricsTick = Date.now();
        const cur = this.getCurrentPlaybackTime();
        if (cur !== undefined && !isNaN(cur)) {
          this.updateActiveLyricsLine(cur);
        }
        this._lyricsSyncRaf = requestAnimationFrame(tick);
      } else {
        this._lyricsSyncRaf = null;
      }
    };
    this._lyricsSyncRaf = requestAnimationFrame(tick);
  }

  stopLyricsSyncLoop() {
    if (this._lyricsSyncRaf) {
      cancelAnimationFrame(this._lyricsSyncRaf);
      this._lyricsSyncRaf = null;
    }
  }

  seekToTimestamp(seekTime) {
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    this._lastMediaTime = seekTime;
    this._clockAnchorMedia = seekTime;
    this._clockAnchorPerf = now;
    this._lastEmittedPlaybackTime = seekTime;

    if (this.currentAudioMode === 'native' || this.currentTrack?.type === 'suno' || this.currentTrack?.type === 'local') {
      if (this.nativeAudio) {
        this.nativeAudio.currentTime = seekTime;
        if (this.nativeAudio.paused) this.nativeAudio.play().catch(() => {});
      }
    } else {
      if (window.ytPlayer) {
        window.ytPlayer.seekTo(seekTime);
        if (!window.ytPlayer.isPlaying) window.ytPlayer.play();
      }
    }
    const dur = this.parseDuration(this.currentTrack?.duration) || 180;
    const pct = Math.min(100, Math.max(0, (seekTime / dur) * 100));
    if (this.progressBar) {
      this.progressBar.value = seekTime;
      this.progressBar.style.setProperty('--seek-pct', `${pct.toFixed(2)}%`);
    }
    if (this.currentTimeEl) {
      this.currentTimeEl.textContent = this.formatTime(seekTime);
    }
    if (this.cinemaProgressBar) {
      this.cinemaProgressBar.value = seekTime;
      this.cinemaProgressBar.style.setProperty('--seek-pct', `${pct.toFixed(2)}%`);
    }
    if (this.cinemaTimeCurrent) {
      this.cinemaTimeCurrent.textContent = this.formatTime(seekTime);
    }
    this.lastScrolledLyricIdx = -1;
    this.updateActiveLyricsLine(seekTime);
  }

  updateActiveLyricsLine(currentSecs) {
    if (!this.cinemaLyricsStream) return;

    // Pure Automatic 1:1 Audio Synchronization (Apple Music & Better Lyrics Master Standard)
    const ACOUSTIC_LEAD_SEC = 0.04; // 40ms acoustic buffer compensation for Web Audio DSP
    let syncTime = (typeof currentSecs === 'number') ? currentSecs : (this.getCurrentPlaybackTime() || 0);
    syncTime = Math.max(0, syncTime + ACOUSTIC_LEAD_SEC);

    if (!this.currentLyricsData || this.currentLyricsData.length === 0) {
      if (this.cinemaLeadInDots) this.cinemaLeadInDots.style.display = 'none';
      const streamLeadIn = document.getElementById('cinema-stream-leadin');
      if (streamLeadIn) streamLeadIn.style.display = 'none';
      if (this.activeLyricIdx !== -1) {
        this.activeLyricIdx = -1;
        this.syncLyricsToMediaNotification();
      }
      return;
    }

    // High-Precision Binary Search for active lyrics line
    let activeIdx = -1;
    const lyrics = this.currentLyricsData;
    let low = 0;
    let high = lyrics.length - 1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      const cur = lyrics[mid];
      const next = lyrics[mid + 1];
      const start = cur.time;
      const nominalEnd = cur.endTime !== undefined ? cur.endTime : (next ? next.time : (start + 5.0));
      const end = (next && next.time > start) ? Math.min(nominalEnd, next.time) : nominalEnd;

      if (syncTime >= start && syncTime < end) {
        activeIdx = mid;
        break;
      } else if (syncTime < start) {
        high = mid - 1;
      } else {
        if (!next || syncTime < next.time) {
          activeIdx = mid;
          break;
        }
        low = mid + 1;
      }
    }

    if (this.isCinemaAmbientMode && window.innerWidth > 768 && this.ambientStageEngine) {
      if (activeIdx !== this.activeLyricIdx) {
        this.activeLyricIdx = activeIdx;
        this._lastLyricProgressHalf = false;
        this.syncLyricsToMediaNotification(syncTime);
      }
      return;
    }

    if (this.isCinemaMotionMode && this.motionLyricsEngine) {
      if (activeIdx !== this.activeLyricIdx) {
        this.activeLyricIdx = activeIdx;
        this._lastLyricProgressHalf = false;
        this.syncLyricsToMediaNotification(syncTime);
      } else if (activeIdx >= 0 && this.currentLyricsData && this.currentLyricsData[activeIdx]) {
        const curL = this.currentLyricsData[activeIdx];
        if (curL.text && curL.text.length > 28) {
          const lStart = curL.time || 0;
          const lEnd = curL.endTime || (lStart + 4.5);
          const lDur = Math.max(1.5, lEnd - lStart);
          const isSecondHalf = (syncTime - lStart) / lDur > 0.45;
          if (this._lastLyricProgressHalf !== isSecondHalf) {
            this._lastLyricProgressHalf = isSecondHalf;
            this.syncLyricsToMediaNotification(syncTime);
          }
        }
      }
      if (!this._isAppInBackground) {
        this.motionLyricsEngine.render(syncTime, activeIdx, { showRomaji: this.isRomajiEnabled });
      }
      return;
    }

    // Apple Music Style Lead-in Countdown Dots (• • •) during intro and musical breaks
    const streamLeadIn = document.getElementById('cinema-stream-leadin');
    const leadInText = document.getElementById('stream-leadin-text');
    let showLeadIn = false;
    let targetVocalTime = 0;
    const firstLine = this.currentLyricsData[0];

    if (firstLine && syncTime < firstLine.time) {
      // Intro countdown: 4.5s down to 0.05s before first lyric line
      targetVocalTime = firstLine.time;
      const diff = targetVocalTime - syncTime;
      if (diff <= 4.5 && diff >= 0.05) {
        showLeadIn = true;
      }
    } else if (activeIdx >= 0 && activeIdx < this.currentLyricsData.length - 1) {
      // Interlude break: when gap between current line end and next line is >= 3.5s
      const currentLine = this.currentLyricsData[activeIdx];
      const nextLine = this.currentLyricsData[activeIdx + 1];
      const curEnd = currentLine.endTime || (currentLine.time + 3.0);
      if (nextLine.time - curEnd >= 3.5) {
        const diff = nextLine.time - syncTime;
        if (diff <= 4.0 && diff >= 0.05) {
          targetVocalTime = nextLine.time;
          showLeadIn = true;
        }
      }
    }

    if (this.cinemaLeadInDots) {
      this.cinemaLeadInDots.style.display = showLeadIn ? 'inline-flex' : 'none';
    }

    if (streamLeadIn) {
      if (showLeadIn) {
        streamLeadIn.style.display = 'inline-flex';
        const diff = targetVocalTime - syncTime;
        const d1 = streamLeadIn.querySelector('.d1');
        const d2 = streamLeadIn.querySelector('.d2');
        const d3 = streamLeadIn.querySelector('.d3');
        if (d1 && d2 && d3) {
          // 3-2-1 countdown rhythm
          d1.classList.toggle('active', diff <= 3.0);
          d2.classList.toggle('active', diff <= 2.0);
          d3.classList.toggle('active', diff <= 1.0);
        }
        if (leadInText) {
          if (diff <= 1.0) leadInText.textContent = '1 • SIAP...';
          else if (diff <= 2.0) leadInText.textContent = '2 • SIAP...';
          else if (diff <= 3.0) leadInText.textContent = '3 • INTRO';
          else leadInText.textContent = 'VOKAL MASUK';
        }
      } else {
        streamLeadIn.style.display = 'none';
      }
    }

    // Smooth scroll anticipation: subtle 120ms glide into the golden-ratio upper third (36%)
    const scrollLeadTime = syncTime + 0.12;
    let scrollTargetIdx = activeIdx;
    for (let i = 0; i < this.currentLyricsData.length; i++) {
      if (scrollLeadTime >= this.currentLyricsData[i].time) {
        scrollTargetIdx = i;
      } else {
        break;
      }
    }
    if (scrollTargetIdx !== this.lastScrolledLyricIdx && scrollTargetIdx >= 0) {
      this.lastScrolledLyricIdx = scrollTargetIdx;
      if (!this._userIsScrollingCinema) {
        const targetLine = this.cinemaLyricsStream.querySelector(`.cinema-lyric-line[data-idx="${scrollTargetIdx}"]`);
        if (targetLine) {
          const stream = this.cinemaLyricsStream;
          const lineTop = targetLine.offsetTop;
          const lineHeight = targetLine.offsetHeight;
          const streamHeight = stream.clientHeight;
          const targetScroll = Math.max(0, lineTop - (streamHeight * 0.36) + (lineHeight / 2));
          if (Math.abs(stream.scrollTop - targetScroll) > 4) {
            stream.scrollTo({ top: targetScroll, behavior: 'smooth' });
          }
        }
      }
    }

    if (activeIdx !== this.activeLyricIdx) {
      const prevIdx = this.activeLyricIdx;
      this.activeLyricIdx = activeIdx;
      this._lastLyricProgressHalf = false;
      this.syncLyricsToMediaNotification(syncTime);
      if (this._isAppInBackground) {
        return; // Screen off/minimized: keep notification lyrics live, skip heavy DOM/scroll work
      }
      this.cinemaLyricsStream.classList.toggle('has-active', activeIdx >= 0);

      // High-performance targeted update: only modify changed lines during normal forward playback
      if (prevIdx >= 0 && activeIdx === prevIdx + 1) {
        const prevLine = this.cinemaLyricsStream.querySelector(`.cinema-lyric-line[data-idx="${prevIdx}"]`);
        if (prevLine) {
          prevLine.classList.remove('active');
          if (prevLine.classList.contains('has-word-sync')) {
            const allWords = prevLine.querySelectorAll('.cinema-lyric-word, .cinema-lyric-word-romaji, .lyric-word, .romaji-word');
            for (let i = 0; i < allWords.length; i++) {
              allWords[i].style.setProperty('--fill-pct', '100%');
              allWords[i].classList.remove('active');
              allWords[i].classList.add('passed');
            }
          }
        }
        if (activeIdx >= 0) {
          const curLine = this.cinemaLyricsStream.querySelector(`.cinema-lyric-line[data-idx="${activeIdx}"]`);
          if (curLine) {
            curLine.classList.add('active');
          }
        }
      } else {
        // Full sweep on song start, seek, or skip
        const lines = this.cinemaLyricsStream.querySelectorAll('.cinema-lyric-line');
        lines.forEach((line, idx) => {
          const isActive = (idx === activeIdx);
          line.classList.toggle('active', isActive);
          if (idx < activeIdx) {
            // Past lines: ensure all syllables are fully swept and marked passed
            if (line.classList.contains('has-word-sync')) {
              const allWords = line.querySelectorAll('.cinema-lyric-word, .cinema-lyric-word-romaji, .lyric-word, .romaji-word');
              allWords.forEach(w => {
                w.style.setProperty('--fill-pct', '100%');
                w.classList.remove('active');
                w.classList.add('passed');
              });
            }
          } else if (idx > activeIdx) {
            // Future lines: reset syllables to initial unhighlighted state
            if (line.classList.contains('has-word-sync')) {
              const allWords = line.querySelectorAll('.cinema-lyric-word, .cinema-lyric-word-romaji, .lyric-word, .romaji-word');
              allWords.forEach(w => {
                w.style.setProperty('--fill-pct', '0%');
                w.classList.remove('active', 'passed');
              });
            }
          }
        });
      }
    }

    // For long multi-phrase lines, check if progress has crossed mid-point to slide phrase in notification
    if (activeIdx >= 0 && this.currentLyricsData && this.currentLyricsData[activeIdx]) {
      const curL = this.currentLyricsData[activeIdx];
      if (curL.text && curL.text.length > 28) {
        const lStart = curL.time || 0;
        const lEnd = curL.endTime || (lStart + 4.5);
        const lDur = Math.max(1.5, lEnd - lStart);
        const isSecondHalf = (syncTime - lStart) / lDur > 0.45;
        if (this._lastLyricProgressHalf !== isSecondHalf) {
          this._lastLyricProgressHalf = isSecondHalf;
          this.syncLyricsToMediaNotification(syncTime);
        }
      }
    }

    // Syllable-Level Continuous Gradient Sweep Animation via Pure Binary Search
    if (activeIdx >= 0) {
      const activeLineEl = this.cinemaLyricsStream.querySelector(`.cinema-lyric-line[data-idx="${activeIdx}"]`);
      if (activeLineEl && activeLineEl.classList.contains('has-word-sync')) {
        const words = activeLineEl.querySelectorAll('.cinema-lyric-word, .lyric-word');
        const romajiWords = activeLineEl.querySelectorAll('.cinema-lyric-word-romaji, .romaji-word');
        const count = words.length;

        // Animate Original Kanji / Syllables
        if (words && words.length > 0) {
          const count = words.length;
          let low = 0;
          let high = count - 1;
          let activeWordIdx = -1;

          while (low <= high) {
            const mid = (low + high) >> 1;
            const wEl = words[mid];
            const wBegin = Number(wEl.dataset.begin || wEl.getAttribute('data-begin')) || 0;
            const wEnd = Number(wEl.dataset.end || wEl.getAttribute('data-end')) || (wBegin + 0.05);

            if (syncTime >= wBegin && syncTime < wEnd) {
              activeWordIdx = mid;
              break;
            } else if (syncTime < wBegin) {
              high = mid - 1;
            } else {
              low = mid + 1;
            }
          }

          if (activeWordIdx !== -1) {
            for (let i = 0; i < activeWordIdx; i++) {
              words[i].style.setProperty('--fill-pct', '100%');
              words[i].classList.add('passed');
              words[i].classList.remove('active');
            }

            const activeEl = words[activeWordIdx];
            const aBegin = Number(activeEl.dataset.begin || activeEl.getAttribute('data-begin')) || 0;
            const aEnd = Number(activeEl.dataset.end || activeEl.getAttribute('data-end')) || (aBegin + 0.05);
            const aDur = Math.max(0.001, aEnd - aBegin);
            const leadSec = Math.min(0.08, aDur * 0.10);
            const rawPct = ((syncTime + leadSec - aBegin) / aDur) * 100;
            const pct = Math.min(100, Math.max(0, rawPct));

            activeEl.style.setProperty('--fill-pct', `${pct}%`);
            activeEl.classList.add('active');
            activeEl.classList.remove('passed');

            for (let i = activeWordIdx + 1; i < count; i++) {
              words[i].style.setProperty('--fill-pct', '0%');
              words[i].classList.remove('active', 'passed');
            }
          } else {
            const firstBegin = Number(words[0].dataset.begin || words[0].getAttribute('data-begin')) || 0;
            if (syncTime < firstBegin) {
              for (let i = 0; i < count; i++) {
                words[i].style.setProperty('--fill-pct', '0%');
                words[i].classList.remove('active', 'passed');
              }
            } else {
              for (let i = 0; i < count; i++) {
                const wEnd = Number(words[i].dataset.end || words[i].getAttribute('data-end')) || 0;
                if (syncTime >= wEnd) {
                  words[i].style.setProperty('--fill-pct', '100%');
                  words[i].classList.add('passed');
                  words[i].classList.remove('active');
                } else {
                  words[i].style.setProperty('--fill-pct', '0%');
                  words[i].classList.remove('active', 'passed');
                }
              }
            }
          }
        }

        // Animate Romaji / Romaja Syllables Independently
        if (romajiWords && romajiWords.length > 0) {
          const rCount = romajiWords.length;
          let rLow = 0;
          let rHigh = rCount - 1;
          let activeRIdx = -1;

          while (rLow <= rHigh) {
            const mid = (rLow + rHigh) >> 1;
            const rwEl = romajiWords[mid];
            const rwBegin = Number(rwEl.dataset.begin || rwEl.getAttribute('data-begin')) || 0;
            const rwEnd = Number(rwEl.dataset.end || rwEl.getAttribute('data-end')) || (rwBegin + 0.05);

            if (syncTime >= rwBegin && syncTime < rwEnd) {
              activeRIdx = mid;
              break;
            } else if (syncTime < rwBegin) {
              rHigh = mid - 1;
            } else {
              rLow = mid + 1;
            }
          }

          if (activeRIdx !== -1) {
            for (let i = 0; i < activeRIdx; i++) {
              romajiWords[i].style.setProperty('--fill-pct', '100%');
              romajiWords[i].classList.add('passed');
              romajiWords[i].classList.remove('active');
            }

            const activeREl = romajiWords[activeRIdx];
            const rBegin = Number(activeREl.dataset.begin || activeREl.getAttribute('data-begin')) || 0;
            const rEnd = Number(activeREl.dataset.end || activeREl.getAttribute('data-end')) || (rBegin + 0.05);
            const rDur = Math.max(0.001, rEnd - rBegin);
            const rLeadSec = Math.min(0.08, rDur * 0.10);
            const rRawPct = ((syncTime + rLeadSec - rBegin) / rDur) * 100;
            const rPct = Math.min(100, Math.max(0, rRawPct));

            activeREl.style.setProperty('--fill-pct', `${rPct}%`);
            activeREl.classList.add('active');
            activeREl.classList.remove('passed');

            for (let i = activeRIdx + 1; i < rCount; i++) {
              romajiWords[i].style.setProperty('--fill-pct', '0%');
              romajiWords[i].classList.remove('active', 'passed');
            }
          } else {
            const firstRBegin = Number(romajiWords[0].dataset.begin || romajiWords[0].getAttribute('data-begin')) || 0;
            if (syncTime < firstRBegin) {
              for (let i = 0; i < rCount; i++) {
                romajiWords[i].style.setProperty('--fill-pct', '0%');
                romajiWords[i].classList.remove('active', 'passed');
              }
            } else {
              for (let i = 0; i < rCount; i++) {
                const rwEnd = Number(romajiWords[i].dataset.end || romajiWords[i].getAttribute('data-end')) || 0;
                if (syncTime >= rwEnd) {
                  romajiWords[i].style.setProperty('--fill-pct', '100%');
                  romajiWords[i].classList.add('passed');
                  romajiWords[i].classList.remove('active');
                } else {
                  romajiWords[i].style.setProperty('--fill-pct', '0%');
                  romajiWords[i].classList.remove('active', 'passed');
                }
              }
            }
          }
        }
      }
    }
  }



  getTrackOffsetKey() {
    if (!this.currentTrack) return null;
    return `aura_offset_${this.currentTrack.id || (this.currentTrack.title + '_' + (this.currentTrack.artist || ''))}`;
  }

  getCurrentTrackOffset() {
    const key = this.getTrackOffsetKey();
    if (!key) return 0;
    try {
      const stored = localStorage.getItem(key);
      if (!stored) return 0;
      const num = parseFloat(stored);
      return isNaN(num) ? 0 : num;
    } catch (e) {
      return 0;
    }
  }

  adjustCurrentTrackOffset(deltaSec) {
    const key = this.getTrackOffsetKey();
    if (!key) return;
    try {
      let cur = this.getCurrentTrackOffset();
      cur = Math.round((cur + deltaSec) * 100) / 100;
      cur = Math.max(-10.0, Math.min(10.0, cur));
      if (cur === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, String(cur));
      }
      const t = this.getCurrentPlaybackTime();
      this.updateActiveLyricsLine(t);
      this.updateLyricsOffsetUI();
      const sign = cur > 0 ? '+' : '';
      this.showToast(`⏱ Offset Lirik: ${sign}${cur.toFixed(2)}s (Tersimpan)`, 'info');
    } catch (e) {}
  }

  resetCurrentTrackOffset() {
    const key = this.getTrackOffsetKey();
    if (!key) return;
    try {
      localStorage.removeItem(key);
      const t = this.getCurrentPlaybackTime();
      this.updateActiveLyricsLine(t);
      this.updateLyricsOffsetUI();
      this.showToast('⏱ Offset Lirik direset ke 0.00s', 'info');
    } catch (e) {}
  }

  updateLyricsOffsetUI() {
    const cur = this.getCurrentTrackOffset();
    if (this.braccatoLyricsEl) {
      this.braccatoLyricsEl.style.setProperty('--blyrics-richsync-timing-offset', '0.000s');
      this.braccatoLyricsEl.style.setProperty('--blyrics-timing-offset', '0.000s');
    }
    const el = document.getElementById('cinema-lyrics-offset-val');
    if (!el) return;
    if (cur === 0) {
      el.textContent = '0.00s (Auto Realtime)';
      el.style.color = '#10b981';
    } else {
      const sign = cur > 0 ? '+' : '';
      el.textContent = `${sign}${cur.toFixed(2)}s`;
      el.style.color = cur > 0 ? '#38bdf8' : '#f59e0b';
    }
  }

  escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, m => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[m]));
  }

  escapeJs(str) {
    if (!str) return '';
    return String(str)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '&quot;');
  }

  renderArtistLinks(artistStr, className = 'aura-artist-clickable') {
    if (!artistStr) return 'AuraSound';
    const cleaned = this.cleanArtistName ? this.cleanArtistName(artistStr) : String(artistStr);
    const parts = cleaned.split(/(\s*,\s*|\s+&\s+|\s+[Ff]eat\.?\s+|\s+[Ff]t\.?\s+|\s+[Ww]ith\s+|\s+x\s+)/);
    return parts.map(part => {
      const trimmed = part.trim();
      if (!trimmed || /^([,&]|feat\.?|ft\.?|with|x)$/i.test(trimmed)) {
        return `<span class="artist-sep">${this.escapeHtml(part)}</span>`;
      }
      const rawName = trimmed.replace(/["']/g, '');
      return `<a href="javascript:void(0)" class="${className}" onclick="event.stopPropagation(); window.app.openArtistDetail('${this.escapeJs(rawName)}')" title="Lihat profil ${this.escapeHtml(rawName)}">${this.escapeHtml(trimmed)}</a>`;
    }).join('');
  }

  initMobileUX() {
    const isAndroid = !!window.AuraSoundAndroid || /Android/i.test(navigator.userAgent);
    document.documentElement.classList.toggle('is-android', isAndroid);

    let kbTimer = null;
    const isTextInput = (el) => {
      if (!el || !el.tagName) return false;
      const tag = el.tagName.toUpperCase();
      if (tag === 'TEXTAREA') return true;
      if (tag === 'INPUT') {
        const t = (el.type || 'text').toLowerCase();
        return !['range', 'checkbox', 'radio', 'button', 'submit', 'file', 'hidden'].includes(t);
      }
      return false;
    };

    const setKeyboardOpen = (open) => {
      const mobile = window.innerWidth <= 768;
      document.body.classList.toggle('mobile-keyboard-open', mobile && open);
    };

    document.addEventListener('focusin', (e) => {
      if (window.innerWidth <= 768 && isTextInput(e.target)) {
        clearTimeout(kbTimer);
        setKeyboardOpen(true);
      }
    });

    document.addEventListener('focusout', () => {
      clearTimeout(kbTimer);
      kbTimer = setTimeout(() => {
        if (!isTextInput(document.activeElement)) {
          setKeyboardOpen(false);
        }
      }, 140);
    });

    if (window.visualViewport) {
      const baseHeight = window.innerHeight;
      window.visualViewport.addEventListener('resize', () => {
        if (window.innerWidth > 768) {
          setKeyboardOpen(false);
          return;
        }
        const shrunk = (baseHeight - window.visualViewport.height) > 140;
        if (shrunk || isTextInput(document.activeElement)) {
          setKeyboardOpen(shrunk);
        } else {
          setKeyboardOpen(false);
        }
      });
    }

    // 1. Tactile Tap Ripple on Mobile Interactive Cards & Buttons
    const rippleSelector = '.music-card, .aura-vinyl-card, .aura-mix-card, .aura-bento-card, .aura-resonance-tile, .track-row, .suno-creations-card, .mobile-nav-item, .ytm-chip, .search-filter-pill, .tag-chip, .aura-dsp-pill, .aura-btn-hero-primary, .aura-btn-hero-glass, .aura-btn-hero-outline, .aura-pill-btn-primary, #suno-generate-btn, #btn-open-import-playlist, .playlist-create-btn, .cinema-motion-chip, .cinema-romaji-chip, .motion-style-pill';
    document.addEventListener('pointerdown', (e) => {
      if (window.innerWidth > 768 || e.button > 0) return;
      const target = e.target && e.target.closest ? e.target.closest(rippleSelector) : null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (!rect || rect.width < 16 || rect.height < 16) return;
      const oldRipple = target.querySelector('.aura-tap-ripple');
      if (oldRipple) oldRipple.remove();
      const ripple = document.createElement('span');
      ripple.className = 'aura-tap-ripple';
      ripple.style.left = `${e.clientX - rect.left}px`;
      ripple.style.top = `${e.clientY - rect.top}px`;
      target.appendChild(ripple);
      setTimeout(() => {
        try { ripple.remove(); } catch (err) {}
      }, 480);
    }, { passive: true });

    // 2. Smooth Auto-Center Scroll for Horizontal Filter & Preset Chips
    // Note: .motion-style-pill is centered strictly within #cinema-motion-pills by applyCinemaMotionUI()
    document.addEventListener('click', (e) => {
      if (window.innerWidth > 768) return;
      const chip = e.target && e.target.closest ? e.target.closest('.ytm-chip, .tag-chip, .search-filter-pill') : null;
      if (chip && typeof chip.scrollIntoView === 'function') {
        try {
          chip.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        } catch (err) {}
      }
    }, { passive: true });

    // 3. Interactive Mini Player Swipe Gestures (Swipe Left/Right = Next/Prev, Swipe Up = Open Cinema)
    const miniPlayer = document.getElementById('master-player-bar');
    if (miniPlayer) {
      let mpStartX = 0;
      let mpStartY = 0;
      let mpStartTime = 0;
      let mpSwiping = false;
      const trackInfo = miniPlayer.querySelector('.player-track-info');

      miniPlayer.addEventListener('touchstart', (e) => {
        if (window.innerWidth > 768 || e.touches.length !== 1) return;
        const t = e.touches[0];
        mpStartX = t.clientX;
        mpStartY = t.clientY;
        mpStartTime = Date.now();
        mpSwiping = false;
      }, { passive: true });

      miniPlayer.addEventListener('touchmove', (e) => {
        if (window.innerWidth > 768 || e.touches.length !== 1 || !trackInfo) return;
        const t = e.touches[0];
        const dx = t.clientX - mpStartX;
        const dy = t.clientY - mpStartY;
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          mpSwiping = true;
          miniPlayer.classList.add('is-swiping');
          const clamped = Math.max(-44, Math.min(44, dx * 0.45));
          trackInfo.style.transform = `translate3d(${clamped}px, 0, 0)`;
          trackInfo.style.opacity = String(Math.max(0.55, 1 - Math.abs(clamped) / 70));
        }
      }, { passive: true });

      const resetMiniPlayerSwipe = () => {
        miniPlayer.classList.remove('is-swiping');
        if (trackInfo) {
          trackInfo.style.transform = '';
          trackInfo.style.opacity = '';
        }
      };

      miniPlayer.addEventListener('touchend', (e) => {
        if (window.innerWidth > 768 || !e.changedTouches || e.changedTouches.length === 0) {
          resetMiniPlayerSwipe();
          return;
        }
        const t = e.changedTouches[0];
        const dx = t.clientX - mpStartX;
        const dy = t.clientY - mpStartY;
        const dt = Date.now() - mpStartTime;
        resetMiniPlayerSwipe();

        if (dt < 550) {
          if (dy < -42 && Math.abs(dy) > Math.abs(dx) * 1.35) {
            this.openStudioCinema();
            return;
          }
          if (mpSwiping && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
            if (dx < 0) this.playNext();
            else this.playPrev();
          }
        }
      }, { passive: true });

      miniPlayer.addEventListener('touchcancel', resetMiniPlayerSwipe, { passive: true });
    }

    // 4. Interactive Studio Cinema Swipe-Down Gesture to Dismiss
    const cinemaOverlay = document.getElementById('modal-studio-cinema');
    if (cinemaOverlay) {
      let cStartX = 0;
      let cStartY = 0;
      let cStartTime = 0;
      let cDragging = false;
      let cCurrentDy = 0;

      cinemaOverlay.addEventListener('touchstart', (e) => {
        if (window.innerWidth > 768 || e.touches.length !== 1 || !cinemaOverlay.classList.contains('active')) return;
        const handle = e.target && e.target.closest ? e.target.closest('.cinema-header, .cinema-turntable-deck, .cinema-lyrics-header') : null;
        if (!handle || (e.target.closest && e.target.closest('button, input, a'))) return;
        cStartX = e.touches[0].clientX;
        cStartY = e.touches[0].clientY;
        cStartTime = Date.now();
        cDragging = false;
        cCurrentDy = 0;
      }, { passive: true });

      cinemaOverlay.addEventListener('touchmove', (e) => {
        if (!cStartTime || window.innerWidth > 768 || e.touches.length !== 1) return;
        const dy = e.touches[0].clientY - cStartY;
        const dx = e.touches[0].clientX - cStartX;
        if (!cDragging) {
          if (dy > 10 && dy > Math.abs(dx) * 1.25) {
            cDragging = true;
            cinemaOverlay.classList.add('cinema-dragging');
          } else if (Math.abs(dx) > 14 || dy < -10) {
            cStartTime = 0;
            return;
          }
        }
        if (cDragging) {
          cCurrentDy = Math.max(0, dy);
          cinemaOverlay.style.transform = `translate3d(0, ${cCurrentDy}px, 0)`;
          cinemaOverlay.style.opacity = String(Math.max(0.45, 1 - cCurrentDy / 420));
        }
      }, { passive: true });

      const finishCinemaDrag = () => {
        if (!cStartTime && !cDragging) return;
        const dt = Date.now() - cStartTime;
        const wasDragging = cDragging;
        const dy = cCurrentDy;
        cStartTime = 0;
        cDragging = false;
        cCurrentDy = 0;
        cinemaOverlay.classList.remove('cinema-dragging');
        cinemaOverlay.style.transform = '';
        cinemaOverlay.style.opacity = '';
        if (wasDragging && (dy > 95 || (dy > 48 && dt < 240))) {
          this.closeStudioCinema();
        }
      };

      cinemaOverlay.addEventListener('touchend', finishCinemaDrag, { passive: true });
      cinemaOverlay.addEventListener('touchcancel', finishCinemaDrag, { passive: true });
    }
  }

  switchTab(tabName) {
    const prevTab = this.activeTab;
    this.activeTab = tabName;
    if (window.electronAPI) {
      const isOnline = navigator.onLine !== false;
      const inCreateSubtab = !window.sunoStudio || window.sunoStudio.currentSubTab !== 'library';
      if (tabName === 'suno' && isOnline && inCreateSubtab && typeof window.electronAPI.notifySunoStudioActive === 'function') {
        window.electronAPI.notifySunoStudioActive();
      } else if (prevTab === 'suno' && tabName !== 'suno' && typeof window.electronAPI.notifySunoStudioInactive === 'function') {
        window.electronAPI.notifySunoStudioInactive();
      }
    }
    if (this.cinemaModal && !this.cinemaModal.classList.contains('active')) {
      document.body.classList.remove('cinema-mode-active');
    }
    if (window.innerWidth <= 768) {
      const mc = document.querySelector('.main-content');
      if (mc) mc.scrollTop = 0;
    }
    document.querySelectorAll('.nav-link').forEach(link => {
      link.classList.toggle('active', link.getAttribute('data-tab') === tabName);
    });

    document.querySelectorAll('.view-tab').forEach(view => {
      view.classList.toggle('active', view.id === `view-${tabName}`);
    });

    const artistView = document.getElementById('view-artist');
    if (artistView) {
      artistView.style.display = (tabName === 'artist') ? 'block' : 'none';
    }

    // Specific tab triggers
    if (tabName === 'offline') {
      this.renderOfflineView();
    } else if (tabName === 'suno') {
      if (window.sunoStudio) {
        if (navigator.onLine === false && window.sunoStudio.currentSubTab !== 'library') {
          window.sunoStudio.switchSubTab('library');
        } else {
          window.sunoStudio.renderHistory();
        }
      }
    } else if (tabName === 'favorites') {
      this.renderFavorites();
    } else if (tabName === 'playlists') {
      this.renderPlaylists();
      if (navigator.onLine !== false) this.syncPlaylistsFromServer();
    } else if (tabName === 'home') {
      this.closeHomeAlbumDetail();
      if (navigator.onLine === false) {
        this.renderOfflineFallbackInContainer('ytm-home-content', 'Beranda membutuhkan koneksi internet');
      } else if (!this.hasChosenTaste()) {
        this.renderHomeForSkippedUser();
      }
    } else if (tabName === 'search') {
      if (navigator.onLine === false) {
        this.renderOfflineFallbackInContainer('search-results', 'Pencarian online membutuhkan koneksi internet');
      }
      const isMobile = window.innerWidth <= 768;
      const searchPageInput = document.getElementById('search-page-input');
      const searchInput = document.getElementById('search-input');
      if (isMobile) {
        if (searchPageInput && !searchPageInput.value) {
          setTimeout(() => {
            try { searchPageInput.focus(); } catch (e) {}
          }, 150);
        }
      } else {
        if (searchInput) {
          setTimeout(() => {
            try { searchInput.focus(); } catch (e) {}
          }, 150);
        }
      }
    }
  }

  quickSearch(query) {
    if (!query) return;
    const searchInput = document.getElementById('search-input');
    const searchPageInput = document.getElementById('search-page-input');
    if (searchInput) searchInput.value = query;
    if (searchPageInput) searchPageInput.value = query;

    const searchClearBtn = document.getElementById('btn-search-clear');
    const searchPageClearBtn = document.getElementById('btn-search-page-clear');
    if (searchClearBtn) searchClearBtn.style.display = 'flex';
    if (searchPageClearBtn) searchPageClearBtn.style.display = 'flex';

    if (searchInput) searchInput.blur();
    if (searchPageInput) searchPageInput.blur();

    this.switchTab('search');
    this.searchMusic(query);
  }

  async fetchNetworkInfo() {
    try {
      const res = await fetch('/api/network-info');
      const data = await res.json();
      if (data.success) {
        this.networkInfo = data;
        const qrImg = document.getElementById('connect-qrcode');
        const urlText = document.getElementById('connect-url-text');
        const ipBadge = document.getElementById('badge-mobile-ip');

        if (qrImg) qrImg.src = data.qrCode;
        if (urlText) {
          urlText.textContent = data.accessUrl;
          urlText.href = data.accessUrl;
        }
        if (ipBadge) {
          ipBadge.textContent = `HP: ${data.primaryIp}:${data.port}`;
        }
      }
    } catch (e) {
      console.warn('Network info unavailable:', e);
    }
  }

  setSearchFilter(filter) {
    this.currentSearchFilter = filter || 'all';

    // Update active pill UI classes
    const pills = document.querySelectorAll('.search-filter-pill');
    pills.forEach(pill => {
      if (pill.getAttribute('data-filter') === this.currentSearchFilter) {
        pill.classList.add('active');
      } else {
        pill.classList.remove('active');
      }
    });

    // If there is an existing search query, immediately re-run the search!
    const searchInput = document.getElementById('search-input');
    const query = (this.lastSearchQuery || (searchInput ? searchInput.value : '')).trim();
    if (query) {
      this.switchTab('search');
      this.searchMusic(query, this.currentSearchFilter);
    }
  }

  renderLoadingState(text = 'Memuat...') {
    return `
      <div class="loading-state">
        <div class="simple-pulse-spinner" aria-hidden="true"></div>
        <p>${text}</p>
      </div>
    `;
  }

  async searchMusic(query, filter = this.currentSearchFilter || 'all') {
    this.lastSearchQuery = query;
    this.currentSearchFilter = filter;

    const resultsContainer = document.getElementById('search-results');
    const searchHeader = document.getElementById('search-query-display');
    const searchSubtitle = document.getElementById('search-meta-subtitle');
    const isEn = (this.userProfile?.lang === 'en');

    // Sync active filter pill UI
    const pills = document.querySelectorAll('.search-filter-pill');
    pills.forEach(pill => {
      if (pill.getAttribute('data-filter') === this.currentSearchFilter) {
        pill.classList.add('active');
      } else {
        pill.classList.remove('active');
      }
    });

    const filterLabels = {
      all: isEn ? 'All Versions' : 'Semua Versi',
      official: isEn ? 'Official Only' : 'Official Saja',
      nonofficial: isEn ? 'Non-Official (Covers, Remixes, Lyrics, Live, Dance)' : 'Bukan Official (Cover, Remix, Lyrics, Live, Dance)'
    };

    if (searchHeader) {
      searchHeader.textContent = isEn ? `Results for: "${query}"` : `Hasil untuk: "${query}"`;
    }
    if (searchSubtitle) {
      searchSubtitle.style.display = 'block';
      searchSubtitle.textContent = isEn 
        ? `Filter: ${filterLabels[filter] || 'All'} • Searching YouTube Music...` 
        : `Filter: ${filterLabels[filter] || 'Semua'} • Mencari di YouTube Music...`;
    }

    if (resultsContainer) {
      resultsContainer.innerHTML = this.renderLoadingState(
        isEn ? 'Searching music on YouTube Music...' : 'Mencari di YouTube Music...',
        true,
        5
      );
    }

    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&filter=${encodeURIComponent(filter)}&page=1`);
      const data = await res.json();

      if (data.success && data.tracks && data.tracks.length > 0) {
        this.currentSearchQuery = query;
        this.currentSearchTracks = data.tracks;
        this.currentSearchPage = 1;
        this.currentSearchHasMore = Boolean(data.hasMore);

        if (searchSubtitle) {
          searchSubtitle.textContent = isEn
            ? `Found ${data.tracks.length} songs • Filter: ${filterLabels[filter] || 'All'}`
            : `Ditemukan ${data.tracks.length} lagu • Filter: ${filterLabels[filter] || 'Semua'}`;
        }
        this.renderTrackList(data.tracks, resultsContainer, { listKey: `search-${filter}` });

        if (data.hasMore) {
          const loadMoreWrap = document.createElement('div');
          loadMoreWrap.id = 'search-load-more-wrap';
          loadMoreWrap.style.cssText = 'text-align: center; margin: 24px 0 40px;';
          loadMoreWrap.innerHTML = `
            <button id="btn-load-more-search" class="btn-album-load-more" onclick="window.app.loadMoreSearchResults()">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>
              <span>${isEn ? 'Load More Songs from YouTube Music' : 'Muat Lebih Banyak dari YouTube Music'}</span>
            </button>
          `;
          resultsContainer.appendChild(loadMoreWrap);
        }
      } else {
        if (searchSubtitle) {
          searchSubtitle.textContent = isEn
            ? `No songs found for ${filterLabels[filter] || 'this filter'}`
            : `Tidak ada lagu untuk filter ${filterLabels[filter] || 'ini'}`;
        }
        resultsContainer.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">🔍</div>
            <h3>${isEn ? 'No songs found' : 'Lagu tidak ditemukan'}</h3>
            <p>${filter === 'official' 
              ? (isEn ? 'No official releases found. Try "All Versions" or "Covers & Remixes".' : 'Tidak ditemukan rilisan official. Coba pilih "Semua Versi" atau "Cover & Remix".')
              : (filter === 'nonofficial' 
                ? (isEn ? 'No covers or remixes found for this track. Try "All Versions".' : 'Tidak ditemukan cover atau remix untuk lagu ini. Coba pilih "Semua Versi".')
                : (isEn ? 'Try another keyword or artist name.' : 'Coba kata kunci lain atau nama artis favorit Anda.'))}</p>
          </div>
        `;
      }
    } catch (err) {
      console.error('Search error:', err);
      if (searchSubtitle) searchSubtitle.style.display = 'none';
      resultsContainer.innerHTML = `<p class="error-msg">${isEn ? 'Failed to load search results.' : 'Gagal memuat hasil pencarian.'}</p>`;
    }
  }

  async loadMoreSearchResults() {
    if (!this.currentSearchQuery) return;
    const isEn = (this.userProfile?.lang === 'en');
    const nextPage = (this.currentSearchPage || 1) + 1;
    const btn = document.getElementById('btn-load-more-search');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `
        <span class="simple-pulse-spinner" style="width: 16px; height: 16px; border-width: 2px; margin-right: 8px; display: inline-block; vertical-align: middle;"></span>
        <span>${isEn ? 'Loading more songs...' : 'Memuat lagu lainnya...'}</span>
      `;
    }

    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(this.currentSearchQuery)}&filter=${encodeURIComponent(this.currentSearchFilter || 'all')}&page=${nextPage}`);
      const data = await res.json();

      if (data.success && data.tracks && data.tracks.length > 0) {
        this.currentSearchPage = nextPage;
        this.currentSearchHasMore = Boolean(data.hasMore);

        const existingIds = new Set((this.currentSearchTracks || []).map(t => t.id));
        const newTracks = data.tracks.filter(t => !existingIds.has(t.id));

        if (newTracks.length > 0) {
          this.currentSearchTracks = (this.currentSearchTracks || []).concat(newTracks);
        }

        const resultsContainer = document.getElementById('search-results');
        const searchSubtitle = document.getElementById('search-meta-subtitle');
        if (searchSubtitle) {
          searchSubtitle.textContent = isEn
            ? `Showing ${this.currentSearchTracks.length} songs • YouTube Music Catalog`
            : `Menampilkan ${this.currentSearchTracks.length} lagu • Katalog YouTube Music`;
        }

        if (resultsContainer) {
          this.renderTrackList(this.currentSearchTracks, resultsContainer, { listKey: `search-${this.currentSearchFilter || 'all'}` });
          if (data.hasMore) {
            const loadMoreWrap = document.createElement('div');
            loadMoreWrap.id = 'search-load-more-wrap';
            loadMoreWrap.style.cssText = 'text-align: center; margin: 24px 0 40px;';
            loadMoreWrap.innerHTML = `
              <button id="btn-load-more-search" class="btn-album-load-more" onclick="window.app.loadMoreSearchResults()">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>
                <span>${isEn ? 'Load More Songs from YouTube Music' : 'Muat Lebih Banyak dari YouTube Music'}</span>
              </button>
            `;
            resultsContainer.appendChild(loadMoreWrap);
          }
        }
      } else {
        if (btn) btn.style.display = 'none';
      }
    } catch (err) {
      console.error('loadMoreSearchResults error:', err);
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>${isEn ? 'Try Again' : 'Coba Lagi'}</span>`;
      }
    }
  }

  getDeviceId() {
    if (this.currentUser && this.currentUser.email) {
      return 'usr_' + this.currentUser.email.toLowerCase().replace(/[^a-zA-Z0-9]/g, '_');
    }
    let id = localStorage.getItem('aurasound_device_id');
    if (!id) {
      id = 'dev_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now();
      localStorage.setItem('aurasound_device_id', id);
    }
    return id;
  }

  // ==========================================
  // AI TASTE ONBOARDING & PERSONALIZATION
  // ==========================================
  initTasteOnboarding() {
    const modal = document.getElementById('modal-taste-onboarding');
    if (!modal) return;

    // Event handlers are initialized here; opening is orchestrated by post-splash flow

    // Genre Cards Multi-Select Click Handler
    const genreCards = modal.querySelectorAll('.taste-genre-card');
    const counterEl = document.getElementById('taste-genres-count');

    genreCards.forEach(card => {
      card.addEventListener('click', () => {
        card.classList.toggle('active');
        const newActiveCount = modal.querySelectorAll('.taste-genre-card.active').length;
        if (counterEl) {
          counterEl.textContent = `${newActiveCount} Dipilih`;
        }
      });
    });

    // Mood Chips Single-Select Click Handler
    const moodChips = modal.querySelectorAll('.taste-mood-chip');
    moodChips.forEach(chip => {
      chip.addEventListener('click', () => {
        moodChips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
      });
    });

    // Submit Button Click Handler
    const submitBtn = document.getElementById('btn-submit-taste');
    if (submitBtn) {
      submitBtn.addEventListener('click', () => this.handleTasteSubmit());
    }

    // Close (X) & Skip Button Click Handlers (Permanently marks completed and renders clean home)
    const closeBtn = document.getElementById('btn-close-taste-modal');
    if (closeBtn) {
      closeBtn.onclick = () => this.skipTasteOnboarding();
    }

    const skipBtn = document.getElementById('btn-skip-taste');
    if (skipBtn) {
      skipBtn.onclick = () => this.skipTasteOnboarding();
    }

    // Backdrop click outside card also triggers skip & permanent dismissal
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        this.skipTasteOnboarding();
      }
    });
  }

  // ==========================================
  // PLAY HISTORY & TASTE HELPERS
  // ==========================================
  getPlayHistory() {
    try {
      const saved = localStorage.getItem('aurasound_play_history');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [];
  }

  recordTrackToHistory(track) {
    if (!track || !track.id) return;
    try {
      let history = this.getPlayHistory();
      // Deduplicate by ID
      history = history.filter(h => h.id !== track.id);
      const artistName = track.artist || (track.author ? track.author.name : 'AuraSound');
      const historyItem = {
        id: track.id,
        title: track.title,
        artist: artistName,
        duration: track.duration || '3:30',
        thumbnail: track.thumbnail || '/images/supermix.jpg',
        type: track.type || 'youtube',
        playedAt: Date.now()
      };
      if (track.type === 'suno') {
        if (track.audio_url) historyItem.audio_url = track.audio_url;
        if (track.lyrics) historyItem.lyrics = track.lyrics;
        if (track.syncedLyrics) historyItem.syncedLyrics = track.syncedLyrics;
        if (track.lyrics_synced) historyItem.lyrics_synced = track.lyrics_synced;
        if (track.prompt) historyItem.prompt = track.prompt;
        if (track.tags) historyItem.tags = track.tags;
        if (track.seconds) historyItem.seconds = track.seconds;
      }
      history.unshift(historyItem);
      if (history.length > 50) history = history.slice(0, 50);
      localStorage.setItem('aurasound_play_history', JSON.stringify(history));

      // Persist to Server Database asynchronously
      try {
        const userKey = this.getUserKey();
        fetch('/api/user/history', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-email': this.currentUser?.email || '',
            'x-user-id': userKey,
            'x-device-id': userKey
          },
          body: JSON.stringify({ track, userKey })
        }).catch(err => console.warn('Record history DB warning:', err));
      } catch (e) {}

      // Also notify tasteEngine
      if (window.tasteEngine) {
        window.tasteEngine.recordTrackStart(track);
      }

      // Only auto-refresh Home immediately after the very first song played when skipped taste setup
      // (avoids re-fetching full recommendations & thumbnails on every track change)
      if (this.activeTab === 'home' && !this.hasChosenTaste() && history.length <= 1) {
        clearTimeout(this._refreshHomeDebounce);
        this._refreshHomeDebounce = setTimeout(async () => {
          if (this.activeTab === 'home') {
            const vc = document.querySelector('.views-container');
            const mc = document.querySelector('.main-content');
            const prevVcTop = vc ? vc.scrollTop : 0;
            const prevMcTop = mc ? mc.scrollTop : 0;
            await this.renderHomeForSkippedUser();
            if (vc && prevVcTop > 0) vc.scrollTop = prevVcTop;
            if (mc && prevMcTop > 0) mc.scrollTop = prevMcTop;
          }
        }, 800);
      }
    } catch (e) {
      console.warn('Failed to record track history:', e);
    }
  }

  hasChosenTaste() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem('aurasound_chosen_taste') || localStorage.getItem('aurasound_taste_profile') || 'null');
    } catch (e) {}
    return !!(saved && Array.isArray(saved.genres) && saved.genres.length > 0);
  }

  getChosenTaste() {
    try {
      return JSON.parse(localStorage.getItem('aurasound_chosen_taste') || localStorage.getItem('aurasound_taste_profile') || 'null');
    } catch (e) {
      return null;
    }
  }

  skipTasteOnboarding() {
    const modal = document.getElementById('modal-taste-onboarding');
    if (modal) modal.classList.remove('active');

    // Permanently mark as completed so the popup NEVER shows up again on future visits
    localStorage.setItem('aurasound_taste_completed', 'true');
    localStorage.removeItem('aurasound_chosen_taste');
    localStorage.removeItem('aurasound_taste_profile');

    this.renderHomeForSkippedUser();
    this.showToast('Setup dilewati. Beranda disetel bersih. Mulai putar lagu apa saja untuk meracik Hypermix!', 'info');
  }

  openTasteModal() {
    const modal = document.getElementById('modal-taste-onboarding');
    if (!modal) return;

    // Pre-fill user name from Google account or profile
    const nameInput = document.getElementById('taste-input-name');
    if (nameInput) {
      const preferredName = (this.currentUser?.name) || (this.userProfile?.name && this.userProfile.name !== 'User' ? this.userProfile.name : '');
      if (preferredName) nameInput.value = preferredName;
    }

    // Pre-select existing genres & mood if saved
    const saved = this.getChosenTaste();
    const counterEl = document.getElementById('taste-genres-count');

    if (saved && Array.isArray(saved.genres) && saved.genres.length > 0) {
      modal.querySelectorAll('.taste-genre-card').forEach(c => {
        const g = c.dataset.genre;
        if (saved.genres.includes(g)) {
          c.classList.add('active');
        } else {
          c.classList.remove('active');
        }
      });
      const activeCount = modal.querySelectorAll('.taste-genre-card.active').length;
      if (counterEl) counterEl.textContent = `${activeCount} Dipilih`;
    } else {
      modal.querySelectorAll('.taste-genre-card').forEach(c => c.classList.remove('active'));
      if (counterEl) counterEl.textContent = '0 Dipilih';
    }

    if (saved && saved.mood) {
      modal.querySelectorAll('.taste-mood-chip').forEach(c => {
        if (c.dataset.mood === saved.mood) {
          c.classList.add('active');
        } else {
          c.classList.remove('active');
        }
      });
    }

    modal.classList.add('active');
  }

  async handleTasteSubmit() {
    const modal = document.getElementById('modal-taste-onboarding');
    const loadingOverlay = document.getElementById('taste-loading-overlay');
    const loadingTitle = document.getElementById('taste-loading-title');
    const loadingDesc = document.getElementById('taste-loading-desc');
    const progressBar = document.getElementById('taste-progress-bar');

    const nameInput = document.getElementById('taste-input-name');
    const chosenName = nameInput?.value?.trim() || (this.userProfile?.name && this.userProfile.name !== 'User' ? this.userProfile.name : 'Sobat Musik');

    const activeGenres = Array.from(modal.querySelectorAll('.taste-genre-card.active')).map(c => c.dataset.genre);
    const activeMoodChip = modal.querySelector('.taste-mood-chip.active');
    const chosenMood = activeMoodChip?.dataset?.mood || 'chill';

    if (activeGenres.length === 0) {
      this.showToast('Silakan pilih minimal 1 genre musik favorit Anda', 'info');
      return;
    }

    // Show AI synthesis loader
    if (loadingOverlay) loadingOverlay.style.display = 'flex';
    if (progressBar) progressBar.style.width = '25%';
    if (loadingTitle) loadingTitle.textContent = '🧠 Memetakan DNA Nada & Genre...';
    if (loadingDesc) loadingDesc.textContent = `Menyesuaikan resonansi untuk ${activeGenres.length} genre pilihanmu...`;

    try {
      setTimeout(() => {
        if (progressBar) progressBar.style.width = '65%';
        if (loadingTitle) loadingTitle.textContent = 'Meracik Beranda & Playlist Personal...';
        if (loadingDesc) loadingDesc.textContent = 'Mencari lagu-lagu terbaik dan terpopuler tanpa henti...';
      }, 500);

      const deviceId = this.getDeviceId();
      const res = await fetch('/api/recommendations/personalized-feed', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': deviceId
        },
        body: JSON.stringify({
          name: chosenName,
          genres: activeGenres,
          mood: chosenMood,
          deviceId
        })
      });

      let data = null;
      try {
        const text = await res.text();
        data = JSON.parse(text);
      } catch (parseErr) {
        console.warn('Response from personalized-feed was not JSON:', parseErr.message);
      }

      if (!data || !data.success) {
        throw new Error(data?.error || 'Gagal memuat feed personalisasi dari server');
      }

      if (progressBar) progressBar.style.width = '95%';
      if (loadingTitle) loadingTitle.textContent = '🎧 Menyiapkan Beranda Eksklusifmu...';

      // Update user profile name
      if (this.userProfile) {
        this.userProfile.name = chosenName;
        localStorage.setItem('aurasound_user_profile', JSON.stringify(this.userProfile));
        this.syncProfileUI();
      }

      // Save taste profile & mark onboarding completed
      const chosenTaste = {
        name: chosenName,
        genres: activeGenres,
        mood: chosenMood,
        updatedAt: Date.now()
      };
      localStorage.setItem('aurasound_chosen_taste', JSON.stringify(chosenTaste));
      localStorage.setItem('aurasound_taste_profile', JSON.stringify(chosenTaste));
      localStorage.setItem('aurasound_taste_completed', 'true');

      // Auto-save AI Starter Playlist to user's playlists if returned
      if (data.aiStarterPlaylist) {
        if (!this.playlists) this.playlists = [];
        this.playlists = this.playlists.filter(p => !p.isAiMix);
        this.playlists.unshift(data.aiStarterPlaylist);
        this.savePlaylists();
      }

      // Smooth finish
      setTimeout(() => {
        if (loadingOverlay) loadingOverlay.style.display = 'none';
        modal.classList.remove('active');
        this.renderPersonalizedHome(data);
        this.showToast(`🎉 Feed musik AI siap! Selamat datang di AuraSound, ${chosenName}!`, 'success');
      }, 600);

    } catch (err) {
      console.warn('Taste submit error, using fallback:', err.message);
      if (loadingOverlay) loadingOverlay.style.display = 'none';
      modal.classList.remove('active');
      const fallbackTaste = {
        name: chosenName,
        genres: activeGenres,
        mood: chosenMood,
        updatedAt: Date.now()
      };
      localStorage.setItem('aurasound_chosen_taste', JSON.stringify(fallbackTaste));
      localStorage.setItem('aurasound_taste_profile', JSON.stringify(fallbackTaste));
      localStorage.setItem('aurasound_taste_completed', 'true');
      this.showToast(`Selamat datang di AuraSound, ${chosenName}!`, 'success');
      this.loadYTMHome('all');
    }
  }

  // ==========================================
  // YOUTUBE MUSIC HOME FEED CONTROLLER
  // ==========================================
  async loadYTMHome(mood = 'all', options = {}) {
    const container = document.getElementById('ytm-home-sections');
    if (!container) return;

    const isEn = (this.userProfile?.lang === 'en');
    if (!options.silent || !container.children.length) {
      container.innerHTML = this.renderLoadingState(
        isEn ? 'Loading YouTube Music Home Feed...' : 'Memuat beranda YouTube Music...',
        true,
        4
      );
    }

    try {
      // 1. If mood is 'all', check for user's personalized taste profile vs skipped/dynamic home
      if (mood === 'all') {
        if (this.hasChosenTaste()) {
          const savedTaste = this.getChosenTaste();
          const history = this.getPlayHistory();
          try {
            const res = await fetch(`/api/recommendations/personalized-feed?_t=${Date.now()}`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-cache',
                'x-device-id': this.getDeviceId()
              },
              cache: 'no-store',
              body: JSON.stringify({
                name: this.userProfile?.name || savedTaste.name || 'Sobat Musik',
                genres: savedTaste.genres,
                mood: savedTaste.mood || 'chill',
                history: this.shuffleCopy(history).slice(0, 15),
                favorites: this.shuffleCopy(this.favorites || []).slice(0, 15),
                deviceId: this.getDeviceId()
              })
            });
            const feedText = await res.text();
            const feedData = JSON.parse(feedText);
            if (feedData && feedData.success) {
              this.renderPersonalizedHome(feedData);
              return;
            }
          } catch (feedErr) {
            console.warn('Personalized feed failed, falling back to default home:', feedErr.message);
          }
        } else {
          // If user skipped or has not chosen any taste: render dynamically based on listening history
          await this.renderHomeForSkippedUser();
          return;
        }
      }

      // 2. Otherwise load category/mood feed from YouTube
      const res = await fetch(`/api/home?mood=${encodeURIComponent(mood)}&_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Failed to load home feed');

      if (data.albums) {
        this.homeAlbums = data.albums;
      }

      if (data.moodData) {
        this.cachedMoodData = data.moodData;
        this.cachedUser = data.user;
        this.renderYTMMoodFeed(data.moodData, data.user);
      } else if (data.sections) {
        this.cachedSections = data.sections;
        this.cachedUser = data.user;
        this.renderYTMFullHome(data.sections, data.user);
      }
    } catch (err) {
      console.error('Error in loadYTMHome:', err);
      const isEn = (this.userProfile?.lang === 'en');
      container.innerHTML = `<p class="error-msg">${isEn ? 'Failed to load home feed' : 'Gagal memuat beranda'}: ${err.message}</p>`;
    }
  }

  // ==========================================
  // DYNAMIC SKIPPED USER CONTROLLER (INSTANT RELATED MUSIC)
  // ==========================================
  async renderHomeForSkippedUser() {
    const container = document.getElementById('ytm-home-sections');
    if (!container) return;

    let history = this.getPlayHistory();
    if ((!history || history.length === 0) && this.currentUser && Array.isArray(this.currentUser.playHistory) && this.currentUser.playHistory.length > 0) {
      history = this.currentUser.playHistory;
      try {
        localStorage.setItem('aurasound_play_history', JSON.stringify(history));
      } catch (e) {}
    }

    const importedPlaylists = (this.playlists || []).filter(p => p.isImported || p.source === 'spotify' || p.source === 'youtube');

    // 1. Pengguna belum pernah memutar lagu apapun dan belum mengimpor album (0 lagu & 0 album):
    if ((!history || history.length === 0) && importedPlaylists.length === 0) {
      this.renderEmptyCleanHome();
      return;
    }

    // 2. Begitu mulai mendengar lagu (>= 1 lagu) ATAU mengimpor album:
    // Langsung munculkan lagu yang berkaitan, album vinyl, dan supermix!
    await this.renderRelatedMusicHome(history || []);
  }

  renderEmptyHome() {
    this.renderHomeForSkippedUser();
  }

  // Pure clean state for 0 history plays
  renderEmptyCleanHome() {
    const container = document.getElementById('ytm-home-sections');
    if (!container) return;

    const isEn = (this.userProfile?.lang === 'en');
    const hour = new Date().getHours();
    let greeting = isEn ? 'Welcome' : 'Selamat Datang';
    if (hour >= 4 && hour < 11) { greeting = isEn ? 'Good Morning' : 'Selamat Pagi'; }
    else if (hour >= 11 && hour < 15) { greeting = isEn ? 'Good Afternoon' : 'Selamat Siang'; }
    else if (hour >= 15 && hour < 18) { greeting = isEn ? 'Good Evening' : 'Selamat Sore'; }
    else { greeting = isEn ? 'Good Night' : 'Selamat Malam'; }

    const defaultUserName = isEn ? 'Music Lover' : 'Sobat Musik';
    const userName = (this.userProfile?.name && this.userProfile.name !== 'User') ? this.userProfile.name : defaultUserName;

    let html = `
      <section class="aura-hero-soundstage">
        <div class="aura-hero-mesh-glow"></div>
        <div class="aura-hero-inner">
          <div class="aura-hero-left">
            <div class="aura-greeting-capsule">
              <span class="aura-greeting-tag">AURASOUND HI-FI</span>
              <span class="aura-greeting-dot"></span>
              <span class="aura-dsp-hi-res-tag">${isEn ? 'CLEAN HOME' : 'BERANDA BERSIH'}</span>
            </div>

            <h1 class="aura-hero-title">
              ${greeting}, <span class="aura-title-glow">${userName}</span>
            </h1>

            <p class="aura-hero-desc">
              ${isEn
                ? 'Your home feed is currently clean without default developer preloads. Search and play any song, or configure your music taste to craft personal playlists.'
                : 'Beranda Anda saat ini bersih tanpa lagu bawaan pengembang. Putar lagu apa saja lewat pencarian, atau atur selera musikmu agar sistem dapat meracikkan playlist personal.'}
            </p>

            <div class="aura-hero-actions">
              <button class="aura-btn-hero-primary" onclick="window.app.openTasteModal()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.563-2.512 5.563-5.563C22 6.5 17.5 2 12 2z"/></svg>
                <span>${isEn ? 'Music Taste' : 'Atur Selera Musik'}</span>
              </button>

              <button class="aura-btn-hero-glass" onclick="window.app.switchTab('search')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
                <span>${isEn ? 'Search Music' : 'Cari Lagu Sendiri'}</span>
              </button>

              <button class="aura-btn-hero-outline" onclick="document.getElementById('eq-drawer').classList.toggle('active')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>
                <span>Nahimic 3D Studio</span>
              </button>
            </div>
          </div>

          <div class="aura-hero-right">
            <div class="aura-turntable-card" onclick="window.app.openTasteModal()" style="cursor: pointer;" title="${isEn ? 'Click to configure music taste' : 'Klik untuk mengatur selera musik'}">
              <div class="aura-turntable-chassis">
                <div class="aura-vinyl-record">
                  <div class="aura-vinyl-grooves"></div>
                  <div class="aura-vinyl-sheen"></div>
                  <div class="aura-vinyl-center-label">
                    <div style="font-size: 2rem; display: flex; align-items: center; justify-content: center; height: 100%;">🎵</div>
                  </div>
                </div>
              </div>
              <div class="aura-turntable-footer">
                <span class="aura-turntable-text">${isEn ? 'READY TO PERSONALIZE • CLICK HERE' : 'SIAP DIPERSONALISASI • KLIK DI SINI'}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Clean Neutral State Guidance Banner -->
      <section class="aura-section-wrap" style="margin-top: 24px;">
        <div style="background: rgba(255, 255, 255, 0.03); border: 1px dashed rgba(255, 255, 255, 0.14); border-radius: 20px; padding: 46px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px;">
          <div style="width: 68px; height: 68px; border-radius: 50%; background: rgba(16, 185, 129, 0.12); color: #34d399; display: flex; align-items: center; justify-content: center; font-size: 2rem; box-shadow: 0 0 24px rgba(16, 185, 129, 0.2);">
            🎧
          </div>
          <h3 style="font-size: 1.35rem; font-weight: 800; color: #fff; margin: 0;">${isEn ? 'Your Home Feed is Pure & Clean' : 'Beranda Kamu Masih Bersih'}</h3>
          <p style="font-size: 0.92rem; color: #94a3b8; max-width: 520px; line-height: 1.6; margin: 0;">
            ${isEn
              ? 'You skipped the music taste setup. Your feed is intentionally free of developer preloads. Search and play any track to immediately see related recommendations appear here!'
              : 'Kamu memilih untuk melewati setup selera musik. Beranda sengaja dikosongkan dari lagu-lagu pengembang. Mulai putar lagu apa saja lewat pencarian, dan rekomendasi lagu yang berkaitan akan langsung muncul otomatis di sini!'}
          </p>
          <div style="display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; margin-top: 10px;">
            <button class="aura-btn-hero-primary" onclick="window.app.switchTab('search')" style="padding: 12px 24px; font-size: 0.9rem;">
              <span>🔍 ${isEn ? 'Explore & Search Music' : 'Jelajahi & Cari Musik'}</span>
            </button>
            <button class="aura-btn-hero-glass" onclick="window.app.openTasteModal()" style="padding: 12px 24px; font-size: 0.9rem;">
              <span>🎨 ${isEn ? 'Set Music Taste (Genre & Vibe)' : 'Atur Selera Musik (Genre & Vibe)'}</span>
            </button>
          </div>
        </div>
      </section>
    `;

    container.innerHTML = html;
  }

  // Instant Related Music Home: renders immediately once user has listened to >= 1 song
  async renderRelatedMusicHome(history) {
    const container = document.getElementById('ytm-home-sections');
    if (!container) return;

    const isEn = (this.userProfile?.lang === 'en');
    const defaultUserName = isEn ? 'Music Lover' : 'Sobat Musik';
    const userName = (this.userProfile?.name && this.userProfile.name !== 'User') ? this.userProfile.name : defaultUserName;

    // Fetch dynamic recommendations directly derived from user's listened songs & imported albums
    let hypermixData = null;
    const importedPlaylists = (this.playlists || []).filter(p => (p.isImported || p.source === 'spotify' || p.source === 'youtube' || !p.isAiMix) && Array.isArray(p.tracks) && p.tracks.length > 0);
    try {
      const res = await fetch(`/api/recommendations/hypermix?_t=${Date.now()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
        cache: 'no-store',
        body: JSON.stringify({ history, favorites: this.favorites || [], importedPlaylists })
      });
      hypermixData = await res.json();
    } catch (e) {
      console.warn('Related music fetch failed:', e.message);
    }

    const relatedTracks = (hypermixData && Array.isArray(hypermixData.tracks) && hypermixData.tracks.length > 0)
      ? hypermixData.tracks
      : (this.cachedSections?.quickPicks || history);

    // Load AI-driven dynamic albums & artist/vibe mixes
    let newReleases = (hypermixData && Array.isArray(hypermixData.dynamicAlbums) && hypermixData.dynamicAlbums.length > 0)
      ? hypermixData.dynamicAlbums
      : (this.cachedSections?.newReleases || null);

    let mixedForYou = (hypermixData && Array.isArray(hypermixData.dynamicMixes) && hypermixData.dynamicMixes.length > 0)
      ? hypermixData.dynamicMixes
      : (this.cachedSections?.mixedForYou || null);

    // Strictly ensure My Supermix is never in mixedForYou
    if (Array.isArray(mixedForYou)) {
      mixedForYou = mixedForYou.filter(m => m.id !== 'deck-supermix' && m.albumId !== 'deck-supermix' && m.title !== 'My Supermix');
    }

    if ((!newReleases || !this.homeAlbums) && (!hypermixData || !hypermixData.dynamicAlbums)) {
      try {
        const homeRes = await fetch(`/api/home?mood=all&_t=${Date.now()}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' }
        });
        const homeJson = await homeRes.json();
        if (homeJson.success) {
          if (homeJson.sections && !newReleases) {
            this.cachedSections = homeJson.sections;
            newReleases = homeJson.sections.newReleases;
            mixedForYou = (homeJson.sections.mixedForYou || []).filter(m => m.id !== 'deck-supermix' && m.albumId !== 'deck-supermix' && m.title !== 'My Supermix');
          }
          if (homeJson.albums) {
            this.homeAlbums = homeJson.albums;
          }
        }
      } catch (e) {
        console.warn('Failed to load home albums for shelf:', e);
      }
    }

    // Register track collections
    this.registerTrackList('related-picks', relatedTracks);
    this.registerTrackList('recently-played', history);
    if (newReleases) this.registerTrackList('ytm-new-releases', newReleases);
    if (mixedForYou) this.registerTrackList('ytm-mixed', mixedForYou);

    const isAudioPlaying = (this.nativeAudio && !this.nativeAudio.paused) || (window.ytPlayer && window.ytPlayer.isPlaying);
    const heroThumb = history[0]?.thumbnail || importedPlaylists[0]?.thumbnail || relatedTracks[0]?.thumbnail || '/images/supermix.jpg';
    const topArtistNames = (hypermixData?.artists && hypermixData.artists.length > 0)
      ? hypermixData.artists.join(' • ')
      : (importedPlaylists[0]?.title || history.slice(0, 3).map(h => h.artist).join(' • ') || 'AuraSound AI');

    const hour = new Date().getHours();
    let greeting = isEn ? 'Welcome' : 'Selamat Datang';
    if (hour >= 4 && hour < 11) { greeting = isEn ? 'Good Morning' : 'Selamat Pagi'; }
    else if (hour >= 11 && hour < 15) { greeting = isEn ? 'Good Afternoon' : 'Selamat Siang'; }
    else if (hour >= 15 && hour < 18) { greeting = isEn ? 'Good Evening' : 'Selamat Sore'; }
    else { greeting = isEn ? 'Good Night' : 'Selamat Malam'; }

    // Supermix Availability Logic:
    // Supermix appears if user has playlists OR substantial history (>= 5 songs) OR setup their taste.
    // Fresh users who just listened to 1-4 songs and have 0 playlists get "Lagu Terkait" instead of premature supermix.
    const hasPlaylists = importedPlaylists.length > 0;
    const hasSubstantialHistory = (history && history.length >= 5) || this.hasChosenTaste();
    const shouldShowSupermix = hasPlaylists || hasSubstantialHistory;

    let heroButtonLabel = isEn ? 'Play My Supermix' : 'Putar Supermix';
    let heroAction = "window.app.playHomeAlbum('deck-supermix')";
    let turntableClick = "window.app.openHomeAlbumDetail('deck-supermix')";
    let turntableTag = 'SUPERMIX • TACTILE VINYL • HI-FI';
    let bentoSupermixBadge = isEn ? 'PERSONAL SUPERMIX' : 'SUPERMIX PRIBADI';
    let bentoSupermixTitle = 'My Supermix';
    let bentoSupermixSubtitle = isEn ? 'Auto-Curated for Your Taste' : 'Racikan Otomatis Selera Anda';
    let bentoSupermixDesc = isEn ? 'Crafted automatically from the songs and artists you listen to most.' : 'Diramu otomatis dari lagu dan artis yang sering Anda dengar.';
    let bentoPodClick = "window.app.openHomeAlbumDetail('deck-supermix')";
    let bentoPodPlay = "window.app.playHomeAlbum('deck-supermix')";
    let bentoPodActionLabel = isEn ? 'Open Supermix Tracklist →' : 'Buka Tracklist Supermix →';

    if (shouldShowSupermix) {
      if (importedPlaylists.length >= 2) {
        heroButtonLabel = isEn ? 'Play Supermix' : 'Putar Supermix';
        bentoSupermixBadge = isEn ? 'PERSONAL SUPERMIX' : 'SUPERMIX PRIBADI';
        bentoSupermixTitle = 'My Supermix';
        bentoSupermixSubtitle = isEn ? 'Made for You' : 'Dibuat untuk Anda';
        bentoSupermixDesc = isEn
          ? 'A seamless mix of your playlists and listening history.'
          : 'Kombinasi lagu dari seluruh playlist dan riwayat musik Anda.';
      } else if (importedPlaylists.length === 1) {
        const imp = importedPlaylists[0];
        heroButtonLabel = isEn ? 'Play Supermix' : 'Putar Supermix';
        bentoSupermixBadge = isEn ? 'PERSONAL SUPERMIX' : 'SUPERMIX PRIBADI';
        bentoSupermixTitle = 'My Supermix';
        bentoSupermixSubtitle = isEn ? 'Made for You' : 'Dibuat untuk Anda';
        bentoSupermixDesc = isEn
          ? `A mix from playlist "${imp.title}" and your listening history.`
          : `Kombinasi lagu dari playlist "${imp.title}" dan riwayat musik Anda.`;
      } else {
        heroButtonLabel = isEn ? 'Play My Supermix' : 'Putar Supermix';
        bentoSupermixBadge = isEn ? 'PERSONAL SUPERMIX' : 'SUPERMIX PRIBADI';
        bentoSupermixTitle = 'My Supermix';
        bentoSupermixSubtitle = isEn ? 'Made for You' : 'Dibuat untuk Anda';
        bentoSupermixDesc = isEn
          ? 'A personalized mix of your favorite tracks and new discoveries.'
          : 'Kombinasi lagu favorit dan penemuan musik baru untuk Anda.';
      }
    } else {
      // Clean context without playlists (1-4 song history): Display pure related music without premature supermix
      heroButtonLabel = isEn ? 'Play Related Music' : 'Putar Lagu Terkait';
      heroAction = "window.app.playTrackList(window.app.getRegisteredTrackList('related-picks'), 0)";
      turntableClick = "window.app.playTrackList(window.app.getRegisteredTrackList('related-picks'), 0)";
      turntableTag = isEn ? 'RELATED MUSIC • HI-FI' : 'LAGU TERKAIT • HI-FI';
      bentoSupermixBadge = isEn ? 'RELATED TRACKS' : 'LAGU TERKAIT';
      bentoSupermixTitle = isEn ? 'Related Tracks Mix' : 'Mix Lagu Terkait';
      bentoSupermixSubtitle = isEn ? `Based on "${history[0]?.title || 'Recent Play'}"` : `Berdasarkan "${history[0]?.title || 'Lagu Baru Diputar'}"`;
      bentoSupermixDesc = isEn
        ? `Recommendations derived from "${history[0]?.title || 'recent tracks'}" and ${topArtistNames}.`
        : `Rekomendasi lagu baru yang memiliki aliran dan genre serupa dari lagu yang baru saja Anda nikmati.`;
      bentoPodClick = "window.app.playTrackList(window.app.getRegisteredTrackList('related-picks'), 0)";
      bentoPodPlay = "window.app.playTrackList(window.app.getRegisteredTrackList('related-picks'), 0)";
      bentoPodActionLabel = isEn ? 'Play Related Tracks →' : 'Putar Koleksi Lagu Terkait →';
    }

    let html = `
      <!-- 1. SIGNATURE RELATED MUSIC HERO -->
      <section class="aura-hero-soundstage">
        <div class="aura-hero-mesh-glow"></div>
        <div class="aura-hero-inner">
          <div class="aura-hero-left">
            <div class="aura-greeting-capsule">
              <span class="aura-greeting-tag">${bentoSupermixBadge} • HI-FI SOUNDSTAGE</span>
              <span class="aura-greeting-dot"></span>
              <span class="aura-dsp-hi-res-tag">24-BIT / 96kHz HI-FI</span>
            </div>

            <h1 class="aura-hero-title">
              ${greeting}, <span class="aura-title-glow">${userName}</span>
            </h1>

            <p class="aura-hero-desc">
              ${bentoSupermixDesc} ${isEn ? 'Enhanced with' : 'Suara disempurnakan dengan'} <strong>Dolby Atmos & Nahimic DSP</strong>.
            </p>

            <div class="aura-dna-bar">
              <div class="aura-dna-tag" title="${isEn ? 'Artists and genres related to your listening' : 'Artis dan genre yang baru saja Anda nikmati'}">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 2v20M17 5v14M7 9v6M2 12v0M22 12v0"/></svg>
                <span>${isEn ? 'Related:' : 'Terkait:'} <strong>${topArtistNames}</strong></span>
              </div>
              <div class="aura-dna-match-tag">
                <span class="aura-dna-pulse-dot"></span>
                <span>${isEn ? 'Active Recommendations' : 'Rekomendasi Aktif'}</span>
              </div>
            </div>

            <div class="aura-hero-actions">
              <button class="aura-btn-hero-primary" onclick="${heroAction}">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                <span>${heroButtonLabel}</span>
              </button>

              <button class="aura-btn-hero-glass" onclick="window.app.openTasteModal()" title="${isEn ? 'Configure Music Taste' : 'Atur Selera Musik'}">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.563-2.512 5.563-5.563C22 6.5 17.5 2 12 2z"/></svg>
                <span>${isEn ? 'Music Taste' : 'Atur Selera Musik'}</span>
              </button>

              <button class="aura-btn-hero-outline" onclick="document.getElementById('eq-drawer').classList.toggle('active')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>
                <span>Nahimic 3D Studio</span>
              </button>
            </div>
          </div>

          <div class="aura-hero-right">
            <div class="aura-turntable-card" onclick="${turntableClick}">
              <div class="aura-turntable-chassis">
                <div class="aura-vinyl-record ${isAudioPlaying ? 'is-spinning' : ''}">
                  <div class="aura-vinyl-grooves"></div>
                  <div class="aura-vinyl-sheen"></div>
                  <div class="aura-vinyl-center-label">
                    <img src="${heroThumb}" alt="Center Label" class="aura-vinyl-label-thumb" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-vinyl-hole"></div>
                  </div>
                </div>
                <div class="aura-turntable-tonearm ${isAudioPlaying ? 'on-record' : ''}">
                  <div class="aura-tonearm-head"></div>
                </div>
              </div>
              <div class="aura-turntable-footer">
                <div class="aura-live-eq-wave">
                  <span></span><span></span><span></span><span></span><span></span>
                </div>
                <span class="aura-turntable-text">${turntableTag}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 2. SONIC BENTO GRID -->
      <section class="aura-bento-section">
        <div class="aura-section-header-wrap">
          <div class="aura-section-title-box">
            <span class="aura-kicker-tag">${isEn ? 'ALGORITHM & SOUNDSTAGE' : 'ALGORITMA & SOUNDSTAGE'}</span>
            <h2 class="aura-modern-section-title">${isEn ? 'Smart Sonic Pods' : 'Sonic Pods Pintar'}</h2>
          </div>
          <span class="aura-section-subtext">${isEn ? 'Auto Curation & Nahimic Acoustic Tuning' : 'Kurasi Otomatis & Tuning Akustik Nahimic'}</span>
        </div>

        <div class="aura-bento-grid">
          <!-- Pod 1: My Supermix / Album Supermix -->
          <div class="aura-bento-card aura-bento-supermix" onclick="${bentoPodClick}">
            <div class="aura-bento-bg" style="background-image: url('${heroThumb}');"></div>
            <div class="aura-bento-mesh"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-emerald">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/></svg>
                ${bentoSupermixBadge}
              </span>
              <div class="aura-mini-equalizer"><span></span><span></span><span></span><span></span><span></span></div>
            </div>
            <div class="aura-bento-body">
              <span class="aura-bento-subtitle">${bentoSupermixSubtitle}</span>
              <h3 class="aura-bento-title">${bentoSupermixTitle}</h3>
              <p class="aura-bento-desc">
                ${bentoSupermixDesc}
              </p>
              <div class="aura-bento-actions">
                <button class="aura-btn-circle-play" onclick="event.stopPropagation(); ${bentoPodPlay}" title="${isEn ? 'Play Now' : 'Putar Sekarang'}">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </button>
                <span class="aura-bento-action-label">${bentoPodActionLabel}</span>
              </div>
            </div>
          </div>

          <!-- Pod 2: Liked Music -->
          <div class="aura-bento-card aura-bento-liked" onclick="window.app.openLikedMusicDetail()">
            <div class="aura-bento-mesh-ruby"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-ruby">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
                ${isEn ? 'HEART CAPSULE' : 'KAPSUL HATI'}
              </span>
              <span class="aura-bento-stat-num" id="bento-liked-count">${this.favorites ? this.favorites.length : 0}</span>
            </div>
            <div class="aura-bento-body">
              <h3 class="aura-bento-title">${isEn ? 'Liked Songs' : 'Lagu yang Disukai'}</h3>
              <p class="aura-bento-desc">${isEn ? 'Non-stop radio stream of your collected favorite songs.' : 'Stasiun radio tanpa henti dari kompilasi lagu favorit yang Anda sukai.'}</p>
              <div class="aura-bento-actions">
                <button class="aura-btn-circle-play aura-btn-ruby" onclick="event.stopPropagation(); window.app.playLikedRadio()" title="${isEn ? 'Play Favorites Radio' : 'Putar Radio Favorit'}">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </button>
                <span class="aura-bento-action-label">${isEn ? 'Play Favorites Radio →' : 'Putar Radio Favorit →'}</span>
              </div>
            </div>
          </div>

          <!-- Pod 3: DSP Studio -->
          <div class="aura-bento-card aura-bento-dsp">
            <div class="aura-bento-mesh-dsp"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-cyan">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2v20M17 5v14M7 9v6M2 12v0M22 12v0"/></svg>
                NAHIMIC & DOLBY
              </span>
              <span class="aura-dsp-status-dot">${isEn ? 'DSP ACTIVE' : 'DSP AKTIF'}</span>
            </div>
            <div class="aura-bento-body">
              <h3 class="aura-bento-title">${isEn ? '3D Spatial Studio' : 'Studio Spasial 3D'}</h3>
              <p class="aura-bento-desc">${isEn ? 'Switch acoustic DSP profiles instantly with one click:' : 'Ganti profil akustik langsung dengan satu klik:'}</p>
              <div class="aura-dsp-pills-row">
                <button class="aura-dsp-pill active" onclick="event.stopPropagation(); window.app.applyDspPreset('dolby')">Dolby Atmos</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('bass')">Bass Boost</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('vocal')">Vocal Clear</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('club')">Club DJ</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 3. RELATED TRACKS RECOMMENDATION -->
      <section class="aura-section-wrap">
        <div class="aura-section-header-wrap">
          <div class="aura-section-title-box">
            <span class="aura-kicker-tag">${isEn ? 'PERSONAL RECOMMENDATIONS' : 'REKOMENDASI PERSONAL'}</span>
            <h2 class="aura-modern-section-title">${isEn ? 'Songs Related to Your Music' : 'Lagu yang Berkaitan dengan Musikmu'}</h2>
          </div>
          <div class="ytm-section-actions">
            <button class="aura-pill-btn-primary" onclick="window.app.playFromRegistry('related-picks', 0, { playAll: true })">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
              ${isEn ? 'Play All' : 'Putar Semua'}
            </button>
          </div>
        </div>
        <div class="aura-resonance-grid" id="carousel-related-picks">
          ${relatedTracks.map((track, idx) => {
            const isCurrent = this.currentTrack?.id === track.id;
            const isFav = this.isFavorited(track.id);
            return `
              <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('related-picks', ${idx})">
                <div class="aura-resonance-num"><span>${(idx + 1).toString().padStart(2, '0')}</span></div>
                <div class="aura-resonance-thumb-box">
                  <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                  <div class="aura-resonance-play-icon">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                  </div>
                </div>
                <div class="aura-resonance-info">
                  <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                  <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                </div>
                <div class="aura-resonance-right">
                  <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('related-picks', ${idx})" title="${isFav ? (isEn ? 'Remove from Favorites' : 'Hapus dari Favorit') : (isEn ? 'Add to Favorites' : 'Tambah ke Favorit')}">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                  </button>
                  <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- 4. SECTION: BARU SAJA DIDENGARKAN -->
      <section class="aura-section-wrap">
        <div class="aura-section-header-wrap">
          <div class="aura-section-title-box">
            <span class="aura-kicker-tag">${isEn ? 'ACTIVITY HISTORY' : 'RIWAYAT AKTIVITAS'}</span>
            <h2 class="aura-modern-section-title">🕒 ${isEn ? 'Recently Played' : 'Baru Saja Didengarkan'}</h2>
          </div>
          <span class="aura-section-subtext">${isEn ? 'Songs you have recently enjoyed on AuraSound' : 'Lagu yang telah kamu nikmati di AuraSound'}</span>
        </div>
        <div class="aura-resonance-grid" id="carousel-recently-played">
          ${history.map((track, idx) => {
            const isCurrent = this.currentTrack?.id === track.id;
            const isFav = this.isFavorited(track.id);
            return `
              <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('recently-played', ${idx})">
                <div class="aura-resonance-num"><span>${(idx + 1).toString().padStart(2, '0')}</span></div>
                <div class="aura-resonance-thumb-box">
                  <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                  <div class="aura-resonance-play-icon">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                  </div>
                </div>
                <div class="aura-resonance-info">
                  <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                  <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                </div>
                <div class="aura-resonance-right">
                  <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('recently-played', ${idx})" title="${isFav ? (isEn ? 'Remove from Favorites' : 'Hapus dari Favorit') : (isEn ? 'Add to Favorites' : 'Tambah ke Favorit')}">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                  </button>
                  <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;

    // 5. & 6. Append Exclusive Vinyl Shelf & Mixed Harmonies
    html += this.renderVinylShelfAndMixesHtml(newReleases, mixedForYou, isEn);

    container.innerHTML = html;
  }

  // ==========================================
  // EXCLUSIVE VINYL SHELF & MIXES RENDERER
  // ==========================================
  renderVinylShelfAndMixesHtml(newReleases, mixedForYou, isEn = false) {
    let html = '';

    // Koleksi Vinyl & Album Eksklusif (Algoritma Dinamis Berdasarkan Artis Dengar)
    if (newReleases && newReleases.length > 0) {
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">KOLEKSI VINYL KHUSUS</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Personalized Vinyl & Album Shelf' : 'Koleksi Vinyl & Album Personal'}</h2>
            </div>
            <div class="aura-section-meta-badge">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 14.5c-2.49 0-4.5-2.01-4.5-4.5S9.51 7.5 12 7.5s4.5 2.01 4.5 4.5-2.01 4.5-4.5 4.5zm0-5.5c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1z"/></svg>
              <span>${newReleases.length} ${isEn ? 'Editions Available' : 'Edisi Tersedia'}</span>
            </div>
          </div>

          <div class="aura-vinyl-shelf" id="carousel-new-releases">
            ${newReleases.map((album, idx) => `
              <div class="aura-vinyl-card" onclick="window.app.openHomeAlbumDetail('${album.albumId}')">
                <div class="aura-vinyl-jacket-wrap">
                  <!-- Vinyl Record Disc that slides out on hover -->
                  <div class="aura-vinyl-disc-slide">
                    <div class="aura-vinyl-disc-grooves"></div>
                    <div class="aura-vinyl-disc-reflection"></div>
                    <div class="aura-vinyl-disc-label">
                      <div class="aura-disc-hole"></div>
                    </div>
                  </div>

                  <!-- Vinyl Jacket Cover -->
                  <div class="aura-vinyl-jacket">
                    <img src="${album.thumbnail}" alt="${album.title}" class="aura-vinyl-jacket-cover" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-vinyl-jacket-sheen"></div>
                    <span class="aura-vinyl-badge">${album.badge || 'EP'}</span>
                    <div class="aura-vinyl-play-trigger" onclick="event.stopPropagation(); window.app.playHomeAlbum('${album.albumId}')" title="${isEn ? 'Play Album' : 'Putar Album'}">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>
                </div>

                <div class="aura-vinyl-meta">
                  <div class="aura-vinyl-title" title="${album.title}">${album.title}</div>
                  <div class="aura-vinyl-artist">${album.artist}</div>
                  <div class="aura-vinyl-footer-row">
                    <span class="aura-vinyl-flac-tag">24-BIT FLAC</span>
                    <span class="aura-vinyl-dot">•</span>
                    <span class="aura-vinyl-link">${isEn ? 'Open Tracklist →' : 'Buka Tracklist →'}</span>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    // Harmoni Campuran Spesial (STRICTLY Filter out My Supermix, as Supermix has its own system)
    const cleanMixes = Array.isArray(mixedForYou)
      ? mixedForYou.filter(m => m && m.id !== 'deck-supermix' && m.albumId !== 'deck-supermix' && m.title !== 'My Supermix' && !(m.title && m.title.toLowerCase().includes('supermix')))
      : [];

    if (cleanMixes.length > 0) {
      let topArtists = [];
      if (window.tasteEngine) {
        topArtists = window.tasteEngine.getTopArtists(4);
      }
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">CAMPURAN SPESIAL</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Special Mixed Harmonies' : 'Harmoni Campuran Spesial'}</h2>
            </div>
            <div class="aura-section-meta-badge">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>
              <span>${cleanMixes.length} ${isEn ? 'Personal Mixes' : 'Mix Dinamis'}</span>
            </div>
          </div>

          <div class="aura-mix-carousel" id="carousel-mixed">
            ${cleanMixes.map((track, idx) => {
              const isLiked = track.id === 'mix-liked';
              const clickAction = isLiked ? "window.app.openLikedMusicDetail()" : `window.app.openHomeAlbumDetail('${track.albumId || track.id}')`;
              const playAction = isLiked ? "event.stopPropagation(); window.app.playTrackList(window.app.favorites, 0)" : `event.stopPropagation(); window.app.playHomeAlbum('${track.albumId || track.id}')`;
              const subTitle = isLiked
                ? `${this.favorites ? this.favorites.length : 0} ${isEn ? 'Liked Songs' : 'Lagu Favorit'}`
                : track.artist;

              return `
                <div class="aura-mix-card" onclick="${clickAction}">
                  <div class="aura-mix-thumb-wrap">
                    <img src="${track.thumbnail}" alt="${track.title}" class="aura-mix-thumb" loading="lazy" onerror="this.src='/images/discover.jpg'">
                    <div class="aura-mix-play-btn" onclick="${playAction}" title="${isEn ? 'Play Now' : 'Putar Sekarang'}">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>
                  <div class="aura-mix-info">
                    <div class="aura-mix-title" title="${track.title}">${track.title}</div>
                    <div class="aura-mix-sub">${subTitle}</div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }

    return html;
  }

  // ==========================================
  // PERSONALIZED AI HOME FEED RENDERER (PRIORITIZES CHOSEN GENRES ON TOP)
  // ==========================================
  renderPersonalizedHome(feed) {
    const container = document.getElementById('ytm-home-sections');
    if (!container) return;

    const isEn = (this.userProfile?.lang === 'en');

    // Register all track collections in registry for immediate audio play
    if (feed.quickPicks) this.registerTrackList('ytm-quick-picks', feed.quickPicks);
    if (feed.aiStarterPlaylist?.tracks) this.registerTrackList('mockup-deck', feed.aiStarterPlaylist.tracks);
    if (feed.genreShelves) {
      feed.genreShelves.forEach((shelf, idx) => {
        this.registerTrackList(`shelf-genre-${idx}`, shelf.tracks);
      });
    }
    if (feed.moodShelf?.tracks) {
      this.registerTrackList('shelf-mood', feed.moodShelf.tracks);
    }
    if (feed.discoveryShelf?.tracks) {
      this.registerTrackList('shelf-discovery', feed.discoveryShelf.tracks);
    }

    // Time-based greeting
    const hour = new Date().getHours();
    let greeting = isEn ? 'Welcome' : 'Selamat Datang';
    let greetingIcon = '🎵';
    if (hour >= 4 && hour < 11) {
      greeting = isEn ? 'Good Morning' : 'Selamat Pagi';
      greetingIcon = '🌅';
    } else if (hour >= 11 && hour < 15) {
      greeting = isEn ? 'Good Afternoon' : 'Selamat Siang';
      greetingIcon = '☀️';
    } else if (hour >= 15 && hour < 18) {
      greeting = isEn ? 'Good Evening' : 'Selamat Sore';
      greetingIcon = '🌇';
    } else {
      greeting = isEn ? 'Good Night' : 'Selamat Malam';
      greetingIcon = '🌌';
    }

    const userName = feed.user?.name || this.userProfile?.name || 'Sobat Musik';
    const isAudioPlaying = (this.nativeAudio && !this.nativeAudio.paused) || (window.ytPlayer && window.ytPlayer.isPlaying);
    const heroThumb = feed.quickPicks?.[0]?.thumbnail || '/images/supermix.jpg';
    const tasteSummary = feed.tasteSummary || 'Musik Favorit Pilihanmu';

    let html = '';

    // 1. SIGNATURE AURA SOUNDSTAGE HERO
    html += `
      <section class="aura-hero-soundstage">
        <div class="aura-hero-mesh-glow"></div>
        <div class="aura-hero-inner">
          <div class="aura-hero-left">
            <div class="aura-greeting-capsule">
              <span class="aura-greeting-tag">AURASOUND AUDIO ENGINE</span>
              <span class="aura-greeting-dot"></span>
              <span class="aura-dsp-hi-res-tag">24-BIT / 96kHz HI-FI</span>
            </div>

            <h1 class="aura-hero-title">
              ${greeting}, <span class="aura-title-glow">${userName}</span>
            </h1>

            <p class="aura-hero-desc">
              ${isEn
                ? 'Your personalized AI algorithm has tailored your daily soundstage. Audio is processed live for <strong>Dolby Atmos & Nahimic DSP</strong>.'
                : 'Algoritma AI personal telah meracik panggung audio harian sesuai seleramu. Suara dioptimalkan secara live untuk <strong>Dolby Atmos & Nahimic DSP</strong>.'}
            </p>

            <div class="aura-dna-bar">
              <div class="aura-dna-tag" onclick="window.app.openTasteModal()" style="cursor: pointer;" title="Klik untuk mengubah selera musik">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 2v20M17 5v14M7 9v6M2 12v0M22 12v0"/></svg>
                <span>Taste DNA: <strong>${tasteSummary}</strong></span>
              </div>
              <div class="aura-dna-match-tag">
                <span class="aura-dna-pulse-dot"></span>
                <span>${isEn ? '100% Taste Resonance' : '100% Resonansi Selera'}</span>
              </div>
            </div>

            <div class="aura-hero-actions">
              <button class="aura-btn-hero-primary" onclick="window.app.playFromRegistry('ytm-quick-picks', 0, { playAll: true })">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                <span>${isEn ? 'Play My Custom Mix' : 'Putar Mix Personalku'}</span>
              </button>

              <button class="aura-btn-hero-glass" onclick="window.app.openTasteModal()" title="Ubah Selera Musik">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.563-2.512 5.563-5.563C22 6.5 17.5 2 12 2z"/></svg>
                <span>${isEn ? 'Tune Taste' : 'Atur Selera Musik'}</span>
              </button>

              <button class="aura-btn-hero-outline" onclick="document.getElementById('eq-drawer').classList.toggle('active')" title="Buka Equalizer & DSP Drawer">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>
                <span>Nahimic 3D Studio</span>
              </button>
            </div>
          </div>

          <div class="aura-hero-right">
            <div class="aura-turntable-card" onclick="window.app.playFromRegistry('ytm-quick-picks', 0, { playAll: true })">
              <div class="aura-turntable-chassis">
                <div class="aura-vinyl-record ${isAudioPlaying ? 'is-spinning' : ''}">
                  <div class="aura-vinyl-grooves"></div>
                  <div class="aura-vinyl-sheen"></div>
                  <div class="aura-vinyl-center-label">
                    <img src="${heroThumb}" alt="Center Label" class="aura-vinyl-label-thumb" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-vinyl-hole"></div>
                  </div>
                </div>
                <div class="aura-turntable-tonearm ${isAudioPlaying ? 'on-record' : ''}">
                  <div class="aura-tonearm-head"></div>
                </div>
              </div>
              <div class="aura-turntable-footer">
                <div class="aura-live-eq-wave">
                  <span></span><span></span><span></span><span></span><span></span>
                </div>
                <span class="aura-turntable-text">AURA TACTILE VINYL • HI-FI</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    // 2. LANGSUNG DI ATAS: GENRE PILIHAN UTAMA! (Curated for user's selected genres)
    if (feed.genreShelves && feed.genreShelves.length > 0) {
      feed.genreShelves.forEach((shelf, sIdx) => {
        const shelfKey = `shelf-genre-${sIdx}`;
        html += `
          <section class="aura-section-wrap">
            <div class="aura-section-header-wrap">
              <div class="aura-section-title-box">
                <span class="aura-kicker-tag">GENRE PILIHAN UTAMA</span>
                <h2 class="aura-modern-section-title">${shelf.title}</h2>
              </div>
              <div class="ytm-section-actions">
                <button class="aura-pill-btn-primary" onclick="window.app.playFromRegistry('${shelfKey}', 0, { playAll: true })">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                  ${isEn ? 'Play All' : 'Putar Semua'}
                </button>
                <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('shelf-g-${sIdx}', -1)">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
                </button>
                <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('shelf-g-${sIdx}', 1)">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
                </button>
              </div>
            </div>

            <div class="aura-resonance-grid" id="carousel-shelf-g-${sIdx}">
              ${shelf.tracks.map((track, tIdx) => {
                const isCurrent = this.currentTrack?.id === track.id;
                const isFav = this.isFavorited(track.id);
                return `
                  <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('${shelfKey}', ${tIdx})">
                    <div class="aura-resonance-num">
                      <span>${(tIdx + 1).toString().padStart(2, '0')}</span>
                    </div>

                    <div class="aura-resonance-thumb-box">
                      <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                      <div class="aura-resonance-play-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                      </div>
                    </div>

                    <div class="aura-resonance-info">
                      <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                      <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                    </div>

                    <div class="aura-resonance-right">
                      <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('${shelfKey}', ${tIdx})" title="${isFav ? 'Hapus dari Favorit' : 'Tambah ke Favorit'}">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                      </button>
                      <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        `;
      });
    }

    // 3. RESONANSI MUSIK CEPAT (Quick-Picks Grid from chosen genres)
    if (feed.quickPicks && feed.quickPicks.length > 0) {
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">RESONANSI CEPAT PILIHAN</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Quick Music Picks For You' : 'Resonansi Cepat Genre Pilihanmu'}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="aura-pill-btn-primary" onclick="window.app.playFromRegistry('ytm-quick-picks', 0, { playAll: true })">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                ${isEn ? 'Play All' : 'Putar Semua'}
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('quick-picks', -1)">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('quick-picks', 1)">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
              </button>
            </div>
          </div>

          <div class="aura-resonance-grid" id="carousel-quick-picks">
            ${feed.quickPicks.map((track, idx) => {
              const isCurrent = this.currentTrack?.id === track.id;
              const isFav = this.isFavorited(track.id);
              return `
                <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('ytm-quick-picks', ${idx})">
                  <div class="aura-resonance-num">
                    ${isCurrent ? `
                      <div class="aura-mini-equalizer inline-eq"><span></span><span></span><span></span></div>
                    ` : `
                      <span>${(idx + 1).toString().padStart(2, '0')}</span>
                    `}
                  </div>

                  <div class="aura-resonance-thumb-box">
                    <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-resonance-play-icon">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>

                  <div class="aura-resonance-info">
                    <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                    <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                  </div>

                  <div class="aura-resonance-right">
                    <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('ytm-quick-picks', ${idx})" title="${isFav ? 'Hapus dari Favorit' : 'Tambah ke Favorit'}">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                    </button>
                    <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }

    // 4. SIGNATURE SONIC PODS BENTO GRID
    html += `
      <section class="aura-bento-section">
        <div class="aura-section-header-wrap">
          <div class="aura-section-title-box">
            <span class="aura-kicker-tag">${isEn ? 'ALGORITHM & SOUNDSTAGE' : 'ALGORITMA & SOUNDSTAGE'}</span>
            <h2 class="aura-modern-section-title">${isEn ? 'Smart Sonic Pods' : 'Sonic Pods Pintar'}</h2>
          </div>
          <span class="aura-section-subtext">${isEn ? 'Auto-Curation & Nahimic Acoustic Tuning' : 'Kurasi Otomatis & Tuning Akustik Nahimic'}</span>
        </div>

        <div class="aura-bento-grid">
          <!-- Pod 1: My Custom Mix -->
          <div class="aura-bento-card aura-bento-supermix" onclick="window.app.playFromRegistry('ytm-quick-picks', 0, { playAll: true })">
            <div class="aura-bento-bg" style="background-image: url('${heroThumb}');"></div>
            <div class="aura-bento-mesh"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-emerald">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/></svg>
                MIX PERDANA 2026
              </span>
              <div class="aura-mini-equalizer">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
            </div>
            <div class="aura-bento-body">
              <span class="aura-bento-subtitle">${isEn ? 'Personal Mix for You' : 'Racikan Otomatis Sesuai Seleramu'}</span>
              <h3 class="aura-bento-title">${feed.aiStarterPlaylist ? feed.aiStarterPlaylist.title : 'My Daily Mix'}</h3>
              <p class="aura-bento-desc">
                ${feed.tasteSummary ? `Selera Pilihan: ${feed.tasteSummary}` : 'Diramu secara real-time berdasarkan genre dan vibe kesukaanmu.'}
              </p>
              <div class="aura-bento-actions">
                <button class="aura-btn-circle-play" onclick="event.stopPropagation(); window.app.playFromRegistry('ytm-quick-picks', 0, { playAll: true })" title="Putar Sekarang">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </button>
                <span class="aura-bento-action-label">${isEn ? 'Play Custom Station →' : 'Putar Stasiun Personal →'}</span>
              </div>
            </div>
          </div>

          <!-- Pod 2: Liked Music Ruby Capsule -->
          <div class="aura-bento-card aura-bento-liked" onclick="window.app.openLikedMusicDetail()">
            <div class="aura-bento-mesh-ruby"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-ruby">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
                ${isEn ? 'HEART CAPSULE' : 'KAPSUL HATI'}
              </span>
              <span class="aura-bento-stat-num" id="bento-liked-count">${this.favorites ? this.favorites.length : 0}</span>
            </div>
            <div class="aura-bento-body">
              <h3 class="aura-bento-title">${isEn ? 'Liked Songs' : 'Lagu yang Disukai'}</h3>
              <p class="aura-bento-desc">${isEn ? 'Endless radio station compiled from your favorite liked songs.' : 'Stasiun radio tanpa henti dari kompilasi lagu favorit yang Anda sukai.'}</p>
              <div class="aura-bento-actions">
                <button class="aura-btn-circle-play aura-btn-ruby" onclick="event.stopPropagation(); window.app.playLikedRadio()" title="${isEn ? 'Play Liked Radio' : 'Putar Radio Favorit'}">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </button>
                <span class="aura-bento-action-label">${isEn ? 'Play Liked Radio →' : 'Putar Radio Favorit →'}</span>
              </div>
            </div>
          </div>

          <!-- Pod 3: Nahimic 3D Studio & Preset Switcher -->
          <div class="aura-bento-card aura-bento-dsp">
            <div class="aura-bento-mesh-dsp"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-cyan">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2v20M17 5v14M7 9v6M2 12v0M22 12v0"/></svg>
                NAHIMIC & DOLBY
              </span>
              <span class="aura-dsp-status-dot">${isEn ? 'DSP ACTIVE' : 'DSP AKTIF'}</span>
            </div>
            <div class="aura-bento-body">
              <h3 class="aura-bento-title">${isEn ? '3D Spatial Studio' : 'Studio Spasial 3D'}</h3>
              <p class="aura-bento-desc">${isEn ? 'Switch acoustic profiles instantly with one click:' : 'Ganti profil akustik langsung dengan satu klik:'}</p>
              <div class="aura-dsp-pills-row">
                <button class="aura-dsp-pill active" onclick="event.stopPropagation(); window.app.applyDspPreset('dolby')">Dolby Atmos</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('bass')">Bass Boost</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('vocal')">Vocal Clear</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('club')">Club DJ</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    // 4b. REKOMENDASI PERSONAL: Lagu yang Berkaitan dengan Musikmu
    if (feed.relatedTracks && feed.relatedTracks.length > 0) {
      this.registerTrackList('related-picks', feed.relatedTracks);
      const history = this.getPlayHistory();
      if (history.length > 0) {
        this.registerTrackList('recently-played', history);
      }
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">REKOMENDASI PERSONAL</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Related Tracks For You' : 'Lagu yang Berkaitan dengan Musikmu'}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="aura-pill-btn-primary" onclick="window.app.playFromRegistry('related-picks', 0, { playAll: true })">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                ${isEn ? 'Play All' : 'Putar Semua'}
              </button>
            </div>
          </div>
          <div class="aura-resonance-grid" id="carousel-related-picks">
            ${feed.relatedTracks.map((track, idx) => {
              const isCurrent = this.currentTrack?.id === track.id;
              const isFav = this.isFavorited(track.id);
              return `
                <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('related-picks', ${idx})">
                  <div class="aura-resonance-num"><span>${(idx + 1).toString().padStart(2, '0')}</span></div>
                  <div class="aura-resonance-thumb-box">
                    <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-resonance-play-icon">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>
                  <div class="aura-resonance-info">
                    <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                    <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                  </div>
                  <div class="aura-resonance-right">
                    <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('related-picks', ${idx})" title="${isFav ? 'Hapus dari Favorit' : 'Tambah ke Favorit'}">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                    </button>
                    <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;

      if (history.length > 0) {
        html += `
          <section class="aura-section-wrap">
            <div class="aura-section-header-wrap">
              <div class="aura-section-title-box">
                <span class="aura-kicker-tag">RIWAYAT AKTIVITAS</span>
                <h2 class="aura-modern-section-title">🕒 Baru Saja Didengarkan</h2>
              </div>
              <span class="aura-section-subtext">Lagu yang telah kamu nikmati di AuraSound</span>
            </div>
            <div class="aura-resonance-grid" id="carousel-recently-played">
              ${history.map((track, idx) => {
                const isCurrent = this.currentTrack?.id === track.id;
                const isFav = this.isFavorited(track.id);
                return `
                  <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('recently-played', ${idx})">
                    <div class="aura-resonance-num"><span>${(idx + 1).toString().padStart(2, '0')}</span></div>
                    <div class="aura-resonance-thumb-box">
                      <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                      <div class="aura-resonance-play-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                      </div>
                    </div>
                    <div class="aura-resonance-info">
                      <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                      <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                    </div>
                    <div class="aura-resonance-right">
                      <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('recently-played', ${idx})" title="${isFav ? 'Hapus dari Favorit' : 'Tambah ke Favorit'}">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                      </button>
                      <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        `;
      }
    }

    // 5. DYNAMIC MOOD SHELF
    if (feed.moodShelf && feed.moodShelf.tracks?.length > 0) {
      const moodShelfKey = 'shelf-mood';
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">VIBE & SUASANA HATI</span>
              <h2 class="aura-modern-section-title">${feed.moodShelf.title}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="aura-pill-btn-primary" onclick="window.app.playFromRegistry('${moodShelfKey}', 0, { playAll: true })">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                ${isEn ? 'Play All' : 'Putar Semua'}
              </button>
            </div>
          </div>

          <div class="aura-resonance-grid" id="carousel-shelf-mood">
            ${feed.moodShelf.tracks.map((track, mIdx) => {
              const isCurrent = this.currentTrack?.id === track.id;
              const isFav = this.isFavorited(track.id);
              return `
                <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('${moodShelfKey}', ${mIdx})">
                  <div class="aura-resonance-num">
                    <span>${(mIdx + 1).toString().padStart(2, '0')}</span>
                  </div>

                  <div class="aura-resonance-thumb-box">
                    <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-resonance-play-icon">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>

                  <div class="aura-resonance-info">
                    <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                    <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                  </div>

                  <div class="aura-resonance-right">
                    <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('${moodShelfKey}', ${mIdx})" title="${isFav ? 'Hapus dari Favorit' : 'Tambah ke Favorit'}">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                    </button>
                    <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }

    // 6. DI PALING BAWAH DAN SEDIKIT AJA (HANYA 4-5 LAGU DI LUAR PILIHAN)
    if (feed.discoveryShelf && feed.discoveryShelf.tracks?.length > 0) {
      const discKey = 'shelf-discovery';
      html += `
        <section class="aura-section-wrap" style="opacity: 0.94; margin-top: 10px;">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag" style="color: #94a3b8; border-color: rgba(255,255,255,0.15);">EKSPLORASI TAMBAHAN</span>
              <h2 class="aura-modern-section-title" style="font-size: 1.35rem;">${feed.discoveryShelf.title}</h2>
            </div>
            <span class="aura-section-subtext">${feed.discoveryShelf.subtitle}</span>
          </div>

          <div class="aura-resonance-grid" id="carousel-shelf-discovery">
            ${feed.discoveryShelf.tracks.map((track, dIdx) => {
              const isCurrent = this.currentTrack?.id === track.id;
              const isFav = this.isFavorited(track.id);
              return `
                <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('${discKey}', ${dIdx})">
                  <div class="aura-resonance-num">
                    <span>${(dIdx + 1).toString().padStart(2, '0')}</span>
                  </div>

                  <div class="aura-resonance-thumb-box">
                    <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-resonance-play-icon">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>

                  <div class="aura-resonance-info">
                    <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                    <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                  </div>

                  <div class="aura-resonance-right">
                    <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('${discKey}', ${dIdx})" title="${isFav ? 'Hapus dari Favorit' : 'Tambah ke Favorit'}">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                    </button>
                    <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }

    // Also append exclusive vinyl shelf and special mixes if available
    const newReleases = (feed.dynamicAlbums && feed.dynamicAlbums.length > 0) ? feed.dynamicAlbums : (this.cachedSections?.newReleases || null);
    const mixedForYou = (feed.dynamicMixes && feed.dynamicMixes.length > 0) ? feed.dynamicMixes : (this.cachedSections?.mixedForYou || null);
    if (newReleases) this.registerTrackList('ytm-new-releases', newReleases);
    if (mixedForYou) this.registerTrackList('ytm-mixed', mixedForYou);
    html += this.renderVinylShelfAndMixesHtml(newReleases, mixedForYou, isEn);

    container.innerHTML = html;
  }

  scrollCarousel(id, direction) {
    const el = document.getElementById('carousel-' + id);
    if (el) {
      const scrollAmount = Math.max(300, el.clientWidth * 0.75) * direction;
      el.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  }

  renderYTMFullHome(sections, user) {
    const container = document.getElementById('ytm-home-sections');
    if (!container) return;

    this.cachedSections = sections;
    this.cachedUser = user;

    // Register track collections into registry for seamless queuing
    if (sections.showcasePlaylists) this.registerTrackList('mockup-showcase', sections.showcasePlaylists);
    if (sections.deckPlaylists) this.registerTrackList('mockup-deck', sections.deckPlaylists);
    if (sections.listenAgain) this.registerTrackList('ytm-listen-again', sections.listenAgain);
    if (sections.quickPicks) this.registerTrackList('ytm-quick-picks', sections.quickPicks);
    if (sections.coversAndRemixes) this.registerTrackList('ytm-covers', sections.coversAndRemixes);
    if (sections.newReleases) this.registerTrackList('ytm-new-releases', sections.newReleases);
    if (sections.forgottenFavorites) this.registerTrackList('ytm-forgotten', sections.forgottenFavorites);
    if (sections.kpopHits) this.registerTrackList('ytm-kpop', sections.kpopHits);
    if (sections.mixedForYou) this.registerTrackList('ytm-mixed', sections.mixedForYou);

    const isEn = (this.userProfile?.lang === 'en');

    // Compute dynamic greeting based on time of day
    const hour = new Date().getHours();
    let greeting = isEn ? 'Welcome' : 'Selamat Datang';
    let greetingIcon = '🎵';
    if (hour >= 4 && hour < 11) {
      greeting = isEn ? 'Good Morning' : 'Selamat Pagi';
      greetingIcon = '🌅';
    } else if (hour >= 11 && hour < 15) {
      greeting = isEn ? 'Good Afternoon' : 'Selamat Siang';
      greetingIcon = '☀️';
    } else if (hour >= 15 && hour < 18) {
      greeting = isEn ? 'Good Evening' : 'Selamat Sore';
      greetingIcon = '🌇';
    } else {
      greeting = isEn ? 'Good Night' : 'Selamat Malam';
      greetingIcon = '🌌';
    }

    const userName = this.userProfile?.name || 'User';
    const isAudioPlaying = (this.nativeAudio && !this.nativeAudio.paused) || (window.ytPlayer && window.ytPlayer.isPlaying);
    const heroThumb = (this.currentTrack && this.currentTrack.thumbnail) || '/images/supermix.jpg';

    // Live Taste DNA metrics from Taste Engine
    let topArtists = [];
    if (window.tasteEngine) {
      topArtists = window.tasteEngine.getTopArtists(4);
    }
    const tasteSummary = topArtists.length > 0
      ? topArtists.map(a => a.name).join(' • ')
      : 'Pop • J-Pop • Lo-Fi & EDM';

    let html = '';

    // =========================================================================
    // 1. SIGNATURE AURA SOUNDSTAGE HERO (Flagship Glassmorphic Cinematic Stage)
    // =========================================================================
    html += `
      <section class="aura-hero-soundstage">
        <div class="aura-hero-mesh-glow"></div>
        <div class="aura-hero-inner">
          <div class="aura-hero-left">
            <div class="aura-greeting-capsule">
              <span class="aura-greeting-tag">AURASOUND ENGINE 2026</span>
              <span class="aura-greeting-dot"></span>
              <span class="aura-dsp-hi-res-tag">24-BIT / 96kHz HI-FI</span>
            </div>

            <h1 class="aura-hero-title">
              ${greeting}, <span class="aura-title-glow">${userName}</span>
            </h1>

            <p class="aura-hero-desc">
              ${isEn
                ? 'Your personal algorithm has mapped your daily audio resonance. Sound is optimized live for <strong>Dolby Atmos & Nahimic DSP</strong>.'
                : 'Algoritma personal Anda telah memetakan resonansi audio harian. Suara dioptimalkan secara live untuk <strong>Dolby Atmos & Nahimic DSP</strong>.'}
            </p>

            <!-- Real-time Taste DNA Status Bar -->
            <div class="aura-dna-bar">
              <div class="aura-dna-tag" title="${isEn ? 'Taste DNA updates automatically whenever you listen & like songs' : 'Taste DNA diperbarui otomatis setiap kali Anda mendengarkan & menyukai lagu'}">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 2v20M17 5v14M7 9v6M2 12v0M22 12v0"/></svg>
                <span>Taste DNA: <strong>${tasteSummary}</strong></span>
              </div>
              <div class="aura-dna-match-tag">
                <span class="aura-dna-pulse-dot"></span>
                <span>${isEn ? '99% Taste Resonance' : '99% Resonansi Selera'}</span>
              </div>
            </div>

            <!-- Hero Action Launchpad -->
            <div class="aura-hero-actions">
              <button class="aura-btn-hero-primary" onclick="window.app.playHomeAlbum('deck-supermix')">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                <span>${isEn ? 'Play My Supermix' : 'Putar Supermix Saya'}</span>
              </button>

              <button class="aura-btn-hero-glass" onclick="window.app.openLikedMusicDetail()" title="${isEn ? 'Favorite Collection & Radio' : 'Koleksi & Radio Favorit'}">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
                <span id="hero-fav-count-text">${isEn ? 'Favorite Radio' : 'Radio Favorit'} (${this.favorites ? this.favorites.length : 0})</span>
              </button>

              <button class="aura-btn-hero-outline" onclick="document.getElementById('eq-drawer').classList.toggle('active')" title="${isEn ? 'Open Equalizer & DSP Drawer' : 'Buka Equalizer & DSP Drawer'}">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>
                <span>Nahimic 3D Studio</span>
              </button>
            </div>
          </div>

          <!-- Interactive 3D Vinyl Turntable Visualizer Widget -->
          <div class="aura-hero-right">
            <div class="aura-turntable-card" onclick="window.app.openHomeAlbumDetail('deck-supermix')">
              <div class="aura-turntable-chassis">
                <div class="aura-vinyl-record ${isAudioPlaying ? 'is-spinning' : ''}">
                  <div class="aura-vinyl-grooves"></div>
                  <div class="aura-vinyl-sheen"></div>
                  <div class="aura-vinyl-center-label">
                    <img src="${heroThumb}" alt="Center Label" class="aura-vinyl-label-thumb" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-vinyl-hole"></div>
                  </div>
                </div>
                <div class="aura-turntable-tonearm ${isAudioPlaying ? 'on-record' : ''}">
                  <div class="aura-tonearm-head"></div>
                </div>
              </div>
              <div class="aura-turntable-footer">
                <div class="aura-live-eq-wave">
                  <span></span><span></span><span></span><span></span><span></span>
                </div>
                <span class="aura-turntable-text">AURA TACTILE VINYL • HI-FI</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    // =========================================================================
    // 2. SIGNATURE SONIC PODS BENTO GRID (Asymmetrical 3-Pod Showcase)
    // =========================================================================
    html += `
      <section class="aura-bento-section">
        <div class="aura-section-header-wrap">
          <div class="aura-section-title-box">
            <span class="aura-kicker-tag">${isEn ? 'ALGORITHM & SOUNDSTAGE' : 'ALGORITMA & SOUNDSTAGE'}</span>
            <h2 class="aura-modern-section-title">${isEn ? 'Smart Sonic Pods' : 'Sonic Pods Pintar'}</h2>
          </div>
          <span class="aura-section-subtext">${isEn ? 'Auto-Curation & Nahimic Acoustic Tuning' : 'Kurasi Otomatis & Tuning Akustik Nahimic'}</span>
        </div>

        <div class="aura-bento-grid">
          <!-- Pod 1: My Supermix 2026 (Large Bento Card) -->
          <div class="aura-bento-card aura-bento-supermix" onclick="window.app.openHomeAlbumDetail('deck-supermix')">
            <div class="aura-bento-bg" style="background-image: url('/images/supermix.jpg');"></div>
            <div class="aura-bento-mesh"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-emerald">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/></svg>
                SUPERMIX PRIBADI
              </span>
              <div class="aura-mini-equalizer">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
            </div>
            <div class="aura-bento-body">
              <span class="aura-bento-subtitle">${isEn ? 'Made for You' : 'Dibuat untuk Anda'}</span>
              <h3 class="aura-bento-title">My Supermix</h3>
              <p class="aura-bento-desc">
                ${isEn ? 'A personalized mix of your favorite tracks and new discoveries.' : 'Kombinasi lagu favorit dan penemuan musik baru untuk Anda.'}
              </p>
              <div class="aura-bento-actions">
                <button class="aura-btn-circle-play" onclick="event.stopPropagation(); window.app.playHomeAlbum('deck-supermix')" title="${isEn ? 'Play Supermix' : 'Putar Supermix'}">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </button>
                <span class="aura-bento-action-label">${isEn ? 'Open Full Tracklist →' : 'Buka Koleksi Lagu Lengkap →'}</span>
              </div>
            </div>
          </div>

          <!-- Pod 2: Liked Music Ruby Capsule -->
          <div class="aura-bento-card aura-bento-liked" onclick="window.app.openLikedMusicDetail()">
            <div class="aura-bento-mesh-ruby"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-ruby">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
                ${isEn ? 'HEART CAPSULE' : 'KAPSUL HATI'}
              </span>
              <span class="aura-bento-stat-num" id="bento-liked-count">${this.favorites ? this.favorites.length : 0}</span>
            </div>
            <div class="aura-bento-body">
              <h3 class="aura-bento-title">${isEn ? 'Liked Songs' : 'Lagu yang Disukai'}</h3>
              <p class="aura-bento-desc">${isEn ? 'Endless radio station compiled from your favorite liked songs.' : 'Stasiun radio tanpa henti dari kompilasi lagu favorit yang Anda sukai.'}</p>
              <div class="aura-bento-actions">
                <button class="aura-btn-circle-play aura-btn-ruby" onclick="event.stopPropagation(); window.app.playLikedRadio()" title="${isEn ? 'Play Liked Radio' : 'Putar Radio Favorit'}">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </button>
                <span class="aura-bento-action-label">${isEn ? 'Play Liked Radio →' : 'Putar Radio Favorit →'}</span>
              </div>
            </div>
          </div>

          <!-- Pod 3: Nahimic 3D Studio & Preset Switcher -->
          <div class="aura-bento-card aura-bento-dsp">
            <div class="aura-bento-mesh-dsp"></div>
            <div class="aura-bento-top">
              <span class="aura-pill-badge aura-pill-cyan">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2v20M17 5v14M7 9v6M2 12v0M22 12v0"/></svg>
                NAHIMIC & DOLBY
              </span>
              <span class="aura-dsp-status-dot">${isEn ? 'DSP ACTIVE' : 'DSP AKTIF'}</span>
            </div>
            <div class="aura-bento-body">
              <h3 class="aura-bento-title">${isEn ? '3D Spatial Studio' : 'Studio Spasial 3D'}</h3>
              <p class="aura-bento-desc">${isEn ? 'Switch acoustic profiles instantly with one click:' : 'Ganti profil akustik langsung dengan satu klik:'}</p>
              <div class="aura-dsp-pills-row">
                <button class="aura-dsp-pill active" onclick="event.stopPropagation(); window.app.applyDspPreset('dolby')">Dolby Atmos</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('bass')">Bass Boost</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('vocal')">Vocal Clear</button>
                <button class="aura-dsp-pill" onclick="event.stopPropagation(); window.app.applyDspPreset('club')">Club DJ</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    // =========================================================================
    // 3. RESONANSI MUSIK CEPAT (Elevated Glass Quick-Picks Grid)
    // =========================================================================
    if (sections.quickPicks && sections.quickPicks.length > 0) {
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">INSTANT RESONANCE</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Quick Music Picks' : 'Resonansi Musik Cepat'}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="aura-pill-btn-primary" onclick="window.app.playFromRegistry('ytm-quick-picks', 0, { playAll: true })">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                ${isEn ? 'Play All' : 'Putar Semua'}
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('quick-picks', -1)" title="${isEn ? 'Previous' : 'Sebelumnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('quick-picks', 1)" title="${isEn ? 'Next' : 'Berikutnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
              </button>
            </div>
          </div>

          <div class="aura-resonance-grid" id="carousel-quick-picks">
            ${sections.quickPicks.map((track, idx) => {
              const isCurrent = this.currentTrack?.id === track.id;
              const isFav = this.isFavorited(track.id);
              return `
                <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('ytm-quick-picks', ${idx})">
                  <div class="aura-resonance-num">
                    ${isCurrent ? `
                      <div class="aura-mini-equalizer inline-eq">
                        <span></span><span></span><span></span>
                      </div>
                    ` : `
                      <span>${(idx + 1).toString().padStart(2, '0')}</span>
                    `}
                  </div>

                  <div class="aura-resonance-thumb-box">
                    <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-resonance-play-icon">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>

                  <div class="aura-resonance-info">
                    <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                    <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                  </div>

                  <div class="aura-resonance-right">
                    <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('ytm-quick-picks', ${idx})" title="${isFav ? (isEn ? 'Remove from Liked' : 'Hapus dari Favorit') : (isEn ? 'Add to Liked' : 'Tambah ke Favorit')}">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                    </button>
                    <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }

    // =========================================================================
    // 4. KOLEKSI VINYL & ALBUM EKSKLUSIF (Tactile Vinyl Jacket Slide-Out Shelf)
    // =========================================================================
    if (sections.newReleases && sections.newReleases.length > 0) {
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">TACTILE VINYL SHELF</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Exclusive Vinyl & Album Shelf' : 'Koleksi Vinyl & Album Eksklusif'}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('new-releases', -1)" title="${isEn ? 'Previous' : 'Sebelumnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('new-releases', 1)" title="${isEn ? 'Next' : 'Berikutnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
              </button>
            </div>
          </div>

          <div class="aura-vinyl-shelf" id="carousel-new-releases">
            ${sections.newReleases.map((album, idx) => `
              <div class="aura-vinyl-card" onclick="window.app.openHomeAlbumDetail('${album.albumId}')">
                <div class="aura-vinyl-jacket-wrap">
                  <!-- Vinyl Record Disc that slides out on hover -->
                  <div class="aura-vinyl-disc-slide">
                    <div class="aura-vinyl-disc-grooves"></div>
                    <div class="aura-vinyl-disc-reflection"></div>
                    <div class="aura-vinyl-disc-label">
                      <div class="aura-disc-hole"></div>
                    </div>
                  </div>

                  <!-- Vinyl Jacket Cover -->
                  <div class="aura-vinyl-jacket">
                    <img src="${album.thumbnail}" alt="${album.title}" class="aura-vinyl-jacket-cover" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-vinyl-jacket-sheen"></div>
                    <span class="aura-vinyl-badge">${album.badge || 'EP'}</span>
                    <div class="aura-vinyl-play-trigger" onclick="event.stopPropagation(); window.app.playHomeAlbum('${album.albumId}')" title="${isEn ? 'Play Album' : 'Putar Album'}">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>
                </div>

                <div class="aura-vinyl-meta">
                  <div class="aura-vinyl-title" title="${album.title}">${album.title}</div>
                  <div class="aura-vinyl-artist">${album.artist}</div>
                  <div class="aura-vinyl-footer-row">
                    <span class="aura-vinyl-flac-tag">24-BIT FLAC</span>
                    <span class="aura-vinyl-dot">•</span>
                    <span class="aura-vinyl-link">${isEn ? 'Open Tracklist →' : 'Buka Tracklist →'}</span>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    // =========================================================================
    // 5. OFFICIAL MUSIC VIDEOS & TOP HITS (Elevated 3-Row Compact Grid)
    // =========================================================================
    if (sections.coversAndRemixes && sections.coversAndRemixes.length > 0) {
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">${isEn ? 'OFFICIAL SPOTLIGHT' : 'VIDEO MUSIK RESMI'}</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Official Music Videos & Top Hits' : 'Video Musik Resmi & Hit Teratas'}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="aura-pill-btn-primary" onclick="window.app.playFromRegistry('ytm-covers', 0, { playAll: true })">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                ${isEn ? 'Play All' : 'Putar Semua'}
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('covers', -1)" title="${isEn ? 'Previous' : 'Sebelumnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('covers', 1)" title="${isEn ? 'Next' : 'Berikutnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
              </button>
            </div>
          </div>

          <div class="aura-resonance-grid" id="carousel-covers">
            ${sections.coversAndRemixes.map((track, idx) => {
              const isCurrent = this.currentTrack?.id === track.id;
              const isFav = this.isFavorited(track.id);
              return `
                <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('ytm-covers', ${idx})">
                  <div class="aura-resonance-num">
                    ${isCurrent ? `
                      <div class="aura-mini-equalizer inline-eq"><span></span><span></span><span></span></div>
                    ` : `
                      <span>${(idx + 1).toString().padStart(2, '0')}</span>
                    `}
                  </div>

                  <div class="aura-resonance-thumb-box">
                    <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/discover.jpg'">
                    <div class="aura-resonance-play-icon">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>

                  <div class="aura-resonance-info">
                    <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                    <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                  </div>

                  <div class="aura-resonance-right">
                    <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('ytm-covers', ${idx})" title="${isFav ? (isEn ? 'Remove from Liked' : 'Hapus dari Favorit') : (isEn ? 'Add to Liked' : 'Tambah ke Favorit')}">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                    </button>
                    <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }

    // =========================================================================
    // 6. PANGGUNG VISUAL & SESI LIVE (16:9 Cinema Widescreen Cards)
    // =========================================================================
    if (sections.forgottenFavorites && sections.forgottenFavorites.length > 0) {
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">CINEMATIC STAGE</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Visual Stage & Live Sessions' : 'Panggung Visual & Sesi Live'}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('forgotten', -1)" title="${isEn ? 'Previous' : 'Sebelumnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('forgotten', 1)" title="${isEn ? 'Next' : 'Berikutnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
              </button>
            </div>
          </div>

          <div class="aura-cinema-carousel" id="carousel-forgotten">
            ${sections.forgottenFavorites.map((track, idx) => {
              if (track.cardType === 'video') {
                return `
                  <div class="aura-cinema-card" onclick="window.app.playFromRegistry('ytm-forgotten', ${idx})">
                    <div class="aura-cinema-thumb-wrap">
                      <img src="${track.thumbnail}" alt="${track.title}" class="aura-cinema-thumb" loading="lazy" onerror="this.src='/images/liked.jpg'">
                      <div class="aura-cinema-overlay-play">
                        <svg viewBox="0 0 24 24" width="32" height="32" fill="#fff"><path d="M8 5v14l11-7z"/></svg>
                      </div>
                      <span class="aura-cinema-badge">LIVE 1080p</span>
                    </div>
                    <div class="aura-cinema-meta">
                      <div class="aura-cinema-title" title="${track.title}">${track.title}</div>
                      <div class="aura-cinema-artist">${this.renderArtistLinks(track.artist)}</div>
                    </div>
                  </div>
                `;
              } else {
                return `
                  <div class="aura-cinema-card" onclick="window.app.openHomeAlbumDetail('${track.albumId || 'pl-recap-26'}')">
                    <div class="aura-cinema-thumb-wrap">
                      <img src="${track.thumbnail}" alt="${track.title}" class="aura-cinema-thumb" loading="lazy" onerror="this.src='/images/liked.jpg'">
                      <div class="aura-cinema-overlay-play" onclick="event.stopPropagation(); window.app.playHomeAlbum('${track.albumId || 'pl-recap-26'}')">
                        <svg viewBox="0 0 24 24" width="32" height="32" fill="#fff"><path d="M8 5v14l11-7z"/></svg>
                      </div>
                      <span class="aura-cinema-badge">SEASON RECAP</span>
                    </div>
                    <div class="aura-cinema-meta">
                      <div class="aura-cinema-title" title="${track.title}">${track.title}</div>
                      <div class="aura-cinema-artist">${this.renderArtistLinks(track.artist)}</div>
                    </div>
                  </div>
                `;
              }
            }).join('')}
          </div>
        </section>
      `;
    }

    // =========================================================================
    // 7. HARMONI MIX & PLAYLIST PILIHAN (Mixed For You & K-Pop Hits)
    // =========================================================================
    if (sections.mixedForYou && sections.mixedForYou.length > 0) {
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">MIXED FOR YOU</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Special Mixed Harmonies' : 'Harmoni Campuran Spesial'}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('mixed', -1)" title="${isEn ? 'Previous' : 'Sebelumnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('mixed', 1)" title="${isEn ? 'Next' : 'Berikutnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
              </button>
            </div>
          </div>

          <div class="aura-mix-carousel" id="carousel-mixed">
            ${sections.mixedForYou.map((track, idx) => {
              const isLiked = track.id === 'mix-liked';
              const isSupermix = track.albumId === 'deck-supermix';
              const clickAction = isLiked ? "window.app.openLikedMusicDetail()" : `window.app.openHomeAlbumDetail('${track.albumId || 'deck-supermix'}')`;
              const playAction = isLiked ? "event.stopPropagation(); window.app.playTrackList(window.app.favorites, 0)" : `event.stopPropagation(); window.app.playHomeAlbum('${track.albumId || 'deck-supermix'}')`;
              const subTitle = isLiked
                ? `${this.favorites ? this.favorites.length : 0} ${isEn ? 'Liked Songs' : 'Lagu Favorit'}`
                : ((isSupermix && topArtists.length > 0)
                    ? topArtists.slice(0, 2).map(a => a.name).join(', ')
                    : track.artist);

              return `
                <div class="aura-mix-card" onclick="${clickAction}">
                  <div class="aura-mix-thumb-wrap">
                    <img src="${track.thumbnail}" alt="${track.title}" class="aura-mix-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                    <div class="aura-mix-play-btn" onclick="${playAction}" title="${isEn ? 'Play Now' : 'Putar Sekarang'}">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>
                  <div class="aura-mix-info">
                    <div class="aura-mix-title" title="${track.title}">${track.title}</div>
                    <div class="aura-mix-sub">${subTitle}</div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }

    if (userName) {
      html = html.replace(/BIZLEE TEMPEST/gi, userName).replace(/Bizlee/gi, userName);
    }

    container.innerHTML = html;
  }

  // ==========================================
  // DSP PRESET SWITCHER FOR BENTO GRID
  // ==========================================
  applyDspPreset(presetName) {
    if (window.audioEngine) {
      window.audioEngine.applyPreset(presetName);
      const presetNames = {
        dolby: 'Dolby Atmos Enhancer',
        nahimic: 'Nahimic Bass & Clarity',
        bassHeavy: 'Bass Boost Extreme',
        bass: 'Bass Boost Extreme',
        vocal: 'Vocal Presence',
        electronic: 'EDM / Synth',
        club: 'EDM / Synth',
        flat: 'Flat / Natural'
      };
      const title = presetNames[presetName] || presetName.toUpperCase();
      this.showToast(`DSP Preset: ${title} diaktifkan! 🎚️`, 'info');
      document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-preset') === presetName || (presetName === 'bass' && btn.getAttribute('data-preset') === 'bassHeavy') || (presetName === 'club' && btn.getAttribute('data-preset') === 'electronic'));
      });
      document.querySelectorAll('.aura-dsp-pill').forEach(pill => {
        pill.classList.toggle('active', pill.getAttribute('onclick')?.includes(presetName));
      });
    }
  }

  renderYTMMoodFeed(moodData, user) {
    const container = document.getElementById('ytm-home-sections');
    if (!container) return;

    this.registerTrackList('ytm-mood-quick', moodData.quickPicks || []);
    this.registerTrackList('ytm-mood-videos', moodData.featuredVideos || []);
    this.registerTrackList('ytm-mood-albums', moodData.albums || []);

    const isEn = (this.userProfile?.lang === 'en');

    let html = `
      <section class="aura-section-wrap">
        <div class="aura-section-header-wrap">
          <div class="aura-section-title-box">
            <span class="aura-kicker-tag">MOOD HARMONIZER</span>
            <h2 class="aura-modern-section-title">${isEn ? 'Resonance' : 'Resonansi'}: ${moodData.title}</h2>
          </div>
          <div class="ytm-section-actions">
            <button class="aura-pill-btn-primary" onclick="window.app.playFromRegistry('ytm-mood-quick', 0, { playAll: true })">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
              ${isEn ? 'Play All' : 'Putar Semua'}
            </button>
            <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('mood-quick', -1)" title="${isEn ? 'Previous' : 'Sebelumnya'}">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
            </button>
            <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('mood-quick', 1)" title="${isEn ? 'Next' : 'Berikutnya'}">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
            </button>
          </div>
        </div>
        <div class="aura-resonance-grid" id="carousel-mood-quick">
          ${(moodData.quickPicks || []).map((track, idx) => {
            const isCurrent = this.currentTrack?.id === track.id;
            const isFav = this.isFavorited(track.id);
            return `
              <div class="aura-resonance-tile ${isCurrent ? 'is-playing' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('ytm-mood-quick', ${idx})">
                <div class="aura-resonance-num">
                  ${isCurrent ? `
                    <div class="aura-mini-equalizer inline-eq"><span></span><span></span><span></span></div>
                  ` : `
                    <span>${(idx + 1).toString().padStart(2, '0')}</span>
                  `}
                </div>
                <div class="aura-resonance-thumb-box">
                  <img src="${track.thumbnail}" alt="${track.title}" class="aura-resonance-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
                  <div class="aura-resonance-play-icon">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                  </div>
                </div>
                <div class="aura-resonance-info">
                  <div class="aura-resonance-title" title="${track.title}">${track.title}</div>
                  <div class="aura-resonance-meta">${this.renderArtistLinks(track.artist)}</div>
                </div>
                <div class="aura-resonance-right">
                  <button class="aura-resonance-heart-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); window.app.toggleFavoriteFromRegistry('ytm-mood-quick', ${idx})" title="${isFav ? (isEn ? 'Remove from Liked' : 'Hapus dari Favorit') : (isEn ? 'Add to Liked' : 'Tambah ke Favorit')}">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? '#ef4444' : 'none'}" stroke="${isFav ? '#ef4444' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                  </button>
                  <span class="aura-resonance-duration">${track.duration || '3:30'}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;

    if (moodData.featuredVideos && moodData.featuredVideos.length > 0) {
      html += `
        <section class="aura-section-wrap">
          <div class="aura-section-header-wrap">
            <div class="aura-section-title-box">
              <span class="aura-kicker-tag">VISUAL STAGE</span>
              <h2 class="aura-modern-section-title">${isEn ? 'Popular Videos & Music' : 'Video & Musik Populer'}</h2>
            </div>
            <div class="ytm-section-actions">
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('mood-videos', -1)" title="${isEn ? 'Previous' : 'Sebelumnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
              </button>
              <button class="ytm-carousel-btn" onclick="window.app.scrollCarousel('mood-videos', 1)" title="${isEn ? 'Next' : 'Berikutnya'}">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
              </button>
            </div>
          </div>
          <div class="aura-cinema-carousel" id="carousel-mood-videos">
            ${moodData.featuredVideos.map((track, idx) => `
              <div class="aura-cinema-card" onclick="window.app.playFromRegistry('ytm-mood-videos', ${idx})">
                <div class="aura-cinema-thumb-wrap">
                  <img src="${track.thumbnail}" alt="${track.title}" class="aura-cinema-thumb" loading="lazy" onerror="this.src='/images/chill_vibes.jpg'">
                  <div class="aura-cinema-overlay-play">
                    <svg viewBox="0 0 24 24" width="30" height="30" fill="#fff"><path d="M8 5v14l11-7z"/></svg>
                  </div>
                </div>
                <div class="aura-cinema-meta">
                  <div class="aura-cinema-title" title="${track.title}">${track.title}</div>
                  <div class="aura-cinema-artist">${this.renderArtistLinks(track.artist)}</div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    container.innerHTML = html;
  }

  // ==========================================
  // ALBUM & CURATED PLAYLIST DETAIL CONTROLLER
  // ==========================================
  async openHomeAlbumDetail(albumId) {
    if (!albumId) return;

    const sections = document.getElementById('ytm-home-sections');
    const chips = (document.getElementById('home-mood-chips-container') || document.getElementById('ytm-mood-chips'));
    const detailView = document.getElementById('home-album-detail-view');
    if (!detailView) return;

    const isEn = (this.userProfile?.lang === 'en');

    // Show loading state in detail view immediately
    if (sections) sections.style.display = 'none';
    if (chips) chips.style.display = 'none';
    const rewindSlotHide = document.getElementById('aura-rewind-home-slot');
    if (rewindSlotHide) rewindSlotHide.style.display = 'none';
    detailView.style.display = 'block';
    detailView.innerHTML = `
      <div class="home-album-detail">
        <button class="home-album-nav-back" onclick="window.app.closeHomeAlbumDetail()">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
          ${isEn ? 'Back to Home' : 'Kembali ke Beranda'}
        </button>
        ${this.renderLoadingState(isEn ? 'Loading album details & tracklist...' : 'Memuat detail album & daftar lagu...', true, 4)}
      </div>
    `;

    // Scroll main area to top
    const mainContent = document.querySelector('.main-content') || window;
    if (mainContent.scrollTo) mainContent.scrollTo({ top: 0, behavior: 'smooth' });

    // Always clear previous album detail to ensure clean re-render
    this.currentAlbumDetail = null;

    let album = null;
    try {
      if (albumId === 'deck-supermix' || albumId === 'showcase-supermix') {
        const payload = window.tasteEngine ? window.tasteEngine.generateSupermixPayload() : {};
        const res = await fetch(`/api/recommendations/supermix?_t=${Date.now()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          cache: 'no-store',
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success && data.album && Array.isArray(data.album.tracks) && data.album.tracks.length > 0) {
          album = data.album;
        }
      } else if (albumId === 'mix-liked-radio') {
        const res = await fetch(`/api/recommendations/liked-radio?_t=${Date.now()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          cache: 'no-store',
          body: JSON.stringify({ favorites: this.favorites || [] })
        });
        const data = await res.json();
        if (data.success && data.album && Array.isArray(data.album.tracks) && data.album.tracks.length > 0) {
          album = data.album;
        }
      } else {
        const res = await fetch(`/api/home/album/${encodeURIComponent(albumId)}?_t=${Date.now()}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' }
        });
        const data = await res.json();
        if (data.success && data.album && Array.isArray(data.album.tracks) && data.album.tracks.length > 0) {
          album = data.album;
        }
      }
    } catch (err) {
      console.warn('Failed to fetch album detail from API, checking local cache:', err);
    }

    if (album && Array.isArray(album.tracks) && album.tracks.length > 0) {
      album = {
        ...album,
        tracks: this.shuffleCopy(album.tracks)
      };
    } else {
      album = null;
    }

    // Dynamic fallback for Supermix if offline or API returned empty
    if (!album && (albumId === 'deck-supermix' || albumId === 'showcase-supermix')) {
      const fallbackTracks = [];
      if (this.playlists && this.playlists.length > 0) {
        for (const pl of this.playlists) {
          if (Array.isArray(pl.tracks)) {
            for (const t of this.shuffleCopy(pl.tracks).slice(0, 10)) {
              if (!fallbackTracks.some(f => f.id === t.id)) fallbackTracks.push(t);
            }
          }
        }
      }
      if (this.favorites && this.favorites.length > 0) {
        for (const f of this.shuffleCopy(this.favorites).slice(0, 10)) {
          if (!fallbackTracks.some(t => t.id === f.id)) fallbackTracks.push(f);
        }
      }
      if (fallbackTracks.length > 0) {
        album = {
          id: 'deck-supermix',
          type: 'mix',
          badge: 'SUPERMIX PRIBADI',
          title: 'My Supermix',
          artist: 'Dibuat untuk Anda • AuraSound',
          subtitle: 'Racikan Dinamis',
          thumbnail: fallbackTracks[0]?.thumbnail || '/images/supermix.jpg',
          description: 'Kombinasi lagu favorit dan penemuan musik baru untuk Anda.',
          tracks: this.shuffleCopy(fallbackTracks)
        };
      }
    }

    if (!album && this.homeAlbums && this.homeAlbums[albumId]) {
      const base = this.homeAlbums[albumId];
      album = {
        ...base,
        tracks: this.shuffleCopy(base.tracks || [])
      };
    }

    if (!album && this.playlists) {
      const pl = this.playlists.find(p => p.id === albumId || String(p.id) === String(albumId));
      if (pl) {
        album = {
          id: pl.id,
          title: pl.title,
          artist: pl.source === 'spotify' ? 'Spotify Imported Album' : (pl.source === 'youtube' ? 'YouTube Music Imported Album' : (pl.artist || 'AuraSound Album')),
          description: pl.description || `Koleksi ${pl.tracks?.length || 0} lagu yang diimpor ke AuraSound.`,
          thumbnail: pl.thumbnail || '/images/supermix.jpg',
          tracks: this.shuffleCopy(pl.tracks || []),
          badge: pl.source === 'spotify' ? 'SPOTIFY' : 'ALBUM',
          year: new Date().getFullYear(),
          genre: 'Imported Album'
        };
      } else if (albumId.startsWith('mix-fusion-') || albumId === 'mix-fusion-all') {
        const imp = (this.playlists || []).filter(p => (p.isImported || p.source === 'spotify' || p.source === 'youtube' || !p.isAiMix) && Array.isArray(p.tracks) && p.tracks.length > 0);
        if (imp.length >= 2) {
          const mergedTracks = [];
          const maxT = Math.max(...imp.map(p => (p.tracks || []).length));
          for (let i = 0; i < maxT; i++) {
            for (const p of imp) {
              if (p.tracks && p.tracks[i]) mergedTracks.push(p.tracks[i]);
            }
          }
          const titles = imp.map(p => `"${p.title.trim()}"`).join(', ');
          album = {
            id: albumId,
            title: `Kompilasi Seluruh Playlist`,
            artist: `Crossover Hybrid Mix (${imp.length} Playlist)`,
            description: `Perpaduan crossover harmonis dari seluruh ${imp.length} playlist Anda (${titles}).`,
            thumbnail: imp[0].thumbnail || '/images/supermix.jpg',
            tracks: this.shuffleCopy(mergedTracks),
            badge: 'FUSION MIX',
            year: '2026',
            genre: 'Crossover Hybrid Mix'
          };
        }
      }
    }

    if (!album) {
      detailView.innerHTML = `
        <div class="home-album-detail">
          <button class="home-album-nav-back" onclick="window.app.closeHomeAlbumDetail()">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            ${isEn ? 'Back to Home' : 'Kembali ke Beranda'}
          </button>
          <div class="empty-state">
            <div class="empty-icon">💿</div>
            <h3>${isEn ? 'Album not found' : 'Album tidak ditemukan'}</h3>
            <p>${isEn ? 'This album or playlist is currently unavailable.' : 'Detail album atau playlist ini belum tersedia.'}</p>
          </div>
        </div>
      `;
      return;
    }

    this.currentAlbumDetail = album;
    const tracks = album.tracks || [];
    const totalDuration = album.totalDuration || `${tracks.length} ${isEn ? 'Songs' : 'Lagu'}`;

    detailView.innerHTML = `
      <div class="home-album-detail">
        <button class="home-album-nav-back" onclick="window.app.closeHomeAlbumDetail()">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
          ${isEn ? 'Back to Home' : 'Kembali ke Beranda'}
        </button>

        <div class="home-album-banner">
          <div class="home-album-thumb-wrap">
            <img src="${album.thumbnail}" alt="${album.title}" class="home-album-thumb" onerror="this.src='/images/supermix.jpg'">
          </div>
          <div class="home-album-info">
            <div class="home-album-badge-row">
              <span class="home-album-badge">${album.type || 'ALBUM'}</span>
              <span class="home-album-hires-badge">24-BIT HI-RES • FLAC</span>
              ${album.badge ? `<span class="home-album-badge" style="background: rgba(6, 182, 212, 0.15); border-color: rgba(6, 182, 212, 0.3); color: #38bdf8;">${album.badge}</span>` : ''}
            </div>
            <h1 class="home-album-title">${album.title}</h1>
            <div class="home-album-artist">${album.artist || album.creator || 'AuraSound Music'}</div>
            <div class="home-album-meta">
              <span>${album.year || '2024 - 2026'}</span>
              <span class="home-album-meta-dot">•</span>
              <span id="home-album-meta-count">${tracks.length} ${isEn ? 'Songs' : 'Lagu'}</span>
              <span class="home-album-meta-dot">•</span>
              <span id="home-album-meta-duration">${totalDuration}</span>
            </div>
            ${album.description ? `<p class="home-album-desc">${album.description}</p>` : ''}

            <div class="home-album-actions">
              <button class="btn-album-play-all" onclick="window.app.playHomeAlbum('${album.id}', false)">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                ${isEn ? 'Play All' : 'Putar Semua'} (${tracks.length})
              </button>
              <button class="btn-album-secondary" onclick="window.app.playHomeAlbum('${album.id}', true)">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>
                ${isEn ? 'Shuffle' : 'Acak'}
              </button>
              <button class="btn-album-save-lib" onclick="window.app.saveAlbumToUserPlaylists('${album.id}')">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
                ${isEn ? 'Save to My Playlists' : 'Simpan ke Playlist Saya'}
              </button>
            </div>
          </div>
        </div>

        <div class="home-album-tracklist-section">
          <div class="home-album-tracklist-header">
            <div class="home-album-section-heading">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="var(--primary)" stroke-width="2.2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
              <span id="home-album-tracks-count">${isEn ? 'Tracklist' : 'Daftar Lagu'} (${tracks.length})</span>
            </div>
            <div class="detail-search-bar-wrap">
              <svg class="detail-search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input 
                type="text" 
                id="album-search-input" 
                class="detail-search-input" 
                placeholder="${isEn ? 'Search songs or artists in this album...' : 'Cari judul lagu atau artis di album ini...'}" 
                value=""
                oninput="window.app.handleAlbumSearch(this.value)"
                onkeydown="if(event.key==='Escape') window.app.clearAlbumSearch()"
                autocomplete="off"
                spellcheck="false"
              />
              <button 
                id="album-search-clear" 
                class="detail-search-clear" 
                onclick="window.app.clearAlbumSearch()" 
                title="${isEn ? 'Clear search' : 'Hapus pencarian'}"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          </div>
          <div id="home-album-tracks-container" class="track-list"></div>
          <div id="home-album-pagination-box"></div>

          ${(album.type === 'playlist' || album.type === 'mix' || album.isAlbum || album.isImported || album.id === 'deck-supermix') ? `
          <div class="home-album-load-more-wrap">
            <button id="btn-load-more-album-tracks" class="btn-album-load-more" onclick="window.app.loadMoreAlbumTracks('${album.id}')">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>
              <span>${isEn ? 'Load More Songs (Imported & YouTube Music)' : 'Muat Lebih Banyak Lagu (Gabungan Impor & YouTube Music)'}</span>
            </button>
          </div>
          ` : ''}
        </div>
      </div>
    `;

    this.albumSearchQuery = '';
    this.albumCurrentPage = 1;
    this.renderPaginatedAlbumTracks(1);
  }

  renderPaginatedAlbumTracks(page = 1) {
    if (!this.currentAlbumDetail) return;
    const isEn = (this.userProfile?.lang === 'en');
    const album = this.currentAlbumDetail;
    const allTracks = album.tracks || [];
    const query = (this.albumSearchQuery || '').trim().toLowerCase();

    let tracks = allTracks;
    if (query) {
      const terms = query.split(/\s+/).filter(Boolean);
      tracks = allTracks.filter(t => {
        const text = `${t.title || ''} ${t.artist || ''}`.toLowerCase();
        return terms.every(term => text.includes(term));
      });
    }

    const container = document.getElementById('home-album-tracks-container');
    const paginationContainer = document.getElementById('home-album-pagination-box');
    const countEl = document.getElementById('home-album-tracks-count');

    if (countEl) {
      const prefix = album.id === 'liked-music'
        ? (isEn ? 'Liked Songs' : 'Daftar Lagu Disukai')
        : (isEn ? 'Tracklist' : 'Daftar Lagu');
      if (query) {
        countEl.textContent = `${prefix} (${tracks.length} ${isEn ? 'of' : 'dari'} ${allTracks.length})`;
      } else {
        countEl.textContent = `${prefix} (${allTracks.length})`;
      }
    }

    if (!container) return;

    if (allTracks.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${album.id === 'liked-music' ? '❤️' : '💿'}</div>
          <h3>${album.id === 'liked-music'
            ? (isEn ? 'No liked songs yet' : 'Belum ada lagu yang disukai')
            : (isEn ? 'No tracks found' : 'Belum ada lagu')}</h3>
          <p>${album.id === 'liked-music'
            ? (isEn ? 'Click the heart button (❤️) on any song you listen to collect it here.' : 'Klik tombol hati (❤️) pada lagu yang Anda dengar untuk mengumpulkannya di sini.')
            : (isEn ? 'This album or playlist is currently empty.' : 'Daftar lagu dalam album ini belum tersedia.')}</p>
        </div>
      `;
      if (paginationContainer) paginationContainer.innerHTML = '';
      return;
    }

    if (tracks.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="padding: 40px 16px;">
          <div class="empty-icon" style="font-size: 2.2rem;">🔍</div>
          <h3 style="font-size: 1.1rem; margin-top: 8px;">${isEn ? 'No matching songs found' : 'Tidak ada lagu yang cocok'}</h3>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin: 6px 0 16px;">
            ${isEn ? `No songs in this album match "${this.escapeHtml(this.albumSearchQuery)}"` : `Tidak ditemukan lagu dengan kata kunci "${this.escapeHtml(this.albumSearchQuery)}" di album ini`}
          </p>
          <button class="btn-sidebar-action" onclick="window.app.clearAlbumSearch()" style="width: auto; margin: 0 auto; padding: 8px 20px; font-size: 0.82rem;">
            ${isEn ? 'Reset Search' : 'Reset Pencarian'}
          </button>
        </div>
      `;
      if (paginationContainer) paginationContainer.innerHTML = '';
      return;
    }

    const pageSize = this.albumPageSize || 10;
    const totalPages = Math.ceil(tracks.length / pageSize);
    const currentPage = Math.max(1, Math.min(page, totalPages));
    this.albumCurrentPage = currentPage;

    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, tracks.length);
    const pageTracks = tracks.slice(startIndex, endIndex);

    const listKey = album.id === 'liked-music' ? 'liked-music' : `album-${album.id}`;
    this.registerTrackList(listKey, tracks);

    container.innerHTML = pageTracks.map((track, idx) => {
      const realIndex = startIndex + idx;
      const isCurrent = this.currentTrack && this.currentTrack.id === track.id;
      const isFav = this.isFavorited(track.id);
      return `
        <div class="track-row ${isCurrent ? 'active' : ''}" data-track-id="${track.id}" data-index="${realIndex + 1}" onclick="window.app.playFromRegistry('${listKey}', ${realIndex})">
          <span class="track-number">${isCurrent ? '▶' : realIndex + 1}</span>
          <img src="${track.thumbnail}" alt="${track.title}" class="track-row-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
          <div class="track-row-details">
            <div class="track-row-title">${track.title}</div>
            <div class="track-row-artist">${this.renderArtistLinks(track.artist)}</div>
          </div>
          <span class="track-row-duration">${track.duration}</span>
          <div class="track-row-actions" onclick="event.stopPropagation()">
            <button class="icon-btn row-fav-btn ${isFav ? 'active' : ''}" data-fav-track-id="${track.id}" onclick="window.app.toggleFavoriteFromRegistry('${listKey}', ${realIndex})" title="${isFav ? (isEn ? 'Remove from Liked' : 'Hapus dari Favorit') : (isEn ? 'Like' : 'Suka')}">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="${isFav ? '#10b981' : 'none'}" stroke="${isFav ? '#10b981' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
            </button>
            <button class="icon-btn" onclick="window.app.promptAddToPlaylistFromRegistry('${listKey}', ${realIndex})" title="${isEn ? 'Add to Playlist' : 'Tambah ke Playlist'}">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');

    // Pagination controls
    if (paginationContainer) {
      if (totalPages <= 1) {
        paginationContainer.innerHTML = '';
        return;
      }

      let pageButtonsHtml = `
        <button class="pagination-btn" ${currentPage === 1 ? 'disabled' : ''} onclick="window.app.goToAlbumPage(${currentPage - 1})">
          ${isEn ? '‹ Prev' : '‹ Sebelumnya'}
        </button>
      `;

      const pagesToShow = [];
      if (totalPages <= 7) {
        for (let i = 1; i <= totalPages; i++) pagesToShow.push(i);
      } else {
        pagesToShow.push(1);
        if (currentPage > 3) pagesToShow.push('...');
        
        const start = Math.max(2, currentPage - 1);
        const end = Math.min(totalPages - 1, currentPage + 1);
        for (let i = start; i <= end; i++) pagesToShow.push(i);
        
        if (currentPage < totalPages - 2) pagesToShow.push('...');
        pagesToShow.push(totalPages);
      }

      pagesToShow.forEach(p => {
        if (p === '...') {
          pageButtonsHtml += `<span class="pagination-ellipsis">...</span>`;
        } else {
          pageButtonsHtml += `
            <button class="pagination-btn ${p === currentPage ? 'active' : ''}" onclick="window.app.goToAlbumPage(${p})">
              ${p}
            </button>
          `;
        }
      });

      pageButtonsHtml += `
        <button class="pagination-btn" ${currentPage === totalPages ? 'disabled' : ''} onclick="window.app.goToAlbumPage(${currentPage + 1})">
          ${isEn ? 'Next ›' : 'Berikutnya ›'}
        </button>
      `;

      paginationContainer.innerHTML = `
        <div class="pagination-wrapper">
          <div class="pagination-info">
            ${isEn
              ? `Showing <strong>${startIndex + 1} - ${endIndex}</strong> of <strong>${tracks.length}</strong> songs (Page ${currentPage} / ${totalPages})`
              : `Menampilkan <strong>${startIndex + 1} - ${endIndex}</strong> dari <strong>${tracks.length}</strong> lagu (Halaman ${currentPage} / ${totalPages})`}
          </div>
          <div class="pagination-controls">
            ${pageButtonsHtml}
            ${totalPages > 5 ? `
              <div class="pagination-jump">
                <span>${isEn ? 'Go to:' : 'Ke hal:'}</span>
                <select class="pagination-select" onchange="window.app.goToAlbumPage(parseInt(this.value))">
                  ${Array.from({ length: totalPages }, (_, i) => i + 1).map(p => `
                    <option value="${p}" ${p === currentPage ? 'selected' : ''}>${p}</option>
                  `).join('')}
                </select>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }
  }

  goToAlbumPage(page) {
    this.renderPaginatedAlbumTracks(page);
    const el = document.getElementById('home-album-tracks-container');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async loadMoreAlbumTracks(albumId) {
    const btn = document.getElementById('btn-load-more-album-tracks');
    if (!btn || !this.currentAlbumDetail) return;

    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `
      <div class="spinner" style="width: 16px; height: 16px; border-width: 2px;"></div>
      <span>Mencari & Mengambil lagu baru dari YouTube...</span>
    `;

    try {
      const currentCount = (this.currentAlbumDetail.tracks || []).length;
      const userKey = this.getUserKey();
      const res = await fetch(`/api/home/album/${encodeURIComponent(albumId)}/more?offset=${currentCount}`, {
        headers: {
          'x-device-id': userKey,
          'x-user-id': userKey
        }
      });
      const data = await res.json();

      if (data.success && data.newTracks && data.newTracks.length > 0) {
        const cleanTitleKey = (str) => (str || '').toLowerCase().replace(/\[[^\]]*\]/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
        const existingIds = new Set(this.currentAlbumDetail.tracks.map(t => t.id));
        const existingTitles = new Set(this.currentAlbumDetail.tracks.map(t => cleanTitleKey(t.title)).filter(k => k.length >= 2));

        const trulyNew = data.newTracks.filter(t => {
          if (existingIds.has(t.id)) return false;
          const k = cleanTitleKey(t.title);
          if (k.length >= 2 && existingTitles.has(k)) return false;
          existingIds.add(t.id);
          if (k.length >= 2) existingTitles.add(k);
          return true;
        });

        if (trulyNew.length > 0) {
          this.currentAlbumDetail.tracks.push(...trulyNew);

          const listKey = `album-${this.currentAlbumDetail.id}`;
          this.registerTrackList(listKey, this.currentAlbumDetail.tracks);

          this.renderPaginatedAlbumTracks(this.albumCurrentPage);

          const isEn = this.userProfile?.lang === 'en';
          const heading = document.getElementById('home-album-tracks-count');
          if (heading) heading.textContent = `${isEn ? 'Tracklist' : 'Daftar Lagu'} (${this.currentAlbumDetail.tracks.length})`;
          const metaCount = document.getElementById('home-album-meta-count');
          if (metaCount) metaCount.textContent = `${this.currentAlbumDetail.tracks.length} ${isEn ? 'Songs' : 'Lagu'}`;

          this.showToast(`+${trulyNew.length} lagu baru ditambahkan (Gabungan Impor & YouTube Music)! 🎶`, 'success');
        } else {
          this.showToast('Semua lagu yang ditemukan sudah ada di dalam album.', 'info');
        }
      } else {
        this.showToast('Tidak ada lagi lagu baru yang ditemukan untuk album ini.', 'info');
      }
    } catch (err) {
      console.error(err);
      this.showToast('Gagal memuat lagu tambahan: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }

  closeCinemaMode() {
    this.closeStudioCinema();
  }

  handleCinemaArtistClick(e) {
    if (e) {
      try { e.preventDefault(); } catch (err) {}
      try { e.stopPropagation(); } catch (err) {}
    }
    if (this.currentTrack && this.currentTrack.artist) {
      this.openArtistDetail(this.cleanArtistName(this.currentTrack.artist));
    }
  }

  // =========================================================================
  // ARTIST SHOWCASE & DISCOGRAPHY (Simple & Elegant Full Catalog View)
  // =========================================================================
  async openArtistDetail(artistName, page = 1, fromHistory = false) {
    if (!artistName) return;
    const cleanName = (this.cleanArtistName ? this.cleanArtistName(artistName) : artistName).trim();
    if (!cleanName) return;

    if (this.cinemaModal && this.cinemaModal.classList.contains('active')) {
      this.closeStudioCinema();
    }

    if (!fromHistory) {
      if (this.activeTab === 'artist' && this.currentArtist && this.currentArtist.name && this.currentArtist.name.toLowerCase() !== cleanName.toLowerCase()) {
        this.artistHistoryStack = this.artistHistoryStack || [];
        this.artistHistoryStack.push(this.currentArtist.name);
      } else if (this.activeTab !== 'artist') {
        this.previousTab = this.activeTab || 'home';
        this.artistHistoryStack = [];
      }
    }

    this.currentArtistName = cleanName;
    this.currentArtistPage = page;
    this.switchTab('artist');

    const view = document.getElementById('view-artist');
    const container = document.getElementById('artist-showcase-content');
    if (view) view.style.display = 'block';
    if (!container) return;

    const isEn = (this.userProfile?.lang === 'en');

    const mainContent = document.querySelector('.main-content') || window;
    if (mainContent.scrollTo) mainContent.scrollTo({ top: 0, behavior: 'smooth' });

    container.innerHTML = `
      <div class="artist-showcase-view">
        <div class="artist-showcase-topbar">
          <button class="artist-btn-back" onclick="window.app.closeArtistDetail()">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            <span>${isEn ? 'Back' : 'Kembali'}</span>
          </button>
        </div>
        <div class="artist-hero-card">
          <div class="artist-hero-ambient"></div>
          <div class="artist-hero-content">
            <div class="artist-avatar-wrapper">
              <div class="artist-hero-avatar" style="background: rgba(255,255,255,0.08); display: flex; align-items: center; justify-content: center;">
                <div class="simple-pulse-spinner" style="width: 32px; height: 32px; border-width: 2px;"></div>
              </div>
            </div>
            <div class="artist-hero-info">
              <div class="artist-verified-pill">${isEn ? 'Verified Artist' : 'Artis Terverifikasi'}</div>
              <h1 class="artist-hero-name">${this.escapeHtml(cleanName)}</h1>
              <p class="artist-hero-subtitle">${isEn ? 'Fetching artist profile & songs...' : 'Memuat profil artis & daftar lagu...'}</p>
            </div>
          </div>
        </div>
        ${this.renderLoadingState(isEn ? 'Loading songs...' : 'Memuat lagu...', true, 5)}
      </div>
    `;

    try {
      const res = await fetch(`/api/artist/${encodeURIComponent(cleanName)}?page=${page}&limit=20`);
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Failed to load artist');
      }

      this.currentArtist = data.artist || { name: cleanName, subtitle: 'Artis Terverifikasi', avatar: '' };
      this.currentArtistTracks = data.tracks || [];
      this.currentArtistTotalTracks = Number.isFinite(data.totalTracks) ? data.totalTracks : (data.tracks || []).length;
      this.currentArtistTotalPages = Number.isFinite(data.totalPages) ? data.totalPages : Math.max(1, page);
      this.currentArtistHasMore = !!data.hasMore;
      this.artistCatalogSearchQuery = '';
      clearTimeout(this._artistFilterTimer);
      this._artistFilterReqId = (this._artistFilterReqId || 0) + 1;

      this.renderArtistShowcaseContent();
    } catch (err) {
      console.error('openArtistDetail error:', err);
      container.innerHTML = `
        <div class="artist-showcase-view">
          <div class="artist-showcase-topbar">
            <button class="artist-btn-back" onclick="window.app.closeArtistDetail()">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
              <span>${isEn ? 'Back' : 'Kembali'}</span>
            </button>
          </div>
          <div class="empty-state" style="padding: 60px 20px;">
            <div class="empty-icon">⚠️</div>
            <h3>${isEn ? 'Could not load artist profile' : 'Gagal memuat profil artis'}</h3>
            <p>${this.escapeHtml(err.message)}</p>
            <button class="artist-btn-primary" onclick="window.app.openArtistDetail('${this.escapeJs(cleanName)}', ${page})" style="margin-top: 16px;">
              ${isEn ? 'Try Again' : 'Coba Lagi'}
            </button>
          </div>
        </div>
      `;
    }
  }

  renderArtistShowcaseContent() {
    const container = document.getElementById('artist-showcase-content');
    if (!container || !this.currentArtist) return;

    const isEn = (this.userProfile?.lang === 'en');
    const artist = this.currentArtist;
    const tracks = this.currentArtistTracks || [];
    const page = this.currentArtistPage || 1;
    const totalTracks = this.currentArtistTotalTracks || tracks.length;
    const totalPages = this.currentArtistTotalPages || Math.max(1, page);
    const hasMore = this.currentArtistHasMore;

    const listKey = `artist-${artist.name}-p${page}`;
    this.registerTrackList(listKey, tracks);
    const validAvatar = (artist.avatar && !artist.avatar.includes('supermix.jpg'))
      ? artist.avatar
      : ((tracks[0]?.thumbnail && !tracks[0].thumbnail.includes('supermix.jpg')) ? tracks[0].thumbnail : '');
    const avatarMarkup = validAvatar
      ? `<img class="artist-hero-avatar" src="${validAvatar}" alt="${this.escapeHtml(artist.name)}" referrerpolicy="no-referrer" onerror="window.app.handleArtistAvatarError(this, '${this.escapeJs(artist.name)}')">`
      : `<div class="artist-hero-avatar artist-avatar-monogram">${this.escapeHtml(this.getArtistInitials(artist.name))}</div>`;

    container.innerHTML = `
      <div class="artist-showcase-view">
        <div class="artist-showcase-topbar">
          <button class="artist-btn-back" onclick="window.app.closeArtistDetail()" title="${isEn ? 'Back to previous page' : 'Kembali ke halaman sebelumnya'}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            <span>${isEn ? 'Back' : 'Kembali'}</span>
          </button>
        </div>

        <div class="artist-hero-card">
          <div class="artist-hero-ambient"></div>
          <div class="artist-hero-content">
            <div class="artist-avatar-wrapper">
              ${avatarMarkup}
            </div>
            <div class="artist-hero-info">
              <div class="artist-verified-pill">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
                <span>${isEn ? 'Verified Artist' : 'Artis Terverifikasi'}</span>
              </div>
              <h1 class="artist-hero-name">${this.escapeHtml(artist.name)}</h1>
              <p class="artist-hero-subtitle">${this.escapeHtml(artist.subtitle || (isEn ? 'Official YouTube Music Artist' : 'Artis Resmi YouTube Music'))}</p>
              
              <div class="artist-hero-actions">
                <button class="artist-btn-primary" onclick="window.app.playArtistAll()">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                  <span>${isEn ? 'Play All' : 'Putar Semua'}</span>
                </button>
                <button class="artist-btn-glass" onclick="window.app.playArtistShuffle()">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>
                  <span>${isEn ? 'Shuffle' : 'Acak'}</span>
                </button>
                <button class="artist-btn-glass" onclick="window.app.playArtistRadio()">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>
                  <span>${isEn ? 'Artist Radio' : 'Radio Artis'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="artist-catalog-toolbar">
          <div class="artist-catalog-title-group">
            <h2 class="artist-catalog-heading">${isEn ? 'Songs & Releases' : 'Daftar Lagu & Rilis'}</h2>
            <span class="artist-catalog-count-pill" id="artist-catalog-count">${totalTracks} ${isEn ? 'songs' : 'lagu'}</span>
          </div>
          <div class="artist-catalog-search-wrap">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <input type="text" id="artist-catalog-filter-input" placeholder="${isEn ? `Search in ${artist.name}'s songs...` : `Cari di lagu ${artist.name}...`}" oninput="window.app.filterArtistTracks(this.value)">
          </div>
        </div>

        <div id="artist-tracks-container" class="track-list"></div>

        <div class="artist-pagination-bar">
          <button class="artist-pagination-btn" id="btn-artist-prev-page" ${page <= 1 ? 'disabled' : ''} onclick="window.app.changeArtistPage(${page - 1})">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M15 18l-6-6 6-6"/></svg>
            <span>${isEn ? 'Previous' : 'Sebelumnya'}</span>
          </button>
          <div class="artist-page-indicator">
            ${isEn ? 'Page' : 'Halaman'} <span class="artist-page-current">${page}</span>${totalPages > 1 ? ` / ${totalPages}` : ''}
          </div>
          <button class="artist-pagination-btn" id="btn-artist-next-page" ${!hasMore ? 'disabled' : ''} onclick="window.app.changeArtistPage(${page + 1})">
            <span>${isEn ? 'Next' : 'Berikutnya'}</span>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 18l6-6-6-6"/></svg>
          </button>
        </div>
      </div>
    `;

    this.renderArtistTracksList(tracks);
  }

  renderArtistTracksList(tracksToRender) {
    const listContainer = document.getElementById('artist-tracks-container');
    if (!listContainer) return;
    const isEn = (this.userProfile?.lang === 'en');
    const artist = this.currentArtist;
    const page = this.currentArtistPage || 1;
    const listKey = `artist-${artist?.name || 'unknown'}-p${page}`;
    this.registerTrackList(listKey, tracksToRender || []);

    if (!tracksToRender || tracksToRender.length === 0) {
      listContainer.innerHTML = `
        <div class="empty-state" style="padding: 40px 20px;">
          <div class="empty-icon">🎵</div>
          <h3>${isEn ? 'No songs found' : 'Tidak ada lagu yang cocok'}</h3>
          <p>${isEn ? 'Try another keyword in the search box above.' : 'Coba gunakan kata kunci lain pada kotak pencarian di atas.'}</p>
        </div>
      `;
      return;
    }

    listContainer.innerHTML = tracksToRender.map((track, idx) => {
      const isCurrent = this.currentTrack && this.currentTrack.id === track.id;
      const isFav = this.isFavorited(track.id);
      return `
        <div class="track-row ${isCurrent ? 'active' : ''}" data-track-id="${track.id}" data-index="${idx + 1}" onclick="window.app.playFromRegistry('${listKey}', ${idx})">
          <span class="track-number">${isCurrent ? '▶' : idx + 1}</span>
          <img src="${track.thumbnail}" alt="${this.escapeHtml(track.title)}" class="track-row-thumb" loading="lazy" onerror="this.src='/images/supermix.jpg'">
          <div class="track-row-details">
            <div class="track-row-title">
              ${this.escapeHtml(track.title)}
              ${track.isOfficial ? `<span class="track-tag-badge track-tag-official">OFFICIAL</span>` : (track.tag === 'NON-OFFICIAL' ? `<span class="track-tag-badge track-tag-nonofficial">COVER / REMIX</span>` : '')}
            </div>
            <div class="track-row-artist">${this.renderArtistLinks(track.artist)}</div>
          </div>
          <span class="track-row-duration">${track.duration || '3:30'}</span>
          <div class="track-row-actions" onclick="event.stopPropagation()">
            <button class="icon-btn row-fav-btn ${isFav ? 'active' : ''}" data-fav-track-id="${track.id}" onclick="window.app.toggleFavoriteFromRegistry('${listKey}', ${idx})" title="${isFav ? (isEn ? 'Remove from Liked' : 'Hapus dari Favorit') : (isEn ? 'Like' : 'Suka')}">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="${isFav ? '#10b981' : 'none'}" stroke="${isFav ? '#10b981' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
            </button>
            <button class="icon-btn" onclick="window.app.promptAddToPlaylistFromRegistry('${listKey}', ${idx})" title="${isEn ? 'Add to Playlist' : 'Tambah ke Playlist'}">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  filterArtistTracks(query) {
    const rawQuery = (query || '').trim();
    const qLower = rawQuery.toLowerCase();
    this.artistCatalogSearchQuery = qLower;
    const tracks = this.currentArtistTracks || [];
    const countEl = document.getElementById('artist-catalog-count');
    const paginationEl = document.querySelector('#artist-showcase-content .artist-pagination-bar');
    const isEn = (this.userProfile?.lang === 'en');

    clearTimeout(this._artistFilterTimer);
    const reqId = (this._artistFilterReqId || 0) + 1;
    this._artistFilterReqId = reqId;

    if (!qLower) {
      const totalTracks = this.currentArtistTotalTracks || tracks.length;
      if (countEl) countEl.textContent = `${totalTracks} ${isEn ? 'songs' : 'lagu'}`;
      if (paginationEl) paginationEl.style.display = '';
      this.renderArtistTracksList(tracks);
      return;
    }

    if (paginationEl) paginationEl.style.display = 'none';

    const localFiltered = tracks.filter(t => {
      const title = (t.title || '').toLowerCase();
      const artist = (t.artist || '').toLowerCase();
      const album = (t.album || '').toLowerCase();
      return title.includes(qLower) || artist.includes(qLower) || album.includes(qLower);
    });
    if (localFiltered.length > 0) {
      if (countEl) countEl.textContent = `${localFiltered.length} ${isEn ? 'matched' : 'ditemukan'}`;
      this.renderArtistTracksList(localFiltered);
    }

    const artistName = this.currentArtistName || this.currentArtist?.name || '';
    if (!artistName) return;

    this._artistFilterTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/artist/${encodeURIComponent(artistName)}?page=1&limit=50&q=${encodeURIComponent(rawQuery)}`);
        const data = await res.json();
        if (reqId !== this._artistFilterReqId) return;
        if (!data.success) return;
        const matched = data.tracks || [];
        const matchedTotal = Number.isFinite(data.totalTracks) ? data.totalTracks : matched.length;
        if (countEl) countEl.textContent = `${matchedTotal} ${isEn ? 'matched' : 'ditemukan'}`;
        this.renderArtistTracksList(matched);
      } catch (err) {
        if (reqId !== this._artistFilterReqId) return;
        if (countEl) countEl.textContent = `${localFiltered.length} ${isEn ? 'matched' : 'ditemukan'}`;
        this.renderArtistTracksList(localFiltered);
      }
    }, 250);
  }

  changeArtistPage(newPage) {
    if (newPage < 1) return;
    if (this.currentArtist && this.currentArtist.name) {
      this.openArtistDetail(this.currentArtist.name, newPage, true);
    }
  }

  getArtistInitials(name) {
    const clean = String(name || '').replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim();
    if (!clean) return 'AR';
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase();
    }
    return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
  }

  handleArtistAvatarError(img, artistName) {
    if (!img || !img.parentNode) return;
    img.onerror = null;
    const monogram = document.createElement('div');
    monogram.className = 'artist-hero-avatar artist-avatar-monogram';
    monogram.textContent = this.getArtistInitials(artistName);
    img.parentNode.replaceChild(monogram, img);
  }

  closeArtistDetail() {
    if (this.artistHistoryStack && this.artistHistoryStack.length > 0) {
      const prevArtist = this.artistHistoryStack.pop();
      this.openArtistDetail(prevArtist, 1, true);
      return;
    }
    const targetTab = this.previousTab || 'home';
    this.switchTab(targetTab);
  }

  playArtistAll() {
    if (!this.currentArtistTracks || this.currentArtistTracks.length === 0) return;
    this.playTrackList(this.currentArtistTracks, 0);
    const isEn = (this.userProfile?.lang === 'en');
    this.showToast(isEn ? `Playing all songs by ${this.currentArtist?.name}` : `Memutar semua lagu dari ${this.currentArtist?.name}`, 'success');
  }

  playArtistShuffle() {
    if (!this.currentArtistTracks || this.currentArtistTracks.length === 0) return;
    const shuffled = [...this.currentArtistTracks].sort(() => Math.random() - 0.5);
    this.playTrackList(shuffled, 0);
    const isEn = (this.userProfile?.lang === 'en');
    this.showToast(isEn ? `Playing shuffled songs by ${this.currentArtist?.name}` : `Memutar acak lagu dari ${this.currentArtist?.name}`, 'success');
  }

  playArtistRadio() {
    if (!this.currentArtist?.name) return;
    const query = `${this.currentArtist.name} Radio Mix`;
    this.quickSearch(query);
  }

  closeHomeAlbumDetail() {
    this.currentAlbumDetail = null;
    this.albumSearchQuery = '';
    const sections = document.getElementById('ytm-home-sections');
    const chips = (document.getElementById('home-mood-chips-container') || document.getElementById('ytm-mood-chips'));
    const detailView = document.getElementById('home-album-detail-view');

    if (detailView) {
      detailView.style.display = 'none';
      detailView.innerHTML = '';
    }
    if (sections) sections.style.display = '';
    if (chips) chips.style.display = 'flex';
    const rewindSlotShow = document.getElementById('aura-rewind-home-slot');
    if (rewindSlotShow) rewindSlotShow.style.display = '';
  }

  shuffleCopy(arr) {
    if (!Array.isArray(arr)) return [];
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  async playHomeAlbum(albumId, shuffle = false) {
    let album = null;
    const detailView = document.getElementById('home-album-detail-view');
    const isDetailOpen = detailView && detailView.style.display !== 'none';

    if (isDetailOpen && this.currentAlbumDetail && this.currentAlbumDetail.id === albumId) {
      album = this.currentAlbumDetail;
    } else if (albumId === 'deck-supermix' || albumId === 'showcase-supermix') {
      try {
        const payload = window.tasteEngine ? window.tasteEngine.generateSupermixPayload() : {};
        const res = await fetch(`/api/recommendations/supermix?_t=${Date.now()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          cache: 'no-store',
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success && data.album) album = data.album;
      } catch (e) {
        console.warn('Supermix playback fetch error:', e);
      }
    } else if (albumId === 'mix-liked-radio') {
      try {
        const res = await fetch(`/api/recommendations/liked-radio?_t=${Date.now()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          cache: 'no-store',
          body: JSON.stringify({ favorites: this.favorites || [] })
        });
        const data = await res.json();
        if (data.success && data.album) album = data.album;
      } catch (e) {
        console.warn('Liked radio playback fetch error:', e);
      }
    } else {
      try {
        const res = await fetch(`/api/home/album/${encodeURIComponent(albumId)}?_t=${Date.now()}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' }
        });
        const data = await res.json();
        if (data.success && data.album) {
          album = data.album;
        }
      } catch (e) {
        console.warn('Failed to load album for playback:', e);
      }
    }

    if (!album && this.homeAlbums && this.homeAlbums[albumId]) {
      const base = this.homeAlbums[albumId];
      album = {
        ...base,
        tracks: this.shuffleCopy(base.tracks || [])
      };
    }

    if (!album && this.playlists) {
      const pl = this.playlists.find(p => p.id === albumId || String(p.id) === String(albumId));
      if (pl) {
        album = {
          id: pl.id,
          title: pl.title,
          tracks: this.shuffleCopy(pl.tracks || [])
        };
      } else if (albumId.startsWith('mix-fusion-')) {
        const imp = this.playlists.filter(p => p.isImported || p.source === 'spotify' || p.source === 'youtube');
        if (imp.length >= 2) {
          const mergedTracks = [];
          const maxT = Math.max(imp[0].tracks?.length || 0, imp[1].tracks?.length || 0);
          for (let i = 0; i < maxT; i++) {
            if (imp[0].tracks && imp[0].tracks[i]) mergedTracks.push(imp[0].tracks[i]);
            if (imp[1].tracks && imp[1].tracks[i]) mergedTracks.push(imp[1].tracks[i]);
          }
          album = {
            id: albumId,
            title: `${imp[0].title} × ${imp[1].title} Fusion`,
            tracks: this.shuffleCopy(mergedTracks)
          };
        }
      }
    }

    if (!album || !album.tracks || album.tracks.length === 0) {
      this.showToast('Tidak ada lagu dalam album ini', 'error');
      return;
    }

    let tracksToPlay = [...album.tracks];
    if (shuffle) {
      for (let i = tracksToPlay.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [tracksToPlay[i], tracksToPlay[j]] = [tracksToPlay[j], tracksToPlay[i]];
      }
    }

    this.playTrackList(tracksToPlay, 0);
    this.showToast(shuffle ? `Memutar Acak: ${album.title} 🔀` : `Memutar: ${album.title} 💿`, 'success');
  }

  openLikedMusicDetail() {
    const detailView = document.getElementById('home-album-detail-view');
    const sections = document.getElementById('ytm-home-sections');
    const chips = (document.getElementById('home-mood-chips-container') || document.getElementById('ytm-mood-chips'));
    if (!detailView) return;

    if (sections) sections.style.display = 'none';
    if (chips) chips.style.display = 'none';
    const rewindSlotLiked = document.getElementById('aura-rewind-home-slot');
    if (rewindSlotLiked) rewindSlotLiked.style.display = 'none';
    detailView.style.display = 'block';

    const isEn = (this.userProfile?.lang === 'en');
    const tracks = this.favorites || [];
    const totalDuration = `${tracks.length} ${isEn ? 'Liked Songs' : 'Lagu Favorit'}`;

    const likedAlbum = {
      id: 'liked-music',
      type: 'playlist',
      badge: 'LIKED MUSIC',
      title: isEn ? 'Liked Songs' : 'Lagu yang Disukai',
      artist: isEn ? 'Your Handpicked Favorite Music Collection' : 'Koleksi Pribadi Lagu Favorit Anda',
      releaseYear: isEn ? 'Auto Synchronized' : 'Otomatis Disinkronkan',
      genre: isEn ? 'Personal Favorites Collection' : 'Koleksi Favorit Pribadi',
      thumbnail: '/images/liked_music.jpg',
      description: isEn
        ? 'All songs you marked with a heart (❤️). AuraSound algorithm uses this collection as the core base for your personalized My Supermix.'
        : 'Seluruh lagu yang Anda tandai dengan ikon hati (❤️). Algoritma AuraSound menggunakan kumpulan lagu ini sebagai basis utama peracikan My Supermix Anda.',
      totalDuration: totalDuration,
      tracks: tracks
    };
    this.currentAlbumDetail = likedAlbum;

    detailView.innerHTML = `
      <div class="home-album-detail">
        <button class="home-album-nav-back" onclick="window.app.closeHomeAlbumDetail()">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
          ${isEn ? 'Back to Home' : 'Kembali ke Beranda'}
        </button>

        <div class="home-album-banner" style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.18) 0%, rgba(15, 23, 42, 0.8) 50%, rgba(16, 185, 129, 0.1) 100%);">
          <div class="home-album-thumb-wrap" style="box-shadow: 0 12px 30px rgba(0, 0, 0, 0.6), 0 0 24px rgba(239, 68, 68, 0.35);">
            <img src="/images/liked_music.jpg" alt="${likedAlbum.title}" class="home-album-thumb" onerror="this.src='/icons/icon.svg'">
          </div>
          <div class="home-album-info">
            <div class="home-album-badge-row">
              <span class="home-album-badge" style="background: rgba(239, 68, 68, 0.2); border-color: rgba(239, 68, 68, 0.4); color: #f87171;">${isEn ? 'PERSONAL COLLECTION' : 'KOLEKSI PRIBADI'}</span>
              <span class="home-album-hires-badge">${isEn ? '❤️ FAVORITES' : '❤️ FAVORIT'}</span>
            </div>
            <h1 class="home-album-title">${likedAlbum.title}</h1>
            <div class="home-album-artist">${likedAlbum.artist}</div>
            <div class="home-album-meta">
              <span>${isEn ? 'Auto Updated' : 'Diperbarui Otomatis'}</span>
              <span class="home-album-meta-dot">•</span>
              <span id="home-album-meta-count">${tracks.length} ${isEn ? 'Songs' : 'Lagu'}</span>
            </div>
            <p class="home-album-desc">${likedAlbum.description}</p>

            <div class="home-album-actions">
              <button class="btn-album-play-all" style="background: linear-gradient(135deg, #ef4444 0%, #f43f5e 100%); color: #fff;" onclick="window.app.playTrackList(window.app.favorites, 0)">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                ${isEn ? 'Play All' : 'Putar Semua'} (${tracks.length})
              </button>
              <button class="btn-album-secondary" onclick="window.app.openHomeAlbumDetail('mix-liked-radio')">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>
                ${isEn ? '📻 Play Liked Songs Radio' : '📻 Putar Radio Lagu yang Disukai'}
              </button>
            </div>
          </div>
        </div>

        <div class="home-album-tracklist-section">
          <div class="home-album-tracklist-header">
            <div class="home-album-section-heading">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="#ef4444" stroke="#ef4444" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
              <span id="home-album-tracks-count">${isEn ? 'Liked Songs List' : 'Daftar Lagu Disukai'} (${tracks.length})</span>
            </div>
            <div class="detail-search-bar-wrap">
              <svg class="detail-search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input 
                type="text" 
                id="album-search-input" 
                class="detail-search-input" 
                placeholder="${isEn ? 'Search liked songs or artists...' : 'Cari di lagu yang disukai...'}" 
                value=""
                oninput="window.app.handleAlbumSearch(this.value)"
                onkeydown="if(event.key==='Escape') window.app.clearAlbumSearch()"
                autocomplete="off"
                spellcheck="false"
              />
              <button 
                id="album-search-clear" 
                class="detail-search-clear" 
                onclick="window.app.clearAlbumSearch()" 
                title="${isEn ? 'Clear search' : 'Hapus pencarian'}"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          </div>
          <div id="home-album-tracks-container" class="track-list"></div>
          <div id="home-album-pagination-box"></div>
        </div>
      </div>
    `;

    this.albumSearchQuery = '';
    this.albumCurrentPage = 1;
    this.renderPaginatedAlbumTracks(1);
  }

  async saveAlbumToUserPlaylists(albumId) {
    let album = this.currentAlbumDetail;
    if (!album || album.id !== albumId) {
      if (this.homeAlbums && this.homeAlbums[albumId]) {
        album = this.homeAlbums[albumId];
      } else {
        try {
          const res = await fetch(`/api/home/album/${encodeURIComponent(albumId)}`);
          const data = await res.json();
          if (data.success) album = data.album;
        } catch (e) {}
      }
    }

    if (!album) {
      this.showToast('Gagal memuat data album', 'error');
      return;
    }

    try {
      const userKey = this.getUserKey();
      const res = await fetch('/api/playlists', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': this.currentUser?.email || '',
          'x-user-id': userKey,
          'x-device-id': userKey
        },
        body: JSON.stringify({
          title: album.title,
          tracks: album.tracks || [],
          thumbnail: album.thumbnail,
          userEmail: this.currentUser?.email || '',
          userId: userKey,
          deviceId: userKey
        })
      });
      const data = await res.json();
      if (data.success && data.playlist) {
        this.playlists = this.playlists.filter(p => p.id !== data.playlist.id);
        this.playlists.unshift(data.playlist);
        this.savePlaylists();
        const isEn = this.userProfile?.lang === 'en';
        this.showToast(isEn ? `"${album.title}" saved to My Playlists! 🎧` : `"${album.title}" berhasil disimpan ke Playlist Saya! 🎧`, 'success');
      } else {
        throw new Error(data.error || 'Gagal menyimpan');
      }
    } catch (err) {
      const isEn = this.userProfile?.lang === 'en';
      const localPl = {
        id: 'pl-' + Date.now(),
        title: album.title,
        tracks: album.tracks || [],
        thumbnail: album.thumbnail || '/icons/icon.svg',
        createdAt: new Date().toLocaleDateString('id-ID'),
        isImported: false
      };
      this.playlists.unshift(localPl);
      this.savePlaylists();
      this.showToast(isEn ? `"${album.title}" saved to local playlists! 🎧` : `"${album.title}" disimpan ke Playlist lokal! 🎧`, 'success');
    }
  }

  registerTrackList(key, tracks) {
    if (!this.trackListRegistry) this.trackListRegistry = {};
    this.trackListRegistry[key] = tracks;
  }

  isCollectionRegistryKey(key) {
    if (!key || typeof key !== 'string') return false;
    return (
      key.startsWith('album-') ||
      key.startsWith('pl-') ||
      key.startsWith('artist-') ||
      key === 'liked-music' ||
      key === 'favorites' ||
      key === 'mockup-deck' ||
      key === 'mockup-showcase'
    );
  }

  playFromRegistry(key, index, options = {}) {
    const list = this.trackListRegistry?.[key] || [];
    const track = list[index];
    if (!track) return;

    const isCollection = Boolean(options && options.playAll) || this.isCollectionRegistryKey(key);
    const isNonRadioTrack = track.type === 'suno' || track.type === 'local' || track.id === 'dsp-test-demo' || track.id === 'mix-liked';

    if (isCollection || isNonRadioTrack) {
      this.playTrackList(list, index);
    } else {
      this.playSingleTrackWithRelatedRadio(track);
    }
  }

  toggleFavoriteFromRegistry(key, index, event = null) {
    const list = this.trackListRegistry?.[key] || [];
    if (list[index]) {
      this.toggleFavorite(list[index], event || window.event);
    }
  }

  promptAddToPlaylistFromRegistry(key, index) {
    const list = this.trackListRegistry?.[key] || [];
    if (list[index]) {
      this.promptAddToPlaylist(list[index]);
    }
  }

  renderTrackGrid(tracks, container, key = 'trending') {
    this.registerTrackList(key, tracks);
    container.innerHTML = tracks.map((track, idx) => `
      <div class="music-card" data-track-id="${track.id}" onclick="window.app.playFromRegistry('${key}', ${idx})">
        <div class="card-thumb-wrapper">
          <img src="${track.thumbnail}" alt="${track.title}" class="card-thumb" loading="lazy" onerror="window.handleAuraThumbError(this)">
          <div class="card-play-btn">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
          </div>
          <span class="card-duration">${track.duration}</span>
        </div>
        <div class="card-title" title="${track.title}">${track.title}</div>
        <div class="card-artist">${this.renderArtistLinks(track.artist)}</div>
      </div>
    `).join('');
  }

  renderTrackList(tracks, container, options = {}) {
    const isEn = this.userProfile?.lang === 'en';
    const listKey = options.listKey || 'search';
    this.registerTrackList(listKey, tracks);

    container.innerHTML = tracks.map((track, idx) => {
      const isDownloaded = Boolean(window.offlineStorage && window.offlineStorage.isDownloaded(track.id));
      const isDownloading = Boolean(window.offlineStorage && window.offlineStorage.isDownloading(track.id));
      const offlineCover = (isDownloaded && window.offlineStorage) ? window.offlineStorage.getCoverUrl(track.id) : null;
      const thumbSrc = (options.isOfflineList || navigator.onLine === false) && offlineCover
        ? offlineCover
        : (track.thumbnail || offlineCover || '/images/supermix.jpg');
      return `
      <div class="track-row ${this.currentTrack?.id === track.id ? 'active' : ''}" data-track-id="${track.id}" data-index="${idx + 1}" onclick="window.app.playFromRegistry('${listKey}', ${idx})">
        <span class="track-number">${this.currentTrack?.id === track.id ? '▶' : idx + 1}</span>
        <img src="${thumbSrc}" alt="${track.title}" class="track-row-thumb" loading="lazy" data-yt-id="${track.id}" onerror="window.handleAuraThumbError(this, '${track.id}')">
        <div class="track-row-details">
          <div class="track-row-title">
            ${track.title}
            ${isDownloaded ? `<span class="track-tag-badge track-tag-offline">OFFLINE</span>` : ''}
            ${track.isOfficial ? `<span class="track-tag-badge track-tag-official">OFFICIAL</span>` : (track.tag === 'NON-OFFICIAL' ? `<span class="track-tag-badge track-tag-nonofficial">COVER / REMIX</span>` : '')}
          </div>
          <div class="track-row-artist">${this.renderArtistLinks(track.artist)}</div>
        </div>
        <span class="track-row-duration">${track.duration || ''}</span>
        <div class="track-row-actions" onclick="event.stopPropagation()">
          ${options.isOfflineList ? `
            <button class="icon-btn" onclick="window.app.deleteOfflineTrackWithConfirm('${track.id}')" title="${isEn ? 'Delete Offline File' : 'Hapus File Offline'}" style="color: #f87171;">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          ` : `
            <button class="icon-btn row-download-btn ${isDownloaded ? 'is-downloaded' : (isDownloading ? 'is-downloading' : '')}" data-download-track-id="${track.id}" onclick="window.app.handleDownloadFromRegistry('${listKey}', ${idx})" title="${isDownloaded ? (isEn ? 'Saved Offline (click to remove)' : 'Tersimpan Offline (klik untuk hapus)') : (isEn ? 'Download Offline' : 'Download untuk Offline')}">
              ${this.renderDownloadBtnInner(track.id)}
            </button>
          `}
          <button class="icon-btn row-fav-btn ${this.isFavorited(track.id) ? 'active' : ''}" data-fav-track-id="${track.id}" onclick="window.app.toggleFavoriteFromRegistry('${listKey}', ${idx})" title="${this.isFavorited(track.id) ? (isEn ? 'Remove from Liked' : 'Hapus dari Favorit') : (isEn ? 'Like' : 'Suka')}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="${this.isFavorited(track.id) ? '#10b981' : 'none'}" stroke="${this.isFavorited(track.id) ? '#10b981' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
          </button>
          <button class="icon-btn" onclick="window.app.promptAddToPlaylistFromRegistry('${listKey}', ${idx})" title="${isEn ? 'Add to Playlist' : 'Tambah ke Playlist'}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
          </button>
          ${options.canDelete ? `
            <button class="icon-btn" onclick="window.app.removeTrackFromPlaylist('${options.playlistId}', '${track.id}')" title="${isEn ? 'Remove from Playlist' : 'Hapus dari Playlist'}" style="color: #f87171;">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          ` : ''}
        </div>
      </div>`;
    }).join('');
  }

  // ==========================================
  // PLAYBACK STATE PERSISTENCE (Desktop Session Restore)
  // ==========================================
  persistPlaybackState() {
    if (!this.currentTrack && (!this.queue || this.queue.length === 0)) return;
    try {
      const state = {
        currentTrack: this.currentTrack,
        queue: Array.isArray(this.queue) ? this.queue.slice(0, 50) : [],
        queueIndex: typeof this.queueIndex === 'number' ? this.queueIndex : 0,
        queueMode: this.queueMode || 'collection',
        radioSeedTrack: this.radioSeedTrack || null,
        currentTime: this.nativeAudio ? (this.nativeAudio.currentTime || 0) : 0,
        duration: this.nativeAudio ? (this.nativeAudio.duration || 0) : 0,
        volume: typeof this.lastVolume === 'number' ? this.lastVolume : 1.0,
        isMuted: !!this.isMuted,
        isShuffle: !!this.isShuffle,
        repeatMode: this.repeatMode || 'off',
        savedAt: Date.now()
      };
      localStorage.setItem('aurasound_playback_state', JSON.stringify(state));

      // Persist to server disk ONLY on Desktop Electron (mobile/web uses localStorage to save data & battery)
      if (this.currentTrack && window.electronAPI && window.electronAPI.isElectron) {
        if (!this._lastServerStateSave || Date.now() - this._lastServerStateSave > 4000) {
          this._lastServerStateSave = Date.now();
          fetch('/api/user/playback-state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(state)
          }).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('Failed to persist playback state:', e);
    }
  }

  restorePlaybackState() {
    try {
      let state = (typeof window !== 'undefined' && window.__AURASOUND_PLAYBACK_STATE__) 
        ? window.__AURASOUND_PLAYBACK_STATE__ 
        : null;
      if (!state) {
        const raw = localStorage.getItem('aurasound_playback_state');
        if (raw) state = JSON.parse(raw);
      }
      if (!state) return;

      // Restore volume & mute
      if (typeof state.volume === 'number') {
        this.lastVolume = state.volume;
        this.setVolumeLevel(state.isMuted ? 0 : state.volume);
      }
      if (state.isShuffle) {
        this.isShuffle = true;
        if (this.shuffleBtn) this.shuffleBtn.classList.add('active');
        const cinemaShuffle = document.getElementById('cinema-btn-shuffle');
        if (cinemaShuffle) cinemaShuffle.classList.add('active');
      }
      if (state.repeatMode && state.repeatMode !== 'off') {
        this.repeatMode = state.repeatMode;
        this.syncRepeatUI();
      }

      // Restore queue
      if (Array.isArray(state.queue) && state.queue.length > 0) {
        this.queue = state.queue;
        this.queueIndex = typeof state.queueIndex === 'number' ? state.queueIndex : 0;
        this.queueMode = state.queueMode === 'single-radio' ? 'single-radio' : 'collection';
        this.radioSeedTrack = state.radioSeedTrack || null;
      }

      // Restore track UI without auto-playing audio immediately
      if (state.currentTrack || state.track) {
        this.currentTrack = state.currentTrack || state.track;
        const track = this.currentTrack;

        if (this.playerTitle) this.playerTitle.textContent = track.title || 'Lagu';
        if (this.playerArtist) this.playerArtist.innerHTML = this.renderArtistLinks(track.artist || 'AuraSound');
        window.setAuraThumbSrc(this.playerThumb, track);
        window.setAuraThumbSrc(this.playerVinylLabelImg, track);
        const heroVinylThumb = document.querySelector('.aura-vinyl-label-thumb');
        window.setAuraThumbSrc(heroVinylThumb, track);
        window.setAuraThumbSrc(this.cinemaVinylThumb, track);
        if (this.badgeSourceText) {
          this.badgeSourceText.textContent = track.type === 'suno' ? 'SUNO AI • DSP' : 'YT MUSIC • 24-BIT';
        }
        if (this.badgeSource) {
          this.badgeSource.className = track.type === 'suno' ? 'player-hifi-badge badge-suno' : 'player-hifi-badge badge-yt';
        }

        const dur = (state.duration && state.duration > 0) ? state.duration : (this.parseDuration(track.duration) || 180);
        const cur = (state.currentTime && state.currentTime > 0) ? Math.min(state.currentTime, dur) : 0;
        this._pendingSeekTime = cur;
        this.updateProgress(cur, dur);
        this.updateFavButtonState();
      }
    } catch (e) {
      console.warn('Failed to restore playback state:', e);
    }
  }

  cancelRelatedRadioFetch() {
    this._radioFetchSeq = (this._radioFetchSeq || 0) + 1;
    this._radioFetchPromise = null;
    this._radioExtendInFlight = false;
    if (this._radioAbortController) {
      try { this._radioAbortController.abort(); } catch (_) {}
      this._radioAbortController = null;
    }
  }

  cleanRadioTitleKey(title) {
    return (title || '')
      .toLowerCase()
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  playSingleTrackWithRelatedRadio(track) {
    if (!track) return;
    this.cancelRelatedRadioFetch();
    this.queueMode = 'single-radio';
    this.radioSeedTrack = track;
    this.queue = [track];
    this.queueIndex = 0;
    this.persistPlaybackState();
    this.playTrack(track);
  }

  async fetchAndPopulateRelatedQueue(seedTrack, radioSeq, options = {}) {
    if (!seedTrack || radioSeq !== this._radioFetchSeq || this.queueMode !== 'single-radio') return [];
    const isExtend = Boolean(options.extend);
    if (isExtend && this._radioExtendInFlight) return [];
    if (isExtend) this._radioExtendInFlight = true;

    const appendUniqueTracks = (incoming) => {
      if (radioSeq !== this._radioFetchSeq || this.queueMode !== 'single-radio') return [];
      const existingIds = new Set((this.queue || []).map(t => t.id || t.videoId).filter(Boolean));
      const existingTitles = new Set((this.queue || []).map(t => this.cleanRadioTitleKey(t.title)).filter(k => k.length >= 2));

      const added = [];
      for (const t of (incoming || [])) {
        if (!t || !t.id || !t.title) continue;
        if (existingIds.has(t.id)) continue;
        const tk = this.cleanRadioTitleKey(t.title);
        if (tk.length >= 2 && existingTitles.has(tk)) continue;
        existingIds.add(t.id);
        if (tk.length >= 2) existingTitles.add(tk);
        this.queue.push(t);
        added.push(t);
      }
      if (added.length > 0) {
        this.persistPlaybackState();
        if (this.isOnWifiConnection()) {
          this.scheduleWifiPreCache(3500);
        }
      }
      return added;
    };

    const cacheKey = `${seedTrack.id || ''}::${(seedTrack.artist || '').toLowerCase()}::${this.cleanRadioTitleKey(seedTrack.title)}`;
    if (!isExtend && this._relatedTrackCache && this._relatedTrackCache.has(cacheKey)) {
      const cached = this._relatedTrackCache.get(cacheKey);
      return appendUniqueTracks(cached);
    }

    const abortCtrl = new AbortController();
    this._radioAbortController = abortCtrl;

    const runFetch = async () => {
      try {
        const excludeIds = (this.queue || []).map(t => t.id || t.videoId).filter(Boolean).slice(-40).join(',');
        const excludeTitles = (this.queue || []).map(t => t.title).filter(Boolean).slice(-15).join('||');
        const params = new URLSearchParams({
          id: seedTrack.id || '',
          title: seedTrack.title || '',
          artist: seedTrack.artist || '',
          limit: '16',
          excludeIds,
          excludeTitles
        });
        if (isExtend) params.set('extend', '1');

        const res = await fetch(`/api/track/related?${params.toString()}`, { signal: abortCtrl.signal });
        if (!res.ok) return [];
        const data = await res.json();
        if (radioSeq !== this._radioFetchSeq || this.queueMode !== 'single-radio') return [];

        const tracks = Array.isArray(data.tracks) ? data.tracks : [];
        if (!isExtend && tracks.length > 0 && this._relatedTrackCache) {
          this._relatedTrackCache.set(cacheKey, tracks);
          if (this._relatedTrackCache.size > 60) {
            this._relatedTrackCache.delete(this._relatedTrackCache.keys().next().value);
          }
        }
        return appendUniqueTracks(tracks);
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.warn('[SingleRadio] Failed to fetch related tracks:', err.message);
        }
        return [];
      } finally {
        if (this._radioAbortController === abortCtrl) {
          this._radioAbortController = null;
        }
        if (isExtend) this._radioExtendInFlight = false;
      }
    };

    const promise = runFetch();
    this._radioFetchPromise = promise;
    try {
      return await promise;
    } finally {
      if (this._radioFetchPromise === promise) {
        this._radioFetchPromise = null;
      }
    }
  }

  playTrackList(tracks, startIndex = 0) {
    if (!Array.isArray(tracks) || tracks.length === 0) return;

    this.cancelRelatedRadioFetch();
    this.queueMode = 'collection';
    this.radioSeedTrack = null;

    // Directly preserve the exact tracks array and exact clicked index
    this.queue = [...tracks];
    const safeIndex = Math.min(Math.max(0, startIndex), this.queue.length - 1);
    this.queueIndex = safeIndex;
    this.persistPlaybackState();

    const selectedTrack = this.queue[this.queueIndex];
    if (selectedTrack) {
      this.playTrack(selectedTrack);
    }
  }

  addToQueue(track) {
    if (!track) return;
    const cleanKey = (str) => (str || '').toLowerCase().replace(/\[[^\]]*\]/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    const id = track.id || track.videoId;
    const titleKey = cleanKey(track.title);

    const exists = this.queue.some(t => {
      const tId = t.id || t.videoId;
      if (id && tId && id === tId) return true;
      if (titleKey && titleKey.length >= 2 && cleanKey(t.title) === titleKey) return true;
      return false;
    });

    if (exists) {
      this.showToast(`"${track.title}" sudah ada di dalam antrean ℹ️`, 'info');
      return;
    }

    this.queue.push(track);
    this.persistPlaybackState();
    this.showToast(`"${track.title}" ditambahkan ke antrean 🎶`, 'success');
  }

  /**
   * Immediately halts all active playback (in-flight stream fetches, HTML5 Audio, and YouTube IFrame)
   * so switching tracks stops previous audio instantaneously across desktop and mobile.
   */
  stopAllActiveAudio() {
    if (this._activeStreamAbortController) {
      try { this._activeStreamAbortController.abort(); } catch (_) {}
      this._activeStreamAbortController = null;
    }
    this._isSingleStreamActive = false;
    this._isPlayingFromCache = false;
    this._isNativeBuffering = false;
    this._pendingYtLyricsRefresh = false;
    this.currentAudioMode = 'native';

    if (this.nativeAudio) {
      this.nativeAudio.onerror = null;
      this.nativeAudio.pause();
      if (this._currentBlobUrl) {
        try { URL.revokeObjectURL(this._currentBlobUrl); } catch (_) {}
        this._currentBlobUrl = null;
      }
      this.nativeAudio.removeAttribute('src');
      this.nativeAudio.load();
    }

    if (window.ytPlayer) {
      if (typeof window.ytPlayer.stop === 'function') {
        window.ytPlayer.stop();
      } else if (typeof window.ytPlayer.pause === 'function') {
        window.ytPlayer.pause();
      }
    }
  }

  async playTrack(track) {
    if (!track) return;

    // Resume Web Audio Context synchronously during user gesture (crucial on Android WebView)
    if (window.audioEngine && typeof window.audioEngine.resume === 'function') {
      window.audioEngine.resume();
    }

    if (track.id === 'mix-liked') {
      if (this.favorites && this.favorites.length > 0) {
        this.playTrackList(this.favorites, 0);
        this.showToast('Memutar Lagu Favorit Anda ❤️', 'success');
      } else {
        this.openLikedMusicDetail();
      }
      return;
    }

    const playSeq = (this._playTrackSeq = (this._playTrackSeq || 0) + 1);
    this.stopAllActiveAudio();

    // On-demand Spotify audio resolution (seamless matching without delay)
    if (track.id && (track.id.startsWith('sp_') || (track.isSpotify && !track.youtubeResolved))) {
      this.showToast(`Menyambungkan audio: ${track.title}...`, 'info');
      try {
        const resolveRes = await fetch(`/api/spotify/resolve?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist || '')}&id=${encodeURIComponent(track.spotifyId || track.id)}`);
        const resolveData = await resolveRes.json();
        if (this._playTrackSeq !== playSeq) return;
        if (resolveData.success && resolveData.videoId) {
          track.originalSpotifyId = track.id;
          track.id = resolveData.videoId;
          track.type = 'youtube';
          track.youtubeResolved = true;
          this.savePlaylists();
        }
      } catch (spErr) {
        console.warn('Spotify on-demand resolve error:', spErr);
      }
      if (this._playTrackSeq !== playSeq) return;
    }

    // In Single-Track Auto-Radio mode, populate related up-next tracks in the background (once per radio session)
    if (
      this.queueMode === 'single-radio' &&
      this.radioSeedTrack === track &&
      this._radioInitialFetchedSeq !== this._radioFetchSeq &&
      track.type !== 'suno' &&
      track.type !== 'local' &&
      track.id !== 'dsp-test-demo'
    ) {
      this._radioInitialFetchedSeq = this._radioFetchSeq;
      this.fetchAndPopulateRelatedQueue(track, this._radioFetchSeq);
    }

    this.hydrateSunoTrack(track);

    // Record playback metrics in TasteEngine and Play History
    if (window.tasteEngine) {
      if (this.currentTrackPlayStartTime && this.lastPlayedTrack) {
        const timePlayed = Math.floor((Date.now() - this.currentTrackPlayStartTime) / 1000);
        window.tasteEngine.recordTrackEnd(this.lastPlayedTrack, timePlayed, false);
      }
      this.lastPlayedTrack = track;
      this.currentTrackPlayStartTime = Date.now();
      window.tasteEngine.recordTrackStart(track);
    }
    if (window.auraRewind) window.auraRewind.onTrackStart(track);
    this.recordTrackToHistory(track);

    if (!track.type) {
      track.type = 'youtube';
    }

    this.currentTrack = track;
    this._lastYtDurationChecked = false;
    this._lastRawMediaTime = 0;
    this._clockAnchorMedia = 0;
    this._clockAnchorPerf = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

    // Reset seekbar and time displays immediately for the new track
    const fallbackDur = this.parseDuration(track.duration) || 180;
    if (this.progressBar) {
      this.progressBar.max = fallbackDur;
      this.progressBar.value = 0;
      this.progressBar.style.setProperty('--seek-pct', '0%');
    }
    if (this.currentTimeEl) this.currentTimeEl.textContent = '0:00';
    if (this.durationEl) this.durationEl.textContent = track.duration || this.formatTime(fallbackDur);

    // Update Player UI
    if (this.playerTitle) this.playerTitle.textContent = track.title;
    if (this.playerArtist) this.playerArtist.innerHTML = this.renderArtistLinks(track.artist || 'AuraSound');
    window.setAuraThumbSrc(this.playerThumb, track);
    window.setAuraThumbSrc(this.playerVinylLabelImg, track);
    window.setAuraThumbSrc(this.cinemaVinylThumb, track);
    if (this.badgeSourceText) {
      this.badgeSourceText.textContent = track.type === 'suno' ? 'SUNO AI • DSP' : (track.isSpotify ? 'SPOTIFY • 24-BIT' : 'YT MUSIC • 24-BIT');
    }
    if (this.badgeSource) {
      this.badgeSource.className = track.type === 'suno' ? 'player-hifi-badge badge-suno' : 'player-hifi-badge badge-yt';
    }

    this.syncCinemaTrackInfo();

    this.updateFavButtonState();

    // Update active highlight in DOM track rows with accurate number restore
    document.querySelectorAll('.track-row').forEach((row, idx) => {
      const isThis = row.getAttribute('data-track-id') === track.id;
      row.classList.toggle('active', isThis);
      const numEl = row.querySelector('.track-number');
      if (numEl) {
        if (isThis) {
          numEl.textContent = '▶';
        } else {
          const originalIndex = row.getAttribute('data-index');
          numEl.textContent = originalIndex ? originalIndex : (idx + 1);
        }
      }
    });

    // 0. Permanent Offline Storage: ALWAYS checked FIRST (0 KB even while online!)
    this._isPlayingFromOffline = false;
    if (window.offlineStorage && track.id && window.offlineStorage.isDownloaded(track.id)) {
      try {
        const offlineUrl = await window.offlineStorage.getAudioUrl(track.id);
        if (this._playTrackSeq !== playSeq) return;
        if (offlineUrl) {
          this._isPlayingFromCache = true;
          this._isPlayingFromOffline = true;
          console.log(`[OfflineMode] Playing "${track.title}" directly from local storage (0 KB used!)`);
          this.currentAudioMode = 'native';
          if (window.ytPlayer) window.ytPlayer.stop();
          if (window.audioEngine) {
            if (typeof window.audioEngine.setAudioPlaybackMode === 'function') {
              window.audioEngine.setAudioPlaybackMode('native');
            }
            window.audioEngine.resume();
          }

          if (this.badgeSourceText) {
            this.badgeSourceText.textContent = track.type === 'suno' ? 'SUNO • OFFLINE' : 'OFFLINE • HI-FI';
          }
          if (this.badgeSource) {
            this.badgeSource.className = 'player-hifi-badge badge-offline';
          }

          const offlineCover = window.offlineStorage.getCoverUrl(track.id);
          if (offlineCover && (navigator.onLine === false || !track.thumbnail || track.thumbnail.includes('/__offline/'))) {
            track = { ...track, thumbnail: offlineCover };
            this.currentTrack = track;
            window.setAuraThumbSrc(this.playerThumb, track);
            window.setAuraThumbSrc(this.playerVinylLabelImg, track);
            window.setAuraThumbSrc(this.cinemaVinylThumb, track);
            this.syncCinemaTrackInfo();
          }

          if (!this.queue || this.queue.length === 0) {
            this.queue = [track];
            this.queueIndex = 0;
          } else {
            const existingIdx = this.queue.findIndex(t => t.id === track.id);
            if (existingIdx !== -1) this.queueIndex = existingIdx;
            else {
              this.queue.unshift(track);
              this.queueIndex = 0;
            }
          }

          this.nativeAudio.src = offlineUrl;
          const playPromise = this.nativeAudio.play();
          if (playPromise !== undefined) {
            playPromise.then(() => {
              this.updatePlayState(true);
            }).catch(err => {
              if (err.name !== 'AbortError') console.warn('Offline audio playback error:', err);
            });
          }
          this.updateMediaSession(track);
          this.renderCinemaLyrics(track, null, true);
          this.updateEqStatusBanner();
          this.persistPlaybackState();
          this.syncCurrentTrackDownloadButtons();
          return;
        }
      } catch (offErr) {
        console.warn('[OfflineMode] Read error:', offErr);
      }
    }

    // If device is offline and track is not downloaded, stop gracefully
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.showToast('Lagu ini belum di-download untuk Mode Offline.', 'warning');
      return;
    }

    // Smart Audio Cache: Instant playback & 0 KB network consumption on replay
    let cachedBlob = null;
    if (window.audioCache && track.id) {
      try {
        cachedBlob = await window.audioCache.getAudioBlob(track.id);
      } catch (cErr) {
        console.warn('[AudioCache] Read error:', cErr);
      }
    }
    if (this._playTrackSeq !== playSeq) return;

    if (cachedBlob) {
      this._isPlayingFromCache = true;
      console.log(`[AudioCache] ⚡ Playing "${track.title}" from Offline Smart Cache (0 KB used! 🚀)`);
      this._currentBlobUrl = URL.createObjectURL(cachedBlob);
      this.currentAudioMode = 'native';
      if (window.ytPlayer) window.ytPlayer.stop();
      if (window.audioEngine) {
        if (typeof window.audioEngine.setAudioPlaybackMode === 'function') {
          window.audioEngine.setAudioPlaybackMode('native');
        }
        window.audioEngine.resume();
      }

      if (!this.queue || this.queue.length === 0) {
        this.queue = [track];
        this.queueIndex = 0;
      } else {
        const existingIdx = this.queue.findIndex(t => t.id === track.id);
        if (existingIdx !== -1) {
          this.queueIndex = existingIdx;
        } else {
          this.queue.unshift(track);
          this.queueIndex = 0;
        }
      }

      this.nativeAudio.src = this._currentBlobUrl;
      const playPromise = this.nativeAudio.play();
      if (playPromise !== undefined) {
        playPromise.then(() => {
          this.updatePlayState(true);
        }).catch(err => {
          if (err.name !== 'AbortError') console.warn('Cache blob playback error:', err);
        });
      }
      this.updateMediaSession(track);
      this.renderCinemaLyrics(track, null, true);
      this.updateEqStatusBanner();
      this.persistPlaybackState();
      return;
    }

    // Route playback based on type
    if (track.type === 'suno' || track.type === 'local') {
      this.currentAudioMode = 'native';
      // Ensure YouTube player stays stopped
      if (window.ytPlayer) window.ytPlayer.stop();

      if (window.audioEngine) {
        if (typeof window.audioEngine.setAudioPlaybackMode === 'function') {
          window.audioEngine.setAudioPlaybackMode('native');
        }
        window.audioEngine.resume();
      }

      let targetUrl = track.audio_url;
      if (!targetUrl || targetUrl.includes('/api/forbidden')) {
        targetUrl = `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${track.id}.m4a`;
      }

      // Update queue so Cinema next/prev works
      if (!this.queue || this.queue.length === 0) {
        this.queue = [track];
        this.queueIndex = 0;
      } else {
        const existingIdx = this.queue.findIndex(t => t.id === track.id);
        if (existingIdx !== -1) {
          this.queueIndex = existingIdx;
        } else {
          this.queue.unshift(track);
          this.queueIndex = 0;
        }
      }

      // Play via HTML5 Native Audio -> through Web Audio API EQ
      const streamUrl = `/api/proxy-audio?id=${encodeURIComponent(track.id || '')}&url=${encodeURIComponent(targetUrl)}`;
      this.nativeAudio.src = streamUrl;
      const playPromise = this.nativeAudio.play();
      if (playPromise !== undefined) {
        playPromise.then(() => {
          this.updatePlayState(true);
        }).catch(e => {
          console.warn('Native audio proxy play error, trying direct stream:', e);
          this.nativeAudio.src = targetUrl;
          this.nativeAudio.play().then(() => this.updatePlayState(true)).catch(err => {
            console.error('Audio direct play error:', err);
            this.updatePlayState(false);
          });
        });
      }

      this.updateMediaSession(track);
      this.renderCinemaLyrics(track, null, true);
    } else {
      // YouTube Music track -> Route through Single-Stream Capture (/api/stream-audio)
      // Plays immediately via MSE while capturing the exact same stream into IndexedDB (0 double-download!)
      if (window.ytPlayer) window.ytPlayer.stop();
      this.currentAudioMode = 'native';
      if (window.audioEngine && typeof window.audioEngine.setAudioPlaybackMode === 'function') {
        window.audioEngine.setAudioPlaybackMode('native');
      }

      const streamUrl = `/api/stream-audio?id=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}`;
      this.playWithSingleStreamCapture(track, streamUrl);

      this.updateMediaSession(track);
      this.renderCinemaLyrics(track, null, true);
    }

    if (track.id !== 'dsp-test-demo') {
      this.isDspTesting = false;
      const testBtnLabel = document.getElementById('btn-test-dsp-label');
      if (testBtnLabel) testBtnLabel.textContent = this.userProfile?.lang === 'en' ? 'Test DSP Audio' : 'Tes Audio DSP';
    }
    this.updateEqStatusBanner();

    this.updatePlayState(true);
    this.persistPlaybackState();
  }

  /**
   * Falls back cleanly from native DSP audio streaming to YouTube IFrame playback
   * while keeping lyrics timing synchronized with whichever video ID loads.
   */
  fallbackToYouTube(track, reason, resumeAtSec) {
    if (!track || this.currentTrack !== track || this.currentAudioMode === 'yt') return;
    console.warn('Direct audio stream error, falling back to YouTube player:', reason);
    const capturedPos = (typeof resumeAtSec === 'number' && isFinite(resumeAtSec) && resumeAtSec > 0)
      ? resumeAtSec
      : ((this.nativeAudio && isFinite(this.nativeAudio.currentTime)) ? this.nativeAudio.currentTime : 0);

    this.currentAudioMode = 'yt';
    if (window.audioEngine && typeof window.audioEngine.setAudioPlaybackMode === 'function') {
      window.audioEngine.setAudioPlaybackMode('yt');
    }
    if (this.nativeAudio) {
      this.nativeAudio.onerror = null;
      this.nativeAudio.pause();
    }
    this._lastYtDurationChecked = false;
    const hasStudioId = Boolean(track.resolvedStudioId && track.resolvedStudioId.length === 11 && track.resolvedStudioId !== track.id);
    const targetFallbackTrack = hasStudioId ? { ...track, id: track.resolvedStudioId } : track;
    window.ytPlayer.loadAndPlay(targetFallbackTrack, undefined, capturedPos);
    this.updateEqStatusBanner();

    const trackId = track.id || track.videoId || track.title;
    // If an in-flight /api/lyrics request is already resolving resolvedStudioId, let it complete:
    // renderCinemaLyrics will either upgrade ytPlayer to resolvedStudioId or re-fetch with preferStudio=false.
    if (this._lyricsRequestInFlightTrackId === trackId) return;

    const targetVideoId = targetFallbackTrack.id || trackId;
    if (track._cachedForAudioMode !== 'yt' || track._cachedForVideoId !== targetVideoId) {
      // Wait for YT IFrame to report confirmed duration (>0) in onProgressCallback before refreshing lyrics
      this._pendingYtLyricsRefresh = true;
    }
  }

  updateEqStatusBanner() {
    const textEl = document.getElementById('eq-status-text');
    const dotEl = document.getElementById('eq-status-dot');
    if (!textEl) return;
    const isEn = (this.userProfile?.lang === 'en');

    if (this.isDspTesting) {
      textEl.textContent = isEn ? 'DSP Test Mode Active • Live' : 'Mode Tes DSP Aktif • Live';
      if (dotEl) dotEl.className = 'status-indicator-dot dot-active';
    } else if (this.currentAudioMode === 'native') {
      textEl.textContent = isEn ? 'DSP Web Audio Active • Live' : 'DSP Web Audio Aktif • Live';
      if (dotEl) dotEl.className = 'status-indicator-dot dot-active';
    } else if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.isNativeDspActive === 'function' && window.AuraSoundAndroid.isNativeDspActive()) {
      textEl.textContent = isEn ? 'YouTube Music • Android Hardware DSP Active' : 'YouTube Music • Android Hardware DSP Aktif';
      if (dotEl) dotEl.className = 'status-indicator-dot dot-active';
    } else {
      textEl.textContent = isEn ? 'YouTube Music • Hi-Fi Direct Stream' : 'YouTube Music • Studio Hi-Fi';
      if (dotEl) dotEl.className = 'status-indicator-dot dot-yt';
    }
  }

  startDspTest() {
    if (this.isDspTesting) {
      this.stopDspTest();
      return;
    }

    const isEn = (this.userProfile?.lang === 'en');
    this.isDspTesting = true;
    const testTrack = {
      id: 'dsp-test-demo',
      title: 'AuraSound DSP Acoustic Beat (Demo)',
      artist: 'Web Audio DSP 32-Bit Studio Test',
      type: 'local',
      audio_url: 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3?filename=lofi-study-112191.mp3',
      thumbnail: '/images/supermix.jpg',
      duration: '2:27'
    };

    const testBtnLabel = document.getElementById('btn-test-dsp-label');
    if (testBtnLabel) testBtnLabel.textContent = isEn ? 'Stop Test' : 'Stop Tes';

    this.playTrack(testTrack);
    this.updateEqStatusBanner();
    this.showToast(isEn ? '🎧 DSP Test Mode Active! Switch presets now to hear the difference.' : '🎧 Mode Tes DSP Aktif! Silakan ganti preset sekarang untuk mendengar perbedaannya.', 'success');
  }

  initSmartNetworkAndLifecycle() {
    this._isAppInBackground = false;
    this._wifiPreCacheTimer = null;
    this._wifiPreCacheAbort = null;
    this._isWifiPreCaching = false;

    // Mobile browser visibility change -> pause heavy visual rendering in background
    document.addEventListener('visibilitychange', () => {
      if (typeof window.AuraSoundAndroid === 'undefined') {
        this.setAppBackgroundState(document.hidden);
      }
      if (!document.hidden && this.isWifiPreCacheEnabled() && this.isOnWifiConnection()) {
        this.scheduleWifiPreCache(3000);
      }
    });

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && typeof conn.addEventListener === 'function') {
      conn.addEventListener('change', () => {
        if (this.isWifiPreCacheEnabled() && this.isOnWifiConnection()) {
          this.scheduleWifiPreCache(2500);
        } else {
          this.cancelWifiPreCache();
        }
      });
    }

    window.addEventListener('online', () => {
      if (this.isWifiPreCacheEnabled() && this.isOnWifiConnection()) {
        this.scheduleWifiPreCache(3000);
      }
    });
  }

  isWifiPreCacheEnabled() {
    try {
      return localStorage.getItem('aurasound_wifi_precache') === 'true';
    } catch (_) {
      return false;
    }
  }

  setAppBackgroundState(isBg) {
    const bg = Boolean(isBg);
    if (this._isAppInBackground === bg) return;
    this._isAppInBackground = bg;

    if (document.body) {
      document.body.classList.toggle('app-background-paused', bg);
    }
    if (window.audioEngine && typeof window.audioEngine.setPausedForBackground === 'function') {
      window.audioEngine.setPausedForBackground(bg);
    }
    if (bg) {
      this.stopLyricsSyncLoop();
      if (window.electronAPI && typeof window.electronAPI.clearRendererMemoryCache === 'function') {
        const now = Date.now();
        if (!this._lastRendererMemTrimAt || (now - this._lastRendererMemTrimAt) > 30000) {
          this._lastRendererMemTrimAt = now;
          window.electronAPI.clearRendererMemoryCache();
        }
      }
    } else if (this.isPlaying) {
      this.startLyricsSyncLoop();
      if (this.currentLyricsData && this.currentLyricsData.length > 0) {
        const cur = this.getCurrentPlaybackTime();
        this.updateActiveLyricsLine(cur);
      }
    }
  }

  isOnWifiConnection() {
    if (!navigator.onLine) return false;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return false;
    if (conn.saveData) return false;
    if (conn.type === 'wifi' || conn.type === 'ethernet') return true;
    return false;
  }

  scheduleWifiPreCache(delayMs = 3000) {
    if (!this.isWifiPreCacheEnabled()) return;
    if (this._wifiPreCacheTimer) clearTimeout(this._wifiPreCacheTimer);
    if (!this.isOnWifiConnection() || !window.audioCache) return;
    this._wifiPreCacheTimer = setTimeout(() => {
      this.runWifiPreCache();
    }, delayMs);
  }

  cancelWifiPreCache() {
    if (this._wifiPreCacheTimer) {
      clearTimeout(this._wifiPreCacheTimer);
      this._wifiPreCacheTimer = null;
    }
    if (this._wifiPreCacheAbort) {
      try { this._wifiPreCacheAbort.abort(); } catch (_) {}
      this._wifiPreCacheAbort = null;
    }
    this._isWifiPreCaching = false;
  }

  async runWifiPreCache() {
    if (!this.isWifiPreCacheEnabled() || this._isWifiPreCaching || !this.isOnWifiConnection() || !window.audioCache) return;
    this._isWifiPreCaching = true;
    this._wifiPreCacheAbort = new AbortController();
    const signal = this._wifiPreCacheAbort.signal;

    try {
      // Gather candidate tracks: Favorites + Current Queue + Dynamic Home/Supermix Recommendations
      const candidates = [];
      const seen = new Set();
      const pushCandidate = (t) => {
        if (!t || !t.id || seen.has(t.id)) return;
        if (t.id.startsWith('sp_') || t.id.startsWith('mix-') || t.id === 'dsp-test-demo') return;
        if (t.type === 'suno' || t.type === 'local') return; // Focus pre-cache on YT Music tracks
        seen.add(t.id);
        candidates.push(t);
      };

      (this.favorites || []).slice(0, 10).forEach(pushCandidate);
      (this.queue || []).slice(0, 5).forEach(pushCandidate);
      Object.values(this.trackListRegistry || {}).forEach(list => {
        if (Array.isArray(list)) list.slice(0, 6).forEach(pushCandidate);
      });

      const targetBatch = candidates.slice(0, 18);
      let cachedCount = 0;

      for (const track of targetBatch) {
        if (signal.aborted || !this.isOnWifiConnection()) break;
        const alreadyCached = await window.audioCache.isCached(track.id);
        if (alreadyCached) continue;

        try {
          const url = `/api/stream-audio?id=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}`;
          const resp = await fetch(url, { signal });
          if (resp.ok) {
            const blob = await resp.blob();
            if (blob && blob.size > 10000 && !signal.aborted) {
              await window.audioCache.saveAudioBlob(track.id, blob, {
                title: track.title,
                artist: track.artist
              });
              cachedCount++;
            }
          }
        } catch (err) {
          if (err.name === 'AbortError') break;
        }

        // Small polite pause between tracks so active playback stays priority #1
        await new Promise(r => setTimeout(r, 600));
      }

      if (cachedCount > 0) {
        console.log(`[SmartPreCache] ✅ Rolling Wi-Fi Pre-Cache finished: ${cachedCount} fresh tracks saved for 0 KB mobile playback!`);
      }
    } finally {
      this._isWifiPreCaching = false;
      this._wifiPreCacheAbort = null;
    }
  }

  async playWithSingleStreamCapture(track, streamUrl) {
    const abortCtrl = new AbortController();
    this._activeStreamAbortController = abortCtrl;
    if (!track || this.currentTrack !== track) return;
    if (this._streamExtractorFailedUntil && Date.now() < this._streamExtractorFailedUntil) {
      this._isSingleStreamActive = false;
      this.fallbackToYouTube(track, new Error('stream-extractor-cooldown'), 0);
      return;
    }
    this._isSingleStreamActive = true;

    const waitWithAbort = (ms) => new Promise((resolve) => {
      if (abortCtrl.signal.aborted || this.currentTrack !== track || ms <= 0) return resolve();
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        abortCtrl.signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      abortCtrl.signal.addEventListener('abort', onAbort, { once: true });
    });

    const waitForOnline = (maxWaitMs = 15000) => new Promise((resolve) => {
      if (abortCtrl.signal.aborted || this.currentTrack !== track) return resolve();
      if (typeof navigator === 'undefined' || navigator.onLine !== false) return resolve();
      let settled = false;
      const cleanup = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('online', cleanup);
        }
        abortCtrl.signal.removeEventListener('abort', cleanup);
        resolve();
      };
      const timer = setTimeout(cleanup, maxWaitMs);
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('online', cleanup, { once: true });
      }
      abortCtrl.signal.addEventListener('abort', cleanup, { once: true });
    });

    const fallbackStandardAudio = (resumeAt = 0) => {
      if (abortCtrl.signal.aborted || this.currentTrack !== track) return;
      this._isSingleStreamActive = false;
      if (this._currentBlobUrl) {
        try { URL.revokeObjectURL(this._currentBlobUrl); } catch (_) {}
        this._currentBlobUrl = null;
      }
      if (resumeAt > 0) {
        this._pendingSeekTime = resumeAt;
      }

      let stdRetryCount = 0;
      const MAX_STD_RETRIES = 3;
      let stdRetryInFlight = false;

      const onPlayingReset = () => {
        if (abortCtrl.signal.aborted || this.currentTrack !== track) return;
        stdRetryCount = 0;
      };
      this.nativeAudio.addEventListener('playing', onPlayingReset);
      abortCtrl.signal.addEventListener('abort', () => {
        this.nativeAudio.removeEventListener('playing', onPlayingReset);
      }, { once: true });

      this.nativeAudio.src = streamUrl;
      const p = this.nativeAudio.play();
      if (p !== undefined) {
        p.then(() => {
          stdRetryCount = 0;
          this.updatePlayState(true);
        }).catch(err => {
          if (err.name === 'AbortError' || abortCtrl.signal.aborted || this.currentTrack !== track) return;
          this.fallbackToYouTube(track, err, this.nativeAudio.currentTime || resumeAt || 0);
        });
      }

      this.nativeAudio.onerror = async (e) => {
        if (abortCtrl.signal.aborted || this.currentTrack !== track || stdRetryInFlight) return;
        if (!this.nativeAudio.src || this.nativeAudio.src === window.location.href) return;
        if (this.currentAudioMode !== 'native' || track.type === 'suno' || track.type === 'local') return;

        const mediaErr = this.nativeAudio.error;
        const isOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
        const isTransient = isOffline || !mediaErr || mediaErr.code === 2 || mediaErr.code === 3;
        const curPos = (isFinite(this.nativeAudio.currentTime) && this.nativeAudio.currentTime > 0)
          ? this.nativeAudio.currentTime
          : (resumeAt || 0);

        if (isTransient && stdRetryCount < MAX_STD_RETRIES) {
          stdRetryInFlight = true;
          stdRetryCount++;
          console.warn(`[StandardAudio] Network error (code=${mediaErr?.code || 'unknown'}, offline=${isOffline}). Retrying (${stdRetryCount}/${MAX_STD_RETRIES}) at ${Math.floor(curPos)}s...`);
          await waitForOnline(15000);
          await waitWithAbort(1000 * stdRetryCount);
          stdRetryInFlight = false;
          if (abortCtrl.signal.aborted || this.currentTrack !== track || this.currentAudioMode !== 'native') return;
          if (curPos > 0.5) {
            this._pendingSeekTime = curPos;
          }
          this.nativeAudio.src = streamUrl;
          this.nativeAudio.load();
          const retryPlay = this.nativeAudio.play();
          if (retryPlay !== undefined) {
            retryPlay.then(() => {
              stdRetryCount = 0;
              this.updatePlayState(true);
            }).catch(err => {
              if (err.name === 'AbortError' || abortCtrl.signal.aborted || this.currentTrack !== track) return;
              this.fallbackToYouTube(track, err, curPos);
            });
          }
          return;
        }

        this.fallbackToYouTube(track, e, curPos);
      };
    };

    // If MSE Opus is unsupported (e.g. iOS Safari), use native progressive Range streaming directly (never download 100% upfront)
    const canUseMseOpus = typeof window.MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/webm; codecs="opus"');
    if (!canUseMseOpus) {
      fallbackStandardAudio();
      return;
    }

    const conn = (typeof navigator !== 'undefined') ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection) : null;
    const isWeakNetwork = Boolean(conn && (['slow-2g', '2g', '3g'].includes(conn.effectiveType) || (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 2)));
    const isWifi = this.isOnWifiConnection();
    const INITIAL_RANGE_BYTES = 655360; // ~640 KB (~35-45s of Opus audio)
    const CHUNK_RANGE_BYTES = 524288;   // ~512 KB (~30s per progressive slice)
    const BUFFER_AHEAD_TARGET_SEC = isWifi ? 35 : (isWeakNetwork ? 30 : 25); // Keep mobile cellular quota frugal while cushioning weak networks

    try {
      const MAX_INIT_RETRIES = 2;
      const INIT_BACKOFFS = [800, 1800];
      let resp = null;
      let lastInitErr = null;
      for (let attempt = 0; attempt <= MAX_INIT_RETRIES; attempt++) {
        if (abortCtrl.signal.aborted || this.currentTrack !== track) return;
        const attemptAbort = new AbortController();
        const linkAbort = () => attemptAbort.abort();
        abortCtrl.signal.addEventListener('abort', linkAbort, { once: true });
        const attemptTimer = setTimeout(() => attemptAbort.abort(), 8000);
        try {
          const candidateResp = await fetch(streamUrl, {
            headers: { Range: `bytes=0-${INITIAL_RANGE_BYTES - 1}` },
            signal: attemptAbort.signal
          });
          if (candidateResp.ok) {
            this._streamExtractorFailedUntil = 0;
            resp = candidateResp;
            break;
          }
          const isExtractorFailure = (
            candidateResp.headers.get('X-Stream-Extractor-Error') === '1' ||
            candidateResp.status === 500 ||
            candidateResp.status === 503
          );
          const isRetryableStatus = (!isExtractorFailure && (candidateResp.status === 502 || candidateResp.status === 504 || candidateResp.status === 429));
          try { candidateResp.body?.cancel(); } catch (_) {}
          if (isExtractorFailure) {
            this._streamExtractorFailedUntil = Date.now() + 2 * 60 * 1000;
            throw new Error(`Extractor HTTP ${candidateResp.status}`);
          }
          if (!isRetryableStatus || attempt >= MAX_INIT_RETRIES) {
            throw new Error(`HTTP ${candidateResp.status}`);
          }
          lastInitErr = new Error(`HTTP ${candidateResp.status}`);
        } catch (fetchErr) {
          if (abortCtrl.signal.aborted || this.currentTrack !== track) {
            throw fetchErr;
          }
          if (fetchErr.name === 'AbortError' && !attemptAbort.signal.aborted) {
            throw fetchErr;
          }
          lastInitErr = (fetchErr.name === 'AbortError') ? new Error('Initial stream fetch timeout (8s)') : fetchErr;
          if ((lastInitErr.message || '').startsWith('Extractor HTTP ') || attempt >= MAX_INIT_RETRIES) {
            throw lastInitErr;
          }
        } finally {
          clearTimeout(attemptTimer);
          abortCtrl.signal.removeEventListener('abort', linkAbort);
        }
        console.warn(`[SingleStream] Initial fetch retry (${attempt + 1}/${MAX_INIT_RETRIES})...`, lastInitErr?.message || '');
        await waitForOnline(15000);
        await waitWithAbort(INIT_BACKOFFS[attempt] || 1800);
      }
      if (!resp) throw (lastInitErr || new Error('Failed to fetch initial audio slice'));

      if (abortCtrl.signal.aborted || this.currentTrack !== track) {
        try { resp.body?.cancel(); } catch (_) {}
        return;
      }

      const resolvedStudioId = resp.headers.get('X-Resolved-Studio-Id');
      if (resolvedStudioId && !track.resolvedStudioId) {
        track.resolvedStudioId = resolvedStudioId;
      }

      let contentType = resp.headers.get('content-type') || 'audio/webm; codecs="opus"';
      if (contentType.trim().toLowerCase() === 'audio/webm') {
        contentType = 'audio/webm; codecs="opus"';
      }

      if (!MediaSource.isTypeSupported(contentType) || !resp.body) {
        try { resp.body?.cancel(); } catch (_) {}
        fallbackStandardAudio();
        return;
      }

      const mediaSource = new MediaSource();
      const msUrl = URL.createObjectURL(mediaSource);
      this._currentBlobUrl = msUrl;
      this.nativeAudio.src = msUrl;

      this.nativeAudio.onerror = (e) => {
        if (abortCtrl.signal.aborted || this.currentTrack !== track) return;
        console.warn('[SingleStream MSE] Media element error, switching to standard stream:', e);
        const curPos = this.nativeAudio.currentTime || 0;
        try { abortCtrl.abort(); } catch (_) {}
        // Re-enable playback on standard progressive audio without abort guard blocking it
        this._isSingleStreamActive = false;
        if (this._currentBlobUrl) {
          try { URL.revokeObjectURL(this._currentBlobUrl); } catch (_) {}
          this._currentBlobUrl = null;
        }
        if (curPos > 1) this._pendingSeekTime = curPos;
        this.nativeAudio.src = streamUrl;
        this.nativeAudio.play().catch(err => {
          if (err.name !== 'AbortError') this.fallbackToYouTube(track, err, curPos);
        });
      };

      await new Promise((resolve, reject) => {
        mediaSource.addEventListener('sourceopen', resolve, { once: true });
        mediaSource.addEventListener('error', reject, { once: true });
      });

      if (abortCtrl.signal.aborted || this.currentTrack !== track) return;

      const sb = mediaSource.addSourceBuffer(contentType);
      const capturedChunks = [];
      abortCtrl.signal.addEventListener('abort', () => {
        capturedChunks.length = 0;
      }, { once: true });
      let playStarted = false;

      const appendChunk = (chunk) => new Promise((resolve, reject) => {
        if (abortCtrl.signal.aborted || mediaSource.readyState !== 'open') return resolve();
        const doAppend = () => {
          try {
            sb.addEventListener('updateend', resolve, { once: true });
            sb.addEventListener('error', reject, { once: true });
            sb.appendBuffer(chunk);
          } catch (err) {
            reject(err);
          }
        };
        if (sb.updating) {
          sb.addEventListener('updateend', doAppend, { once: true });
        } else {
          doAppend();
        }
      });

      const readBodyIntoSourceBuffer = async (body) => {
        const reader = body.getReader();
        let bytesRead = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (abortCtrl.signal.aborted || this.currentTrack !== track) {
              try { reader.cancel(); } catch (_) {}
              return { aborted: true, bytesRead, error: null };
            }
            if (done) {
              return { aborted: false, bytesRead, error: null };
            }
            if (value && value.byteLength > 0) {
              await appendChunk(value);
              bytesRead += value.byteLength;
              capturedChunks.push(value);
              if (!playStarted) {
                playStarted = true;
                const playPromise = this.nativeAudio.play();
                if (playPromise !== undefined) {
                  playPromise.then(() => this.updatePlayState(true)).catch(err => {
                    if (err.name === 'AbortError' || abortCtrl.signal.aborted || this.currentTrack !== track) return;
                    if (err.name === 'NotAllowedError') {
                      this.updatePlayState(false);
                      if (typeof this.showToast === 'function') {
                        this.showToast('Ketuk tombol Play untuk melanjutkan audio', 'info');
                      }
                      return;
                    }
                    console.warn('[SingleStream MSE] Play error:', err);
                  });
                }
              }
            }
          }
        } catch (readErr) {
          try { reader.cancel(); } catch (_) {}
          if (abortCtrl.signal.aborted || this.currentTrack !== track) {
            return { aborted: true, bytesRead, error: null };
          }
          return { aborted: false, bytesRead, error: readErr };
        }
      };

      const getBufferedAheadSec = () => {
        try {
          const cur = this.nativeAudio.currentTime || 0;
          const buf = this.nativeAudio.buffered;
          for (let i = 0; i < buf.length; i++) {
            if (cur >= buf.start(i) - 0.5 && cur <= buf.end(i)) {
              return Math.max(0, buf.end(i) - cur);
            }
          }
          if (buf.length > 0) {
            return Math.max(0, buf.end(buf.length - 1) - cur);
          }
        } catch (_) {}
        return 0;
      };

      const waitForBufferWindow = () => new Promise((resolve) => {
        if (abortCtrl.signal.aborted || this.currentTrack !== track) return resolve();
        const shouldFetchNow = () => {
          if (this.nativeAudio.seeking) return true;
          const ahead = getBufferedAheadSec();
          if (this.nativeAudio.paused && playStarted) {
            return ahead < 8;
          }
          return ahead < BUFFER_AHEAD_TARGET_SEC;
        };
        if (shouldFetchNow()) return resolve();

        let settled = false;
        const cleanup = () => {
          if (settled) return;
          settled = true;
          clearInterval(pollId);
          abortCtrl.signal.removeEventListener('abort', cleanup);
          this.nativeAudio.removeEventListener('seeking', checkWake);
          this.nativeAudio.removeEventListener('waiting', checkWake);
          this.nativeAudio.removeEventListener('play', checkWake);
          resolve();
        };
        const checkWake = () => {
          if (abortCtrl.signal.aborted || this.currentTrack !== track || shouldFetchNow()) {
            cleanup();
          }
        };
        const pollId = setInterval(checkWake, 500);
        abortCtrl.signal.addEventListener('abort', cleanup, { once: true });
        this.nativeAudio.addEventListener('seeking', checkWake);
        this.nativeAudio.addEventListener('waiting', checkWake);
        this.nativeAudio.addEventListener('play', checkWake);
      });

      const finishAndSaveCache = () => {
        if (abortCtrl.signal.aborted || this.currentTrack !== track) return;
        if (!sb.updating && mediaSource.readyState === 'open') {
          try { mediaSource.endOfStream(); } catch (_) {}
        } else if (mediaSource.readyState === 'open') {
          sb.addEventListener('updateend', () => {
            if (mediaSource.readyState === 'open') {
              try { mediaSource.endOfStream(); } catch (_) {}
            }
          }, { once: true });
        }

        if (capturedChunks.length > 0 && window.audioCache) {
          const fullBlob = new Blob(capturedChunks, { type: contentType });
          capturedChunks.length = 0;
          if (fullBlob.size > 10000) {
            this._isPlayingFromCache = true;
            this.currentTrack._cacheTriggered = true;
            window.audioCache.saveAudioBlob(track.id, fullBlob, {
              title: track.title,
              artist: track.artist
            }).catch(() => {});
          }
        } else {
          capturedChunks.length = 0;
        }
      };

      const contentRange = resp.headers.get('content-range') || '';
      const rangeMatch = contentRange.match(/bytes\s+(\d+)-(\d+)\/(\d+)/i);

      if (resp.status === 206 && rangeMatch) {
        const totalBytes = parseInt(rangeMatch[3], 10);
        const initialRes = await readBodyIntoSourceBuffer(resp.body);
        if (initialRes.aborted) return;

        let nextOffset = initialRes.bytesRead;
        let sliceRetryCount = 0;
        const MAX_SLICE_RETRIES = 4;
        const SLICE_BACKOFFS = [1000, 2000, 3500, 5000];

        if (initialRes.error) {
          sliceRetryCount = 1;
          console.warn(`[SingleStream] Initial slice read interrupted at ${nextOffset}B, resuming via Range retry...`, initialRes.error?.message || '');
          await waitForOnline(15000);
          await waitWithAbort(SLICE_BACKOFFS[0]);
        }

        while (nextOffset < totalBytes) {
          await waitForBufferWindow();
          if (abortCtrl.signal.aborted || this.currentTrack !== track || mediaSource.readyState !== 'open') {
            return;
          }

          const rangeEnd = Math.min(nextOffset + CHUNK_RANGE_BYTES - 1, totalBytes - 1);
          let nextResp = null;
          try {
            nextResp = await fetch(streamUrl, {
              headers: { Range: `bytes=${nextOffset}-${rangeEnd}` },
              signal: abortCtrl.signal
            });
          } catch (sliceFetchErr) {
            if (sliceFetchErr.name === 'AbortError' || abortCtrl.signal.aborted || this.currentTrack !== track) return;
            sliceRetryCount++;
            if (sliceRetryCount <= MAX_SLICE_RETRIES) {
              console.warn(`[SingleStream] Slice fetch retry (${sliceRetryCount}/${MAX_SLICE_RETRIES}) at byte ${nextOffset}...`);
              await waitForOnline(15000);
              await waitWithAbort(SLICE_BACKOFFS[sliceRetryCount - 1] || 5000);
              continue;
            }
            capturedChunks.length = 0;
            fallbackStandardAudio(this.nativeAudio.currentTime || 0);
            return;
          }

          if (abortCtrl.signal.aborted || this.currentTrack !== track) {
            try { nextResp.body?.cancel(); } catch (_) {}
            return;
          }

          if (nextResp.status >= 500 || nextResp.status === 429) {
            try { nextResp.body?.cancel(); } catch (_) {}
            sliceRetryCount++;
            if (sliceRetryCount <= MAX_SLICE_RETRIES) {
              console.warn(`[SingleStream] Slice HTTP ${nextResp.status}, retrying (${sliceRetryCount}/${MAX_SLICE_RETRIES})...`);
              await waitForOnline(15000);
              await waitWithAbort(SLICE_BACKOFFS[sliceRetryCount - 1] || 5000);
              continue;
            }
            capturedChunks.length = 0;
            fallbackStandardAudio(this.nativeAudio.currentTime || 0);
            return;
          }

          const nextCr = nextResp.headers.get('content-range') || '';
          const nextMatch = nextCr.match(/bytes\s+(\d+)-(\d+)\/(\d+)/i);
          const nextTotal = nextMatch ? parseInt(nextMatch[3], 10) : 0;

          if (nextResp.status !== 206 || !nextResp.body || (nextTotal > 0 && nextTotal !== totalBytes)) {
            try { nextResp.body?.cancel(); } catch (_) {}
            capturedChunks.length = 0;
            fallbackStandardAudio(this.nativeAudio.currentTime || 0);
            return;
          }

          const sliceRes = await readBodyIntoSourceBuffer(nextResp.body);
          if (sliceRes.aborted) return;

          nextOffset += sliceRes.bytesRead;

          if (sliceRes.error) {
            sliceRetryCount++;
            if (sliceRetryCount <= MAX_SLICE_RETRIES && mediaSource.readyState === 'open') {
              console.warn(`[SingleStream] Slice read error at byte ${nextOffset}, retrying (${sliceRetryCount}/${MAX_SLICE_RETRIES})...`, sliceRes.error?.message || '');
              await waitForOnline(15000);
              await waitWithAbort(SLICE_BACKOFFS[sliceRetryCount - 1] || 5000);
              continue;
            }
            capturedChunks.length = 0;
            fallbackStandardAudio(this.nativeAudio.currentTime || 0);
            return;
          }

          if (sliceRes.bytesRead <= 0) {
            if (nextOffset < totalBytes && sliceRetryCount < MAX_SLICE_RETRIES) {
              sliceRetryCount++;
              await waitForOnline(15000);
              await waitWithAbort(SLICE_BACKOFFS[sliceRetryCount - 1] || 5000);
              continue;
            }
            break;
          }

          sliceRetryCount = 0;
        }

        finishAndSaveCache();
        return;
      }

      // Server returned 200 (full stream without Range) -> stream continuously & cache once
      const fullRes = await readBodyIntoSourceBuffer(resp.body);
      if (fullRes.aborted) return;
      if (fullRes.error) {
        capturedChunks.length = 0;
        fallbackStandardAudio(this.nativeAudio.currentTime || 0);
        return;
      }
      finishAndSaveCache();
    } catch (err) {
      if (err.name === 'AbortError' || this.currentTrack !== track) return;
      console.warn('[SingleStream] Stream error, trying fallback:', err.message);
      this._isSingleStreamActive = false;
      this.fallbackToYouTube(track, err, this.nativeAudio.currentTime || 0);
    }
  }

  async cacheCurrentTrackInBackground(track) {
    if (!window.audioCache || !track || !track.id) return;
    try {
      const isAlreadyCached = await window.audioCache.getAudioBlob(track.id);
      if (isAlreadyCached) return;

      let fetchUrl = '';
      if (track.type === 'suno' || track.type === 'local') {
        let targetUrl = track.audio_url;
        if (!targetUrl || targetUrl.includes('/api/forbidden')) {
          targetUrl = `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${track.id}.m4a`;
        }
        fetchUrl = `/api/proxy-audio?id=${encodeURIComponent(track.id || '')}&url=${encodeURIComponent(targetUrl)}`;
      } else {
        fetchUrl = `/api/stream-audio?id=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}`;
      }

      console.log(`[AudioCache] 📥 Background caching track: "${track.title}" for 0 KB future replays...`);
      const resp = await fetch(fetchUrl);
      if (resp.ok) {
        const blob = await resp.blob();
        if (blob && blob.size > 10000) {
          await window.audioCache.saveAudioBlob(track.id, blob, {
            title: track.title,
            artist: track.artist
          });
        }
      }
    } catch (err) {
      console.warn('[AudioCache] Background caching error:', err.message);
    }
  }

  stopDspTest() {
    const isEn = (this.userProfile?.lang === 'en');
    this.isDspTesting = false;
    const testBtnLabel = document.getElementById('btn-test-dsp-label');
    if (testBtnLabel) testBtnLabel.textContent = isEn ? 'Test DSP Audio' : 'Tes Audio DSP';

    if (this.nativeAudio) {
      this.nativeAudio.pause();
    }
    this.updatePlayState(false);
    this.updateEqStatusBanner();
    this.showToast(isEn ? 'DSP Test Mode Stopped.' : 'Mode Tes DSP Dihentikan.', 'info');
  }

  togglePlay() {
    if (!this.currentTrack) {
      if (this.queue && this.queue.length > 0) {
        this.playTrack(this.queue[0]);
      }
      return;
    }

    if (this.currentAudioMode === 'native' || this.currentTrack.type === 'suno' || this.currentTrack.type === 'local') {
      if (!this.nativeAudio.src || this.nativeAudio.src === '' || this.nativeAudio.src.endsWith('/')) {
        this.playTrack(this.currentTrack);
        return;
      }
      if (this.nativeAudio.paused) {
        this.nativeAudio.play().catch(e => {
          this.playTrack(this.currentTrack);
        });
      } else {
        this.nativeAudio.pause();
      }
    } else {
      window.ytPlayer.togglePlay();
    }
  }

  toggleShuffle() {
    this.isShuffle = !this.isShuffle;
    if (this.shuffleBtn) {
      this.shuffleBtn.classList.toggle('active', this.isShuffle);
    }
    const cinemaShuffle = document.getElementById('cinema-btn-shuffle');
    if (cinemaShuffle) {
      cinemaShuffle.classList.toggle('active', this.isShuffle);
    }
    this.persistPlaybackState();
    this.showToast(this.isShuffle ? 'Acak Lagu (Shuffle) Aktif 🔀' : 'Acak Lagu Dinonaktifkan', 'info');
  }

  /** Synchronize repeat button state and badge across main bar and Studio Cinema. */
  syncRepeatUI() {
    const mode = this.repeatMode || 'off';
    const isActive = mode !== 'off';
    const badgeText = mode === 'one' ? '1' : (mode === 'all' ? '∞' : '');
    const isEn = (localStorage.getItem('aurasound_lang') || 'id') === 'en';
    const title = mode === 'one'
      ? (isEn ? 'Repeat One Song (Active)' : 'Ulangi 1 Lagu Ini (Aktif)')
      : (mode === 'all'
          ? (isEn ? 'Repeat All Songs (Active)' : 'Ulangi Semua Lagu (Aktif)')
          : (isEn ? 'Repeat Song / Queue' : 'Ulangi Lagu (Repeat)'));

    [
      [this.repeatBtn, this.repeatBadge],
      [this.cinemaRepeatBtn, this.cinemaRepeatBadge]
    ].forEach(([btn, badge]) => {
      if (btn) {
        btn.classList.toggle('active', isActive);
        btn.title = title;
      }
      if (badge) badge.textContent = badgeText;
    });
  }

  toggleRepeat() {
    if (this.repeatMode === 'off') {
      this.repeatMode = 'one';
      this.showToast('Ulangi 1 Lagu Ini (Repeat One) 🔂', 'info');
    } else if (this.repeatMode === 'one') {
      this.repeatMode = 'all';
      this.showToast('Ulangi Semua Lagu (Repeat All) 🔁', 'info');
    } else {
      this.repeatMode = 'off';
      this.showToast('Ulangi Lagu Dinonaktifkan', 'info');
    }
    this.syncRepeatUI();
    this.persistPlaybackState();
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.isMuted) {
      const current = parseFloat(this.volumeSlider ? this.volumeSlider.value : 100) / 100;
      if (current > 0) this.lastVolume = current;
      this.setVolumeLevel(0);
      this.showToast('Suara Dibisukan (Muted) 🔇', 'info');
    } else {
      const restoreVol = (this.lastVolume && this.lastVolume > 0) ? this.lastVolume : 0.8;
      this.setVolumeLevel(restoreVol);
      this.showToast('Suara Diaktifkan 🔊', 'info');
    }
  }

  setVolumeLevel(vol) {
    const clamped = Math.max(0, Math.min(1, vol));
    const pct = Math.round(clamped * 100);
    if (this.volumeSlider) {
      this.volumeSlider.value = pct;
      this.volumeSlider.style.setProperty('--vol-pct', `${pct}%`);
    }
    if (this.volumePopoverSlider) {
      this.volumePopoverSlider.value = pct;
      this.volumePopoverSlider.style.setProperty('--vol-pct', `${pct}%`);
    }
    if (this.volumePopoverPct) {
      this.volumePopoverPct.textContent = `${pct}%`;
    }
    if (this.nativeAudio) this.nativeAudio.volume = clamped;
    if (window.ytPlayer) window.ytPlayer.setVolume(pct);

    const isMute = (pct === 0);
    this.isMuted = isMute;
    if (this.volumeIconHigh) this.volumeIconHigh.style.display = isMute ? 'none' : 'block';
    if (this.volumeIconMuted) this.volumeIconMuted.style.display = isMute ? 'block' : 'none';
    if (this.volumePopoverMuteBtn) {
      const isEn = (localStorage.getItem('aurasound_lang') || 'id') === 'en';
      this.volumePopoverMuteBtn.classList.toggle('is-muted', isMute);
      this.volumePopoverMuteBtn.textContent = isMute
        ? (isEn ? 'Unmute Sound' : 'Nyalakan Suara (Unmute)')
        : (isEn ? 'Mute Sound' : 'Bisukan (Mute)');
    }
    this.persistPlaybackState();
  }

  async playNext() {
    // Repeat one single track (works even if queue is empty / restored single track)
    if (this.repeatMode === 'one' && this.currentTrack) {
      this.playTrack(this.currentTrack);
      return;
    }

    if (this.queue.length === 0) return;

    // Single-Track Auto-Radio mode: play curated same-artist-first -> related sequence & auto-extend
    if (this.queueMode === 'single-radio') {
      if (this.queueIndex >= this.queue.length - 1) {
        if (this._radioFetchPromise) {
          try { await this._radioFetchPromise; } catch (_) {}
        }
        if (this.queueIndex >= this.queue.length - 1) {
          const seed = this.currentTrack || this.radioSeedTrack;
          if (seed && seed.type !== 'suno' && seed.type !== 'local') {
            await this.fetchAndPopulateRelatedQueue(seed, this._radioFetchSeq, { extend: true });
          }
        }
      }

      if (this.queueIndex < this.queue.length - 1) {
        this.queueIndex++;
        const nextTrack = this.queue[this.queueIndex];
        this.playTrack(nextTrack);

        if (this.queue.length - 1 - this.queueIndex <= 2 && nextTrack && nextTrack.type !== 'suno' && nextTrack.type !== 'local') {
          this.fetchAndPopulateRelatedQueue(nextTrack, this._radioFetchSeq, { extend: true });
        }
        return;
      }

      this.queueIndex = 0;
      this.playTrack(this.queue[0]);
      return;
    }

    // Shuffle playback
    if (this.isShuffle && this.queue.length > 1) {
      let nextIdx = Math.floor(Math.random() * this.queue.length);
      if (nextIdx === this.queueIndex) {
        nextIdx = (nextIdx + 1) % this.queue.length;
      }
      this.queueIndex = nextIdx;
      this.playTrack(this.queue[this.queueIndex]);
      return;
    }

    // Sequential queue
    if (this.queueIndex < this.queue.length - 1) {
      this.queueIndex++;
      this.playTrack(this.queue[this.queueIndex]);
    } else {
      // Loop back to start
      this.queueIndex = 0;
      this.playTrack(this.queue[0]);
    }
  }

  playPrev() {
    if (this.queue.length === 0) return;

    // If current song is already playing > 3 seconds, restart current track
    const currentTime = this.progressBar ? parseFloat(this.progressBar.value) : 0;
    if (currentTime > 3) {
      if (this.currentAudioMode === 'native' || this.currentTrack?.type === 'suno' || this.currentTrack?.type === 'local') {
        if (this.nativeAudio) this.nativeAudio.currentTime = 0;
      } else if (window.ytPlayer) {
        window.ytPlayer.seekTo(0);
      }
      return;
    }

    if (this.queueIndex > 0) {
      this.queueIndex--;
      this.playTrack(this.queue[this.queueIndex]);
    } else {
      // Loop to end of queue
      this.queueIndex = this.queue.length - 1;
      this.playTrack(this.queue[this.queueIndex]);
    }
  }

  updatePlayState(isPlaying) {
    this.isPlaying = Boolean(isPlaying);
    if (this.braccatoLyricsEl) {
      this.braccatoLyricsEl.playing = this.isPlaying;
    }
    if (isPlaying) {
      if (window.audioEngine) window.audioEngine.resume();
      this.startLyricsSyncLoop();
    } else {
      this.stopLyricsSyncLoop();
      this.syncLyricsToMediaNotification();
    }

    this.syncDynamicIsland(true);

    if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.updatePlaybackState === 'function') {
      const tr = this.currentTrack || {};
      window.AuraSoundAndroid.updatePlaybackState(
        tr.title || 'AuraSound Music',
        tr.artist || 'AuraSound',
        tr.thumbnail || '',
        Boolean(isPlaying)
      );
    }
    if (!this.playPauseBtn) return;
    const playIcon = this.playPauseBtn.querySelector('.icon-play');
    const pauseIcon = this.playPauseBtn.querySelector('.icon-pause');

    if (isPlaying) {
      if (playIcon) playIcon.style.display = 'none';
      if (pauseIcon) pauseIcon.style.display = 'block';
    } else {
      if (playIcon) playIcon.style.display = 'block';
      if (pauseIcon) pauseIcon.style.display = 'none';
    }

    // Toggle global music playing classes for aura pulsing and equalizer animations
    document.body.classList.toggle('music-playing', isPlaying);
    document.body.classList.toggle('music-paused', !isPlaying);

    // Sync vinyl turntable rotation on Hero
    const vinyl = document.querySelector('.aura-vinyl-record');
    if (vinyl) {
      vinyl.classList.toggle('is-spinning', isPlaying);
    }
    const tonearm = document.querySelector('.aura-turntable-tonearm');
    if (tonearm) {
      tonearm.classList.toggle('on-record', isPlaying);
    }
    const vinylThumb = document.querySelector('.aura-vinyl-label-thumb');
    if (vinylThumb && this.currentTrack && this.currentTrack.thumbnail) {
      vinylThumb.src = this.currentTrack.thumbnail;
    }

    // Sync mini vinyl disc rotation & thumb wrap in bottom Hi-Fi player bar
    const playerThumbWrap = document.querySelector('.player-thumb-wrap');
    if (playerThumbWrap) {
      playerThumbWrap.classList.toggle('is-playing', isPlaying);
      playerThumbWrap.classList.toggle('is-paused', !isPlaying);
    }
    const miniVinyl = document.querySelector('.player-mini-vinyl');
    if (miniVinyl) {
      miniVinyl.classList.toggle('is-spinning', isPlaying);
    }
    if (this.playerVinylLabelImg && this.currentTrack?.thumbnail) {
      this.playerVinylLabelImg.src = this.currentTrack.thumbnail;
    }

    // Sync Studio Cinema turntable deck & controls
    if (this.cinemaTurntableDeck) {
      this.cinemaTurntableDeck.classList.toggle('is-spinning', isPlaying);
      const cinemaTonearm = document.getElementById('cinema-turntable-arm') || this.cinemaTurntableDeck.querySelector('.cinema-turntable-arm');
      if (cinemaTonearm) cinemaTonearm.classList.toggle('on-record', isPlaying);
    }
    if (this.cinemaBtnPlay) {
      const cPlayIcon = this.cinemaBtnPlay.querySelector('.cinema-icon-play, .icon-play');
      const cPauseIcon = this.cinemaBtnPlay.querySelector('.cinema-icon-pause, .icon-pause');
      if (cPlayIcon) cPlayIcon.style.display = isPlaying ? 'none' : 'block';
      if (cPauseIcon) cPauseIcon.style.display = isPlaying ? 'block' : 'none';
      this.cinemaBtnPlay.classList.toggle('is-playing', isPlaying);
      this.cinemaBtnPlay.setAttribute('title', isPlaying ? 'Jeda' : 'Putar');
    }

    // Update active highlight on resonance tiles
    if (this.currentTrack) {
      document.querySelectorAll('.aura-resonance-tile').forEach(tile => {
        const isCurrent = tile.getAttribute('data-track-id') === this.currentTrack.id;
        tile.classList.toggle('is-playing', isCurrent && isPlaying);
      });
    }
  }

  parseDuration(str) {
    if (!str || typeof str !== 'string') return 0;
    const parts = str.split(':').map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return parts[0] * 60 + parts[1];
    } else if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return 0;
  }

  updateProgress(current, duration) {
    let dur = duration;
    if ((!dur || dur <= 0 || !isFinite(dur)) && this.currentTrack) {
      dur = Number(this.currentTrack.seconds) || this.parseDuration(this.currentTrack.duration);
    }
    if (window.auraRewind && this.currentTrack) {
      window.auraRewind.onProgressTick(this.currentTrack, current, dur, this.isPlayingState());
    }

    if (this.progressBar && dur > 0) {
      this.progressBar.max = dur;
      this.progressBar.value = current;
      const pct = Math.min(100, Math.max(0, (current / dur) * 100));
      this.progressBar.style.setProperty('--seek-pct', `${pct.toFixed(2)}%`);
    }
    if (this.currentTimeEl) {
      this.currentTimeEl.textContent = this.formatTime(current);
    }
    if (this.durationEl && dur > 0) {
      this.durationEl.textContent = this.formatTime(dur);
    }

    // Sync Studio Cinema progress bar & time displays
    if (this.cinemaProgressBar && dur > 0) {
      this.cinemaProgressBar.max = dur;
      this.cinemaProgressBar.value = current;
      const pct = Math.min(100, Math.max(0, (current / dur) * 100));
      this.cinemaProgressBar.style.setProperty('--seek-pct', `${pct.toFixed(2)}%`);
    }
    if (this.cinemaTimeCurrent) {
      this.cinemaTimeCurrent.textContent = this.formatTime(current);
    }
    if (this.cinemaTimeDuration && dur > 0) {
      this.cinemaTimeDuration.textContent = this.formatTime(dur);
    }

    // Dynamic Sing-Along lyrics line highlight & autoscroll:
    // When playing in foreground, startLyricsSyncLoop (rAF at 60/120fps) is the sole high-precision driver.
    // When screen is off or app minimized, Chromium throttles rAF, so keep lyrics updating via progress callback.
    if (!this.isPlaying) {
      this.updateActiveLyricsLine(current);
    } else {
      const now = Date.now();
      if (this._isAppInBackground || !this._lastRafLyricsTick || (now - this._lastRafLyricsTick > 250)) {
        this.updateActiveLyricsLine(current);
      }
    }

    const diNow = Date.now();
    if (!this._lastDynamicIslandProgressSync || (diNow - this._lastDynamicIslandProgressSync > 380)) {
      this._lastDynamicIslandProgressSync = diNow;
      this.syncDynamicIsland(false, current, dur);
    }
  }

  formatTime(secs) {
    if (isNaN(secs)) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  // ==========================================
  // PLAYLIST MANAGEMENT (Centralized Server DB with Google Account & Device Isolation)
  // ==========================================
  getPlaylistsStorageKey() {
    return 'aurasound_playlists_' + this.getUserKey();
  }

  loadPlaylists() {
    const playlistMap = new Map();

    const addPlaylists = (rawList) => {
      if (!Array.isArray(rawList)) return;
      for (const p of rawList) {
        if (!p || !p.id || !p.title) continue;
        
        if (!playlistMap.has(p.id)) {
          playlistMap.set(p.id, p);
        } else {
          // If already exists, prefer the version that has tracks populated or higher track count
          const existing = playlistMap.get(p.id);
          const existingTracks = Array.isArray(existing.tracks) && existing.tracks.length > 0;
          const incomingTracks = Array.isArray(p.tracks) && p.tracks.length > 0;
          const existingCount = existingTracks ? existing.tracks.length : (existing.trackCount || 0);
          const incomingCount = incomingTracks ? p.tracks.length : (p.trackCount || 0);

          if (incomingCount > existingCount) {
            playlistMap.set(p.id, { ...existing, ...p });
          } else if (existingTracks && !incomingTracks) {
            playlistMap.set(p.id, { ...p, tracks: existing.tracks, trackCount: existingCount });
          }
        }
      }
    };

    try {
      // 1. Scoped user key
      const scoped = JSON.parse(localStorage.getItem(this.getPlaylistsStorageKey()) || '[]');
      addPlaylists(scoped);

      // 2. Global backup key
      const backup = JSON.parse(localStorage.getItem('aurasound_playlists_backup') || '[]');
      addPlaylists(backup);

      // 3. General custom playlists key
      const general = JSON.parse(localStorage.getItem('aurasound_custom_playlists') || '[]');
      addPlaylists(general);

      // 4. Scan all localStorage keys matching aurasound_playlists_* to recover orphaned playlists
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('aurasound_playlists_') && k !== this.getPlaylistsStorageKey() && k !== 'aurasound_playlists_backup') {
          try {
            const extra = JSON.parse(localStorage.getItem(k) || '[]');
            addPlaylists(extra);
          } catch (e) {}
        }
      }
    } catch (e) {
      console.warn('loadPlaylists error:', e);
    }

    const result = Array.from(playlistMap.values());
    return result;
  }

  savePlaylists() {
    try {
      const dataStr = JSON.stringify(this.playlists || []);
      localStorage.setItem(this.getPlaylistsStorageKey(), dataStr);
      localStorage.setItem('aurasound_playlists_backup', dataStr);
      localStorage.setItem('aurasound_custom_playlists', dataStr);
    } catch (e) {
      console.warn('savePlaylists error:', e);
    }
  }

  async syncPlaylistsFromServer() {
    try {
      const userKey = this.getUserKey();
      const localPlaylists = this.loadPlaylists();

      const res = await fetch(`/api/playlists?userId=${encodeURIComponent(userKey)}`, {
        headers: {
          'x-user-email': this.currentUser?.email || '',
          'x-user-id': userKey,
          'x-device-id': userKey
        }
      });
      const data = await res.json();

      if (data.success && Array.isArray(data.playlists)) {
        const serverPlaylists = data.playlists;

        // CRITICAL SELF-HEALING:
        // If server returned 0 playlists but client already has playlists locally (e.g. after Vercel redeployment / cold restart),
        // DO NOT overwrite client storage! Instead, upload client playlists back to server!
        if (serverPlaylists.length === 0 && localPlaylists.length > 0) {
          console.log('[PlaylistSync] Server DB reset on redeploy; self-healing by restoring local playlists to server...');
          this.playlists = localPlaylists;
          this.savePlaylists();
          // Restore to server in the background
          fetch('/api/playlists/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-user-email': this.currentUser?.email || '',
              'x-user-id': userKey,
              'x-device-id': userKey
            },
            body: JSON.stringify({
              userId: userKey,
              userEmail: this.currentUser?.email || '',
              deviceId: userKey,
              playlists: localPlaylists
            })
          }).catch(err => console.warn('[PlaylistSync] Failed to restore to server:', err));
        } else {
          // Merge server playlists and local playlists by ID
          const mergedMap = new Map();
          
          // First add local playlists
          for (const pl of localPlaylists) {
            mergedMap.set(pl.id, pl);
          }

          let localNeedsUpload = false;
          // Merge server playlists
          for (const sPl of serverPlaylists) {
            if (!mergedMap.has(sPl.id)) {
              mergedMap.set(sPl.id, sPl);
            } else {
              const localPl = mergedMap.get(sPl.id);
              const localHasTracks = Array.isArray(localPl.tracks) && localPl.tracks.length > 0;
              const serverHasTracks = Array.isArray(sPl.tracks) && sPl.tracks.length > 0;
              const localCount = localHasTracks ? localPl.tracks.length : (localPl.trackCount || 0);
              const serverCount = serverHasTracks ? sPl.tracks.length : (sPl.trackCount || 0);
              const resolvedTracks = (serverCount >= localCount && serverHasTracks) ? sPl.tracks : (localHasTracks ? localPl.tracks : (sPl.tracks || []));

              mergedMap.set(sPl.id, {
                ...sPl,
                ...localPl,
                tracks: resolvedTracks,
                trackCount: Math.max(localCount, serverCount)
              });
            }
          }

          // Check if any local playlist was missing from server
          for (const pl of localPlaylists) {
            if (!serverPlaylists.some(sp => sp.id === pl.id)) {
              localNeedsUpload = true;
              break;
            }
          }

          this.playlists = Array.from(mergedMap.values());
          this.savePlaylists();

          // If there were local playlists not yet on server, sync them up
          if (localNeedsUpload) {
            fetch('/api/playlists/sync', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-user-email': this.currentUser?.email || '',
                'x-user-id': userKey,
                'x-device-id': userKey
              },
              body: JSON.stringify({
                userId: userKey,
                userEmail: this.currentUser?.email || '',
                deviceId: userKey,
                playlists: this.playlists
              })
            }).catch(err => console.warn('[PlaylistSync] Sync up error:', err));
          }
        }

        if (this.activeTab === 'playlists') {
          if (this.currentPlaylistDetail) {
            this.openPlaylistDetail(this.currentPlaylistDetail.id);
          } else {
            this.renderPlaylists();
          }
        }
      }
    } catch (err) {
      console.warn('Failed to sync playlists with server, preserving local cache:', err);
      if (!this.playlists || this.playlists.length === 0) {
        this.playlists = this.loadPlaylists();
      }
    }
  }

  async importPlaylist(url) {
    const btn = document.getElementById('btn-submit-import');
    const statusText = document.getElementById('import-status-text');
    if (btn) btn.disabled = true;
    const isSpotify = /spotify/i.test(url);
    if (statusText) statusText.textContent = isSpotify
      ? 'Menghubungkan ke Spotify dan mengambil daftar lagu...'
      : 'Menghubungkan ke YouTube Music dan mengambil daftar lagu...';

    try {
      const userKey = this.getUserKey();
      const res = await fetch('/api/playlist/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': this.currentUser?.email || '',
          'x-user-id': userKey,
          'x-device-id': userKey
        },
        body: JSON.stringify({
          url,
          userEmail: this.currentUser?.email || '',
          userId: userKey,
          deviceId: userKey
        })
      });
      const data = await res.json();

      if (!data.success) {
        throw new Error(data.error || 'Gagal mengimpor playlist');
      }

      const importedPl = data.playlist;

      // Update in memory & cache
      this.playlists = this.playlists.filter(p => p.id !== importedPl.id);
      this.playlists.unshift(importedPl);
      this.savePlaylists();
      this.showToast(`Berhasil mengimpor "${importedPl.title}" (${importedPl.tracks.length} lagu)!`, 'success');

      // Invalidate home sections cache so Home immediately renders the new Vinyl Shelf & Supermix
      this.cachedSections = null;

      // Close modal & render
      document.getElementById('modal-import-playlist').classList.remove('active');
      document.getElementById('input-playlist-url').value = '';
      this.switchTab('playlists');
      this.openPlaylistDetail(importedPl.id);
    } catch (err) {
      alert(err.message);
    } finally {
      if (btn) btn.disabled = false;
      if (statusText) statusText.textContent = '';
    }
  }

  async createCustomPlaylist(name) {
    try {
      const userKey = this.getUserKey();
      const res = await fetch('/api/playlists', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': this.currentUser?.email || '',
          'x-user-id': userKey,
          'x-device-id': userKey
        },
        body: JSON.stringify({
          title: name,
          userEmail: this.currentUser?.email || '',
          userId: userKey,
          deviceId: userKey
        })
      });
      const data = await res.json();

      if (data.success && data.playlist) {
        this.playlists.unshift(data.playlist);
        this.savePlaylists();
        const isEn = this.userProfile?.lang === 'en';
        this.showToast(isEn ? `Playlist "${name}" created successfully! 📁` : `Playlist "${name}" berhasil dibuat! 📁`, 'success');

        document.getElementById('modal-create-playlist').classList.remove('active');
        document.getElementById('input-playlist-name').value = '';
        this.renderPlaylists();
      }
    } catch (err) {
      const isEn = this.userProfile?.lang === 'en';
      alert(isEn ? 'Failed to create playlist' : 'Gagal membuat playlist');
    }
  }

  async deletePlaylist(playlistId) {
    const isEn = this.userProfile?.lang === 'en';
    if (!confirm(isEn ? 'Are you sure you want to delete this playlist?' : 'Apakah Anda yakin ingin menghapus playlist ini?')) return;
    try {
      await fetch(`/api/playlists/${playlistId}`, { method: 'DELETE' });
      this.playlists = this.playlists.filter(p => p.id !== playlistId);
      this.savePlaylists();
      this.showToast(isEn ? 'Playlist deleted successfully' : 'Playlist berhasil dihapus', 'info');
      this.closePlaylistDetail();
      this.renderPlaylists();
    } catch (err) {
      console.error(err);
    }
  }

  async removeTrackFromPlaylist(playlistId, trackId) {
    const isEn = this.userProfile?.lang === 'en';
    try {
      const res = await fetch(`/api/playlists/${playlistId}/tracks/${trackId}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success && data.playlist) {
        const idx = this.playlists.findIndex(p => p.id === playlistId);
        if (idx !== -1) this.playlists[idx] = data.playlist;
        this.savePlaylists();
        this.showToast(isEn ? 'Track removed from playlist' : 'Lagu dihapus dari playlist', 'info');
        this.openPlaylistDetail(playlistId);
      }
    } catch (err) {
      console.error(err);
    }
  }

  renderPlaylists() {
    const isEn = this.userProfile?.lang === 'en';
    const container = document.getElementById('custom-playlists-container');
    const detailContainer = document.getElementById('playlist-detail-view');
    if (detailContainer) detailContainer.style.display = 'none';
    if (container) container.style.display = 'grid';

    if (!container) return;

    if (this.playlists.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-icon">📂</div>
          <h3>${isEn ? 'No playlists in your account yet' : 'Belum ada playlist akun Anda'}</h3>
          <p>${isEn ? 'Import playlists from your YouTube Music account or create a new custom playlist with the buttons above.' : 'Impor playlist dari akun YouTube Music Anda atau buat playlist kustom baru dengan tombol di atas.'}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = this.playlists.map(pl => {
      const count = pl.trackCount !== undefined ? pl.trackCount : (pl.tracks?.length || 0);
      const sourceName = pl.isImported
        ? (isEn ? 'YouTube Music Account' : 'Akun YouTube Music')
        : (isEn ? 'Custom Playlist' : 'Playlist Kustom');
      return `
        <div class="music-card" onclick="window.app.openPlaylistDetail('${pl.id}')">
          <div class="card-thumb-wrapper">
            <img src="${pl.thumbnail || '/icons/icon.svg'}" alt="${pl.title}" class="card-thumb" loading="lazy" onerror="this.src='/icons/icon.svg'">
            <div class="card-play-btn" onclick="event.stopPropagation(); window.app.playPlaylist('${pl.id}')" title="${isEn ? 'Play Playlist' : 'Putar Playlist'}">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            </div>
            <span class="card-duration">${count} ${isEn ? 'Songs' : 'Lagu'}</span>
          </div>
          <div class="card-title">${pl.title}</div>
          <div class="card-artist">${sourceName} • ${pl.createdAt}</div>
        </div>
      `;
    }).join('');
  }

  async openPlaylistDetail(playlistId) {
    let pl = this.playlists.find(p => p.id === playlistId);
    if (!pl) return;

    const isEn = this.userProfile?.lang === 'en';
    const gridContainer = document.getElementById('custom-playlists-container');
    const detailContainer = document.getElementById('playlist-detail-view');

    if (gridContainer) gridContainer.style.display = 'none';
    if (detailContainer) {
      detailContainer.style.display = 'block';
      detailContainer.innerHTML = `
        <div class="playlist-detail-header">
          <button class="btn-sidebar-action" onclick="window.app.closePlaylistDetail()" style="width: fit-content; margin-bottom: 16px;">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
            ${isEn ? 'Back to Playlists' : 'Kembali ke Daftar Playlist'}
          </button>
          <div class="playlist-banner">
            <img src="${pl.thumbnail || '/icons/icon.svg'}" alt="${pl.title}" class="playlist-banner-thumb" loading="lazy" onerror="this.src='/icons/icon.svg'">
            <div class="playlist-banner-info">
              <span class="badge ${pl.isImported ? 'badge-yt' : 'badge-suno'}">${pl.isImported ? 'YOUTUBE MUSIC' : (isEn ? 'CUSTOM PLAYLIST' : 'PLAYLIST KUSTOM')}</span>
              <h2 class="playlist-banner-title">${pl.title}</h2>
              <p class="playlist-banner-meta">${pl.trackCount || pl.tracks?.length || 0} ${isEn ? 'songs' : 'lagu'} • ${isEn ? 'Created' : 'Dibuat'}: ${pl.createdAt}</p>
              <div class="playlist-action-btns">
                <button class="btn-generate-ai" onclick="window.app.playPlaylist('${pl.id}', false)" style="width: auto; padding: 10px 22px;">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                  ${isEn ? 'Play All' : 'Putar Semua'}
                </button>
                <button class="btn-sidebar-action" onclick="window.app.playPlaylist('${pl.id}', true)">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>
                  ${isEn ? 'Shuffle' : 'Acak (Shuffle)'}
                </button>
                <button class="btn-sidebar-action" onclick="window.app.downloadAllPlaylist('${pl.id}')">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                  ${isEn ? 'Download All' : 'Download Semua'}
                </button>
                <button class="btn-sidebar-action" onclick="window.app.deletePlaylist('${pl.id}')" style="color: #f87171; border-color: rgba(239, 68, 68, 0.3);">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  ${isEn ? 'Delete Playlist' : 'Hapus Playlist'}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div class="detail-tracklist-toolbar">
          <div class="detail-tracklist-heading">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="var(--primary)" stroke-width="2.2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
            <span id="playlist-tracks-count">${isEn ? 'Tracklist' : 'Daftar Lagu'} (${pl.trackCount || pl.tracks?.length || 0})</span>
          </div>
          <div class="detail-search-bar-wrap">
            <svg class="detail-search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input 
              type="text" 
              id="playlist-search-input" 
              class="detail-search-input" 
              placeholder="${isEn ? 'Search playlist songs or artists...' : 'Cari judul lagu atau artis...'}" 
              value=""
              oninput="window.app.handlePlaylistSearch(this.value)"
              onkeydown="if(event.key==='Escape') window.app.clearPlaylistSearch()"
              autocomplete="off"
              spellcheck="false"
            />
            <button 
              id="playlist-search-clear" 
              class="detail-search-clear" 
              onclick="window.app.clearPlaylistSearch()" 
              title="${isEn ? 'Clear search' : 'Hapus pencarian'}"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
        <div id="playlist-tracks-list" class="track-list">
          ${this.renderLoadingState(isEn ? 'Loading tracklist...' : 'Memuat daftar lagu...', true, 4)}
        </div>
        <div id="playlist-pagination-box"></div>
      `;
    }

    // Fetch full playlist with tracks if not already loaded
    if (!pl.tracks || pl.tracks.length === 0) {
      try {
        const res = await fetch(`/api/playlists/${playlistId}`);
        const data = await res.json();
        if (data.success && data.playlist) {
          pl = data.playlist;
          const idx = this.playlists.findIndex(p => p.id === playlistId);
          if (idx !== -1) this.playlists[idx] = pl;
        }
      } catch (err) {
        console.warn(err);
      }
    }

    this.currentPlaylistDetail = pl;
    this.playlistSearchQuery = '';
    this.playlistCurrentPage = 1;
    this.renderPaginatedPlaylistTracks(1);
  }

  renderPaginatedPlaylistTracks(page = 1) {
    if (!this.currentPlaylistDetail) return;
    const isEn = this.userProfile?.lang === 'en';
    const pl = this.currentPlaylistDetail;
    const allTracks = pl.tracks || [];
    const query = (this.playlistSearchQuery || '').trim().toLowerCase();

    let tracks = allTracks;
    if (query) {
      const terms = query.split(/\s+/).filter(Boolean);
      tracks = allTracks.filter(t => {
        const text = `${t.title || ''} ${t.artist || ''}`.toLowerCase();
        return terms.every(term => text.includes(term));
      });
    }

    const listContainer = document.getElementById('playlist-tracks-list');
    const paginationContainer = document.getElementById('playlist-pagination-box');
    const countEl = document.getElementById('playlist-tracks-count');

    if (countEl) {
      if (query) {
        countEl.textContent = isEn
          ? `Tracks (${tracks.length} of ${allTracks.length})`
          : `Daftar Lagu (${tracks.length} dari ${allTracks.length})`;
      } else {
        countEl.textContent = isEn
          ? `Tracks (${allTracks.length})`
          : `Daftar Lagu (${allTracks.length})`;
      }
    }

    if (!listContainer) return;

    if (allTracks.length === 0) {
      listContainer.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🎵</div>
          <h3>${isEn ? 'This playlist is empty' : 'Playlist ini masih kosong'}</h3>
          <p>${isEn ? 'Search songs on Home or Search tab, then click "+" to add songs here.' : 'Cari lagu di tab Beranda atau Pencarian, lalu klik tombol "+" untuk memasukkan lagu ke sini.'}</p>
        </div>
      `;
      if (paginationContainer) paginationContainer.innerHTML = '';
      return;
    }

    if (tracks.length === 0) {
      listContainer.innerHTML = `
        <div class="empty-state" style="padding: 40px 16px;">
          <div class="empty-icon" style="font-size: 2.2rem;">🔍</div>
          <h3 style="font-size: 1.1rem; margin-top: 8px;">${isEn ? 'No songs match your search' : 'Tidak ada lagu yang cocok'}</h3>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin: 6px 0 16px;">
            ${isEn ? `No songs in this playlist match "${this.escapeHtml(this.playlistSearchQuery)}"` : `Tidak ditemukan lagu dengan kata kunci "${this.escapeHtml(this.playlistSearchQuery)}" di playlist ini`}
          </p>
          <button class="btn-sidebar-action" onclick="window.app.clearPlaylistSearch()" style="width: auto; margin: 0 auto; padding: 8px 20px; font-size: 0.82rem;">
            ${isEn ? 'Reset Search' : 'Reset Pencarian'}
          </button>
        </div>
      `;
      if (paginationContainer) paginationContainer.innerHTML = '';
      return;
    }

    const pageSize = this.playlistPageSize || 10;
    const totalPages = Math.ceil(tracks.length / pageSize);
    const currentPage = Math.max(1, Math.min(page, totalPages));
    this.playlistCurrentPage = currentPage;

    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, tracks.length);
    const pageTracks = tracks.slice(startIndex, endIndex);

    const listKey = 'pl-' + pl.id;
    this.registerTrackList(listKey, tracks);

    listContainer.innerHTML = pageTracks.map((track, idx) => {
      const realIndex = startIndex + idx;
      const isCurrent = this.currentTrack && this.currentTrack.id === track.id;
      return `
        <div class="track-row ${isCurrent ? 'active' : ''}" data-track-id="${track.id}" onclick="window.app.playFromRegistry('${listKey}', ${realIndex})">
          <span class="track-number">${isCurrent ? '▶' : realIndex + 1}</span>
          <img src="${track.thumbnail}" alt="${track.title}" class="track-row-thumb" loading="lazy" onerror="this.src='/icons/icon.svg'">
          <div class="track-row-details">
            <div class="track-row-title">${track.title}</div>
            <div class="track-row-artist">${this.renderArtistLinks(track.artist)}</div>
          </div>
          <span class="track-row-duration">${track.duration}</span>
          <div class="track-row-actions" onclick="event.stopPropagation()">
            <button class="icon-btn row-fav-btn" onclick="window.app.toggleFavoriteFromRegistry('${listKey}', ${realIndex})" title="${isEn ? 'Like' : 'Suka'}">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="${this.isFavorited(track.id) ? '#10b981' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
            </button>
            <button class="icon-btn" onclick="window.app.promptAddToPlaylistFromRegistry('${listKey}', ${realIndex})" title="${isEn ? 'Add to Playlist' : 'Tambah ke Playlist'}">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
            </button>
            <button class="icon-btn" onclick="window.app.removeTrackFromPlaylist('${pl.id}', '${track.id}')" title="${isEn ? 'Remove from Playlist' : 'Hapus dari Playlist'}" style="color: #f87171;">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');

    // Pagination controls
    if (paginationContainer) {
      if (totalPages <= 1) {
        paginationContainer.innerHTML = '';
        return;
      }

      let pageButtonsHtml = `
        <button class="pagination-btn" ${currentPage === 1 ? 'disabled' : ''} onclick="window.app.goToPlaylistPage(${currentPage - 1})">
          ${isEn ? '‹ Prev' : '‹ Sebelumnya'}
        </button>
      `;

      const pagesToShow = [];
      if (totalPages <= 7) {
        for (let i = 1; i <= totalPages; i++) pagesToShow.push(i);
      } else {
        pagesToShow.push(1);
        if (currentPage > 3) pagesToShow.push('...');
        
        const start = Math.max(2, currentPage - 1);
        const end = Math.min(totalPages - 1, currentPage + 1);
        for (let i = start; i <= end; i++) pagesToShow.push(i);
        
        if (currentPage < totalPages - 2) pagesToShow.push('...');
        pagesToShow.push(totalPages);
      }

      pagesToShow.forEach(p => {
        if (p === '...') {
          pageButtonsHtml += `<span class="pagination-ellipsis">...</span>`;
        } else {
          pageButtonsHtml += `
            <button class="pagination-btn ${p === currentPage ? 'active' : ''}" onclick="window.app.goToPlaylistPage(${p})">
              ${p}
            </button>
          `;
        }
      });

      pageButtonsHtml += `
        <button class="pagination-btn" ${currentPage === totalPages ? 'disabled' : ''} onclick="window.app.goToPlaylistPage(${currentPage + 1})">
          ${isEn ? 'Next ›' : 'Berikutnya ›'}
        </button>
      `;

      paginationContainer.innerHTML = `
        <div class="pagination-wrapper">
          <div class="pagination-info">
            ${isEn
              ? `Showing <strong>${startIndex + 1} - ${endIndex}</strong> of <strong>${tracks.length}</strong> songs (Page ${currentPage} / ${totalPages})`
              : `Menampilkan <strong>${startIndex + 1} - ${endIndex}</strong> dari <strong>${tracks.length}</strong> lagu (Halaman ${currentPage} / ${totalPages})`}
          </div>
          <div class="pagination-controls">
            ${pageButtonsHtml}
            ${totalPages > 5 ? `
              <div class="pagination-jump">
                <span>${isEn ? 'Go to:' : 'Ke hal:'}</span>
                <select class="pagination-select" onchange="window.app.goToPlaylistPage(parseInt(this.value))">
                  ${Array.from({ length: totalPages }, (_, i) => i + 1).map(p => `
                    <option value="${p}" ${p === currentPage ? 'selected' : ''}>${p}</option>
                  `).join('')}
                </select>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }
  }

  goToPlaylistPage(page) {
    this.renderPaginatedPlaylistTracks(page);
    const el = document.getElementById('playlist-tracks-list');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  handlePlaylistSearch(value) {
    this.playlistSearchQuery = value || '';
    const clearBtn = document.getElementById('playlist-search-clear');
    if (clearBtn) {
      if (this.playlistSearchQuery.trim()) {
        clearBtn.classList.add('active');
      } else {
        clearBtn.classList.remove('active');
      }
    }
    this.playlistCurrentPage = 1;
    this.renderPaginatedPlaylistTracks(1);
  }

  clearPlaylistSearch() {
    this.playlistSearchQuery = '';
    const input = document.getElementById('playlist-search-input');
    if (input) {
      input.value = '';
      input.focus();
    }
    const clearBtn = document.getElementById('playlist-search-clear');
    if (clearBtn) clearBtn.classList.remove('active');
    this.playlistCurrentPage = 1;
    this.renderPaginatedPlaylistTracks(1);
  }

  handleAlbumSearch(value) {
    this.albumSearchQuery = value || '';
    const clearBtn = document.getElementById('album-search-clear');
    if (clearBtn) {
      if (this.albumSearchQuery.trim()) {
        clearBtn.classList.add('active');
      } else {
        clearBtn.classList.remove('active');
      }
    }
    this.albumCurrentPage = 1;
    this.renderPaginatedAlbumTracks(1);
  }

  clearAlbumSearch() {
    this.albumSearchQuery = '';
    const input = document.getElementById('album-search-input');
    if (input) {
      input.value = '';
      input.focus();
    }
    const clearBtn = document.getElementById('album-search-clear');
    if (clearBtn) clearBtn.classList.remove('active');
    this.albumCurrentPage = 1;
    this.renderPaginatedAlbumTracks(1);
  }

  closePlaylistDetail() {
    this.currentPlaylistDetail = null;
    this.playlistSearchQuery = '';
    const gridContainer = document.getElementById('custom-playlists-container');
    const detailContainer = document.getElementById('playlist-detail-view');
    if (detailContainer) detailContainer.style.display = 'none';
    if (gridContainer) gridContainer.style.display = 'grid';
  }

  playPlaylist(playlistId, shuffle = false) {
    const isEn = this.userProfile?.lang === 'en';
    const pl = this.playlists.find(p => p.id === playlistId);
    if (!pl || pl.tracks.length === 0) {
      this.showToast(isEn ? 'Playlist is empty!' : 'Playlist kosong!', 'warning');
      return;
    }

    let tracks = [...pl.tracks];
    if (shuffle) {
      tracks = tracks.sort(() => Math.random() - 0.5);
    }

    this.playTrackList(tracks, 0);
    this.showToast(isEn ? `Playing playlist: "${pl.title}"` : `Memutar playlist: "${pl.title}"`, 'success');
  }

  promptAddToPlaylist(track) {
    this.trackToAddToPlaylist = track;
    const isEn = this.userProfile?.lang === 'en';
    const modal = document.getElementById('modal-add-to-playlist');
    const listEl = document.getElementById('modal-playlist-options');

    if (!modal || !listEl) return;

    if (this.playlists.length === 0) {
      listEl.innerHTML = `
        <p style="color: var(--text-muted); font-size: 0.9rem; margin-bottom: 14px;">${isEn ? 'You do not have any playlists yet. Create one first!' : 'Anda belum memiliki playlist. Buat terlebih dahulu!'}</p>
        <button class="btn-generate-ai" onclick="document.getElementById('modal-add-to-playlist').classList.remove('active'); document.getElementById('modal-create-playlist').classList.add('active')">
          ${isEn ? '+ Create New Playlist' : '+ Buat Playlist Baru'}
        </button>
      `;
    } else {
      listEl.innerHTML = this.playlists.map(pl => `
        <div class="playlist-select-item" onclick="window.app.confirmAddTrackToPlaylist('${pl.id}')">
          <div style="font-weight: 700; color: #fff;">${pl.title}</div>
          <div style="font-size: 0.78rem; color: var(--text-muted);">${pl.tracks.length} ${isEn ? 'songs' : 'lagu'}</div>
        </div>
      `).join('');
    }

    modal.classList.add('active');
  }

  async confirmAddTrackToPlaylist(playlistId) {
    if (!this.trackToAddToPlaylist) return;
    const isEn = this.userProfile?.lang === 'en';
    try {
      const res = await fetch(`/api/playlists/${playlistId}/tracks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track: this.trackToAddToPlaylist })
      });
      const data = await res.json();
      if (data.success && data.playlist) {
        const idx = this.playlists.findIndex(p => p.id === playlistId);
        if (idx !== -1) this.playlists[idx] = data.playlist;
        this.savePlaylists();
        this.showToast(isEn ? `Added to "${data.playlist.title}"! 🎵` : `Ditambahkan ke "${data.playlist.title}"! 🎵`, 'success');
      }
    } catch (err) {
      console.error(err);
    }
    document.getElementById('modal-add-to-playlist').classList.remove('active');
    this.trackToAddToPlaylist = null;
  }

  // Favorites management
  getFavsStorageKey() {
    return 'aurasound_favs_' + this.getUserKey();
  }

  loadFavorites() {
    try {
      const scoped = JSON.parse(localStorage.getItem(this.getFavsStorageKey()));
      if (Array.isArray(scoped) && scoped.length > 0) return scoped;
      const backup = JSON.parse(localStorage.getItem('aurasound_favorites_backup'));
      if (Array.isArray(backup) && backup.length > 0) return backup;
      const general = JSON.parse(localStorage.getItem('aurasound_favs'));
      if (Array.isArray(general) && general.length > 0) return general;
      if (this.currentUser && Array.isArray(this.currentUser.favorites) && this.currentUser.favorites.length > 0) {
        return this.currentUser.favorites;
      }
      return [];
    } catch (e) {
      return [];
    }
  }

  isFavorited(trackId) {
    return this.favorites.some(f => f.id === trackId);
  }

  toggleFavorite(track, event = null) {
    const isEn = this.userProfile?.lang === 'en';
    const isNowFav = !this.isFavorited(track.id);
    if (!isNowFav) {
      this.favorites = this.favorites.filter(f => f.id !== track.id);
      this.showToast(isEn ? 'Removed from Liked Songs' : 'Dihapus dari Favorit', 'info');
      if (window.tasteEngine) window.tasteEngine.recordLike(track, false);
    } else {
      this.favorites.unshift(track);
      this.showToast(isEn ? 'Added to Liked Songs ❤️' : 'Ditambahkan ke Favorit ❤️', 'success');
      if (window.tasteEngine) window.tasteEngine.recordLike(track, true);

      // Trigger vibrant Heart Particle Burst explosion
      let burstX = window.innerWidth / 2;
      let burstY = window.innerHeight / 2;
      if (event && event.clientX) {
        burstX = event.clientX;
        burstY = event.clientY;
      } else {
        const favBtn = document.getElementById('player-fav-btn');
        if (favBtn) {
          const rect = favBtn.getBoundingClientRect();
          burstX = rect.left + rect.width / 2;
          burstY = rect.top + rect.height / 2;
        }
      }
      this.spawnHeartBurst(burstX, burstY);
    }
    localStorage.setItem(this.getFavsStorageKey(), JSON.stringify(this.favorites));
    this.updateFavButtonState();

    // Persist to Server Database
    try {
      const userKey = this.getUserKey();
      fetch('/api/user/favorites/toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': this.currentUser?.email || '',
          'x-user-id': userKey,
          'x-device-id': userKey
        },
        body: JSON.stringify({ track, userKey })
      }).catch(err => console.warn('Sync favorite to DB warning:', err));
    } catch (e) {}

    // Dynamically sync all favorite heart buttons in active lists with pop animation
    document.querySelectorAll(`[data-fav-track-id="${track.id}"]`).forEach(btn => {
      btn.classList.toggle('active', isNowFav);
      btn.classList.add('heart-pop-anim');
      setTimeout(() => btn.classList.remove('heart-pop-anim'), 600);
      const svg = btn.querySelector('svg');
      if (svg) {
        svg.setAttribute('fill', isNowFav ? '#10b981' : 'none');
        svg.setAttribute('stroke', isNowFav ? '#10b981' : 'currentColor');
      }
    });

    // Also sync cinema favorite button if currently shown
    if (this.cinemaBtnFav && this.currentTrack?.id === track.id) {
      this.cinemaBtnFav.classList.toggle('active', isNowFav);
      const cSvg = this.cinemaBtnFav.querySelector('svg');
      if (cSvg) {
        cSvg.setAttribute('fill', isNowFav ? '#10b981' : 'none');
        cSvg.setAttribute('stroke', isNowFav ? '#10b981' : 'currentColor');
      }
    }

    // Dynamically synchronize all favorite badges, counts, and views across the app
    this.syncFavoritesCountAndViews();
  }

  updateFavButtonState() {
    const favBtn = document.getElementById('player-fav-btn');
    if (!favBtn || !this.currentTrack) return;
    const isFav = this.isFavorited(this.currentTrack.id);
    favBtn.classList.toggle('active', isFav);
    const svg = favBtn.querySelector('svg');
    if (svg) {
      svg.setAttribute('fill', isFav ? '#10b981' : 'none');
      svg.setAttribute('stroke', isFav ? '#10b981' : 'currentColor');
    }

    // Sync cinema fav button
    if (this.cinemaBtnFav) {
      this.cinemaBtnFav.classList.toggle('active', isFav);
      const cSvg = this.cinemaBtnFav.querySelector('svg');
      if (cSvg) {
        cSvg.setAttribute('fill', isFav ? '#10b981' : 'none');
        cSvg.setAttribute('stroke', isFav ? '#10b981' : 'currentColor');
      }
    }

    this.syncCurrentTrackDownloadButtons();
    this.syncDynamicIsland(true);
  }

  // ==========================================
  // OFFLINE MODE UI, DOWNLOADS & NETWORK FLOW
  // ==========================================
  renderDownloadBtnInner(trackId) {
    if (window.offlineStorage && trackId) {
      if (window.offlineStorage.isDownloading(trackId)) {
        const pct = window.offlineStorage.getDownloadProgress(trackId);
        return `<span class="dl-pct-label">${pct > 0 ? pct + '%' : '…'}</span>`;
      }
      if (window.offlineStorage.isDownloaded(trackId)) {
        return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" fill="rgba(16,185,129,0.16)" stroke="#10b981"/><polyline points="8.5 12.5 11 15 16 9.5"/></svg>`;
      }
    }
    return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
  }

  syncDownloadButtonForTrack(trackId) {
    if (!trackId) return;
    const isDownloaded = Boolean(window.offlineStorage?.isDownloaded(trackId));
    const isDownloading = Boolean(window.offlineStorage?.isDownloading(trackId));
    const safeSel = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') ? CSS.escape(trackId) : trackId;
    document.querySelectorAll(`[data-download-track-id="${safeSel}"]`).forEach(btn => {
      btn.classList.toggle('is-downloaded', isDownloaded);
      btn.classList.toggle('is-downloading', isDownloading);
      btn.innerHTML = this.renderDownloadBtnInner(trackId);
      btn.title = isDownloading
        ? 'Sedang mengunduh...'
        : (isDownloaded ? 'Tersimpan Offline (klik untuk hapus)' : 'Download untuk Offline');
    });
    if (this.currentTrack && this.currentTrack.id === trackId) {
      this.syncCurrentTrackDownloadButtons();
    }
  }

  syncCurrentTrackDownloadButtons() {
    const tid = this.currentTrack?.id || '';
    const isDownloaded = Boolean(tid && window.offlineStorage?.isDownloaded(tid));
    const isDownloading = Boolean(tid && window.offlineStorage?.isDownloading(tid));
    ['btn-player-download', 'cinema-btn-download'].forEach(elId => {
      const btn = document.getElementById(elId);
      if (!btn) return;
      btn.classList.toggle('is-downloaded', isDownloaded);
      btn.classList.toggle('is-downloading', isDownloading);
      btn.innerHTML = this.renderDownloadBtnInner(tid);
      btn.title = isDownloading
        ? 'Sedang mengunduh...'
        : (isDownloaded ? 'Tersimpan Offline (klik untuk hapus)' : 'Download untuk Offline');
    });
  }

  syncAllDownloadButtons() {
    document.querySelectorAll('[data-download-track-id]').forEach(btn => {
      const tid = btn.getAttribute('data-download-track-id');
      if (tid) {
        const isDownloaded = Boolean(window.offlineStorage?.isDownloaded(tid));
        const isDownloading = Boolean(window.offlineStorage?.isDownloading(tid));
        btn.classList.toggle('is-downloaded', isDownloaded);
        btn.classList.toggle('is-downloading', isDownloading);
        btn.innerHTML = this.renderDownloadBtnInner(tid);
      }
    });
    this.syncCurrentTrackDownloadButtons();
  }

  updateOfflineBadges() {
    const count = window.offlineStorage ? window.offlineStorage.getStats().count : 0;
    ['sidebar-offline-badge', 'mobile-offline-badge'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = count > 99 ? '99+' : String(count);
      el.style.display = count > 0 ? 'inline-flex' : 'none';
    });
  }

  handleDownloadFromRegistry(listKey, idx) {
    const list = this.trackListRegistry?.[listKey];
    if (!Array.isArray(list) || !list[idx]) return;
    this.handleTrackDownloadClick(list[idx]);
  }

  async handleTrackDownloadClick(track) {
    if (!track || !track.id || !window.offlineStorage) return;
    if (window.offlineStorage.isDownloading(track.id)) {
      this.showToast('Lagu sedang diunduh...', 'info');
      return;
    }
    if (window.offlineStorage.isDownloaded(track.id)) {
      await this.deleteOfflineTrackWithConfirm(track.id, track.title);
      return;
    }
    if (!window.offlineStorage.isDeviceOnline()) {
      this.showToast('Sambungkan internet untuk mengunduh lagu.', 'warning');
      return;
    }
    try {
      this.showToast(`Mengunduh "${track.title}" untuk offline...`, 'info');
      await window.offlineStorage.downloadTrack(track);
      this.showToast(`"${track.title}" tersimpan untuk Offline!`, 'success');
    } catch (err) {
      this.showToast(`Gagal mengunduh: ${err?.message || 'Coba lagi'}`, 'error');
    }
  }

  async deleteOfflineTrackWithConfirm(trackId, title = '') {
    const label = title || window.offlineStorage?.getTrackMeta(trackId)?.title || 'lagu ini';
    if (!confirm(`Hapus "${label}" dari penyimpanan Offline?`)) return;
    const ok = await window.offlineStorage.deleteTrack(trackId);
    if (ok) {
      this.showToast(`"${label}" dihapus dari Offline.`, 'info');
      if (this.activeTab === 'offline') this.renderOfflineView();
    }
  }

  async downloadAllFavorites() {
    if (!this.favorites || this.favorites.length === 0) {
      this.showToast('Belum ada lagu favorit.', 'info');
      return;
    }
    if (!navigator.onLine) {
      this.showToast('Sambungkan internet untuk mengunduh lagu.', 'warning');
      return;
    }
    const pending = this.favorites.filter(t => t && t.id && !window.offlineStorage?.isDownloaded(t.id));
    if (pending.length === 0) {
      this.showToast('Semua lagu favorit sudah tersimpan offline!', 'success');
      return;
    }
    this.showToast(`Mengunduh ${pending.length} lagu favorit secara berurutan...`, 'info');
    const res = await window.offlineStorage.downloadQueue(pending);
    this.showToast(`Selesai: ${res.completed} berhasil${res.failed ? `, ${res.failed} gagal` : ''}.`, res.failed ? 'warning' : 'success');
  }

  async downloadAllPlaylist(playlistId) {
    const pl = (this.playlists || []).find(p => p.id === playlistId) || (this.currentPlaylistDetail?.id === playlistId ? this.currentPlaylistDetail : null);
    const tracks = pl?.tracks || [];
    if (tracks.length === 0) {
      this.showToast('Playlist kosong.', 'info');
      return;
    }
    if (!navigator.onLine) {
      this.showToast('Sambungkan internet untuk mengunduh lagu.', 'warning');
      return;
    }
    const pending = tracks.filter(t => t && t.id && !window.offlineStorage?.isDownloaded(t.id));
    if (pending.length === 0) {
      this.showToast('Semua lagu di playlist ini sudah tersimpan offline!', 'success');
      return;
    }
    this.showToast(`Mengunduh ${pending.length} lagu dari "${pl.title}" secara berurutan...`, 'info');
    const res = await window.offlineStorage.downloadQueue(pending);
    this.showToast(`Selesai: ${res.completed} berhasil${res.failed ? `, ${res.failed} gagal` : ''}.`, res.failed ? 'warning' : 'success');
  }

  renderOfflineView() {
    if (!window.offlineStorage) return;
    const stats = window.offlineStorage.getStats();
    const folderInfo = window.offlineStorage.getFolderInfo();
    const statsEl = document.getElementById('offline-stats-text');
    if (statsEl) {
      statsEl.textContent = `${stats.count} lagu tersimpan • ${stats.totalMb} MB`;
    }

    const folderRow = document.getElementById('offline-folder-row');
    const folderPathEl = document.getElementById('offline-folder-path');
    const chooseBtn = document.getElementById('btn-offline-choose-folder');
    const resetBtn = document.getElementById('btn-offline-reset-folder');
    const openBtn = document.getElementById('btn-offline-open-folder');

    if (window.offlineStorage.canChooseFolder()) {
      if (folderRow) folderRow.style.display = 'inline-flex';
      if (folderPathEl) folderPathEl.textContent = folderInfo.label || folderInfo.folder || 'Default';
      if (chooseBtn) chooseBtn.style.display = 'inline-flex';
      if (resetBtn) resetBtn.style.display = folderInfo.isDefault ? 'none' : 'inline-flex';
    } else {
      if (folderRow) folderRow.style.display = 'inline-flex';
      if (folderPathEl) folderPathEl.textContent = 'Penyimpanan Browser (Offline)';
      if (chooseBtn) chooseBtn.style.display = 'none';
      if (resetBtn) resetBtn.style.display = 'none';
    }
    if (openBtn) openBtn.style.display = window.offlineStorage.canOpenFolder() ? 'inline-flex' : 'none';

    const query = (this._offlineSearchQuery || '').trim().toLowerCase();
    const allTracks = window.offlineStorage.getTracks();
    const filtered = query
      ? allTracks.filter(t => (t.title || '').toLowerCase().includes(query) || (t.artist || '').toLowerCase().includes(query))
      : allTracks;

    const container = document.getElementById('offline-tracks-container');
    if (!container) return;

    if (allTracks.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📥</div>
          <h3>Belum ada lagu offline</h3>
          <p>Tekan ikon download (⬇) pada lagu mana pun untuk menyimpan audio, cover, dan lirik agar bisa diputar tanpa internet.</p>
          <button type="button" class="btn-generate-ai" style="width:auto; padding:10px 22px; margin-top:14px;" onclick="window.app.switchTab('home')">Jelajahi Lagu</button>
        </div>
      `;
      return;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🔍</div>
          <h3>Tidak ada lagu offline yang cocok</h3>
          <p>Tidak ditemukan hasil untuk "${query}".</p>
        </div>
      `;
      return;
    }

    this.renderTrackList(filtered, container, { listKey: 'offline', isOfflineList: true });
  }

  filterOfflineTracks(query) {
    this._offlineSearchQuery = String(query || '');
    this.renderOfflineView();
  }

  playAllOffline(shuffle = false) {
    const tracks = window.offlineStorage ? window.offlineStorage.getTracks() : [];
    if (tracks.length === 0) {
      this.showToast('Belum ada lagu offline untuk diputar.', 'info');
      return;
    }
    const list = shuffle ? [...tracks].sort(() => Math.random() - 0.5) : tracks;
    this.queue = list;
    this.queueIndex = 0;
    this.queueMode = 'collection';
    this.playTrack(list[0]);
  }

  async chooseOfflineFolder() {
    if (!window.offlineStorage) return;
    const res = await window.offlineStorage.chooseFolder();
    if (res && !res.pending && res.ok && !res.canceled) {
      this.showToast(`Folder simpan diubah ke: ${res.folder}`, 'success');
      this.renderOfflineView();
    } else if (res && res.error) {
      this.showToast(res.error, 'error');
    }
  }

  async resetOfflineFolder() {
    if (!window.offlineStorage) return;
    const res = await window.offlineStorage.resetFolder();
    if (res && res.ok) {
      this.showToast('Lokasi simpan dikembalikan ke folder default.', 'success');
      this.renderOfflineView();
    }
  }

  async openOfflineFolder() {
    if (!window.offlineStorage) return;
    const res = await window.offlineStorage.openFolder();
    if (res && !res.ok && res.error) {
      this.showToast(res.error, 'error');
    }
  }

  async clearAllOfflineTracks() {
    const stats = window.offlineStorage ? window.offlineStorage.getStats() : { count: 0 };
    if (stats.count === 0) return;
    if (!confirm(`Hapus semua ${stats.count} lagu offline (${stats.totalMb} MB)?`)) return;
    await window.offlineStorage.deleteAll();
    this.showToast('Semua lagu offline telah dihapus.', 'info');
    this.renderOfflineView();
  }

  renderOfflineFallbackInContainer(containerId, titleText) {
    const container = document.getElementById(containerId);
    if (!container) return;
    if (container.children && container.children.length > 0 && !container.querySelector('.loading-spinner')) return;
    container.innerHTML = `
      <div class="empty-state offline-fallback-card">
        <div class="empty-icon">📡</div>
        <h3>${titleText || 'Sedang Mode Offline'}</h3>
        <p>Sambungkan internet untuk memuat konten online, atau putar lagu yang sudah Anda unduh di Tab Offline.</p>
        <button type="button" class="btn-generate-ai" style="width:auto; padding:10px 22px; margin-top:14px;" onclick="window.app.switchTab('offline')">Buka Lagu Offline</button>
      </div>
    `;
  }

  setupOfflineNetworkHandling() {
    const banner = document.getElementById('offline-mode-banner');
    const applyNetworkUI = (online, autoSwitch = false) => {
      if (banner) {
        banner.style.display = online ? 'none' : 'flex';
      }
      document.body.classList.toggle('app-is-offline', !online);
      if (!online && autoSwitch && this.activeTab !== 'offline') {
        this.switchTab('offline');
      }
      if (online && this.activeTab === 'home') {
        const homeEl = document.getElementById('ytm-home-content');
        if (homeEl && homeEl.querySelector('.offline-fallback-card')) {
          this.loadYTMHome('all');
        }
      }
    };

    window.addEventListener('aurasound-offline-updated', () => {
      this.updateOfflineBadges();
      this.syncAllDownloadButtons();
      if (this.activeTab === 'offline') {
        this.renderOfflineView();
      }
    });

    window.addEventListener('aurasound-offline-progress', (e) => {
      const tid = e.detail?.trackId;
      if (tid) this.syncDownloadButtonForTrack(tid);
    });

    window.addEventListener('offline', () => {
      applyNetworkUI(false, false);
      this.showToast('Koneksi terputus — beralih ke Mode Offline.', 'warning');
    });

    window.addEventListener('online', () => {
      applyNetworkUI(true, false);
      this.showToast('Koneksi kembali online!', 'success');
      // NOTE: Intentionally do NOT call Suno refresh here (stays strictly on-demand!)
    });

    const isInitiallyOnline = window.offlineStorage ? window.offlineStorage.isDeviceOnline() : (navigator.onLine !== false);
    this.updateOfflineBadges();
    if (!isInitiallyOnline) {
      applyNetworkUI(false, true);
    }
  }

  renderFavorites() {
    const isEn = this.userProfile?.lang === 'en';
    const container = document.getElementById('favorites-list');
    if (!container) return;

    if (this.favorites.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">❤️</div>
          <h3>${isEn ? 'No liked songs yet' : 'Belum ada lagu favorit'}</h3>
          <p>${isEn ? 'Click the heart button on songs you like to collect them here.' : 'Klik tombol hati pada lagu yang Anda sukai untuk mengumpulkannya di sini.'}</p>
        </div>
      `;
      return;
    }

    this.renderTrackList(this.favorites, container, { listKey: 'favorites' });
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

      navigator.mediaSession.setActionHandler('play', () => this.togglePlay());
      navigator.mediaSession.setActionHandler('pause', () => this.togglePlay());
      navigator.mediaSession.setActionHandler('previoustrack', () => this.playPrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.playNext());
    }

    if (window.AuraSoundAndroid) {
      const cur = (this.currentAudioMode === 'native' && this.nativeAudio) ? this.nativeAudio.currentTime : (window.ytPlayer ? window.ytPlayer.getCurrentTime() : 0);
      const dur = (this.currentAudioMode === 'native' && this.nativeAudio) ? this.nativeAudio.duration : (window.ytPlayer && window.ytPlayer.player && window.ytPlayer.player.getDuration ? window.ytPlayer.player.getDuration() : 0);
      if (typeof window.AuraSoundAndroid.updatePlaybackStateWithProgress === 'function') {
        window.AuraSoundAndroid.updatePlaybackStateWithProgress(
          track.title || 'AuraSound Music',
          track.artist || 'AuraSound',
          track.thumbnail || '',
          Boolean(this.isPlaying),
          Math.round((cur || 0) * 1000),
          Math.round((dur || 0) * 1000)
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

    this.syncLyricsToMediaNotification();
  }

  formatSmart2LineLyrics(displayLyric, rawText, rawRomaji, line, currentSecs) {
    const songTitle = this.currentTrack?.title || 'AuraSound Music';
    const artistName = this.currentTrack?.artist || 'AuraSound';

    const getVisualLen = (str) => {
      let l = 0;
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        if ((c >= 0x2E80 && c <= 0x9FFF) || (c >= 0xAC00 && c <= 0xD7AF) || (c >= 0x3040 && c <= 0x30FF)) {
          l += 1.7;
        } else {
          l += 1;
        }
      }
      return l;
    };

    const textToFormat = (displayLyric || '').trim();
    if (!textToFormat) return null;

    const vLen = getVisualLen(textToFormat);

    // Case 1: Short lyric (fits comfortably on Line 1, max ~23 visual length without truncation)
    if (vLen <= 23) {
      let sub = '';
      if (rawRomaji && rawText && rawRomaji !== rawText) {
        sub = rawText + (songTitle ? ' • ' + songTitle : '');
      } else {
        sub = songTitle + (artistName ? ' • ' + artistName : '');
      }
      return { main: textToFormat, sub };
    }

    // Case 2: Longer lyric - Smart phrase wrap into Line 1 and Line 2
    if (textToFormat.includes(' ')) {
      const words = textToFormat.split(/\s+/);
      const lineStart = line?.time || 0;
      const lineEnd = line?.endTime || (lineStart + 4.5);
      const lineDur = Math.max(1.5, lineEnd - lineStart);
      const progress = (typeof currentSecs === 'number' && currentSecs > lineStart)
        ? Math.min(1.0, (currentSecs - lineStart) / lineDur)
        : 0;

      // Group words into natural phrases: Line 1 target ~22 visual length, Line 2 target ~36 visual length
      const phrases = [];
      let currentPhrase = '';

      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const candidate = currentPhrase ? (currentPhrase + ' ' + w) : w;
        const targetLimit = phrases.length === 0 ? 22 : 36;

        if (getVisualLen(candidate) <= targetLimit) {
          currentPhrase = candidate;
        } else {
          if (currentPhrase) phrases.push(currentPhrase);
          currentPhrase = w;
        }
      }
      if (currentPhrase) phrases.push(currentPhrase);

      if (phrases.length <= 2) {
        return {
          main: phrases[0] || textToFormat,
          sub: phrases[1] || ''
        };
      } else {
        // Multi-phrase (> 2 chunks, e.g. long rap or fast verse)
        // If progress > 0.45, slide to show phrase 2 and phrase 3
        if (progress > 0.45 && phrases.length >= 3) {
          return {
            main: phrases[1],
            sub: phrases.slice(2).join(' ')
          };
        } else {
          return {
            main: phrases[0],
            sub: phrases.slice(1).join(' ')
          };
        }
      }
    } else {
      // CJK text without spaces (continuous Hanzi / Kana)
      // Split at ~12-13 characters
      const cutIdx = Math.min(13, Math.floor(textToFormat.length / 2));
      const p1 = textToFormat.slice(0, cutIdx);
      const p2 = textToFormat.slice(cutIdx);
      return { main: p1, sub: p2 };
    }
  }

  getCurrentLyricInfo(currentSecs) {
    if (!this.currentLyricsData || this.currentLyricsData.length === 0 || this.activeLyricIdx < 0) {
      return null;
    }
    const line = this.currentLyricsData[this.activeLyricIdx];
    if (!line || !line.text || !line.text.trim()) return null;

    const rawText = line.text.trim();
    const rawRomaji = (line.romaji && line.romaji.trim() && line.romaji.trim() !== rawText) ? line.romaji.trim() : null;
    const displayLyric = rawRomaji || rawText;

    const curSec = (typeof currentSecs === 'number') ? currentSecs : (this.getCurrentPlaybackTime() || 0);
    const formatted = this.formatSmart2LineLyrics(displayLyric, rawText, rawRomaji, line, curSec);
    if (!formatted) return null;

    return {
      main: formatted.main,
      sub: formatted.sub,
      rawText,
      rawRomaji
    };
  }

  syncLyricsToMediaNotification(currentSecs) {
    const tr = this.currentTrack || {};
    const songTitle = tr.title || 'AuraSound Music';
    const artistName = tr.artist || 'AuraSound';
    const isPlaying = Boolean(this.isPlaying);

    let lyricMain = '';
    let lyricSub = '';

    if (isPlaying) {
      const info = this.getCurrentLyricInfo(currentSecs);
      if (info) {
        lyricMain = info.main;
        lyricSub = info.sub;
      }
    }

    // 1. Android Native Bridge
    if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.updatePlaybackLyric === 'function') {
      window.AuraSoundAndroid.updatePlaybackLyric(lyricMain, lyricSub);
    }

    // 2. Web Media Session API (Works on Mobile Chrome Lockscreen & Desktop OS Media Controls)
    if ('mediaSession' in navigator && this.currentTrack) {
      try {
        const artwork = [
          { src: tr.thumbnail || '/icons/icon.svg', sizes: '512x512', type: 'image/jpeg' }
        ];
        if (lyricMain) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: lyricMain,
            artist: lyricSub || artistName,
            album: songTitle + ' • ' + artistName,
            artwork: artwork
          });
        } else {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: songTitle,
            artist: artistName,
            album: 'AuraSound Music Hub',
            artwork: artwork
          });
        }
      } catch (e) {}
    }

    // 3. Desktop Dynamic Island Overlay (Electron)
    this.syncDynamicIsland(true, currentSecs);
  }

  syncDynamicIsland(force = false, currentTimeOverride = null, durationOverride = null) {
    if (!window.electronAPI || typeof window.electronAPI.syncDynamicIsland !== 'function') return;

    const tr = this.currentTrack || null;
    const isNative = (this.currentAudioMode === 'native' || tr?.type === 'suno' || tr?.type === 'local');
    let cur = typeof currentTimeOverride === 'number' ? currentTimeOverride : 0;
    let dur = typeof durationOverride === 'number' ? durationOverride : 0;

    if (typeof currentTimeOverride !== 'number') {
      if (isNative && this.nativeAudio) {
        cur = this.nativeAudio.currentTime || 0;
      } else if (window.ytPlayer && typeof window.ytPlayer.getCurrentTime === 'function') {
        cur = window.ytPlayer.getCurrentTime() || 0;
      }
    }

    if (!dur || dur <= 0 || !isFinite(dur)) {
      if (isNative && this.nativeAudio && this.nativeAudio.duration && isFinite(this.nativeAudio.duration)) {
        dur = this.nativeAudio.duration;
      } else if (tr) {
        dur = Number(tr.seconds) || this.parseDuration(tr.duration) || 0;
      }
    }

    const lyrics = Array.isArray(this.currentLyricsData) ? this.currentLyricsData : [];
    const idx = typeof this.activeLyricIdx === 'number' ? this.activeLyricIdx : -1;
    const activeObj = (idx >= 0 && idx < lyrics.length) ? lyrics[idx] : null;
    const prevObj = (idx > 0 && idx - 1 < lyrics.length) ? lyrics[idx - 1] : null;
    const nextObj = (idx >= -1 && idx + 1 < lyrics.length) ? lyrics[idx + 1] : null;

    const activeText = activeObj?.text ? activeObj.text.trim() : '';
    const activeRomaji = (this.isRomajiEnabled && activeObj?.romaji && activeObj.romaji.trim() !== activeText)
      ? activeObj.romaji.trim()
      : '';

    const resolvedThumb = (tr && this.playerThumb && this.playerThumb.complete && this.playerThumb.naturalWidth > 0 && this.playerThumb.src && !this.playerThumb.src.endsWith('/'))
      ? this.playerThumb.src
      : (tr?.thumbnail || '/images/supermix.jpg');

    const payload = {
      track: tr ? {
        id: tr.id || tr.videoId || '',
        title: tr.title || 'AuraSound Music',
        artist: this.cleanArtistName(tr.artist || 'AuraSound'),
        thumbnail: resolvedThumb
      } : null,
      isPlaying: Boolean(this.isPlaying),
      isFavorited: Boolean(tr && this.isFavorited(tr.id)),
      currentTime: Number(cur) || 0,
      duration: Number(dur) || 0,
      lyric: {
        hasLyrics: lyrics.length > 0,
        prev: prevObj?.text ? prevObj.text.trim() : '',
        active: activeText,
        romaji: activeRomaji,
        next: nextObj?.text ? nextObj.text.trim() : ''
      }
    };

    window.electronAPI.syncDynamicIsland(payload);
  }

  showToast(message, type = 'info') {
    let toast = document.getElementById('app-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'app-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.className = `toast-visible toast-${type}`;
    setTimeout(() => {
      toast.className = '';
    }, 3200);
  }

  checkPWAInstall() {
    const installBtn = document.getElementById('btn-pwa-install');
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;

    const bindInstallButton = () => {
      if (!installBtn || installBtn.dataset.pwaBound === '1') return;
      installBtn.dataset.pwaBound = '1';
      installBtn.addEventListener('click', () => {
        if (window.deferredPrompt) {
          window.deferredPrompt.prompt();
          window.deferredPrompt = null;
          installBtn.style.display = 'none';
        } else if (isIOS) {
          const iosModal = document.getElementById('modal-ios-install');
          if (iosModal) iosModal.classList.add('active');
        }
      });
    };

    const iosModal = document.getElementById('modal-ios-install');
    const closeIosModalBtn = document.getElementById('btn-close-ios-install');
    if (closeIosModalBtn && iosModal && closeIosModalBtn.dataset.bound !== '1') {
      closeIosModalBtn.dataset.bound = '1';
      closeIosModalBtn.addEventListener('click', () => {
        iosModal.classList.remove('active');
      });
      iosModal.addEventListener('click', (e) => {
        if (e.target === iosModal) iosModal.classList.remove('active');
      });
    }

    if (isIOS && !isStandalone && installBtn) {
      installBtn.style.display = 'inline-flex';
      bindInstallButton();
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      window.deferredPrompt = e;
      if (installBtn) {
        installBtn.style.display = 'inline-flex';
        bindInstallButton();
      }
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(err => {
        console.log('SW registration error:', err);
      });
    }
  }
}

function initAppUpdateCheck() {
  // 1. Desktop Auto-Update IPC Listeners (Windows / Electron)
  if (window.electronAPI) {
    if (typeof window.electronAPI.onUpdateAvailable === 'function') {
      window.electronAPI.onUpdateAvailable((info) => {
        if (window.app && window.app.showToast) {
          const v = info && info.version ? ('v' + info.version) : '';
          window.app.showToast('Pembaruan AuraSound ' + v + ' tersedia. Mengunduh di background... 🚀', 'info', 6000);
        }
      });
    }

    if (typeof window.electronAPI.onUpdateDownloaded === 'function') {
      window.electronAPI.onUpdateDownloaded((info) => {
        const modal = document.getElementById('modal-desktop-update');
        if (modal) {
          if (info && info.version) {
            const titleEl = document.getElementById('desktop-update-title');
            if (titleEl) titleEl.textContent = 'Pembaruan AuraSound v' + info.version + ' Siap Dipasang!';
          }
          modal.style.display = 'flex';
          modal.style.zIndex = '2147483647';
          modal.classList.add('active');
        } else if (window.app && window.app.showToast) {
          window.app.showToast('Pembaruan AuraSound selesai diunduh! Silakan restart aplikasi.', 'success', 8000);
        }
      });
    }
  }

  // 2. Mobile (Android APK) Version Check & In-App Installer
  async function checkAndroidUpdate() {
    const isAndroid = !!window.AuraSoundAndroid || /Android/i.test(navigator.userAgent);
    if (!isAndroid) return;

    try {
      const curCode = (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.getAppVersionCode === 'function')
        ? window.AuraSoundAndroid.getAppVersionCode()
        : 1;

      const res = await fetch('/version.json?_t=' + Date.now());
      if (res.ok) {
        const data = await res.json();
        if (data && data.android && data.android.versionCode > curCode) {
          if (typeof window.openAppUpdateModal === 'function') {
            window.openAppUpdateModal(data.android);
          } else if (window.app && typeof window.app.showToast === 'function') {
            window.app.showToast('Pembaruan AuraSound v' + data.android.versionName + ' tersedia.', 'info', 5000);
          }
          return;
        }
      }
    } catch (err) {}
  }

  setTimeout(checkAndroidUpdate, 1500);

  const btnInstall = document.getElementById('btn-modal-install-update');
  const guideBox = document.getElementById('update-copied-guide');

  if (btnInstall) {
    btnInstall.addEventListener('click', (e) => {
      e.preventDefault();
      const targetApkUrl = window.pendingApkUpdateUrl || 'https://project-aplikasi-music.vercel.app/download/AuraSound.apk';

      // Auto copy link to clipboard on touch/click
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(targetApkUrl);
        }
      } catch (err) {}

      if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.downloadAndInstallUpdate === 'function') {
        window.AuraSoundAndroid.downloadAndInstallUpdate(targetApkUrl);
        return;
      } else if (window.AuraSoundAndroid && typeof window.AuraSoundAndroid.openExternalBrowser === 'function') {
        window.AuraSoundAndroid.openExternalBrowser(targetApkUrl);
        return;
      }

      btnInstall.style.background = '#2563eb';
      btnInstall.innerHTML = '✅ Link Disalin! Buka Chrome HP';
      if (guideBox) {
        guideBox.style.display = 'block';
      }
      if (window.app && window.app.showToast) {
        window.app.showToast('Link unduhan disalin! Buka Google Chrome di HP & tempel.', 'success', 8000);
      }
    });
  }
}

window.openAppUpdateModal = function(androidInfo) {
  const modal = document.getElementById('modal-app-update');
  if (modal) {
    if (androidInfo) {
      if (androidInfo.apkUrl) window.pendingApkUpdateUrl = androidInfo.apkUrl;
      const titleEl = modal.querySelector('.modal-title');
      if (titleEl && androidInfo.versionName) {
        titleEl.textContent = 'Pembaruan AuraSound v' + androidInfo.versionName;
      }
      const descEl = modal.querySelector('.modal-desc');
      if (descEl && androidInfo.notes) {
        descEl.textContent = androidInfo.notes;
      }
    }
    modal.style.display = 'flex';
    modal.style.zIndex = '2147483647';
    modal.classList.add('active');
  }
};

function initElectronWindowControls() {
  if (!window.electronAPI || !window.electronAPI.isElectron) return;

  document.body.classList.add('electron-frameless');

  const btnMin = document.getElementById('btn-win-minimize');
  const btnMax = document.getElementById('btn-win-maximize');
  const btnClose = document.getElementById('btn-win-close');

  const applyMaximizedState = (isMax) => {
    document.body.classList.toggle('electron-maximized', Boolean(isMax));
    if (btnMax) {
      const label = isMax ? 'Restore Down' : 'Maximize';
      btnMax.title = label;
      btnMax.setAttribute('aria-label', label);
    }
  };

  if (btnMin && typeof window.electronAPI.minimizeWindow === 'function') {
    btnMin.addEventListener('click', () => window.electronAPI.minimizeWindow());
  }
  if (btnMax && typeof window.electronAPI.maximizeWindow === 'function') {
    btnMax.addEventListener('click', () => window.electronAPI.maximizeWindow());
  }
  if (btnClose && typeof window.electronAPI.closeWindow === 'function') {
    btnClose.addEventListener('click', () => window.electronAPI.closeWindow());
  }

  if (typeof window.electronAPI.isWindowMaximized === 'function') {
    window.electronAPI.isWindowMaximized().then(applyMaximizedState).catch(() => {});
  }
  if (typeof window.electronAPI.onWindowMaximizedChange === 'function') {
    window.electronAPI.onWindowMaximizedChange(applyMaximizedState);
  }
  if (typeof window.electronAPI.onWindowBackgroundChange === 'function') {
    window.electronAPI.onWindowBackgroundChange((isBg) => {
      if (window.app && typeof window.app.setAppBackgroundState === 'function') {
        window.app.setAppBackgroundState(isBg);
      }
    });
  }

  // Desktop Dynamic Island Overlay toggle & remote playback controls
  const btnIsland = document.getElementById('btn-dynamic-island');
  const applyIslandBtnState = (enabled) => {
    if (!btnIsland) return;
    btnIsland.classList.toggle('active', Boolean(enabled));
    btnIsland.title = enabled
      ? 'Dynamic Island Aktif (muncul saat aplikasi di-minimize)'
      : 'Dynamic Island Nonaktif (klik untuk aktifkan)';
  };

  if (btnIsland && typeof window.electronAPI.toggleDynamicIsland === 'function') {
    btnIsland.addEventListener('click', () => {
      window.electronAPI.toggleDynamicIsland().then((enabled) => {
        applyIslandBtnState(enabled);
        if (enabled && window.app && typeof window.app.syncDynamicIsland === 'function') {
          window.app.syncDynamicIsland(true);
        }
        if (window.app && typeof window.app.showToast === 'function') {
          window.app.showToast(
            enabled
              ? 'Dynamic Island aktif — otomatis muncul saat aplikasi di-minimize'
              : 'Dynamic Island dinonaktifkan',
            'info'
          );
        }
      }).catch(() => {});
    });
  }

  if (typeof window.electronAPI.isDynamicIslandEnabled === 'function') {
    window.electronAPI.isDynamicIslandEnabled().then(applyIslandBtnState).catch(() => {});
  }

  if (typeof window.electronAPI.onDynamicIslandVisibilityChanged === 'function') {
    window.electronAPI.onDynamicIslandVisibilityChanged(applyIslandBtnState);
  }

  if (typeof window.electronAPI.onDynamicIslandControl === 'function') {
    window.electronAPI.onDynamicIslandControl((payload) => {
      if (!window.app || !payload || !payload.action) return;
      switch (payload.action) {
        case 'toggle-play':
          window.app.togglePlay();
          break;
        case 'next':
          window.app.playNext();
          break;
        case 'prev':
          window.app.playPrev();
          break;
        case 'seek':
          if (typeof payload.value === 'number' && !isNaN(payload.value)) {
            window.app.seekToTimestamp(payload.value);
          }
          break;
        case 'toggle-fav':
          if (window.app.currentTrack) {
            window.app.toggleFavorite(window.app.currentTrack);
          }
          break;
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initElectronWindowControls();
  window.app = new App();
  initAppUpdateCheck();
});
