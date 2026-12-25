const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const QRCode = require('qrcode');
const ytSearch = require('yt-search');
const axios = require('axios');
const sunoService = require('./suno-service');
const playlistDb = require('./playlist-db');
const userDb = require('./user-db');
const homeData = require('./home-data');
const wanakana = require('wanakana');
let lyricsRomanizer = null;
function getLyricsRomanizer() {
  if (!lyricsRomanizer) {
    lyricsRomanizer = require('./lyrics-romanizer');
  }
  return lyricsRomanizer;
}
const sunoLoginHelper = require('./suno-login-helper');
const deviceCredits = require('./device-credits');
const tasteFeed = require('./taste-feed');
const spotifyService = require('./spotify-service');
const security = require('./security');
const sunoCrypto = require('./suno-crypto');
let ytdlInstance = null;
let chooseFormatFn = null;
async function getYtdl() {
  if (!ytdlInstance) {
    try {
      const mod = await import('@distube/ytdl-core');
      const YtdlClass = mod.Ytdl || mod.default?.Ytdl;
      chooseFormatFn = mod.chooseFormat || mod.default?.chooseFormat;
      if (YtdlClass) {
        const clientList = mod.Client
          ? [mod.Client.VisionOS, mod.Client.WebEmbedded, mod.Client.Tv, mod.Client.Mweb].filter(Boolean)
          : undefined;
        ytdlInstance = (clientList && clientList.length > 0) ? new YtdlClass({ clients: clientList }) : new YtdlClass();
      }
    } catch (err) {
      console.warn('[ytdl] Could not load @distube/ytdl-core:', err.message);
    }
  }
  return { ytdl: ytdlInstance, chooseFormat: chooseFormatFn };
}
function setBoundedCache(map, key, value, maxSize) {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    map.delete(map.keys().next().value);
  }
}

const streamUrlCache = new Map(); // videoId -> { url, mimeType, contentLength, expiresAt }

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Security Suite: Mask server identity & enable reverse proxy trust
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security Suite: Modern HTTP Security Headers
app.use(security.securityHeaders);

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT || process.env.NOW_REGION);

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
  return (IS_SERVERLESS ? path.join('/tmp', 'data') : path.join(__dirname, 'data'));
}
const DATA_DIR = getUnifiedDataDir();
const AVATARS_DIR = path.join(DATA_DIR, 'avatars');
try {
  if (!fs.existsSync(AVATARS_DIR)) fs.mkdirSync(AVATARS_DIR, { recursive: true });
} catch (e) {}

app.use(cors());

// Security Suite: Safe default body limits (anti-memory exhaustion DoS)
// Allow up to 20mb specifically for /api/user/profile (base64 avatar uploads) before input sanitization
const defaultJsonParser = express.json({ limit: '2mb' });
const profileJsonParser = express.json({ limit: '20mb' });
app.use((req, res, next) => {
  if (req.path === '/api/user/profile') {
    return profileJsonParser(req, res, next);
  }
  return defaultJsonParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Security Suite: Input Sanitization & Prototype Pollution Immunity
app.use(security.sanitizeInputs);

// Security Suite: Tiered Intelligent Rate Limiting
app.use('/api/', security.apiLimiter);
app.use('/api/search', security.searchLimiter);
app.use('/api/suno/generate', security.aiStudioLimiter);
app.use('/api/auth/', security.authLimiter);

// Pre-hydrated Server Session & Playback Injection for Desktop Application (instant startup with 0ms reset)
app.get(['/', '/index.html'], (req, res) => {
  const indexPath = path.join(__dirname, 'public', 'index.html');
  try {
    let html = fs.readFileSync(indexPath, 'utf8');
    const user = userDb.getActiveSession();
    let sessionScript = '';
    if (user && user.email) {
      const safeUser = {
        email: user.email,
        name: user.name || user.email.split('@')[0],
        avatar: user.avatar || `https://unavatar.io/google/${user.email}`,
        lang: user.lang || 'id',
        provider: user.provider || 'google',
        favorites: Array.isArray(user.favorites) ? user.favorites : [],
        playHistory: Array.isArray(user.playHistory) ? user.playHistory : [],
        tasteProfile: user.tasteProfile || null
      };
      sessionScript += `window.__AURASOUND_SERVER_SESSION__ = ${JSON.stringify(safeUser)};\n`;
    }

    // Playback state injection (disk fallback for zero reset)
    try {
      const pPath = path.join(DATA_DIR, 'playback.json');
      if (fs.existsSync(pPath)) {
        const pb = JSON.parse(fs.readFileSync(pPath, 'utf8'));
        if (pb && (pb.currentTrack || pb.track)) {
          sessionScript += `window.__AURASOUND_PLAYBACK_STATE__ = ${JSON.stringify(pb)};\n`;
        }
      }
    } catch (pe) {}

    if (sessionScript) {
      const injection = `
  <script id="aurasound-server-session-data">
    ${sessionScript}
  </script>`;
      html = html.replace('</head>', `${injection}\n</head>`);
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.send(html);
  } catch (err) {
    console.warn('Error serving injected index.html:', err);
    return res.sendFile(indexPath, (sendErr) => {
      if (sendErr && !res.headersSent) {
        res.status(500).send('<html><body style="background:#070a12;color:#fff;text-align:center;padding:50px;font-family:sans-serif;"><h2>AuraSound Music Hub</h2><p>Menyiapkan sistem server...</p><script>setTimeout(()=>location.reload(), 1500);</script></body></html>');
      }
    });
  }
});

app.use(express.static(path.join(__dirname, 'public'), {
  index: false,
  setHeaders: (res, filePath) => {
    if (/\.(jpg|jpeg|png|webp|svg|ico|mp3|wav|ogg)$/i.test(filePath)) {
      res.set('Cache-Control', 'public, max-age=604800, immutable');
    } else {
      res.set('Cache-Control', 'no-cache');
    }
  }
}));

// Route download APK Android langsung
app.get(['/download/apk', '/download/AuraSound.apk'], (req, res) => {
  const p1 = path.join(__dirname, 'public', 'download', 'AuraSound.apk');
  const p2 = path.join(__dirname, 'dist', 'AuraSound.apk');
  const target = fs.existsSync(p1) ? p1 : (fs.existsSync(p2) ? p2 : null);
  if (target) {
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="AuraSound.apk"');
    return res.sendFile(path.resolve(target));
  }
  // Fallback ke direct download GitHub raw jika berjalan di serverless tanpa bundled file
  return res.redirect(302, 'https://raw.githubusercontent.com/BizleeRav/Project-Aplikasi-Music/main/public/download/AuraSound.apk');
});

// Route download profil WebClip iOS (.mobileconfig) untuk pemasangan 1-klik di iPhone/iPad
app.get(['/download/ios', '/download/AuraSound.mobileconfig'], (req, res) => {
  const escapeXml = (str) => String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const hostNoPort = rawHost.split(':')[0].toLowerCase();
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || '').split(',')[0].trim().toLowerCase();

  const isLocalOrPrivateHost = !hostNoPort ||
    hostNoPort === 'localhost' ||
    hostNoPort === '127.0.0.1' ||
    hostNoPort === '::1' ||
    /^10\.\d+\.\d+\.\d+$/.test(hostNoPort) ||
    /^192\.168\.\d+\.\d+$/.test(hostNoPort) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(hostNoPort);

  const targetAppUrl = (!isLocalOrPrivateHost && rawProto === 'https')
    ? `https://${rawHost}/`
    : 'https://project-aplikasi-music.vercel.app/';

  const iconCandidates = [
    path.join(__dirname, 'data', 'ios-icon-180.png'),
    path.join(__dirname, 'public', 'icons', 'icon-180.png')
  ];
  let iconSection = '';
  for (const iconPath of iconCandidates) {
    try {
      if (fs.existsSync(iconPath)) {
        const b64 = fs.readFileSync(iconPath).toString('base64');
        const wrapped = (b64.match(/.{1,76}/g) || []).join('\n      ');
        iconSection = `\n      <key>Icon</key>\n      <data>\n      ${wrapped}\n      </data>`;
        break;
      }
    } catch (e) {}
  }

  const mobileConfigXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>${iconSection}
      <key>IgnoreManifestScope</key>
      <false/>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>AuraSound</string>
      <key>PayloadDescription</key>
      <string>Menambahkan pintasan aplikasi full-screen AuraSound ke Layar Utama iOS</string>
      <key>PayloadDisplayName</key>
      <string>AuraSound WebClip</string>
      <key>PayloadIdentifier</key>
      <string>com.aurasound.app.webclip</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>6B30C8DC-BF3B-56DD-9DFD-90F36A49D255</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
      <key>URL</key>
      <string>${escapeXml(targetAppUrl)}</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Pasang aplikasi web AuraSound langsung ke Layar Utama iPhone/iPad (Full-Screen)</string>
  <key>PayloadDisplayName</key>
  <string>AuraSound</string>
  <key>PayloadIdentifier</key>
  <string>com.aurasound.app.profile</string>
  <key>PayloadOrganization</key>
  <string>AuraSound</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>6B30C8DC-BF3B-56DD-9DFD-90F36A49D254</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;

  res.setHeader('Content-Type', 'application/x-apple-aspen-config');
  res.setHeader('Content-Disposition', 'attachment; filename="AuraSound.mobileconfig"');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(Buffer.from(mobileConfigXml, 'utf8'));
});

// App Version & Auto-Update Metadata API
app.get('/api/app-version', (req, res) => {
  const vPath = path.join(__dirname, 'public', 'version.json');
  if (fs.existsSync(vPath)) {
    return res.sendFile(path.resolve(vPath));
  }
  return res.json({
    version: '1.0.0',
    desktop: { version: '1.0.0', githubRepo: 'https://github.com/BizleeRav/Project-Aplikasi-Music' },
    android: { versionCode: 3, versionName: '1.2.0', apkUrl: 'https://project-aplikasi-music.vercel.app/download/AuraSound.apk' }
  });
});

// Persistent Playback State API (disk persistence fallback)
app.get('/api/user/playback-state', (req, res) => {
  try {
    const pPath = path.join(DATA_DIR, 'playback.json');
    if (fs.existsSync(pPath)) {
      const data = JSON.parse(fs.readFileSync(pPath, 'utf8'));
      return res.json({ success: true, state: data });
    }
  } catch (e) {}
  return res.json({ success: false });
});

app.post('/api/user/playback-state', (req, res) => {
  try {
    const pPath = path.join(DATA_DIR, 'playback.json');
    fs.writeFileSync(pPath, JSON.stringify(req.body, null, 2), 'utf8');
    return res.json({ success: true });
  } catch (e) {
    return res.status(500).json({ success: false, error: e.message });
  }
});

app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (/\.(jpg|jpeg|png|webp|svg|ico|mp3|wav|ogg)$/i.test(filePath)) {
      res.set('Cache-Control', 'public, max-age=604800, immutable');
    } else {
      res.set('Cache-Control', 'no-cache');
    }
  }
}));

// Helper to determine Local Network IP, prioritizing Wi-Fi
function getNetworkIps() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        // Skip link-local 169.254.x.x
        if (iface.address.startsWith('169.254.')) continue;
        
        const isVirtual = /virtual|vbox|vmware|wsl/i.test(name) || iface.address.startsWith('192.168.56.');
        const isWifi = /wi-?fi|wireless|wlan/i.test(name);
        
        candidates.push({
          name,
          address: iface.address,
          isWifi,
          isVirtual,
          priority: isWifi ? 10 : (isVirtual ? 1 : 5)
        });
      }
    }
  }
  
  // Sort by priority descending
  candidates.sort((a, b) => b.priority - a.priority);
  return candidates;
}

function getPrimaryIp() {
  const ips = getNetworkIps();
  return ips.length > 0 ? ips[0].address : 'localhost';
}

// 1. Get Network Info & QR Code for Mobile Connection
app.get('/api/network-info', async (req, res) => {
  try {
    const primaryIp = getPrimaryIp();
    const allIps = getNetworkIps();
    const accessUrl = `http://${primaryIp}:${PORT}`;
    const qrCodeDataUrl = await QRCode.toDataURL(accessUrl, {
      margin: 2,
      width: 280,
      color: {
        dark: '#10b981',
        light: '#0b0f17'
      }
    });

    res.json({
      success: true,
      app: 'AuraSound',
      primaryIp,
      allIps,
      port: PORT,
      accessUrl,
      qrCode: qrCodeDataUrl
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


// Native YouTube Music Search Client (via Innertube)
let innertubeClient = null;
let innertubeInitPromise = null;

async function getInnertube() {
  if (innertubeClient) return innertubeClient;
  if (innertubeInitPromise) return innertubeInitPromise;

  innertubeInitPromise = (async () => {
    try {
      const { Innertube } = await import('youtubei.js');
      innertubeClient = await Innertube.create({ retrieve_player: false });
      return innertubeClient;
    } catch (e) {
      console.warn('Innertube init warning:', e.message);
      innertubeClient = null;
      return null;
    }
  })();

  return innertubeInitPromise;
}

async function searchYouTubeMusicSongs(query, limit = 25, page = 1) {
  try {
    const yt = await getInnertube();
    if (!yt || !yt.music) return [];

    let res = await yt.music.search(query, { type: 'song' });
    let shelf = res.contents?.find(c => c.contents && c.contents.some(item => item && item.id)) || res.contents?.[0];
    let items = shelf?.contents?.filter(item => item && item.id) || [];

    // Support deep pagination via YouTube Music continuations
    if (page > 1 && res.has_continuation) {
      let currentPage = 1;
      let currentRes = res;
      while (currentPage < page && currentRes.has_continuation) {
        currentRes = await currentRes.getContinuation();
        currentPage++;
      }
      items = currentRes.contents?.contents || currentRes.contents || [];
    }

    return items.slice(0, limit).map(s => {
      const id = s.id;
      if (!id) return null;
      const title = s.title || '';
      const artist = s.artists?.map(a => a.name).join(', ') || 'Unknown Artist';
      const duration = s.duration?.text || '0:00';
      const seconds = s.duration?.seconds || 0;

      // Extract WebP 1:1 square album thumbnail from YouTube Music
      let thumbnail = `https://i.ytimg.com/vi_webp/${id}/mqdefault.webp`;
      if (s.thumbnails && s.thumbnails.length > 0) {
        const rawUrl = s.thumbnails[0].url || '';
        if (rawUrl.includes('googleusercontent.com')) {
          thumbnail = rawUrl.replace(/=w\d+-h\d+[^"]*/, '=w226-h226-l85-rw');
        } else if (rawUrl) {
          thumbnail = rawUrl.includes('ytimg.com')
            ? rawUrl.replace(/\/vi\/([^/]+)\/(?:hqdefault|mqdefault|sddefault|maxresdefault)\.jpg.*/i, '/vi_webp/$1/mqdefault.webp')
            : rawUrl;
        }
      }

      return {
        id,
        title,
        artist,
        album: s.album?.name || '',
        duration,
        seconds,
        thumbnail,
        views: 0,
        ago: '',
        type: 'youtube',
        isOfficial: true,
        tag: 'OFFICIAL',
        source: 'ytmusic'
      };
    }).filter(Boolean);
  } catch (e) {
    console.warn('searchYouTubeMusicSongs error:', e.message);
    return [];
  }
}

// Universal Record Label / Channel Publisher Regex
const LABEL_CHANNEL_REGEX = /^(?:hybe\s*labels?|1thek(?:\s*\(.*?\))?|smtown|jyp\s*entertainment|yg\s*entertainment|stone\s*music(?:\s*entertainment)?|starshiptv|starship|woollim|pledis|cube|fnc|kq\s*entertainment|theblacklabel|wm\s*entertainment|rbw|wakeone|mnet(?:\s*k-pop)?|kbs\s*kpop|mbc\s*kpop|sbs\s*kpop|genie\s*music|warner\s*music(?:\s*\w+)?|sony\s*music(?:\s*\w+)?|universal\s*music(?:\s*\w+)?|vevo|youtube(?:\s*music)?|nagaswara|aquarius\s*musikindo|musica\s*studios|trinity\s*optima(?:\s*production)?|avex|king\s*records|ponycanyon|topic|gemblog)$/i;

function applyVersionMismatchPenalty(score, candidateTitle, targetTitle) {
  const cTitle = (candidateTitle || '').toLowerCase();
  const tTitle = (targetTitle || '').toLowerCase();

  // Strict foreign language version disqualification (e.g. Japanese ver vs Korean original)
  const langVersionRegexes = [
    /\b(?:japanese|jp)\s*(?:ver|version)?\b/i,
    /-japanese\s*ver/i,
    /\b(?:english|en|eng)\s*(?:ver|version)?\b/i,
    /-english\s*ver/i,
    /\b(?:korean|kr|kor)\s*(?:ver|version)?\b/i,
    /-korean\s*ver/i,
    /\b(?:chinese|zh|cn)\s*(?:ver|version)?\b/i,
    /-chinese\s*ver/i,
    /日本語(?:ver|version)?/i,
    /\bspanish\s*(?:ver|version)?\b/i,
    /\bthai\s*(?:ver|version)?\b/i
  ];

  for (const regex of langVersionRegexes) {
    if (regex.test(cTitle) && !regex.test(tTitle)) {
      return -9999;
    }
  }

  const mismatchKeywords = [
    /\bday\s*ver/i,
    /\bnight\s*ver/i,
    /\bacoustic\b/i,
    /\bremix\b/i,
    /\bsped\s*up\b/i,
    /\bslowed\b/i,
    /\blive\b/i,
    /\binst(?:rumental)?\b/i,
    /\borchestra(?:\s*ver(?:sion)?)?\b/i,
    /\borchestral\b/i,
    /\bmusic\s*box\b/i,
    /\bpiano(?:\s*ver(?:sion)?)?\b/i,
    /\bkaraoke\b/i,
    /\bstring(?:\s*ver(?:sion)?)?\b/i,
    /\bcover\b/i,
    /\bmedley\b/i,
    /伴奏/i
  ];

  for (const regex of mismatchKeywords) {
    if (regex.test(cTitle) && !regex.test(tTitle)) {
      return -9999; // Disqualify completely if target did not ask for it!
    }
  }
  return score;
}

const studioTrackCache = new Map(); // videoId -> { id, title, artist, duration, seconds }

async function resolveStudioTrack(videoId, title, artist, expectedDuration = 0) {
  if (!videoId && !title) return null;
  if (videoId && studioTrackCache.has(videoId)) {
    return studioTrackCache.get(videoId);
  }

  try {
    const yt = await getInnertube();
    if (!yt || !yt.music) return null;

    let cleanTitle = (title || '')
      .replace(/^\s*\[[^\]]+\]\s*/g, '')
      .replace(/^\s*\([^\)]+\)\s*/g, '')
      .replace(/\s*[-_–—]\s*(?:official\s*(?:video|mv|film|audio)?|video\s*musik\s*resmi|m\/v|mv).*$/gi, '')
      .replace(/\s*[(（\[【《](?:official\s*(?:video|mv|film|audio)?|video\s*musik\s*resmi|m\/v|mv|hd|4k)[)）\]】》].*$/gi, '')
      .replace(/\b(?:official\s*(?:video|mv|film|audio)?|video\s*musik\s*resmi|m\/v|mv)\b/gi, '')
      .replace(/\s*:\s*.*(?:remake|project|vol\b).*$/gi, '')
      .trim();
    let cleanArtist = (artist || '').replace(/- topic\b/gi, '').trim();

    // Strip record label publisher channel prefix (e.g. "STARSHIP and IVE" -> "IVE", "1theK (원더케이) and ..." -> "")
    cleanArtist = cleanArtist.replace(/^(?:starship(?:tv)?|smtown|jyp(?:\s*ent(?:ertainment)?)?|yg(?:\s*ent(?:ertainment)?)?|hybe(?:\s*labels?)?|cube|stone\s*music|fnc|rbw|wakeone|1thek)(?:\s*\([^)]*\))?\s*(?:and|&|\+|x)\s*/i, '').trim();

    const isPublisher = !cleanArtist || LABEL_CHANNEL_REGEX.test(cleanArtist) || /1thek|starship|smtown|jyp|hybe|labels?|records|entertainment|official|channel|vevo|tv$|blog$|toho\s*animation|animetranslations?|siliaaa|googoo888|không\s*sáu\s*mốt|lyrics?|sub(?:title)?s?|ch(?:annel)?[\s._-]|チャンネル/i.test(cleanArtist);
    if (isPublisher) {
      cleanArtist = '';
    }

    // Trailing bracket extraction: "Song Title 【Artist】" or "Song Title [Artist]"
    const trailingBracket = cleanTitle.match(/^(.+?)\s*[【\[]([^】\]]+)[】\]]\s*$/);
    if (trailingBracket && !/official|mv|audio|video|hd|4k|remix|live/i.test(trailingBracket[2])) {
      if (!cleanArtist) {
        cleanArtist = trailingBracket[2].trim();
      }
      cleanTitle = trailingBracket[1].trim();
    }

    // Slash separation: "Song Title / Artist" e.g. "KING / Kanaria"
    if ((!cleanArtist || isPublisher) && (cleanTitle.includes(' / ') || cleanTitle.includes('／'))) {
      const slashParts = cleanTitle.split(/\s*[/／]\s*/);
      if (slashParts.length === 2 && slashParts[0].length > 1 && slashParts[1].length > 1) {
        cleanTitle = slashParts[0].trim();
        cleanArtist = slashParts[1].trim();
      }
    }

    // If title has artist prefix with underscore like "태연 (TAEYEON)_ 만찬가" or "TAEYEON_ BANSANKA"
    if (/\s*_\s*/.test(cleanTitle)) {
      const uParts = cleanTitle.split(/\s*_\s*/);
      if (uParts[0].length > 1 && uParts[1].length > 1) {
        if (!cleanArtist) {
          cleanArtist = uParts[0].replace(/[()]/g, ' ').trim();
        }
        cleanTitle = uParts[1].trim();
      }
    }

    // Handle slash bilingual inside parens e.g. "만찬가 (晩餐歌 / BANSANKA)" -> "Bansanka"
    const parenSlash = cleanTitle.match(/^([^(（\[【《]+?)\s*[(（\[【《]([^)）\]】》]+)[)）\]】》]$/);
    if (parenSlash && parenSlash[2].includes('/')) {
      const sub = parenSlash[2].split('/').map(s => s.trim());
      const lat = sub.find(s => /^[A-Za-z0-9\s'.,!?-]+$/.test(s));
      if (lat) cleanTitle = lat;
      else cleanTitle = parenSlash[1].trim();
    }

    // If title has quoted track name like "Red Velvet 레드벨벳 'Feel My Rhythm'" or "IVE 아이브 'LOVE DIVE'"
    const quoteMatch = cleanTitle.match(/^(.+?)\s*[-_–—]?\s*['"“‘「『【《]([^'"”’」』】》]+)['"”’」』】》]/);
    if (quoteMatch && quoteMatch[2].trim().length >= 2 && !/^(?:official|mv|audio|video|hd|4k)$/i.test(quoteMatch[2])) {
      const before = quoteMatch[1].trim();
      cleanTitle = quoteMatch[2].trim();
      if (before && !cleanArtist) {
        const latArtist = before.match(/[A-Za-z0-9\s'’&.-]+/g)?.join(' ')?.trim();
        cleanArtist = (latArtist && latArtist.length >= 2) ? latArtist : before.replace(/[()]/g, ' ').trim();
      }
    } else {
      const quoteTitle = cleanTitle.match(/['"“‘「『【《]([^'"”’」』】》]+)['"”’」』】》]/);
      if (quoteTitle && quoteTitle[1].length >= 2 && !/^(?:official|mv|audio|video|hd|4k)$/i.test(quoteTitle[1])) {
        cleanTitle = quoteTitle[1].trim();
      }
    }

    // If title has artist prefix with dash e.g. "Red Velvet - Feel My Rhythm"
    if (cleanTitle.includes(' - ')) {
      const dashParts = cleanTitle.split(' - ');
      if (!cleanArtist) {
        cleanArtist = dashParts[0].trim();
        cleanTitle = dashParts.slice(1).join(' - ').trim();
      }
    }

    // Clean artist if bilingual e.g. "Red Velvet 레드벨벳"
    if (/[\uac00-\ud7af]/.test(cleanArtist) && /[A-Za-z]/.test(cleanArtist)) {
      const latOnly = cleanArtist.match(/[A-Za-z0-9\s'’&.-]+/g)?.join(' ')?.trim();
      if (latOnly && latOnly.length >= 2) cleanArtist = latOnly;
    }

    cleanTitle = cleanTitle
      .replace(/\s*[-_–—]\s*(?:official\s*(?:video|mv|film|audio)?|video\s*musik\s*resmi|m\/v|mv).*$/gi, '')
      .replace(/\s*[(（\[【《](?:official\s*(?:video|mv|film|audio)?|video\s*musik\s*resmi|m\/v|mv|hd|4k)[)）\]】》].*$/gi, '')
      .replace(/\b(?:official\s*(?:video|mv|film|audio)?|video\s*musik\s*resmi|m\/v|mv)\b/gi, '')
      .trim();

    // Solo member alias
    if (/^solo$/i.test(cleanTitle) && /blackpink/i.test(cleanArtist)) {
      cleanArtist = 'JENNIE';
    }

    const q = `${cleanTitle} ${cleanArtist}`.trim();
    if (!q) return null;

    const res = await yt.music.search(q, { type: 'song' });
    const shelf = res.contents?.find(c => c.contents && c.contents.some(item => item && item.id)) || res.contents?.[0];
    const items = shelf?.contents?.filter(item => item && item.id) || [];
    if (items.length > 0) {
      const normQ = normalizeForCompare(cleanTitle);
      const normArtist = normalizeForCompare(cleanArtist);

      let bestItem = null;
      let bestScore = -99999;

      for (const item of items) {
        if (!item || !item.id) continue;
        const itemTitle = item.title || '';
        const itemArtist = item.artists?.map(a => a.name).join(', ') || '';
        const itemDurationSec = item.duration?.seconds || 0;

        // Disqualify version mismatches (e.g. Japanese ver / English ver / Orchestra / Music Box / Karaoke)
        if (applyVersionMismatchPenalty(100, itemTitle, cleanTitle) <= 0) continue;

        let score = 100;
        const normItemTitle = normalizeForCompare(itemTitle);
        const normItemArtist = normalizeForCompare(itemArtist);

        // Title match score - title match is MANDATORY for studio cut resolution
        const isExactTitle = (normItemTitle === normQ);
        const isSubTitle = (normItemTitle.includes(normQ) || normQ.includes(normItemTitle));
        const hasTitleMatch = isExactTitle || isSubTitle;

        if (isExactTitle) {
          score += 120;
        } else if (isSubTitle) {
          score += 60;
        } else {
          score -= 300;
        }

        // Artist match score
        if (normArtist) {
          if (isArtistFuzzyMatch(normItemArtist, normArtist) || normItemArtist.includes(normArtist) || normArtist.includes(normItemArtist)) {
            score += 80;
          } else {
            score -= 60;
          }
        }

        // Duration validation check
        if (expectedDuration > 0 && itemDurationSec > 0) {
          const durDiff = Math.abs(itemDurationSec - expectedDuration);
          if (durDiff <= 5) {
            score += 50;
          } else if (durDiff <= 15) {
            score += 25;
          } else if (durDiff > 35) {
            score -= 300; // Over 35s difference is almost certainly a different song
          }
        }

        if (hasTitleMatch && score > bestScore) {
          bestScore = score;
          bestItem = item;
        }
      }

      const match = (bestItem && bestScore >= 120) ? bestItem : null;

      if (match && match.id) {
        const result = {
          id: match.id,
          title: match.title || cleanTitle,
          artist: match.artists?.map(a => a.name).join(', ') || cleanArtist,
          duration: match.duration?.text || '0:00',
          seconds: match.duration?.seconds || 0
        };
        if (videoId) setBoundedCache(studioTrackCache, videoId, result, 250);
        return result;
      }
    }
  } catch (e) {
    console.warn('[StudioResolver] error:', e.message);
  }
  return null;
}


function sortTracksByRelevance(tracks, query) {
  if (!query || !Array.isArray(tracks) || tracks.length <= 1) return tracks;
  const qClean = query.toLowerCase().trim();
  const qWords = qClean.split(/\s+/).filter(w => w.length > 1);
  const wantsAlternative = /\b(karaoke|cover|remix|dj|instrumental|piano|sped up|slowed|live|acoustic|nightcore)\b/i.test(qClean);

  const scored = tracks.map((t, index) => {
    let score = (tracks.length - index) * 10; // YouTube Music ML baseline
    const title = (t.title || '').toLowerCase();
    const artist = (t.artist || '').toLowerCase();

    // 1. Filter out knockoffs / karaoke / piano covers if not requested
    const isKnockoff = /\b(karaoke|originally performed by|tribute to|piano version|piano karaoke|instrumental version|dj remix|sped up|slowed|nightcore|tribute)\b/i.test(title);
    if (isKnockoff && !wantsAlternative) {
      score -= 800;
    }

    // 2. Exact matches
    if (title === qClean) score += 200;
    if (artist === qClean) score += 120;

    // 3. Word matches
    for (const w of qWords) {
      if (title.includes(w)) score += 25;
      if (artist.includes(w)) score += 35; // Artist match is extremely valuable
    }

    // 4. Studio master priority
    if (t.source === 'ytmusic' || t.isOfficial) score += 30;
    if (title.includes('official audio') || artist.includes('- topic')) score += 40;
    if (/\b(?:mv|m\/v|official\s*music\s*video)\b/i.test(title) && !wantsAlternative) score -= 20;

    return { track: t, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.map(s => s.track);
}

// 2. Search Music on YouTube Music & Official Studio Catalogs (Unlimited Global Catalog)
app.get('/api/search', async (req, res) => {
  const rawQuery = req.query.q;
  if (!rawQuery || typeof rawQuery !== 'string' || !rawQuery.trim()) {
    return res.status(400).json({ success: false, error: 'Query parameter q is required' });
  }
  // Sanitize and limit query length to prevent ReDoS / memory stress
  const query = rawQuery.trim().slice(0, 150);

  const filter = (req.query.filter || 'all').toLowerCase(); // 'all' | 'official' | 'nonofficial'
  const page = Math.max(1, parseInt(req.query.page) || 1);

  try {
    const seenIds = new Set();
    const seenTitles = new Set();
    const tracks = [];

    // Step A: Priority 1 - Authentic YouTube Music Studio Songs
    if (filter !== 'nonofficial') {
      try {
        const ytmSongs = await searchYouTubeMusicSongs(query, 25, page);
        for (const s of ytmSongs) {
          if (!s.id || seenIds.has(s.id)) continue;
          const titleKey = homeData.normalizeTrackKey ? homeData.normalizeTrackKey(s.title, s.artist) : s.title.toLowerCase();
          const dedupKey = `${(s.artist || '').toLowerCase()}:::${titleKey}`;
          if (titleKey && titleKey.length >= 2 && seenTitles.has(dedupKey)) continue;

          seenIds.add(s.id);
          if (titleKey && titleKey.length >= 2) seenTitles.add(dedupKey);
          tracks.push(s);

          if (tracks.length >= 25) break;
        }
      } catch (ytmErr) {
        console.warn('[Search] YouTube Music song query fallback:', ytmErr.message);
      }
    }

    // Step B: If YouTube Music returned plenty of results, sort by relevance and return
    if (tracks.length >= 8 && filter !== 'nonofficial') {
      const sorted = sortTracksByRelevance(tracks, query);
      return res.json({ success: true, count: sorted.length, filter, page, hasMore: sorted.length >= 8, tracks: sorted, source: 'ytmusic' });
    }

    // Step C: Fallback / Secondary Search or Non-Official Search (Covers, Remixes, Live)
    let searchQueries = [query];
    if (filter === 'official') {
      searchQueries = [
        `${query} official audio`,
        `${query} audio`,
        `${query} topic`,
        `${query} official`,
        query
      ];
    } else if (filter === 'nonofficial') {
      searchQueries = [`${query} cover remix lyrics dance`, `${query} live performance`, `${query} festival edm remix`, `${query} cover`];
    }

    for (const sq of searchQueries) {
      if (tracks.length >= 25) break;
      const results = await ytSearch(sq);
      const candidates = results.videos || [];

      // Sort candidates to prioritize official clean studio audio (Topic / Audio) over MVs with intro bumpers
      if (filter !== 'nonofficial' && !/\b(?:live|concert|cover|fancam)\b/i.test(query)) {
        candidates.sort((a, b) => {
          const aAuthor = (a.author?.name || '').toLowerCase();
          const bAuthor = (b.author?.name || '').toLowerCase();
          const aTitle = (a.title || '').toLowerCase();
          const bTitle = (b.title || '').toLowerCase();

          const aIsAudio = aAuthor.includes('topic') || aTitle.includes('official audio') || aTitle.includes('audio');
          const bIsAudio = bAuthor.includes('topic') || bTitle.includes('official audio') || bTitle.includes('audio');
          if (aIsAudio && !bIsAudio) return -1;
          if (!aIsAudio && bIsAudio) return 1;

          const aIsMv = /official\s*(?:music\s*video|mv)|m\/v/i.test(aTitle);
          const bIsMv = /official\s*(?:music\s*video|mv)|m\/v/i.test(bTitle);
          if (aIsMv && !bIsMv) return 1;
          if (!aIsMv && bIsMv) return -1;

          return 0;
        });
      }

      for (const v of candidates) {
        if (v.seconds < 30 || v.seconds > 1200) continue; // skip 10 hour loops or <30s shorts
        if (seenIds.has(v.videoId)) continue;

        // Apply strict filtering
        if (filter === 'official') {
          if (!homeData.isOfficialMusicTrack(v)) continue;
        } else if (filter === 'nonofficial') {
          if (!homeData.isNonOfficialMusicTrack(v)) continue;
        }

        const titleKey = homeData.normalizeTrackKey ? homeData.normalizeTrackKey(v.title, v.author?.name) : v.title;
        // In nonofficial mode, allow multiple creators covering the same song
        const dedupKey = filter === 'nonofficial'
          ? `${(v.author?.name || '').toLowerCase()}:::${titleKey}`
          : titleKey;

        if (dedupKey && dedupKey.length >= 2 && seenTitles.has(dedupKey)) continue;

        seenIds.add(v.videoId);
        if (dedupKey && dedupKey.length >= 2) seenTitles.add(dedupKey);

        const isOfficial = homeData.isOfficialMusicTrack(v);
        tracks.push({
          id: v.videoId,
          title: v.title,
          artist: v.author?.name || 'Unknown Artist',
          duration: v.timestamp || '0:00',
          seconds: v.seconds || 0,
          thumbnail: `https://i.ytimg.com/vi_webp/${v.videoId}/mqdefault.webp`,
          views: v.views || 0,
          ago: v.ago || '',
          type: 'youtube',
          isOfficial: filter === 'nonofficial' ? false : isOfficial,
          tag: filter === 'nonofficial' ? 'NON-OFFICIAL' : (isOfficial ? 'OFFICIAL' : null),
          source: 'yt'
        });

        if (tracks.length >= 25) break;
      }
    }

    const finalTracks = sortTracksByRelevance(tracks, query);
    res.json({ success: true, count: finalTracks.length, filter, page, hasMore: finalTracks.length >= 8, tracks: finalTracks });
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ success: false, error: 'Failed to search music' });
  }
});

// 2.5 YouTube Music Home Feed (Listen again, Quick picks, Covers, New releases, etc.)
app.get('/api/home', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  try {
    const mood = req.query.mood || 'all';
    const feed = await homeData.getHomeFeed(mood);
    res.json(feed);
  } catch (error) {
    console.error('Home feed error:', error);
    res.status(500).json({ success: false, error: 'Failed to load home feed' });
  }
});

// 2.6 Album & Curated Playlist Details
app.get('/api/home/album/:id', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  try {
    let album = await homeData.getAlbumDetail(req.params.id, { refresh: req.query.refresh === '1' });

    // If not found in default catalog, check user playlists DB (shuffle tracks exclusively for Beranda album view)
    if (!album) {
      const allPlaylists = playlistDb.getAllPlaylists();
      const pl = allPlaylists.find(p => p.id === req.params.id || String(p.id) === String(req.params.id));
      if (pl) {
        album = {
          id: pl.id,
          title: pl.title,
          artist: pl.source === 'spotify' ? 'Spotify Imported Album' : (pl.source === 'youtube' ? 'YouTube Music Imported Album' : (pl.artist || 'AuraSound Album')),
          description: pl.description || `Koleksi ${pl.tracks?.length || 0} lagu yang diimpor ke AuraSound.`,
          thumbnail: pl.thumbnail || '/images/supermix.jpg',
          tracks: homeData.shuffleArray(pl.tracks || []),
          badge: pl.source === 'spotify' ? 'SPOTIFY' : 'ALBUM',
          year: new Date().getFullYear(),
          genre: 'Imported Album'
        };
      }
    }

    // Support dynamic Crossover Fusion mixes (mix-fusion-[id1]-[id2] or mix-fusion-all)
    if (!album && req.params.id.startsWith('mix-fusion-')) {
      const allPlaylists = playlistDb.getAllPlaylists().filter(p => p.isImported || p.source === 'spotify' || p.source === 'youtube');
      const pl1 = allPlaylists.find(p => req.params.id.includes(p.id)) || allPlaylists[0];
      const pl2 = allPlaylists.filter(p => p.id !== pl1?.id).find(p => req.params.id.includes(p.id)) || allPlaylists[1];
      if (pl1 && pl2) {
        const mergedTracks = [];
        const maxT = Math.max(pl1.tracks?.length || 0, pl2.tracks?.length || 0);
        for (let i = 0; i < maxT; i++) {
          if (pl1.tracks && pl1.tracks[i]) mergedTracks.push(pl1.tracks[i]);
          if (pl2.tracks && pl2.tracks[i]) mergedTracks.push(pl2.tracks[i]);
        }
        album = {
          id: req.params.id,
          title: `${pl1.title} × ${pl2.title} Fusion`,
          artist: `${pl1.title} & ${pl2.title}`,
          description: `Perpaduan crossover harmonis antara album "${pl1.title}" dan "${pl2.title}".`,
          thumbnail: pl1.thumbnail || pl2.thumbnail || '/images/supermix.jpg',
          tracks: homeData.shuffleArray(mergedTracks),
          badge: 'FUSION MIX',
          year: '2026',
          genre: 'Crossover Hybrid Mix'
        };
      }
    }

    if (!album) {
      return res.status(404).json({ success: false, error: 'Album tidak ditemukan' });
    }
    res.json({ success: true, album });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/home/album/:id/more', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  try {
    const offset = parseInt(req.query.offset) || 0;
    const userKey = req.headers['x-device-id'] || req.headers['x-user-id'] || req.query.deviceId || null;
    const newTracks = await homeData.fetchMoreAlbumTracks(req.params.id, offset, userKey);
    res.json({ success: true, newTracks, count: newTracks.length });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

const artistCatalogCache = new Map(); // normalizedArtist -> { artistInfo, tracks, hasOfficialPlaylist, timestamp }
const ARTIST_CATALOG_TTL_MS = 2 * 60 * 60 * 1000;

function extractPrimaryArtistName(rawArtist, rawTitle = '') {
  const cleaned = cleanLyricsTrackInfo(rawTitle || '', rawArtist || '');
  let candidate = (cleaned.artist || rawArtist || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .trim();

  if (!candidate || LABEL_CHANNEL_REGEX.test(candidate) || /^(?:unknown\s*artist|aurasound|various\s*artists)$/i.test(candidate)) {
    return '';
  }

  // Split collaborations ("Artist A, Artist B", "Artist A feat. B", "Artist A ft. B")
  candidate = candidate.split(/\s*(?:,|;|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b)\s*/i)[0].trim();

  // For slash channels like "Ayase / YOASOBI", prefer the right-hand artist if left is producer/label or keep full if short
  if (candidate.includes(' / ') && !/^k\/da$/i.test(candidate)) {
    const parts = candidate.split(' / ').map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      candidate = parts[parts.length - 1];
    }
  }
  return candidate;
}

function isStrictArtistMatch(targetArtist, trackArtist, trackTitle = '') {
  if (!targetArtist) return false;
  const targetKeywords = targetArtist.toLowerCase().split(/\s+/).filter(w => w.length >= 2);
  const art = (trackArtist || '').toLowerCase();
  const tit = (trackTitle || '').toLowerCase();
  if (targetKeywords.length === 0) {
    return art.includes(targetArtist.toLowerCase());
  }
  const matchesArtist = targetKeywords.some(kw => art.includes(kw));
  const matchesTitleFeat = /feat|ft\.|with|x\s/i.test(tit) && targetKeywords.some(kw => tit.includes(kw));
  return matchesArtist || matchesTitleFeat;
}

function getTitleVariants(title, artist = '') {
  const variants = new Set();
  const add = (s) => {
    const k = homeData.normalizeTrackKey ? homeData.normalizeTrackKey(s, artist) : normalizeForCompare(s);
    if (k && k.length >= 2) variants.add(k);
  };
  add(title);
  // Also extract bilingual parts (e.g. "アイドル - Idol", "夜に駆ける (Racing into the Night)")
  const parts = String(title || '').split(/\s+[-–—/]\s+|\s*[()（）「」『』【】]\s*/);
  for (const p of parts) {
    const trimmed = p.trim();
    if (trimmed.length >= 2) add(trimmed);
  }
  return variants;
}

function isSameSongVariant(titleA, titleB, artist = '') {
  const varsA = getTitleVariants(titleA, artist);
  const varsB = getTitleVariants(titleB, artist);
  for (const v of varsA) {
    if (varsB.has(v)) return true;
  }
  return false;
}

function isLiveArtistAlbum(albumTitle = '') {
  const s = String(albumTitle || '').trim();
  if (!s) return false;
  return /(?:[\(\[【（\-–—/|]\s*live\b|^live\s+(?:at|in|from|on|@|album|ep|concert|tour|session|sessions|19\d{2}|20\d{2}|'\d{2}|8\b)|\blive\s+(?:at|in|from|on|@|19\d{2}|20\d{2}|'\d{2}|8\b|version|ver\.?|performance|session|sessions|recording|concert|tour|lounge|unplugged)|\b(?:world\s*tour|dome\s*tour|arena\s*tour|stadium\s*tour|concert|mtv\s*unplugged|tiny\s*desk|the\s*first\s*take|bbc\s*radio\s*1\s*live\s*lounge|vevo\s*live|killing\s*voice|it'?s\s*live|colors\s*show)\b)/i.test(s);
}

function isLiveArtistTrack(title = '', albumName = '') {
  if (isLiveArtistAlbum(albumName)) return true;
  const t = String(title || '').trim();
  if (!t) return false;
  if (/[\(\[【（]\s*live(?:\b|[\)\]】）])|[-–—/|]\s*live(?:\b|$)/i.test(t)) return true;
  if (/\blive\s+(?:at|from|@)\b|\blive\s+(?:version|ver\.?|performance|session|sessions|recording|medley|concert|tour|lounge|broadcast|stage|encore|album|ep|dvd|blu-?ray)\b|\blive\s+(?:19\d{2}|20\d{2}|'\d{2})\b/i.test(t)) return true;
  if (/\b(?:the\s*first\s*take|tiny\s*desk(?:\s*concert)?|mtv\s*unplugged|bbc\s*radio\s*1\s*live\s*lounge|vevo\s*live|vevo\s*dscvr|a\s*colors\s*show|colors\s*show|npr\s*music|kexp|mahogany\s*session|triple\s*j\s*like\s*a\s*version|killing\s*voice|it'?s\s*live)\b|[\(\[【（\-–—/|]\s*(?:live\s+in\b|concert\b|world\s*tour\b|dome\s*tour\b|arena\s*tour\b|stadium\s*tour\b|tour\s*live\b|unplugged\b|encore\b|fancam\b)/i.test(t)) return true;
  return false;
}

function formatArtistAvatarUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url || url.includes('/images/supermix.jpg')) return '';
  if (url.includes('googleusercontent.com')) {
    if (/=w\d+-h\d+[^"]*/.test(url)) {
      return url.replace(/=w\d+-h\d+[^"]*/, '=w400-h400-p-l90-rj');
    }
    if (/=s\d+[^"]*/.test(url)) {
      return url.replace(/=s\d+[^"]*/, '=w400-h400-p-l90-rj');
    }
  }
  return url;
}

function isNonSongArtistVideo(title = '') {
  const t = String(title || '').trim();
  if (!t) return true;
  return /\b(?:crossfade|digest|teaser|trailer|preview|making(?:\s*of)?|behind\s*the\s*scenes|bts\b|vlog|interview|commentary|reaction|dance\s*practice|choreography|shorts?|commercial|spot\b|announcement|highlight\s*medley|tracklist|album\s*sampler|audio\s*snippet|tutorial|unboxing|q\s*&\s*a|podcast|documentary|message\s*video|greeting|countdown)\b|クロスフェード|ティザー|トレーラー|メイキング|ダイジェスト|全曲試聴|視聴動画|티저|트레일러|메이킹|하이라이트\s*메들리|안무\s*영상|비하인드/i.test(t);
}

function parseDurationTextToSec(durStr = '') {
  const s = String(durStr || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map(n => parseInt(n, 10));
  if (parts.some(n => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function formatArtistTrackThumb(rawUrl, fallback = '/images/supermix.jpg') {
  const url = String(rawUrl || '').trim();
  if (!url) return fallback;
  if (url.includes('googleusercontent.com')) {
    return url.replace(/=w\d+-h\d+[^"]*/, '=w226-h226-l85-rw');
  }
  if (url.includes('ytimg.com')) {
    return url.replace(/\/vi\/([^/]+)\/(?:hqdefault|mqdefault|sddefault|maxresdefault)\.jpg.*/i, '/vi_webp/$1/mqdefault.webp');
  }
  return url;
}

function normalizeArtistTrackDedupKey(title = '') {
  let s = String(title || '').toLowerCase();
  if (!s) return '';

  const meaningfulVersionRe = /\b(?:acoustic|remix|japanese|english|korean|chinese|instrumental|piano|orchestral|demo|extended)\b/i;
  const decorativeTagRe = /\b(?:official\s*(?:audio|video|mv|music\s*video|lyric\s*video|visualizer)|lyric\s*video|audio|video|remaster(?:ed)?(?:\s*\d{4})?|feat\.?|ft\.?|featuring|explicit|clean|single\s*version|album\s*version|radio\s*edit|hd|hq|4k)\b/i;

  // Strip decorative parenthetical/bracketed tags while preserving meaningful version tags
  s = s.replace(/[\(\[【（]([^\)\]】）]*)[\)\]】）]/g, (full, inner) => {
    if (meaningfulVersionRe.test(inner)) return ` ${inner} `;
    if (decorativeTagRe.test(inner)) return ' ';
    return full;
  });

  // Strip trailing dash decorative suffixes (e.g. "- Remastered 2011", "- Radio Edit")
  s = s.replace(/\s*[-–—]\s*(?:\d{4}\s*)?(?:remaster(?:ed)?(?:\s*\d{4})?|single\s*version|album\s*version|radio\s*edit|explicit|official\s*(?:audio|video))\s*$/gi, ' ');

  // Collapse punctuation & whitespace while keeping letters/digits across scripts
  s = s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return s;
}

async function runWithConcurrency(items, concurrency, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency || 1, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      try {
        results[idx] = await worker(items[idx], idx);
      } catch (err) {
        results[idx] = null;
      }
    }
  });

  await Promise.all(runners);
  return results;
}

function extractPlaylistItemAlbumName(item) {
  if (item?.album?.name) return String(item.album.name).trim();
  const cols = item?.flex_columns;
  if (!Array.isArray(cols) || cols.length <= 2) return '';
  for (let i = 2; i < cols.length; i++) {
    const txt = String(cols[i]?.title?.text || '').trim();
    if (!txt) continue;
    if (/\b(?:plays?|views?|listeners?)\b/i.test(txt)) continue;
    if (/^\d+:\d+$/.test(txt)) continue;
    return txt;
  }
  return '';
}

function mapArtistPlaylistItem(item, artistInfo) {
  if (!item || !item.id) return null;
  const rawItemThumb = item.thumbnails?.[0]?.url || item.thumbnail?.contents?.[0]?.url || artistInfo.avatar || '/images/supermix.jpg';
  const itemArtist = Array.isArray(item.artists) && item.artists.length > 0
    ? item.artists.map(a => a.name).join(', ')
    : (typeof item.author === 'string' && item.author.trim()
      ? item.author.trim()
      : (item.flex_columns?.[1]?.title?.text && !/\b(?:plays?|views?|listeners?)\b/i.test(item.flex_columns[1].title.text)
        ? item.flex_columns[1].title.text
        : artistInfo.name));
  const durationStr = typeof item.duration === 'string' ? item.duration : (item.duration?.text || '3:30');
  const albumName = extractPlaylistItemAlbumName(item);

  return {
    id: item.id,
    title: item.title || 'Unknown Title',
    artist: itemArtist || artistInfo.name,
    album: albumName,
    duration: durationStr,
    thumbnail: formatArtistTrackThumb(rawItemThumb, artistInfo.avatar || '/images/supermix.jpg'),
    type: 'youtube',
    isOfficial: true,
    tag: 'OFFICIAL',
    source: 'ytmusic'
  };
}

function cleanArtistQueryName(rawName = '') {
  const original = String(rawName || '').trim();
  if (!original) return '';

  let s = original.replace(/\s*-\s*Topic$/i, '').trim();
  if (/^ayase\s*\/\s*yoasobi$/i.test(s)) return 'YOASOBI';
  if (/\s*\/\s*n-buna(?:\s+official)?$/i.test(s)) {
    s = s.split(/\s*\/\s*/)[0].trim();
  }

  let prev;
  do {
    prev = s;
    s = s
      .replace(/[【（(]\s*(?:公式|official(?:\s*channel)?)\s*[】）)]/gi, '')
      .replace(/\s*(?:公式|ちゃんねる|チャンネル)\s*$/g, '')
      .replace(/\s+(?:official(?:\s+(?:youtube|music)?\s*channel)?|youtube\s+channel|music\s+channel|channel|vevo)\s*$/i, '')
      .trim();
  } while (s !== prev && s.length > 0);

  return s || original;
}

function parseArtistAudienceCount(subtitle = '') {
  const s = String(subtitle || '');
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*([KMB])?\s*(?:monthly\s*audience|monthly\s*listeners|subscribers?|pendengar|pelanggan)/i);
  if (!m) return 0;
  const num = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return 0;
  const unit = (m[2] || '').toUpperCase();
  if (unit === 'B') return Math.round(num * 1e9);
  if (unit === 'M') return Math.round(num * 1e6);
  if (unit === 'K') return Math.round(num * 1e3);
  return Math.round(num);
}

function pickBestArtistSearchItem(items, targetName) {
  const valid = (Array.isArray(items) ? items : []).filter(it => it && (it.id || it.endpoint?.payload?.browseId));
  if (valid.length === 0) return null;

  const targetNorm = normalizeForCompare(targetName);
  const scored = valid.map((it, idx) => {
    const name = it.name || it.title?.text || it.title || '';
    const sub = it.subtitle?.text || it.subscribers || '';
    return {
      item: it,
      idx,
      norm: normalizeForCompare(name),
      audience: parseArtistAudienceCount(sub)
    };
  });

  const exact = scored.filter(s => targetNorm && s.norm === targetNorm);
  const exactWithAudience = exact.filter(s => s.audience > 0).sort((a, b) => b.audience - a.audience);
  if (exactWithAudience.length > 0) return exactWithAudience[0].item;

  if (exact.length > 0) {
    // Exact match exists without audience (likely a stub channel) — prefer a major matching artist if present
    const majorMatch = scored
      .filter(s => s.audience >= 10000 && targetNorm && (s.norm.includes(targetNorm) || targetNorm.includes(s.norm) || s.idx === 0))
      .sort((a, b) => b.audience - a.audience);
    if (majorMatch.length > 0) return majorMatch[0].item;
    return exact[0].item;
  }

  const top3ByAudience = scored.slice(0, 3).sort((a, b) => b.audience - a.audience);
  return top3ByAudience[0]?.item || valid[0];
}

async function fetchArtistOfficialCatalog(rawArtistName, options = {}) {
  const { fullDiscography = false } = options;
  const rawStripped = (rawArtistName || '').replace(/\s*-\s*Topic$/i, '').trim();
  const artistName = cleanArtistQueryName(rawStripped) || rawStripped;
  if (!artistName) {
    return { artistInfo: { name: '', subtitle: '', avatar: '/images/supermix.jpg', banner: '' }, allOfficialTracks: [], hasOfficialPlaylist: false };
  }

  const cacheKey = normalizeForCompare(artistName) || artistName.toLowerCase();
  const cached = artistCatalogCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < ARTIST_CATALOG_TTL_MS)) {
    if (!fullDiscography || cached.isFullDiscography) {
      return cached.data;
    }
  }

  const yt = await getInnertube();
  let artistInfo = {
    name: artistName,
    subtitle: 'Artis Terverifikasi',
    avatar: '',
    banner: ''
  };

  let allOfficialTracks = [];
  let hasOfficialPlaylist = false;

  if (yt && yt.music) {
    const resolveArtistChannelOnce = async (queryStr) => {
      const targetNorm = normalizeForCompare(queryStr);
      let candidate = null;

      // Attempt A: General YouTube Music search (MusicCardShelf + MusicShelf artist scan)
      try {
        const searchRes = await yt.music.search(queryStr);
        const contents = searchRes?.contents || [];
        const card = contents.find(c => c.type === 'MusicCardShelf');
        if (card) {
          const cardBrowseId = card.title?.endpoint?.payload?.browseId || card.on_tap?.payload?.browseId || null;
          const cardSub = String(card.subtitle?.text || '').trim();
          const isCardArtist = Boolean(cardBrowseId && (/^artist\b|^artis\b/i.test(cardSub) || String(cardBrowseId).startsWith('UC')));
          if (isCardArtist) {
            const rawThumb = card.thumbnail?.contents?.[0]?.url || card.thumbnail?.[0]?.url || '';
            candidate = {
              browseId: cardBrowseId,
              name: card.title?.text || '',
              subtitle: cardSub,
              avatar: formatArtistAvatarUrl(rawThumb),
              audience: parseArtistAudienceCount(cardSub)
            };
          }
        }

        if (!candidate) {
          const artistItems = [];
          for (const sec of contents) {
            if (sec?.type !== 'MusicShelf' || !Array.isArray(sec.contents)) continue;
            for (const it of sec.contents) {
              const bid = it?.id || it?.endpoint?.payload?.browseId || '';
              if (typeof bid === 'string' && bid.startsWith('UC')) {
                const itNorm = normalizeForCompare(it.name || it.title?.text || it.title || '');
                if (targetNorm && itNorm === targetNorm) {
                  artistItems.push(it);
                }
              }
            }
          }
          const shelfMatch = pickBestArtistSearchItem(artistItems, queryStr);
          if (shelfMatch) {
            const sub = shelfMatch.subtitle?.text || shelfMatch.subscribers || '';
            const rawThumb = shelfMatch.thumbnails?.[0]?.url || shelfMatch.thumbnail?.contents?.[0]?.url || '';
            candidate = {
              browseId: shelfMatch.id || shelfMatch.endpoint?.payload?.browseId || null,
              name: shelfMatch.name || shelfMatch.title?.text || shelfMatch.title || '',
              subtitle: sub,
              avatar: formatArtistAvatarUrl(rawThumb),
              audience: parseArtistAudienceCount(sub)
            };
          }
        }
      } catch (genErr) {
        console.warn('Artist general search warning:', genErr.message);
      }

      // Attempt B: Dedicated artist search (runs if Attempt A failed/missed OR returned a 0-audience stub)
      if (!candidate || candidate.audience === 0) {
        try {
          const artistSearch = await yt.music.search(queryStr, { type: 'artist' });
          const shelf = artistSearch?.contents?.find(c => Array.isArray(c.contents) && c.contents.length > 0) || artistSearch?.contents?.[0];
          const items = (shelf?.contents || []).filter(it => it && (it.id || it.endpoint?.payload?.browseId));
          const matchedItem = pickBestArtistSearchItem(items, queryStr);
          if (matchedItem) {
            const sub = matchedItem.subtitle?.text || matchedItem.subscribers || '';
            const rawThumb = matchedItem.thumbnails?.[0]?.url || matchedItem.thumbnail?.contents?.[0]?.url || '';
            const fallbackCand = {
              browseId: matchedItem.id || matchedItem.endpoint?.payload?.browseId || null,
              name: matchedItem.name || matchedItem.title?.text || matchedItem.title || '',
              subtitle: sub,
              avatar: formatArtistAvatarUrl(rawThumb),
              audience: parseArtistAudienceCount(sub)
            };
            if (!candidate || fallbackCand.audience > candidate.audience) {
              candidate = fallbackCand;
            }
          }
        } catch (fallbackErr) {
          console.warn('Artist search fallback warning:', fallbackErr.message);
        }
      }

      return candidate;
    };

    try {
      let resolved = await resolveArtistChannelOnce(artistName);
      if (!resolved || !resolved.browseId) {
        await new Promise(r => setTimeout(r, 250));
        resolved = await resolveArtistChannelOnce(artistName);
      }

      let artistBrowseId = null;
      if (resolved && resolved.browseId) {
        artistBrowseId = resolved.browseId;
        if (resolved.name) artistInfo.name = resolved.name;
        if (resolved.subtitle) artistInfo.subtitle = resolved.subtitle;
        if (resolved.avatar) {
          artistInfo.avatar = resolved.avatar;
          artistInfo.banner = resolved.avatar;
        }
      }

      if (artistBrowseId) {
        try {
          let artistChannel = null;
          try {
            artistChannel = await yt.music.getArtist(artistBrowseId);
          } catch (chanFirstErr) {
            await new Promise(r => setTimeout(r, 250));
            artistChannel = await yt.music.getArtist(artistBrowseId);
          }
          if (artistChannel?.header?.title?.text && normalizeForCompare(artistInfo.name) === normalizeForCompare(artistName)) {
            artistInfo.name = artistChannel.header.title.text;
          }
          if (!artistInfo.avatar) {
            const headerContents = artistChannel?.header?.thumbnail?.contents || artistChannel?.header?.foreground_thumbnail?.contents || [];
            const rawHeaderThumb = headerContents[0]?.url || headerContents[headerContents.length - 1]?.url || '';
            const headerAvatar = formatArtistAvatarUrl(rawHeaderThumb);
            if (headerAvatar) {
              artistInfo.avatar = headerAvatar;
              artistInfo.banner = headerAvatar;
            }
          }
          const sections = artistChannel.sections || [];
          const topSongsShelf = sections.find(sec =>
            sec.type === 'MusicShelf' || /top songs|songs|lagu/i.test(sec.title?.text || sec.header?.title?.text || '')
          );

          const topSongsTracks = [];
          const playlistBrowseId = topSongsShelf?.endpoint?.payload?.browseId;
          if (playlistBrowseId) {
            let pl = await yt.music.getPlaylist(playlistBrowseId);
            const rawPlaylistItems = [...(pl?.items || [])];

            if (fullDiscography && pl) {
              let contCount = 0;
              try {
                while (pl.has_continuation && contCount < 10) {
                  pl = await pl.getContinuation();
                  if (Array.isArray(pl?.items) && pl.items.length > 0) {
                    rawPlaylistItems.push(...pl.items);
                  } else {
                    break;
                  }
                  contCount++;
                }
              } catch (contErr) {
                console.warn('Artist playlist continuation warning:', contErr.message);
              }
            }

            for (const item of rawPlaylistItems) {
              const mapped = mapArtistPlaylistItem(item, artistInfo);
              if (mapped) topSongsTracks.push(mapped);
            }
          }

          // Fallback seed tracks directly from topSongsShelf if playlist wasn't available or returned empty
          if (topSongsTracks.length === 0 && Array.isArray(topSongsShelf?.contents)) {
            for (const item of topSongsShelf.contents) {
              const mapped = mapArtistPlaylistItem(item, artistInfo);
              if (mapped) topSongsTracks.push(mapped);
            }
          }

          const albumTracks = [];
          const singleTracks = [];
          const videoTracks = [];

          if (fullDiscography) {
            const collectSectionReleases = async (sec) => {
              if (!sec) return [];
              let rawList = [];
              const ep = sec.header?.more_content?.endpoint || sec.endpoint;
              if (ep) {
                try {
                  const page = await ep.call(yt.actions, { client: 'YTMUSIC', parse: true });
                  rawList = page.contents_memo?.get('MusicTwoRowItem') || [];
                } catch (epErr) {
                  console.warn('Artist section browse warning:', epErr.message);
                }
              }
              if (!rawList || rawList.length === 0) {
                rawList = sec.contents || [];
              }
              const seenRelIds = new Set();
              const releases = [];
              for (const r of rawList) {
                const relId = r?.id || r?.endpoint?.payload?.browseId || '';
                const relTitle = String(r?.title?.text || r?.title || '').trim();
                const relSub = String(r?.subtitle?.text || '').trim();
                const relThumb = r?.thumbnail?.[0]?.url || r?.thumbnail?.contents?.[0]?.url || '';
                if (!relId || !relTitle || seenRelIds.has(relId)) continue;
                if (isLiveArtistAlbum(relTitle)) continue;
                seenRelIds.add(relId);
                releases.push({ id: relId, title: relTitle, subtitle: relSub, thumb: relThumb });
              }
              return releases;
            };

            const fetchAlbumReleaseTracks = async (rel) => {
              const alb = await yt.music.getAlbum(rel.id);
              const albTitle = String(alb?.header?.title?.text || rel.title || '').trim();
              const headerThumbs = alb?.header?.thumbnail?.contents;
              const rawCover = (Array.isArray(headerThumbs) && headerThumbs.length > 0
                ? headerThumbs[headerThumbs.length - 1]?.url
                : '') || rel.thumb || artistInfo.avatar;
              const coverThumb = formatArtistTrackThumb(rawCover, artistInfo.avatar || '/images/supermix.jpg');
              const contents = alb?.contents || [];
              return contents.map(tr => {
                if (!tr || !tr.id) return null;
                const trArtist = Array.isArray(tr.artists) && tr.artists.length > 0
                  ? tr.artists.map(a => a.name).join(', ')
                  : (tr.flex_columns?.[1]?.title?.text && !/\b(?:plays?|views?|listeners?)\b/i.test(tr.flex_columns[1].title.text)
                    ? tr.flex_columns[1].title.text
                    : artistInfo.name);
                const durationStr = typeof tr.duration === 'string' ? tr.duration : (tr.duration?.text || '3:30');
                return {
                  id: tr.id,
                  title: tr.title || 'Unknown Title',
                  artist: trArtist || artistInfo.name,
                  album: albTitle,
                  duration: durationStr,
                  thumbnail: coverThumb,
                  type: 'youtube',
                  isOfficial: true,
                  tag: 'OFFICIAL',
                  source: 'ytmusic'
                };
              }).filter(Boolean);
            };

            const albumsSec = sections.find(sec => /^albums$/i.test(String(sec.header?.title?.text || sec.title?.text || '').trim()));
            const singlesSec = sections.find(sec => /^singles(?:\s*&\s*eps?)?$|^eps?$/i.test(String(sec.header?.title?.text || sec.title?.text || '').trim()));
            const videosSec = sections.find(sec => /^videos$/i.test(String(sec.header?.title?.text || sec.title?.text || '').trim()));
            const videosPlaylistId = videosSec?.header?.more_content?.endpoint?.payload?.browseId || videosSec?.endpoint?.payload?.browseId || null;

            const [studioAlbums, singleReleases, videosPl] = await Promise.all([
              collectSectionReleases(albumsSec),
              collectSectionReleases(singlesSec),
              videosPlaylistId
                ? yt.music.getPlaylist(videosPlaylistId).catch(() => null)
                : Promise.resolve(null)
            ]);

            if (studioAlbums.length > 0) {
              const albResults = await runWithConcurrency(studioAlbums.slice(0, 40), 8, fetchAlbumReleaseTracks);
              for (const list of albResults) {
                if (Array.isArray(list)) albumTracks.push(...list);
              }
            }

            let singlesToFetch = singleReleases;
            if (singleReleases.length > 75) {
              const coveredTitleKeys = new Set();
              for (const t of topSongsTracks) {
                const k = normalizeArtistTrackDedupKey(t.title);
                if (k) coveredTitleKeys.add(k);
              }
              for (const t of albumTracks) {
                const k = normalizeArtistTrackDedupKey(t.title);
                if (k) coveredTitleKeys.add(k);
              }
              const prioritySingles = [];
              const otherSingles = [];
              for (const rel of singleReleases) {
                const isEp = /\bep\b/i.test(rel.subtitle || '') || /\bep\b/i.test(rel.title || '');
                const k = normalizeArtistTrackDedupKey(rel.title);
                if (isEp || !k || !coveredTitleKeys.has(k)) {
                  prioritySingles.push(rel);
                } else {
                  otherSingles.push(rel);
                }
              }
              singlesToFetch = [...prioritySingles, ...otherSingles].slice(0, 75);
            }

            if (singlesToFetch.length > 0) {
              const singleResults = await runWithConcurrency(singlesToFetch, 8, fetchAlbumReleaseTracks);
              for (const list of singleResults) {
                if (Array.isArray(list)) singleTracks.push(...list);
              }
            }

            // Collect official covers / channel-only songs uploaded by the artist themselves
            if (videosPl && Array.isArray(videosPl.items) && videosPl.items.length > 0) {
              const videoOwnerAliases = Array.from(new Set(
                [artistInfo.name, artistName, rawStripped, ...rawStripped.split(/\s*\/\s*/)]
                  .map(s => cleanArtistQueryName(s))
                  .filter(Boolean)
              ));
              for (const item of videosPl.items) {
                if (!item || !item.id) continue;
                const rawVideoArtist = Array.isArray(item.artists) && item.artists.length > 0
                  ? item.artists.map(a => a.name).join(', ')
                  : (typeof item.author === 'string' && item.author.trim()
                    ? item.author.trim()
                    : (item.flex_columns?.[1]?.title?.text && !/\b(?:plays?|views?|listeners?)\b/i.test(item.flex_columns[1].title.text)
                      ? item.flex_columns[1].title.text
                      : ''));
                if (!videoOwnerAliases.some(alias => isStrictArtistMatch(alias, rawVideoArtist, ''))) continue;
                const mapped = mapArtistPlaylistItem(item, artistInfo);
                if (!mapped) continue;
                if (isLiveArtistTrack(mapped.title, mapped.album)) continue;
                if (isNonSongArtistVideo(mapped.title)) continue;
                const sec = parseDurationTextToSec(mapped.duration);
                if (sec > 0 && (sec < 45 || sec > 720)) continue;
                videoTracks.push(mapped);
              }
            }
          }

          // Merge in priority order (Top Songs -> Studio Albums -> Singles/EPs) & deduplicate
          const merged = [...topSongsTracks, ...albumTracks, ...singleTracks];
          const seenIds = new Set();
          const seenTitleKeys = new Set();
          const seenTitleVariants = new Set();
          allOfficialTracks = [];
          for (const t of merged) {
            if (!t || !t.id) continue;
            if (seenIds.has(t.id)) continue;
            const titleKey = normalizeArtistTrackDedupKey(t.title);
            if (titleKey && seenTitleKeys.has(titleKey)) continue;
            seenIds.add(t.id);
            if (titleKey) seenTitleKeys.add(titleKey);
            for (const v of getTitleVariants(t.title, artistInfo.name)) {
              if (v && v.length >= 2) seenTitleVariants.add(v);
            }
            allOfficialTracks.push(t);
          }

          // Append official artist-owned videos/covers only if not already present in audio catalog
          for (const vt of videoTracks) {
            if (!vt || !vt.id || seenIds.has(vt.id)) continue;
            const titleKey = normalizeArtistTrackDedupKey(vt.title);
            if (titleKey && seenTitleKeys.has(titleKey)) continue;
            const variants = getTitleVariants(vt.title, artistInfo.name);
            let dupVariant = false;
            for (const v of variants) {
              if (v && v.length >= 2 && seenTitleVariants.has(v)) {
                dupVariant = true;
                break;
              }
            }
            if (dupVariant) continue;
            seenIds.add(vt.id);
            if (titleKey) seenTitleKeys.add(titleKey);
            for (const v of variants) {
              if (v && v.length >= 2) seenTitleVariants.add(v);
            }
            allOfficialTracks.push(vt);
          }

          if (!artistInfo.avatar && allOfficialTracks.length > 0) {
            const goodThumb = allOfficialTracks.find(t => t && t.thumbnail && !t.thumbnail.includes('supermix.jpg'))?.thumbnail || '';
            if (goodThumb) {
              artistInfo.avatar = goodThumb;
              artistInfo.banner = goodThumb;
            }
          }

          hasOfficialPlaylist = allOfficialTracks.length > 0;
        } catch (chanErr) {
          console.warn('Artist official playlist fetch warning:', chanErr.message);
        }
      }
    } catch (metaErr) {
      console.warn('Artist metadata fetch warning:', metaErr.message);
    }
  }

  const data = { artistInfo, allOfficialTracks, hasOfficialPlaylist };
  if (allOfficialTracks.length > 0) {
    artistCatalogCache.set(cacheKey, { data, isFullDiscography: Boolean(fullDiscography), timestamp: Date.now() });
    if (artistCatalogCache.size > 200) {
      artistCatalogCache.delete(artistCatalogCache.keys().next().value);
    }
  }
  return data;
}

// 2.65 Dedicated Artist Showcase & Songs API (Pure Discography & Strict Artist Filtering)
app.get('/api/artist/:name', async (req, res) => {
  const rawArtistName = (req.params.name || '').trim();
  if (!rawArtistName) {
    return res.status(400).json({ success: false, error: 'Artist name required' });
  }

  const artistName = rawArtistName.replace(/\s*-\s*Topic$/i, '').trim();
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.max(10, Math.min(50, parseInt(req.query.limit) || 20));
  const q = String(req.query.q || '').trim().toLowerCase();

  try {
    const { artistInfo, allOfficialTracks, hasOfficialPlaylist } = await fetchArtistOfficialCatalog(artistName, { fullDiscography: true });

    let filtered = [];
    if (hasOfficialPlaylist && allOfficialTracks.length > 0) {
      filtered = allOfficialTracks.filter(t => !isLiveArtistTrack(t.title, t.album));
    } else {
      let rawTracks = await searchYouTubeMusicSongs(artistName, 50, q ? 1 : page);
      if ((!rawTracks || rawTracks.length === 0) && page === 1) {
        rawTracks = await searchYouTubeMusicSongs(`${artistName} songs`, 50, 1);
      }

      filtered = (rawTracks || []).filter(t =>
        isStrictArtistMatch(artistInfo.name, t.artist, t.title) &&
        !isLiveArtistTrack(t.title, t.album)
      );
    }

    if (q) {
      filtered = filtered.filter(t => {
        const title = (t.title || '').toLowerCase();
        const artist = (t.artist || '').toLowerCase();
        const album = (t.album || '').toLowerCase();
        return title.includes(q) || artist.includes(q) || album.includes(q);
      });
    }

    const totalTracks = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalTracks / limit));
    const startIdx = (hasOfficialPlaylist && allOfficialTracks.length > 0) || q ? (page - 1) * limit : 0;
    const paginatedTracks = filtered.slice(startIdx, startIdx + limit);
    const hasMore = (hasOfficialPlaylist && allOfficialTracks.length > 0) || q
      ? filtered.length > startIdx + limit
      : filtered.length >= limit;

    if ((!artistInfo.avatar || artistInfo.avatar.includes('supermix.jpg')) && paginatedTracks.length > 0) {
      const validThumb = paginatedTracks.find(t => t && t.thumbnail && !t.thumbnail.includes('supermix.jpg'))?.thumbnail || '';
      artistInfo.avatar = validThumb;
      artistInfo.banner = validThumb;
    } else if (artistInfo.avatar && artistInfo.avatar.includes('supermix.jpg')) {
      artistInfo.avatar = '';
      artistInfo.banner = '';
    }

    res.json({
      success: true,
      artist: artistInfo,
      tracks: paginatedTracks,
      totalTracks,
      totalPages,
      page,
      limit,
      hasMore
    });
  } catch (error) {
    console.error('Error fetching artist details:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// 2.66 Single-Track Auto-Radio & Related Up-Next API (Same Artist Majority First -> Related Tracks)
app.get('/api/track/related', async (req, res) => {
  const videoId = String(req.query.id || '').trim();
  const rawTitle = String(req.query.title || '').trim();
  const rawArtist = String(req.query.artist || '').trim();
  const isExtend = req.query.extend === '1' || req.query.extend === 'true';
  const limit = Math.max(6, Math.min(24, parseInt(req.query.limit, 10) || 16));

  const excludeIds = new Set(
    String(req.query.excludeIds || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
  );
  if (videoId) excludeIds.add(videoId);

  const excludeTitles = String(req.query.excludeTitles || '')
    .split('||')
    .map(s => s.trim())
    .filter(Boolean);

  if (!videoId && !rawTitle && !rawArtist) {
    return res.status(400).json({ success: false, error: 'Track id, title, or artist is required' });
  }

  try {
    let primaryArtist = extractPrimaryArtistName(rawArtist, rawTitle);
    const seedTitle = rawTitle || '';
    const wantsAltVersion = /\b(karaoke|cover|remix|dj|instrumental|piano|sped up|slowed|live|acoustic|nightcore)\b/i.test(seedTitle);

    // Fetch YouTube Music UpNext and Artist Official Catalog concurrently
    const [upNextData, initialCatalog] = await Promise.all([
      (videoId && videoId.length === 11) ? tasteFeed.getUpNextDetailed(videoId, 38) : Promise.resolve({ seedArtist: '', tracks: [] }),
      primaryArtist ? fetchArtistOfficialCatalog(primaryArtist) : Promise.resolve({ artistInfo: { name: '' }, allOfficialTracks: [], hasOfficialPlaylist: false })
    ]);

    let artistCatalog = initialCatalog;
    const canonicalFromUpNext = extractPrimaryArtistName(upNextData?.seedArtist || '', seedTitle);
    if (canonicalFromUpNext && (!primaryArtist || normalizeForCompare(canonicalFromUpNext) !== normalizeForCompare(primaryArtist))) {
      // If UpNext revealed a cleaner canonical artist (e.g. channel was label/producer), fetch that artist's catalog
      if (!artistCatalog.allOfficialTracks.length || LABEL_CHANNEL_REGEX.test(rawArtist)) {
        primaryArtist = canonicalFromUpNext;
        artistCatalog = await fetchArtistOfficialCatalog(primaryArtist);
      }
    }

    let artistPool = artistCatalog.allOfficialTracks || [];
    if (primaryArtist && artistPool.length < 6) {
      const searchPool = await searchYouTubeMusicSongs(primaryArtist, 25, 1);
      const filteredSearch = searchPool.filter(t => isStrictArtistMatch(primaryArtist, t.artist, t.title));
      artistPool = [...artistPool, ...filteredSearch];
    }

    const upNextTracks = upNextData?.tracks || [];
    const seenIds = new Set(excludeIds);
    const seenTitleSamples = [seedTitle, ...excludeTitles].filter(Boolean);

    const isEligibleTrack = (t) => {
      if (!t || !t.id || !t.title) return false;
      if (seenIds.has(t.id)) return false;

      if (!wantsAltVersion) {
        const isKnockoff = /\b(karaoke|originally performed by|tribute to|piano version|piano karaoke|instrumental version|music box|sped up|slowed|nightcore|tribute)\b/i.test(t.title);
        if (isKnockoff) return false;
        if (applyVersionMismatchPenalty(100, t.title, seedTitle) <= 0) return false;
      }

      for (const prevTitle of seenTitleSamples) {
        if (isSameSongVariant(t.title, prevTitle, primaryArtist || t.artist)) {
          return false;
        }
      }
      return true;
    };

    const markAccepted = (t) => {
      seenIds.add(t.id);
      seenTitleSamples.push(t.title);
    };

    const sameArtistCandidates = [];
    const relatedOtherCandidates = [];

    // Collect UpNext tracks first so YouTube Music's strong track-to-track affinity stays high
    for (const t of upNextTracks) {
      if (!isEligibleTrack(t)) continue;
      markAccepted(t);
      if (primaryArtist && isStrictArtistMatch(primaryArtist, t.artist, t.title)) {
        sameArtistCandidates.push({ ...t, relationType: 'same-artist' });
      } else {
        relatedOtherCandidates.push({ ...t, relationType: 'related' });
      }
    }

    // Add artist catalog songs (lightly shuffled beyond top 2 so repeated plays feel fresh)
    const filteredCatalog = [];
    for (const t of artistPool) {
      if (!isEligibleTrack(t)) continue;
      if (primaryArtist && !isStrictArtistMatch(primaryArtist, t.artist, t.title)) continue;
      markAccepted(t);
      filteredCatalog.push({ ...t, relationType: 'same-artist' });
    }
    const shuffledCatalog = tasteFeed.generateHypermix
      ? [...filteredCatalog.slice(0, 2), ...filteredCatalog.slice(2).sort(() => Math.random() - 0.5)]
      : filteredCatalog;
    sameArtistCandidates.push(...shuffledCatalog);

    // Fallback if relatedOtherCandidates is empty (e.g. non-11-char ID or empty UpNext)
    if (relatedOtherCandidates.length === 0 && primaryArtist) {
      const simTracks = await searchYouTubeMusicSongs(`${primaryArtist} mix`, 15, 1);
      for (const t of simTracks) {
        if (!isEligibleTrack(t)) continue;
        markAccepted(t);
        if (isStrictArtistMatch(primaryArtist, t.artist, t.title)) {
          sameArtistCandidates.push({ ...t, relationType: 'same-artist' });
        } else {
          relatedOtherCandidates.push({ ...t, relationType: 'related' });
        }
      }
    }

    // Build queue: majority same artist first (first 4 songs same artist), then 2:1 interleave
    const queueTracks = [];
    let sIdx = 0;
    let rIdx = 0;

    if (!isExtend) {
      const initialLeadCount = Math.min(4, sameArtistCandidates.length);
      while (sIdx < initialLeadCount && queueTracks.length < limit) {
        queueTracks.push(sameArtistCandidates[sIdx++]);
      }
    }

    while (queueTracks.length < limit && (sIdx < sameArtistCandidates.length || rIdx < relatedOtherCandidates.length)) {
      const burstSame = isExtend ? 1 : 2;
      for (let i = 0; i < burstSame && sIdx < sameArtistCandidates.length && queueTracks.length < limit; i++) {
        queueTracks.push(sameArtistCandidates[sIdx++]);
      }
      if (rIdx < relatedOtherCandidates.length && queueTracks.length < limit) {
        queueTracks.push(relatedOtherCandidates[rIdx++]);
      }
      if (sIdx >= sameArtistCandidates.length && rIdx < relatedOtherCandidates.length && queueTracks.length < limit) {
        queueTracks.push(relatedOtherCandidates[rIdx++]);
      }
    }

    res.json({
      success: true,
      seedArtist: primaryArtist || rawArtist || '',
      sameArtistCount: queueTracks.filter(t => t.relationType === 'same-artist').length,
      relatedCount: queueTracks.filter(t => t.relationType === 'related').length,
      tracks: queueTracks
    });
  } catch (error) {
    console.warn('Track related error:', error.message);
    res.status(500).json({ success: false, error: 'Failed to resolve related tracks' });
  }
});

// 2.7 Smart Personalized Recommendations (Supermix & Liked Radio)
app.post('/api/recommendations/supermix', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  try {
    const { topArtists, favorites, history, importedPlaylists } = req.body || {};
    const userKey = req.headers['x-device-id'] || req.body?.deviceId || null;
    let effectiveImported = Array.isArray(importedPlaylists) && importedPlaylists.length > 0
      ? importedPlaylists
      : playlistDb.getAllPlaylists(userKey).filter(p => p.isImported || p.source === 'spotify' || p.source === 'youtube');

    const supermix = await homeData.generatePersonalizedSupermix({
      topArtists,
      favorites,
      history,
      importedPlaylists: effectiveImported
    });
    res.json({ success: true, album: supermix });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/recommendations/liked-radio', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  try {
    const { favorites } = req.body || {};
    const radio = await homeData.generateLikedRadio({ favorites });
    res.json({ success: true, album: radio });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 2.8 AI Dynamic Personalized Feed & Taste Setup (First-launch & Custom Preferences)
app.post('/api/recommendations/personalized-feed', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  try {
    const { name, genres, mood, history, favorites, importedPlaylists } = req.body || {};
    const deviceId = req.headers['x-device-id'] || req.body?.deviceId || null;
    let effectiveImported = Array.isArray(importedPlaylists) && importedPlaylists.length > 0
      ? importedPlaylists
      : playlistDb.getAllPlaylists(deviceId).filter(p => p.isImported || p.source === 'spotify' || p.source === 'youtube');

    const feed = await tasteFeed.generatePersonalizedFeed({
      name,
      genres,
      mood,
      history,
      favorites,
      importedPlaylists: effectiveImported,
      deviceId
    });
    res.json(feed);
  } catch (error) {
    console.error('Personalized feed error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/recommendations/hypermix', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  try {
    const { history, favorites, importedPlaylists } = req.body || {};
    const userKey = req.headers['x-device-id'] || req.body?.deviceId || null;
    let effectiveImported = Array.isArray(importedPlaylists) && importedPlaylists.length > 0
      ? importedPlaylists
      : playlistDb.getAllPlaylists(userKey).filter(p => p.isImported || p.source === 'spotify' || p.source === 'youtube');

    const result = await tasteFeed.generateHypermix({
      history,
      favorites,
      importedPlaylists: effectiveImported
    });
    res.json(result);
  } catch (error) {
    console.error('Hypermix recommendation error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/taste/genres', (req, res) => {
  res.json({ success: true, genres: tasteFeed.GENRES, moods: tasteFeed.MOODS });
});

// 3. Trending & Curated Playlists
app.get('/api/trending', async (req, res) => {
  const genre = req.query.genre || 'hits';
  
  const queryMap = {
    hits: 'Top Hits Indonesia Spotify 2026',
    pop: 'Top Pop Hits Global 2026',
    lofi: 'Lofi Hip Hop Chill Beats relaxing audio',
    rock: 'Rock Classic and Modern Hits',
    edm: 'EDM Festival Dance Music 2026',
    indie: 'Indie Indonesia viral playlist'
  };

  const searchQuery = queryMap[genre] || queryMap.hits;

  try {
    let tracks = await searchYouTubeMusicSongs(searchQuery, 15);
    if (!tracks || tracks.length < 5) {
      const results = await ytSearch(searchQuery);
      tracks = (results.videos || []).slice(0, 15).map(v => ({
        id: v.videoId,
        title: v.title,
        artist: v.author?.name || 'Popular Artist',
        duration: v.timestamp || '0:00',
        seconds: v.seconds || 0,
        thumbnail: `https://i.ytimg.com/vi_webp/${v.videoId}/mqdefault.webp`,
        views: v.views || 0,
        type: 'youtube',
        isOfficial: true,
        tag: 'OFFICIAL'
      }));
    }

    res.json({ success: true, genre, tracks, source: 'ytmusic' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 4. Suno AI Music Studio & User Creations API (Built-in Auto-Engine & Custom API)
// Helper to extract client-provided key & protect server's private key from remote devices
function getEffectiveSunoCredentials(req) {
  const clientKey = (req.headers['x-suno-api-key'] || req.query.api_key || req.body?.api_key || '').trim();
  const clientProvider = (req.headers['x-suno-provider'] || req.query.provider || req.body?.provider || '').trim();

  const ip = req.ip || req.connection?.remoteAddress || '';
  const isLocalhost = ip.includes('127.0.0.1') || ip === '::1' || ip === 'localhost';

  const isExpiredJwt = (tok) => {
    if (!tok || !tok.startsWith('eyJ')) return false;
    try {
      const parts = tok.split('.');
      if (parts.length >= 2) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
        return Boolean(payload?.exp && (payload.exp - 5) <= Date.now() / 1000);
      }
    } catch (e) {}
    return false;
  };

  // If client explicitly provided their own key, prioritize it as long as it is not an expired JWT
  if (clientKey.length > 5 && !isExpiredJwt(clientKey)) {
    return { key: clientKey, provider: clientProvider || 'suno_official', isClientKey: true };
  }

  // Only fallback to system-wide configured key if request is from local machine
  if (isLocalhost) {
    const cfg = sunoService.getConfig();
    let sysKey = (cfg.suno_api_key || '').trim();
    if (isExpiredJwt(sysKey)) {
      sysKey = '';
    }
    return {
      key: sysKey,
      provider: cfg.suno_provider || 'suno_official',
      isClientKey: false
    };
  }

  // Remote clients without their own key are unconfigured (strict stand-alone per device)
  return {
    key: '',
    provider: 'suno_official',
    isClientKey: false
  };
}

app.get('/api/suno/account', async (req, res) => {
  try {
    const creds = getEffectiveSunoCredentials(req);
    const deviceId = (req.headers['x-device-id'] || req.query.device_id || '').trim() || 'guest_default';
    const ip = req.ip || req.connection?.remoteAddress || '';
    const isLocalhost = ip.includes('127.0.0.1') || ip === '::1' || ip === 'localhost';

    // Return real account info from configured key or unconfigured state
    const info = await sunoService.getApiKeyInfo(creds.key, creds.provider);
    return res.json(info);
  } catch (error) {
    res.status(500).json({ configured: false, is_auto: false, error: error.message });
  }
});

app.get('/api/suno/config', (req, res) => {
  const creds = getEffectiveSunoCredentials(req);
  res.json({
    hasKey: Boolean(creds.key),
    provider: creds.provider || 'kie',
    customUrl: ''
  });
});

app.post('/api/suno/config', async (req, res) => {
  try {
    const { suno_api_key, suno_provider = 'kie', suno_custom_url = '' } = req.body;
    const ip = req.ip || req.connection?.remoteAddress || '';
    const isLocal = !process.env.VERCEL || ip.includes('127.0.0.1') || ip === '::1' || ip === 'localhost' || ip.includes('10.') || ip.includes('192.168.') || ip.includes('172.');
    if (!suno_api_key || suno_api_key.trim().length === 0) {
      if (isLocal) {
        sunoService.saveConfig({ suno_api_key: '', suno_provider, suno_custom_url });
      }
      return res.json({ success: true, message: 'Kembali ke Suno Auto-Engine (Built-in)' });
    }

    const testResult = await sunoService.verifyApiKey(suno_api_key, suno_provider, suno_custom_url);
    if (isLocal) {
      sunoService.saveConfig({
        suno_api_key: suno_api_key.trim(),
        suno_provider,
        suno_custom_url: suno_custom_url.trim()
      });
      if (suno_provider === 'suno_official' && suno_api_key.trim().length > 20) {
        try {
          const { session } = require('electron');
          const sunoSession = session.fromPartition('persist:suno_auth_session');
          sunoSession.cookies.set({
            url: 'https://suno.com',
            name: '__session',
            value: suno_api_key.trim(),
            domain: '.suno.com',
            path: '/',
            secure: true,
            httpOnly: false,
            sameSite: 'lax'
          }).then(() => {
            sunoSession.cookies.flushStore().catch(() => {});
            if (typeof global.initWarmSunoEngine === 'function') {
              setTimeout(() => global.initWarmSunoEngine({ forceReload: true }).catch(() => {}), 800);
            }
          }).catch(() => {});
        } catch (e) {}
      }
    }

    res.json({
      success: true,
      connected: true,
      provider: testResult.name,
      credits: testResult.credits,
      message: `Berhasil terhubung ke ${testResult.name}!`
    });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

app.get('/api/suno/creations', async (req, res) => {
  try {
    const { page = 1, pageSize = 12, q = '', sync = '' } = req.query;
    const deviceId = (req.headers['x-device-id'] || req.query.device_id || '').trim();
    const creds = getEffectiveSunoCredentials(req);

    // Sync live Suno feed when explicitly requested (e.g. sync=1 or sync button clicked)
    if (sync === '1' || sync === 'true') {
      try {
        await sunoService.syncOfficialFeed(creds.key, deviceId);
      } catch (e) {}
    }

    const result = sunoService.getCreationsPaginated({ page, pageSize, query: q, deviceId, apiKey: creds.key });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/suno/sync', async (req, res) => {
  try {
    const deviceId = (req.headers['x-device-id'] || req.body?.device_id || '').trim();
    const creds = getEffectiveSunoCredentials(req);
    const synced = await sunoService.syncOfficialFeed(creds.key, deviceId);
    res.json({ success: true, count: synced ? synced.length : 0 });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/suno/aligned-lyrics/:id', async (req, res) => {
  try {
    const clipId = req.params.id;
    const creds = getEffectiveSunoCredentials(req);
    const allCreations = sunoService.getCreations();
    const trackMeta = allCreations.find(t => t.id === clipId);
    const result = await sunoService.getAlignedLyrics(clipId, creds.key, {
      expectedLyrics: trackMeta?.lyrics || ''
    });
    if (result && result.found && Array.isArray(result.parsedLyrics)) {
      // Run Multi-Lingual Romanizer (Japanese Romaji, Chinese Pinyin, Korean Romaja)
      const romanizer = getLyricsRomanizer();

      const romanized = await romanizer.romanizeLyricsList(result.parsedLyrics, {
        tags: trackMeta?.tags || '',
        prompt: trackMeta?.prompt || '',
        title: trackMeta?.title || ''
      });

      const hasRomaji = Boolean(
        romanized.lines && romanized.lines.some(l => l.romaji || (Array.isArray(l.romajiWords) && l.romajiWords.length > 0))
      );

      return res.json({
        found: true,
        hasWordSync: result.hasWordSync,
        hasRomaji,
        detectedLang: romanized.detectedLang || null,
        parsedLyrics: romanized.lines,
        totalWords: result.totalWords
      });
    }
    if (trackMeta) {
      return res.json({
        found: false,
        incompleteAlignedLyrics: Boolean(result?.incomplete),
        fallbackLyrics: trackMeta.lyrics || '',
        fallbackSyncedLyrics: trackMeta.syncedLyrics || trackMeta.lyrics_synced || '',
        fallbackPrompt: trackMeta.prompt || '',
        seconds: trackMeta.seconds || null
      });
    }
    res.json({ found: false, incompleteAlignedLyrics: Boolean(result?.incomplete) });
  } catch (err) {
    res.status(500).json({ found: false, error: err.message });
  }
});

app.post('/api/suno/creations', (req, res) => {
  try {
    const { track } = req.body;
    const deviceId = (req.headers['x-device-id'] || req.body?.device_id || '').trim();
    if (!track || !track.id) return res.status(400).json({ success: false, error: 'Track tidak valid' });
    const saved = sunoService.addCreation(track, deviceId);
    res.json({ success: true, track: saved });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/suno/creations/:id', (req, res) => {
  try {
    const result = sunoService.deleteCreation(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/suno/generate', async (req, res) => {
  try {
    const { prompt, tags, title, make_instrumental, lyrics, model } = req.body;
    const creds = getEffectiveSunoCredentials(req);
    const deviceId = (req.headers['x-device-id'] || req.body?.device_id || '').trim() || 'guest_default';
    const ip = req.ip || req.connection?.remoteAddress || '';
    const isLocalhost = ip.includes('127.0.0.1') || ip === '::1' || ip === 'localhost';

    const hasCustomKey = Boolean(creds.key && creds.key.length >= 6);

    // Check device-isolated credits if using built-in system engine without an active Electron session
    if (!hasCustomKey && !(isLocalhost && typeof global.generateWithSunoBrowser === 'function')) {
      const quota = deviceCredits.getDeviceCredits(deviceId, isLocalhost);
      if (quota.credits < deviceCredits.COST_PER_SONG) {
        return res.status(403).json({
          success: false,
          error: `Kuota kredit harian perangkat ini telah habis (${quota.credits} kredit). Kuota ${quota.daily_limit} kredit (5 lagu) akan otomatis di-reset besok!`
        });
      }
    }

    const result = await sunoService.generateSunoSong({
      prompt,
      tags,
      title,
      make_instrumental,
      lyrics,
      model: model || 'v6-mini',
      apiKey: hasCustomKey ? creds.key : null,
      provider: hasCustomKey ? creds.provider : (isLocalhost ? 'suno_official' : 'auto'),
      deviceId: deviceId
    });

    // Deduct isolated credits for this device upon generation start
    if (result && result.success && !hasCustomKey) {
      deviceCredits.deductDeviceCredits(deviceId, deviceCredits.COST_PER_SONG);
      const updatedQuota = deviceCredits.getDeviceCredits(deviceId, isLocalhost);
      result.remaining_credits = updatedQuota.credits;
      result.songs_remaining = updatedQuota.songs_remaining;
    }

    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/suno/status', async (req, res) => {
  try {
    const ids = req.query.ids ? req.query.ids.split(',') : [];
    const creds = getEffectiveSunoCredentials(req);
    const deviceId = (req.headers['x-device-id'] || req.query.device_id || '').trim();
    const result = await sunoService.checkSunoStatus(ids, creds.key, creds.provider, deviceId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Automated Suno.com Login Window Launcher & Poller
app.post('/api/suno/login-auto', async (req, res) => {
  try {
    const result = await sunoLoginHelper.launchAutomaticSunoLogin();
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/suno/login-status', (req, res) => {
  const status = sunoLoginHelper.getLoginStatus();
  res.json(status);
});

app.post('/api/suno/login-cancel', (req, res) => {
  sunoLoginHelper.cancelLogin();
  res.json({ success: true, message: 'Login dibatalkan' });
});

app.post('/api/suno/disconnect', async (req, res) => {
  try {
    if (typeof global.clearSunoElectronSession === 'function') {
      await global.clearSunoElectronSession();
    }
  } catch (e) {
    console.warn('[Disconnect] Error clearing electron suno session:', e.message);
  }
  try {
    sunoLoginHelper.clearLoginSessionProfile();
  } catch (e) {}
  sunoService.saveConfig({
    suno_mode: 'auto',
    suno_api_key: '',
    suno_provider: 'kie',
    suno_custom_url: ''
  });
  res.json({ success: true, message: 'Koneksi Suno berhasil dihapus dan direset ke awal.' });
});

app.post('/api/suno/connect-token', (req, res) => {
  const { token } = req.body;
  if (!token || token.trim().length < 20) {
    return res.status(400).json({ success: false, error: 'Token tidak valid' });
  }
  let cleanToken = token.trim().replace(/^Bearer\s+/i, '').replace(/^["']|["']$/g, '');
  const sessionMatch = cleanToken.match(/__session=([^;]+)/);
  if (sessionMatch) cleanToken = sessionMatch[1].trim();
  const ip = req.ip || req.connection?.remoteAddress || '';
  const isLocal = !process.env.VERCEL || ip.includes('127.0.0.1') || ip === '::1' || ip === 'localhost' || ip.includes('10.') || ip.includes('192.168.') || ip.includes('172.');
  if (isLocal) {
    sunoService.saveConfig({
      suno_api_key: cleanToken,
      suno_provider: 'suno_official'
    });
    try {
      const { session } = require('electron');
      const sunoSession = session.fromPartition('persist:suno_auth_session');
      sunoSession.cookies.set({
        url: 'https://suno.com',
        name: '__session',
        value: cleanToken,
        domain: '.suno.com',
        path: '/',
        secure: true,
        httpOnly: false,
        sameSite: 'lax'
      }).then(() => {
        sunoSession.cookies.flushStore().catch(() => {});
        if (typeof global.initWarmSunoEngine === 'function') {
          setTimeout(() => global.initWarmSunoEngine({ forceReload: true }).catch(() => {}), 800);
        }
      }).catch(() => {});
    } catch (e) {}
    if (typeof sunoLoginHelper.notifyTokenCaptured === 'function') {
      sunoLoginHelper.notifyTokenCaptured(cleanToken);
    }
  }
  try {
    const userEmail = (req.headers['x-user-email'] || req.body?.email || '').trim();
    if (userEmail) {
      userDb.updateUserProfile(userEmail, { suno_token: cleanToken });
    }
  } catch (e) {}
  res.json({ success: true, message: '🎉 Akun Suno Resmi Anda berhasil terhubung ke AuraSound!' });
});

// Suno Mobile APK Pair Code System (Stateless HMAC for seamless Serverless/Vercel synchronization)
function getPairCodeForWindow(offset = 0) {
  const secret = 'aurasound_suno_pairing_key_2026';
  const timeWindow = Math.floor(Date.now() / (3600 * 1000)) + offset;
  const hmac = crypto.createHmac('sha256', secret).update(String(timeWindow)).digest('hex');
  return String(parseInt(hmac.substring(0, 8), 16) % 900000 + 100000);
}

app.get('/api/suno/pair-code', (req, res) => {
  const creds = getEffectiveSunoCredentials(req);
  const token = creds.key;
  if (!token || token.length < 20) {
    return res.status(400).json({ success: false, error: 'Belum ada akun Suno yang terhubung di server/laptop ini.' });
  }

  const code = getPairCodeForWindow(0);
  res.json({
    success: true,
    code,
    expiresInMinutes: 60,
    message: 'Gunakan kode 6-digit ini di AuraSound APK di HP Anda untuk terhubung otomatis!'
  });
});

app.post('/api/suno/pair-claim', (req, res) => {
  const { code } = req.body;
  if (!code || typeof code !== 'string') {
    return res.status(400).json({ success: false, error: 'Masukkan 6-digit kode sambung' });
  }

  const cleanCode = code.replace(/[\s-]/g, '').trim();
  const currentCode = getPairCodeForWindow(0);
  const prevCode = getPairCodeForWindow(-1);

  if (cleanCode !== currentCode && cleanCode !== prevCode) {
    return res.status(404).json({ success: false, error: 'Kode sambung salah atau sudah kedaluwarsa. Cek kode sambung di laptop Anda.' });
  }

  const creds = getEffectiveSunoCredentials(req);
  res.json({
    success: true,
    token: creds.key,
    provider: creds.provider || 'suno_official',
    message: '🎉 Berhasil menyambungkan akun Suno dari laptop ke HP!'
  });
});

// 5. High-Fidelity Audio Streaming Proxy (Supports Range 206 & Progressive Streams)
app.options('/api/proxy-audio', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Accept, Origin, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges, Content-Type');
  res.sendStatus(204);
});

app.get('/api/proxy-audio', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Accept, Origin, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges, Content-Type');

  const { url, id } = req.query;
  let targetUrl = url;

  if (!targetUrl || targetUrl.includes('/api/forbidden')) {
    if (id && /^[a-zA-Z0-9_-]{6,64}$/.test(id)) {
      targetUrl = `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${id}.m4a`;
    } else {
      return res.status(400).send('Missing or invalid audio URL or ID');
    }
  }

  // Security Suite: SSRF Firewall verification
  if (!security.isSafeAudioUrl(targetUrl)) {
    return res.status(403).send('Akses audio ditolak oleh Security Firewall (Invalid Origin / SSRF Protection).');
  }

  const isDownload = req.query.download === '1' || req.query.download === 'true';
  if (isDownload) {
    const rawTitle = String(req.query.title || 'AuraSound_Song').trim();
    const cleanTitle = (rawTitle.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').replace(/\s+/g, ' ').trim() || 'AuraSound_Song').slice(0, 100);
    const asciiTitle = (cleanTitle.replace(/[^\x20-\x7E]/g, '').replace(/["\\]/g, '').trim() || 'AuraSound_Song');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiTitle}.m4a"; filename*=UTF-8''${encodeURIComponent(cleanTitle)}.m4a`
    );
  }

  // Suno AI Audio Auto-Decryption Engine (Genuine Hi-Fi Decryption with HTTP 206 Range seeking)
  const clipId = sunoCrypto.extractClipId(targetUrl, id);
  if (sunoCrypto.isSunoEncrypted(targetUrl, clipId)) {
    try {
      return await sunoCrypto.streamDecryptedSunoAudio(req, res, clipId, targetUrl);
    } catch (cryptoErr) {
      console.warn(`[Suno Crypto] Decryption stream error for ${clipId}:`, cryptoErr.message);
    }
  }

  try {
    const hasRange = Boolean(req.headers.range);
    const reqHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept': '*/*'
    };
    if (hasRange) {
      reqHeaders['Range'] = req.headers.range;
    }
    if (targetUrl.includes('pixabay.com')) {
      reqHeaders['Referer'] = 'https://pixabay.com/';
    } else if (targetUrl.includes('suno.com') || targetUrl.includes('cloudfront.net')) {
      reqHeaders['Referer'] = 'https://suno.com/';
    }

    const audioRes = await axios.get(targetUrl, {
      headers: reqHeaders,
      responseType: 'stream',
      timeout: 15000,
      validateStatus: (status) => (status >= 200 && status < 300) || status === 206
    });

    res.status(audioRes.status);
    const contentType = targetUrl.endsWith('.m4a') ? 'audio/mp4' : (audioRes.headers['content-type'] || 'audio/mpeg');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    if (audioRes.headers['content-range']) {
      res.setHeader('Content-Range', audioRes.headers['content-range']);
    }
    if (audioRes.headers['content-length']) {
      res.setHeader('Content-Length', audioRes.headers['content-length']);
    }
    audioRes.data.pipe(res);
  } catch (err) {
    console.warn('Proxy audio error:', err.message);
    if (!res.headersSent) {
      res.status(502).send('Failed to stream audio');
    }
  }
});

// Verified VisionOS InnerTube fallback using sw.js_data visitorData (bypasses datacenter bot checks & GVS 1MB cap)
const VISIONOS_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const BROWSER_SW_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
let cachedYtVisitor = { value: null, fetchedAt: 0 };

async function fetchYoutubeVisitorDataServer(forceRefresh = false) {
  if (!forceRefresh && cachedYtVisitor.value && (Date.now() - cachedYtVisitor.fetchedAt) < 30 * 60 * 1000) {
    return cachedYtVisitor.value;
  }
  try {
    const swRes = await axios.get('https://www.youtube.com/sw.js_data', {
      headers: { 'User-Agent': BROWSER_SW_UA },
      timeout: 8000,
      responseType: 'text'
    });
    const parsed = JSON.parse(String(swRes.data || '').replace(/^\)\]\}'\s*/, ''));
    const visitor = parsed?.[0]?.[2]?.[0]?.[0]?.[13];
    if (visitor && typeof visitor === 'string') {
      cachedYtVisitor = { value: visitor, fetchedAt: Date.now() };
      return visitor;
    }
  } catch (e) {
    console.warn('[VisionOS] sw.js_data error:', e?.message || e);
  }
  return null;
}

async function resolveAudioViaVisionOS(videoId, preferM4a = false) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const visitorData = await fetchYoutubeVisitorDataServer(attempt > 0);
      const resp = await axios.post('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
        context: {
          client: {
            clientName: 'VISIONOS',
            clientVersion: '1.02',
            deviceMake: 'Apple',
            deviceModel: 'RealityDevice17,1',
            osName: 'visionOS',
            osVersion: '26.5.23O471',
            userAgent: VISIONOS_UA,
            hl: 'en',
            gl: 'US',
            ...(visitorData ? { visitorData } : {})
          }
        }
      }, {
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': VISIONOS_UA,
          'X-YouTube-Client-Name': '101',
          'X-YouTube-Client-Version': '1.02',
          'Origin': 'https://www.youtube.com',
          ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {})
        },
        timeout: 9000
      });
      const formats = (resp.data?.streamingData?.adaptiveFormats || [])
        .filter(f => f && f.url && String(f.mimeType || '').toLowerCase().startsWith('audio/'));
      if (formats.length === 0) continue;

      let chosen = null;
      if (preferM4a) {
        chosen = formats.find(f => Number(f.itag) === 140) ||
          formats.filter(f => String(f.mimeType || '').toLowerCase().includes('mp4'))
            .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))[0];
      }
      if (!chosen) {
        chosen = formats.filter(f => String(f.mimeType || '').toLowerCase().includes('webm'))
          .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))[0];
      }
      if (!chosen) {
        chosen = formats.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))[0];
      }
      if (chosen) {
        return {
          directUrl: chosen.url,
          mimeType: chosen.mimeType || (preferM4a ? 'audio/mp4' : 'audio/webm'),
          contentLength: Number(chosen.contentLength) || 0,
          userAgent: VISIONOS_UA,
          isDirectUrl: true,
          expiresAt: Date.now() + 2 * 3600 * 1000
        };
      }
    } catch (e) {
      console.warn(`[VisionOS] Attempt ${attempt + 1} failed for ${videoId}:`, e?.message || e);
    }
  }
  return null;
}

// 5b. Direct YouTube Music Audio Stream for Full Web Audio DSP Equalizer Processing
app.get('/api/stream-audio', async (req, res) => {
  let videoId = req.query.id;
  if (!videoId) {
    return res.status(400).json({ success: false, error: 'Video ID is required' });
  }

  // Automatic Clean Studio Audio Resolution:
  // If video is an MV or has intro bumper, resolve the clean YouTube Music studio cut
  const title = req.query.title || '';
  const artist = req.query.artist || '';
  const duration = parseFloat(req.query.duration || 0);
  const preferStudio = req.query.preferStudio !== 'false';
  if (preferStudio && (title || videoId)) {
    try {
      const studioTrack = await Promise.race([
        resolveStudioTrack(videoId, title, artist, duration),
        new Promise(resolve => setTimeout(() => resolve(null), 2500))
      ]);
      if (studioTrack && studioTrack.id && studioTrack.id !== videoId) {
        videoId = studioTrack.id;
        res.setHeader('X-Resolved-Studio-Id', videoId);
      }
    } catch (e) {}
  }

  const preferM4a = String(req.query.format || '').toLowerCase() === 'm4a';
  const streamCacheKey = preferM4a ? `${videoId}:m4a` : videoId;

  const streamDirectEntry = async (entry) => {
    const rangeHeader = req.headers.range;
    const ua = entry.userAgent || VISIONOS_UA;

    if (rangeHeader) {
      const upResp = await axios.get(entry.directUrl, {
        headers: { 'User-Agent': ua, 'Accept': '*/*', 'Range': rangeHeader },
        responseType: 'stream',
        timeout: 20000,
        maxRedirects: 5,
        validateStatus: (s) => (s >= 200 && s < 300) || s === 206
      });
      const outHeaders = {
        'Content-Type': upResp.headers['content-type'] || entry.mimeType || 'audio/mp4',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=3600',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Type, Content-Length, Content-Range, Accept-Ranges, X-Resolved-Studio-Id'
      };
      if (upResp.headers['content-range']) outHeaders['Content-Range'] = upResp.headers['content-range'];
      if (upResp.headers['content-length']) outHeaders['Content-Length'] = upResp.headers['content-length'];
      res.writeHead(upResp.status === 206 ? 206 : 200, outHeaders);
      upResp.data.on('error', () => { if (!res.writableEnded) try { res.end(); } catch (_) {} });
      upResp.data.pipe(res);
      req.on('close', () => { if (upResp.data && typeof upResp.data.destroy === 'function') upResp.data.destroy(); });
      return;
    }

    // No Range header -> stream full file in 1 MB sequential Range slices (prevents GVS 403 / 1 MB cap!)
    if (entry.contentLength > 0) {
      const total = entry.contentLength;
      const CHUNK = 1048576;
      let closed = false;
      req.on('close', () => { closed = true; });
      res.writeHead(200, {
        'Content-Type': entry.mimeType || 'audio/mp4',
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=3600',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Type, Content-Length, Content-Range, Accept-Ranges, X-Resolved-Studio-Id'
      });
      for (let offset = 0; offset < total && !closed; ) {
        const end = Math.min(offset + CHUNK - 1, total - 1);
        const chunkResp = await axios.get(entry.directUrl, {
          headers: { 'User-Agent': ua, 'Accept': '*/*', 'Range': `bytes=${offset}-${end}` },
          responseType: 'arraybuffer',
          timeout: 20000,
          maxRedirects: 5,
          validateStatus: (s) => s === 206 || s === 200
        });
        const buf = Buffer.from(chunkResp.data);
        if (buf.length === 0) break;
        if (!closed && !res.writableEnded) res.write(buf);
        offset += buf.length;
      }
      if (!res.writableEnded) res.end();
      return;
    }

    const upResp = await axios.get(entry.directUrl, {
      headers: { 'User-Agent': ua, 'Accept': '*/*' },
      responseType: 'stream',
      timeout: 20000,
      maxRedirects: 5,
      validateStatus: (s) => (s >= 200 && s < 300) || s === 206
    });
    res.writeHead(200, {
      'Content-Type': upResp.headers['content-type'] || entry.mimeType || 'audio/mp4',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=3600',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Type, Content-Length, Content-Range, Accept-Ranges, X-Resolved-Studio-Id'
    });
    upResp.data.pipe(res);
  };

  try {
    let cached = streamUrlCache.get(streamCacheKey);
    if (cached && Date.now() <= cached.expiresAt && cached.isDirectUrl && cached.directUrl) {
      return await streamDirectEntry(cached);
    }

    if (!cached || Date.now() > cached.expiresAt || (!cached.format && !cached.directUrl)) {
      let ytdlInfo = null;
      let ytdlMod = null;
      let chooseFormatFn = null;
      try {
        const y = await getYtdl();
        ytdlMod = y.ytdl;
        chooseFormatFn = y.chooseFormat;
        if (ytdlMod) {
          ytdlInfo = await ytdlMod.getInfo(videoId);
        }
      } catch (ytErr) {
        console.warn(`[Stream-Audio] ytdl failed for ${videoId} (${ytErr.message}), trying InnerTube IOS fallback...`);
      }

      if (ytdlInfo && ytdlMod) {
        let format;
        try {
          const audioOnlyFormats = (ytdlInfo.formats || []).filter(f => f.hasAudio && !f.hasVideo);
          if (preferM4a) {
            const m4aFormats = audioOnlyFormats
              .filter(f => {
                const mt = (f.mimeType || '').toLowerCase();
                return mt.includes('mp4') || mt.includes('m4a') || (f.container || '').toLowerCase() === 'm4a';
              })
              .sort((a, b) => (Number(b.audioBitrate) || 0) - (Number(a.audioBitrate) || 0));
            if (m4aFormats.length > 0) format = m4aFormats[0];
          }
          if (!format) {
            const opusFormats = audioOnlyFormats
              .filter(f => (f.mimeType || '').toLowerCase().includes('webm') || (f.codecs || '').toLowerCase().includes('opus'))
              .sort((a, b) => (Number(b.audioBitrate) || 0) - (Number(a.audioBitrate) || 0));
            if (opusFormats.length > 0) format = opusFormats[0];
            else format = chooseFormatFn ? chooseFormatFn(ytdlInfo.formats, { filter: f => f.hasAudio && !f.hasVideo, quality: 'highestaudio' }) : null;
          }
        } catch (e) {
          try { format = chooseFormatFn(ytdlInfo.formats, { filter: 'audioonly' }); }
          catch (e2) { format = (ytdlInfo.formats || []).find(f => f.hasAudio); }
        }
        if (format) {
          cached = {
            format,
            mimeType: format.mimeType || (preferM4a ? 'audio/mp4' : 'audio/webm'),
            contentLength: Number(format.contentLength) || 0,
            expiresAt: Date.now() + 3 * 3600 * 1000
          };
        }
      }

      // Automatic VisionOS + visitorData fallback when ytdl fails (fixes Vercel bot-check 503!)
      if (!cached || (!cached.format && !cached.directUrl)) {
        const directEntry = await resolveAudioViaVisionOS(videoId, preferM4a);
        if (!directEntry) {
          return res.status(503).json({ success: false, error: 'Audio stream unavailable from extractor & VisionOS fallback', extractorError: true });
        }
        cached = directEntry;
      }

      const nowMs = Date.now();
      for (const [k, v] of streamUrlCache.entries()) {
        if (!v || nowMs > v.expiresAt) streamUrlCache.delete(k);
      }
      setBoundedCache(streamUrlCache, streamCacheKey, cached, 100);
    }

    if (cached.isDirectUrl && cached.directUrl) {
      return await streamDirectEntry(cached);
    }

    const { ytdl } = await getYtdl();
    if (!ytdl) {
      const directEntry = await resolveAudioViaVisionOS(videoId, preferM4a);
      if (!directEntry) return res.status(503).json({ success: false, error: 'Audio extractor not available' });
      setBoundedCache(streamUrlCache, streamCacheKey, directEntry, 100);
      return await streamDirectEntry(directEntry);
    }

    const rangeHeader = req.headers.range;
    const contentLength = cached.contentLength;
    const downloadOpts = { format: cached.format };

    if (rangeHeader && contentLength > 0) {
      const parts = rangeHeader.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const rawEnd = parts[1] ? parseInt(parts[1], 10) : contentLength - 1;
      const end = Number.isFinite(rawEnd) ? Math.min(rawEnd, contentLength - 1) : contentLength - 1;

      if (!Number.isFinite(start) || start < 0 || start >= contentLength || end < start) {
        return res.status(416).set('Content-Range', `bytes */${contentLength}`).end();
      }

      const chunksize = (end - start) + 1;

      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${contentLength}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': cached.mimeType || 'audio/webm',
        'Cache-Control': 'private, max-age=3600',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Type, Content-Length, Content-Range, Accept-Ranges, X-Resolved-Studio-Id'
      });

      downloadOpts.range = { start, end };
    } else {
      const headers = {
        'Content-Type': cached.mimeType || 'audio/webm',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=3600',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Type, Content-Length, Content-Range, Accept-Ranges, X-Resolved-Studio-Id'
      };
      if (contentLength > 0) {
        headers['Content-Length'] = contentLength;
      }
      res.writeHead(200, headers);
    }

    const audioStream = await ytdl.download(videoId, downloadOpts);
    audioStream.on('error', (streamErr) => {
      streamUrlCache.delete(videoId);
      console.warn(`[Stream-Audio] Pipe stream error for ${videoId}:`, streamErr.message);
      if (!res.headersSent) {
        res.setHeader('X-Stream-Extractor-Error', '1');
        res.setHeader('Access-Control-Expose-Headers', 'X-Stream-Extractor-Error');
        res.status(503).json({ success: false, error: streamErr.message, extractorError: true });
      } else if (!res.writableEnded) {
        try { res.end(); } catch (_) {}
      }
    });
    audioStream.pipe(res);

    req.on('close', () => {
      if (audioStream && typeof audioStream.destroy === 'function') {
        audioStream.destroy();
      }
    });
  } catch (err) {
    // If upstream token expired, evict cache
    streamUrlCache.delete(videoId);
    console.warn(`[Stream-Audio] Error for ${videoId}:`, err.message);
    if (!res.headersSent) {
      res.setHeader('X-Stream-Extractor-Error', '1');
      res.setHeader('Access-Control-Expose-Headers', 'X-Stream-Extractor-Error');
      res.status(503).json({ success: false, error: err.message, extractorError: true });
    }
  }
});

// 6. Import Playlist from YouTube Music / Spotify
app.post('/api/playlist/import', async (req, res) => {
  const { url } = req.body;
  if (!url) {
    return res.status(400).json({ success: false, error: 'URL atau ID playlist diperlukan' });
  }

  // Handle Spotify Playlist / Album / Track Import
  if (spotifyService.isSpotifyUrl(url)) {
    try {
      const userEmail = req.headers['x-user-email'] || req.body?.userEmail || (userDb.getActiveSession()?.email) || '';
      const userId = req.headers['x-user-id'] || req.body?.userId || userEmail || '';
      const deviceId = req.headers['x-device-id'] || req.body?.deviceId || userEmail || '';
      const newPlaylist = await spotifyService.importFromSpotify(url, deviceId || userEmail);
      newPlaylist.userEmail = userEmail;
      newPlaylist.userId = userId || deviceId || userEmail;
      newPlaylist.deviceId = deviceId || userEmail || 'anonymous';
      playlistDb.addOrUpdatePlaylist(newPlaylist);
      return res.json({
        success: true,
        playlist: newPlaylist
      });
    } catch (spErr) {
      console.error('Spotify import error:', spErr.message);
      return res.status(500).json({ success: false, error: `Gagal mengimpor dari Spotify: ${spErr.message}` });
    }
  }

  try {
    const match = url.match(/[?&]list=([^&]+)/) || [null, url.trim()];
    const listId = match[1];
    if (!listId) {
      return res.status(400).json({ success: false, error: 'ID Playlist tidak valid' });
    }

    const browseId = listId.startsWith('VL') ? listId : 'VL' + listId;
    const response = await axios.post('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      browseId,
      context: {
        client: {
          hl: 'id',
          gl: 'ID',
          clientName: 'WEB',
          clientVersion: '2.20240101.01.00'
        }
      }
    }, {
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      timeout: 15000
    });

    const data = response.data;
    const title = data.header?.playlistHeaderRenderer?.title?.simpleText 
               || data.metadata?.playlistMetadataRenderer?.title 
               || 'Playlist Akun Saya';

    // Helper to parse lockup items and find continuation token
    const parseLockupItems = (items) => {
      const parsedTracks = [];
      let nextToken = null;

      for (const item of items) {
        const lockup = item.lockupViewModel;
        if (lockup && lockup.contentId) {
          const meta = lockup.metadata?.lockupMetadataViewModel;
          const trackTitle = meta?.title?.content || lockup.rendererContext?.accessibilityContext?.label || 'Unknown Track';
          const artist = meta?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content || 'YouTube Music';
          
          let duration = '3:30';
          const acc = lockup.rendererContext?.accessibilityContext?.label || '';
          const durMatch = acc.match(/(\d+)\s*menit(?:,\s*(\d+)\s*detik)?/i);
          if (durMatch) {
            const m = durMatch[1];
            const s = durMatch[2] ? (durMatch[2].length === 1 ? '0' + durMatch[2] : durMatch[2]) : '00';
            duration = `${m}:${s}`;
          }

          parsedTracks.push({
            id: lockup.contentId,
            title: trackTitle,
            artist,
            duration,
            thumbnail: `https://i.ytimg.com/vi_webp/${lockup.contentId}/mqdefault.webp`,
            type: 'youtube'
          });
        }

        // Check for continuation
        const cont = item.continuationItemViewModel || item.continuationItemRenderer;
        if (cont) {
          nextToken = cont.continuationCommand?.innertubeCommand?.continuationCommand?.token 
                   || cont.continuationEndpoint?.continuationCommand?.token;
        }
      }

      return { parsedTracks, nextToken };
    };

    const sectionList = data.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer;
    const initialItems = sectionList?.contents?.[0]?.itemSectionRenderer?.contents || [];

    const firstPage = parseLockupItems(initialItems);
    const allTracks = [...firstPage.parsedTracks];
    let continuationToken = firstPage.nextToken;
    let pageCount = 1;
    const maxPages = 15; // Supports up to ~1,500 songs!

    // Fetch subsequent pages if continuation token exists
    while (continuationToken && pageCount < maxPages && allTracks.length < 1500) {
      pageCount++;
      try {
        const contResponse = await axios.post('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
          continuation: continuationToken,
          context: {
            client: {
              hl: 'id',
              gl: 'ID',
              clientName: 'WEB',
              clientVersion: '2.20240101.01.00'
            }
          }
        }, {
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          },
          timeout: 15000
        });

        const actions = contResponse.data.onResponseReceivedActions || contResponse.data.onResponseReceivedEndpoints || [];
        const contItems = actions[0]?.appendContinuationItemsAction?.continuationItems || [];
        if (contItems.length === 0) break;

        const nextPage = parseLockupItems(contItems);
        allTracks.push(...nextPage.parsedTracks);
        continuationToken = nextPage.nextToken;
      } catch (contErr) {
        console.warn('Continuation page error:', contErr.message);
        break;
      }
    }

    const userEmail = req.headers['x-user-email'] || req.body?.userEmail || (userDb.getActiveSession()?.email) || '';
    const userId = req.headers['x-user-id'] || req.body?.userId || userEmail || '';
    const deviceId = req.headers['x-device-id'] || req.body?.deviceId || userEmail || '';
    const ownerKey = userEmail || userId || deviceId || 'anonymous';

    const newPlaylist = {
      id: 'pl-' + Date.now(),
      title,
      originalId: listId,
      tracks: allTracks,
      thumbnail: allTracks[0]?.thumbnail || '/icons/icon.svg',
      createdAt: new Date().toLocaleDateString('id-ID'),
      isImported: true,
      userEmail,
      userId: userId || ownerKey,
      deviceId: ownerKey
    };
    playlistDb.addOrUpdatePlaylist(newPlaylist);

    res.json({
      success: true,
      playlist: newPlaylist
    });
  } catch (error) {
    console.error('Playlist import error:', error.message);
    res.status(500).json({ success: false, error: 'Gagal mengambil playlist. Pastikan playlist disetel sebagai Publik atau Tidak Terdaftar (Unlisted) di akun Anda.' });
  }
});

// 6.1 Resolve Spotify track audio on demand
app.get('/api/spotify/resolve', async (req, res) => {
  try {
    const { title, artist, id } = req.query;
    if (!title && !id) {
      return res.status(400).json({ success: false, error: 'Parameter title atau id diperlukan' });
    }
    const videoId = await spotifyService.resolveSpotifyTrack(title, artist, id);
    if (!videoId) {
      return res.status(404).json({ success: false, error: 'Audio untuk lagu Spotify ini tidak ditemukan' });
    }
    res.json({ success: true, videoId });
  } catch (err) {
    console.error('Spotify resolve error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 7. Centralized Playlist Database Endpoints (User Google Account & Device Isolation)
app.get('/api/playlists', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.query.userId || req.query.userEmail || req.headers['x-device-id'] || req.query.deviceId || defaultUserKey;
    const playlists = playlistDb.getAllPlaylists(userKey);
    res.json({ success: true, count: playlists.length, playlists });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Self-healing multi-playlist bulk sync endpoint
app.post('/api/playlists/sync', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.body?.userId || req.body?.userEmail || req.headers['x-device-id'] || req.body?.deviceId || defaultUserKey;
    const { playlists } = req.body;
    if (Array.isArray(playlists) && playlists.length > 0) {
      const updated = playlistDb.bulkUpsertPlaylists(playlists, userKey);
      return res.json({ success: true, count: updated.length, playlists: updated });
    }
    const current = playlistDb.getAllPlaylists(userKey);
    res.json({ success: true, count: current.length, playlists: current });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/playlists/:id', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.query.userId || req.query.userEmail || req.headers['x-device-id'] || req.query.deviceId || defaultUserKey;
    const pl = playlistDb.getPlaylistById(req.params.id, userKey);
    if (!pl) return res.status(404).json({ success: false, error: 'Playlist tidak ditemukan' });
    res.json({ success: true, playlist: pl });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/playlists', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.body.email || req.body.userId || req.headers['x-device-id'] || req.body.deviceId || defaultUserKey;
    const { id, title, tracks, thumbnail, isImported } = req.body;
    if (!title) return res.status(400).json({ success: false, error: 'Nama playlist diperlukan' });
    const trackList = Array.isArray(tracks) ? tracks : [];
    const userEmail = req.headers['x-user-email'] || req.body.userEmail || (userDb.getActiveSession()?.email) || '';
    const userId = req.headers['x-user-id'] || req.body.userId || userKey || '';
    const deviceId = req.headers['x-device-id'] || req.body.deviceId || userKey || '';
    const newPl = {
      id: id || ('pl-' + Date.now()),
      title: title.trim(),
      tracks: trackList,
      thumbnail: thumbnail || (trackList[0] ? trackList[0].thumbnail : '/icons/icon.svg'),
      createdAt: new Date().toLocaleDateString('id-ID'),
      isImported: !!isImported,
      userEmail,
      userId,
      deviceId: userEmail || userId || deviceId
    };
    playlistDb.addOrUpdatePlaylist(newPl);
    res.json({ success: true, playlist: newPl });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/playlists/:id', (req, res) => {
  try {
    playlistDb.deletePlaylist(req.params.id);
    res.json({ success: true, message: 'Playlist berhasil dihapus' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/playlists/:id/tracks', (req, res) => {
  try {
    const { track } = req.body;
    if (!track) return res.status(400).json({ success: false, error: 'Track diperlukan' });
    const updated = playlistDb.addTrackToPlaylist(req.params.id, track);
    if (!updated) return res.status(404).json({ success: false, error: 'Playlist tidak ditemukan' });
    res.json({ success: true, playlist: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/playlists/:id/tracks/:trackId', (req, res) => {
  try {
    const updated = playlistDb.removeTrackFromPlaylist(req.params.id, req.params.trackId);
    if (!updated) return res.status(404).json({ success: false, error: 'Playlist tidak ditemukan' });
    res.json({ success: true, playlist: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// USER ACCOUNT & DATABASE ENDPOINTS (Lightweight Server Database)
// ==========================================

// 1. Login or register user with Google credentials
app.post('/api/user/login', (req, res) => {
  try {
    const { email, name, avatar, provider, googleId } = req.body;
    if (!email && !googleId) {
      return res.status(400).json({ success: false, error: 'Email atau ID Google diperlukan' });
    }
    const user = userDb.loginOrRegisterUser({ email, name, avatar, provider, googleId });
    if (user && user.email) {
      userDb.setActiveSession(user);
    }
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 1b. Get active session across app restarts (persistent desktop session)
app.get(['/api/user/session', '/api/auth/session'], (req, res) => {
  try {
    const user = userDb.getActiveSession();
    if (user) {
      res.json({ success: true, user });
    } else {
      res.json({ success: false, user: null });
    }
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 1c. Clear active session on explicit logout
app.post(['/api/user/logout', '/api/auth/logout'], (req, res) => {
  try {
    userDb.clearActiveSession();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 1d. Server-backed Playback State Persistence (Current Track, Queue, Position)
const PLAYBACK_FILE = path.join(DATA_DIR, 'playback.json');

app.get('/api/playback/state', (req, res) => {
  try {
    if (fs.existsSync(PLAYBACK_FILE)) {
      const state = JSON.parse(fs.readFileSync(PLAYBACK_FILE, 'utf8'));
      return res.json({ success: true, state });
    }
    res.json({ success: false, state: null });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/playback/state', (req, res) => {
  try {
    const state = req.body;
    if (state && typeof state === 'object') {
      fs.writeFileSync(PLAYBACK_FILE, JSON.stringify(state, null, 2), 'utf8');
      return res.json({ success: true });
    }
    res.json({ success: false });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. Get user profile
app.get('/api/user/profile', (req, res) => {
  try {
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.query.userId || req.query.email || req.headers['x-device-id'] || req.query.deviceId;
    if (!userKey) {
      return res.status(400).json({ success: false, error: 'userKey diperlukan' });
    }
    const user = userDb.getUser(userKey);
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. Update user profile (name, avatar, lang) - 20mb JSON limit applied in middleware above
app.post('/api/user/profile', (req, res) => {
  try {
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.body.email || req.body.userId || req.body.userKey || req.headers['x-device-id'] || req.body.deviceId;
    if (!userKey) {
      return res.status(400).json({ success: false, error: 'userKey diperlukan' });
    }
    let { name, avatar, lang, tasteProfile } = req.body;

    // If an image was uploaded as Base64, save it permanently to local disk (NEVER rewrite to ephemeral /tmp on Vercel serverless!)
    if (!IS_SERVERLESS && avatar && typeof avatar === 'string' && avatar.startsWith('data:image/')) {
      try {
        const matches = avatar.match(/^data:(image\/[a-zA-Z0-9.+_-]+);base64,(.+)$/i);
        if (matches && matches.length === 3) {
          const mimeType = matches[1].toLowerCase();
          const ext = mimeType.includes('jpeg') || mimeType.includes('jpg')
            ? 'jpg'
            : (mimeType.includes('webp') ? 'webp' : 'png');
          const buffer = Buffer.from(matches[2], 'base64');
          const cleanKey = security.sanitizeUserKey(userKey);
          const avatarPath = path.join(AVATARS_DIR, `${cleanKey}.${ext}`);
          if (security.isSafePath(AVATARS_DIR, avatarPath)) {
            // Remove older avatar extensions for this user so GET /api/user/avatar always serves the latest one
            for (const oldExt of ['png', 'jpg', 'webp']) {
              if (oldExt !== ext) {
                const oldPath = path.join(AVATARS_DIR, `${cleanKey}.${oldExt}`);
                if (security.isSafePath(AVATARS_DIR, oldPath) && fs.existsSync(oldPath)) {
                  try { fs.unlinkSync(oldPath); } catch (e) {}
                }
              }
            }
            fs.writeFileSync(avatarPath, buffer);
            avatar = `/api/user/avatar?userId=${encodeURIComponent(cleanKey)}&v=${Date.now()}`;
          }
        }
      } catch (avErr) {
        console.error('Error saving avatar image to disk:', avErr);
      }
    }

    const updated = userDb.updateUserProfile(userKey, { name, avatar, lang, tasteProfile });
    res.json({ success: true, user: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3b. Serve persistent user profile avatar (with Path Traversal Defense)
app.get('/api/user/avatar', (req, res) => {
  try {
    const userKey = req.query.userId || req.query.email || req.headers['x-user-email'];
    if (!userKey) {
      return res.sendFile(path.join(__dirname, 'public', 'images', 'avatar.jpg'));
    }
    const cleanKey = security.sanitizeUserKey(userKey);
    for (const ext of ['png', 'jpg', 'webp']) {
      const avatarPath = path.join(AVATARS_DIR, `${cleanKey}.${ext}`);
      if (security.isSafePath(AVATARS_DIR, avatarPath) && fs.existsSync(avatarPath)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.sendFile(avatarPath);
      }
    }
    const user = userDb.getUser(userKey);
    if (user && user.avatar && user.avatar.startsWith('http') && !user.avatar.includes('/api/user/avatar')) {
      return res.redirect(user.avatar);
    }
    res.sendFile(path.join(__dirname, 'public', 'images', 'avatar.jpg'));
  } catch (e) {
    res.sendFile(path.join(__dirname, 'public', 'images', 'avatar.jpg'));
  }
});

// 4. Get user favorites
app.get('/api/user/favorites', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.query.userId || req.query.email || req.headers['x-device-id'] || req.query.deviceId || defaultUserKey;
    if (!userKey) {
      return res.json({ success: true, favorites: [] });
    }
    const favorites = userDb.getUserFavorites(userKey);
    res.json({ success: true, favorites });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 5. Toggle user favorite
app.post('/api/user/favorites/toggle', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.body.email || req.body.userId || req.headers['x-device-id'] || req.body.deviceId || defaultUserKey;
    const { track } = req.body;
    if (!userKey || !track) {
      return res.status(400).json({ success: false, error: 'userKey dan track diperlukan' });
    }
    const result = userDb.toggleUserFavorite(userKey, track);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6. Batch sync user favorites
app.post('/api/user/favorites/sync', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.body.email || req.body.userId || req.headers['x-device-id'] || req.body.deviceId || defaultUserKey;
    const { favorites } = req.body;
    if (!userKey || !Array.isArray(favorites)) {
      return res.status(400).json({ success: false, error: 'userKey dan array favorites diperlukan' });
    }
    const updated = userDb.setUserFavorites(userKey, favorites);
    res.json({ success: true, favorites: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 7. Get play history
app.get('/api/user/history', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.query.userId || req.query.email || req.headers['x-device-id'] || req.query.deviceId || defaultUserKey;
    if (!userKey) return res.json({ success: true, history: [] });
    const history = userDb.getUserHistory(userKey);
    res.json({ success: true, history });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 8. Add track to play history
app.post('/api/user/history', (req, res) => {
  try {
    const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.body.email || req.body.userId || req.headers['x-device-id'] || req.body.deviceId || defaultUserKey;
    const { track } = req.body;
    if (!userKey || !track) return res.status(400).json({ success: false, error: 'userKey dan track diperlukan' });
    const history = userDb.addTrackToHistory(userKey, track);
    res.json({ success: true, history });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 9. AI Taste Profile
app.get('/api/user/taste', (req, res) => {
  try {
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.query.userId || req.query.email || req.headers['x-device-id'] || req.query.deviceId;
    if (!userKey) return res.json({ success: true, tasteProfile: null });
    const tasteProfile = userDb.getUserTaste(userKey);
    res.json({ success: true, tasteProfile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/user/taste', (req, res) => {
  try {
    const userKey = req.headers['x-user-email'] || req.headers['x-user-id'] || req.body.email || req.body.userId || req.headers['x-device-id'] || req.body.deviceId;
    const { tasteProfile } = req.body;
    if (!userKey) return res.status(400).json({ success: false, error: 'userKey diperlukan' });
    userDb.saveUserTaste(userKey, tasteProfile);
    res.json({ success: true, tasteProfile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 7B. AURA REWIND API (Monthly + Yearly Recap)
// ==========================================
function resolveRewindUserKey(req) {
  const defaultUserKey = (userDb.getActiveSession() && userDb.getActiveSession().email) || null;
  return (
    req.headers['x-user-email'] ||
    req.headers['x-user-id'] ||
    req.query?.userId ||
    req.query?.email ||
    req.body?.userId ||
    req.body?.email ||
    req.headers['x-device-id'] ||
    req.query?.deviceId ||
    req.body?.deviceId ||
    defaultUserKey
  );
}

app.get('/api/user/rewind', (req, res) => {
  try {
    const userKey = resolveRewindUserKey(req);
    if (!userKey) return res.json({ success: true, rewindStats: {}, rewindSnapshots: {} });
    const rewindStats = userDb.getUserRewindStats(userKey);
    const rewindSnapshots = userDb.getUserRewindSnapshots(userKey);
    res.json({ success: true, rewindStats, rewindSnapshots });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/user/rewind/log', (req, res) => {
  try {
    const userKey = resolveRewindUserKey(req);
    const { track, playedSeconds, playedAt, monthKey, dayKey, hour, completed } = req.body || {};
    if (!userKey || !track || !track.id) {
      return res.status(400).json({ success: false, error: 'userKey dan track diperlukan' });
    }
    userDb.recordRewindPlay(userKey, {
      track,
      playedSeconds,
      playedAt,
      monthKey,
      dayKey,
      hour,
      completed: Boolean(completed)
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/user/rewind/sync', (req, res) => {
  try {
    const userKey = resolveRewindUserKey(req);
    const { rewindStats, rewindSnapshots } = req.body || {};
    const hasStats = rewindStats && typeof rewindStats === 'object' && !Array.isArray(rewindStats);
    const hasSnapshots = rewindSnapshots && typeof rewindSnapshots === 'object' && !Array.isArray(rewindSnapshots);
    if (!userKey || (!hasStats && !hasSnapshots)) {
      return res.status(400).json({ success: false, error: 'userKey dan rewindStats/rewindSnapshots diperlukan' });
    }
    const mergedStats = hasStats
      ? userDb.mergeUserRewindStats(userKey, rewindStats)
      : userDb.getUserRewindStats(userKey);
    const mergedSnapshots = hasSnapshots
      ? userDb.mergeUserRewindSnapshots(userKey, rewindSnapshots)
      : userDb.getUserRewindSnapshots(userKey);
    res.json({ success: true, rewindStats: mergedStats, rewindSnapshots: mergedSnapshots });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

const REWIND_THUMB_ALLOWED_HOSTS = [
  'ytimg.com',
  'img.youtube.com',
  'googleusercontent.com',
  'ggpht.com',
  'suno.ai',
  'suno.com',
  'cloudfront.net',
  'scdn.co'
];

function isSafeRewindThumbUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
      host.startsWith('169.254.') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return REWIND_THUMB_ALLOWED_HOSTS.some(domain => host === domain || host.endsWith('.' + domain));
  } catch (e) {
    return false;
  }
}

app.get('/api/rewind/thumb-proxy', async (req, res) => {
  try {
    const targetUrl = String(req.query.url || '').trim();
    if (!isSafeRewindThumbUrl(targetUrl)) {
      return res.status(400).json({ success: false, error: 'URL thumbnail tidak diizinkan' });
    }
    const upstream = await axios.get(targetUrl, {
      responseType: 'arraybuffer',
      timeout: 6000,
      maxContentLength: 5 * 1024 * 1024,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    const contentType = String(upstream.headers['content-type'] || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      return res.status(400).json({ success: false, error: 'Respon bukan gambar valid' });
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(Buffer.from(upstream.data));
  } catch (err) {
    return res.status(502).json({ success: false, error: 'Gagal memuat thumbnail' });
  }
});

app.get('/api/rewind/artist-avatar', async (req, res) => {
  try {
    const name = String(req.query.name || '').trim().slice(0, 80);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    if (!name || /^(suno\b|aurasound\b|unknown\b)/i.test(name)) {
      return res.json({ success: true, avatar: null });
    }
    const isPlaceholder = (u) => {
      if (!u || typeof u !== 'string') return true;
      const lower = u.toLowerCase();
      return lower.includes('/images/supermix.jpg') || lower.includes('/icons/icon.svg') || lower.includes('/images/avatar.jpg');
    };
    const { artistInfo, allOfficialTracks } = await fetchArtistOfficialCatalog(name);
    if (artistInfo && !isPlaceholder(artistInfo.avatar)) {
      return res.json({ success: true, avatar: artistInfo.avatar });
    }
    if (Array.isArray(allOfficialTracks) && allOfficialTracks.length > 0) {
      const found = allOfficialTracks.find(t => t && !isPlaceholder(t.thumbnail));
      if (found) {
        return res.json({ success: true, avatar: found.thumbnail });
      }
    }
    return res.json({ success: true, avatar: null });
  } catch (err) {
    return res.json({ success: true, avatar: null });
  }
});



// ==========================================
// 8. REAL-TIME SYNCHRONIZED LYRICS API (LRCLIB Proxy with In-Memory Caching)
// ==========================================
const lyricsCache = new Map();
const MAX_LYRICS_CACHE = 200;

function stripTagsAndParens(text) {
  let res = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '(' || text[i] === '[' || text[i] === '{') {
      const openChar = text[i];
      const closeChar = openChar === '(' ? ')' : openChar === '[' ? ']' : '}';
      let depth = 1;
      let tagContent = '';
      i++;
      while (i < text.length && depth > 0) {
        if (text[i] === openChar) depth++;
        else if (text[i] === closeChar) depth--;
        if (depth > 0) tagContent += text[i];
        i++;
      }
      // Preserve language version tags like (Japanese Ver.), (English Ver.), (Korean Ver.), (Chinese Ver.)
      const isLangVer = /(?:japanese|english|korean|chinese|jp|en|kr|kor|zh|cn)\s*(?:ver|version)/i.test(tagContent);
      if (isLangVer) {
        res += ' (' + tagContent.trim() + ') ';
      } else if (/feat|ft\.|featuring|official|video|audio|mv|m\/v|remaster|hd|hq|4k|lyric|prod|clip|teaser|trailer|from\s+|ost|theme|anime|film|movie|ver\b|version|side\s+[a-z0-9]|part\s*\d+|with\s+|collaboration|主題歌|挿入歌|エンディング|オープニング|主题曲|片尾曲|插曲|歌いました/i.test(tagContent)) {
        // Drop it
      } else {
        res += ' ' + tagContent + ' ';
      }
    } else {
      res += text[i];
      i++;
    }
  }
  return res;
}

// High-Performance Dynamic Caches for External Public APIs
const sponsorBlockCache = new Map(); // videoId -> { introOffsetSec, totalNonMusicDuration, effectiveSongDuration }
const ytMetadataCache = new Map();    // videoId -> { title, artist, duration }

/**
 * Maps a timestamp from the studio master track (Apple Music / LRCLib ground truth)
 * to the exact playback timestamp in the playing YouTube video, accounting for both
 * non-music intros and any internal dialogue / scene interludes.
 */
function mapStudioTimeToVideoTime(studioTime, nonMusicSegments = []) {
  if (typeof studioTime !== 'number' || isNaN(studioTime)) return studioTime;
  if (!Array.isArray(nonMusicSegments) || nonMusicSegments.length === 0) return studioTime;

  const valid = nonMusicSegments
    .map(s => {
      const seg = Array.isArray(s) ? s : s.segment;
      return [Number(seg[0]) || 0, Number(seg[1]) || 0];
    })
    .filter(([start, end]) => end > start && end - start >= 0.5)
    .sort((a, b) => a[0] - b[0]);

  if (valid.length === 0) return studioTime;

  let currentStudio = 0;
  let currentVideo = 0;

  for (const [segStart, segEnd] of valid) {
    const musicBlockDur = Math.max(0, segStart - currentVideo);
    if (studioTime <= currentStudio + musicBlockDur) {
      return parseFloat((currentVideo + (studioTime - currentStudio)).toFixed(3));
    }
    currentStudio += musicBlockDur;
    currentVideo = segEnd;
  }

  return parseFloat((currentVideo + (studioTime - currentStudio)).toFixed(3));
}

/**
 * Resolves non-music segments dynamically using the free public SponsorBlock API (sponsor.ajay.app).
 * Automatically calculates precise intro offsets and effective pure music duration for ANY video.
 */
async function resolveDynamicAudioSegments(videoId, videoDuration = 0) {
  if (!videoId) {
    return { introOffsetSec: 0, totalNonMusicDuration: 0, effectiveSongDuration: videoDuration, nonMusicSegments: [] };
  }
  const cached = sponsorBlockCache.get(videoId);
  if (cached) {
    return cached;
  }

  let introOffsetSec = 0;
  let totalNonMusicDuration = 0;
  let detectedVideoDuration = videoDuration || 0;
  const rawSegments = [];

  try {
    const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&category=music_offtopic`;
    const res = await axios.get(url, {
      timeout: 2500,
      headers: { 'User-Agent': 'AuraSound/4.13 (sponsorblock-client)' }
    });
    const segments = Array.isArray(res.data) ? res.data : [];
    for (const item of segments) {
      const itemVDur = Number(item.videoDuration) || 0;
      // Guard: If caller provided actual YouTube video duration, reject segments from a completely different cut/reupload
      if (videoDuration > 0 && itemVDur > 0 && Math.abs(itemVDur - videoDuration) > 15) {
        continue;
      }
      if (detectedVideoDuration <= 0 && itemVDur > 0) {
        detectedVideoDuration = itemVDur;
      }

      // Ignore downvoted segments
      if (item.votes !== undefined && Number(item.votes) < 0) continue;

      const seg = item.segment;
      if (Array.isArray(seg) && seg.length >= 2) {
        const segStart = Number(seg[0]) || 0;
        const segEnd = Number(seg[1]) || 0;
        const dur = Math.max(0, segEnd - segStart);

        if (dur >= 0.3) {
          rawSegments.push([segStart, segEnd]);
        }
      }
    }
  } catch (e) {
    // 404 or timeout means no non-music segments found (normal for pure studio tracks)
  }

  // Sort and merge contiguous or overlapping non-music segments
  rawSegments.sort((a, b) => a[0] - b[0]);
  const nonMusicSegments = [];
  for (const seg of rawSegments) {
    if (nonMusicSegments.length === 0) {
      nonMusicSegments.push([seg[0], seg[1]]);
    } else {
      const last = nonMusicSegments[nonMusicSegments.length - 1];
      if (seg[0] <= last[1] + 0.5) {
        last[1] = Math.max(last[1], seg[1]);
      } else {
        nonMusicSegments.push([seg[0], seg[1]]);
      }
    }
  }

  for (const [start, end] of nonMusicSegments) {
    const dur = Math.max(0, end - start);
    totalNonMusicDuration += dur;
    // If segment starts at the very beginning of the video (within 2.5s), it is the intro bumper/scene!
    if (start <= 2.5 && end < 180 && introOffsetSec === 0) {
      introOffsetSec = end;
    }
  }

  const baseDur = videoDuration > 0 ? videoDuration : detectedVideoDuration;
  const effectiveSongDuration = baseDur > 0
    ? Math.max(0, baseDur - totalNonMusicDuration)
    : 0;

  const result = {
    introOffsetSec: parseFloat(introOffsetSec.toFixed(3)),
    totalNonMusicDuration: parseFloat(totalNonMusicDuration.toFixed(3)),
    detectedVideoDuration: parseFloat(baseDur.toFixed(3)),
    effectiveSongDuration: parseFloat(effectiveSongDuration.toFixed(3)),
    nonMusicSegments
  };

  sponsorBlockCache.set(videoId, result);
  if (sponsorBlockCache.size > 400) {
    sponsorBlockCache.delete(sponsorBlockCache.keys().next().value);
  }
  return result;
}

/**
 * Resolves clean track title, artist, and duration dynamically via YouTube Innertube metadata
 * with in-memory caching to eliminate the need for hardcoded song and artist dictionaries.
 */
async function resolveCanonicalTrackMetadata(videoId, rawTitle, rawArtist) {
  let cleanTitle = (rawTitle || '').trim();
  let cleanArtist = (rawArtist || '').trim();
  let duration = 0;

  if (videoId) {
    if (ytMetadataCache.has(videoId)) {
      const cached = ytMetadataCache.get(videoId);
      if (!cleanTitle) cleanTitle = cached.title || '';
      if (!cleanArtist || LABEL_CHANNEL_REGEX.test(cleanArtist)) cleanArtist = cached.artist || cleanArtist;
      duration = cached.duration || 0;
    } else if (!cleanTitle || !cleanArtist || LABEL_CHANNEL_REGEX.test(cleanArtist)) {
      try {
        const yt = await getInnertube();
        if (yt && typeof yt.getBasicInfo === 'function') {
          const basic = await yt.getBasicInfo(videoId);
          const bInfo = basic?.basic_info;
          if (bInfo) {
            if (bInfo.duration) duration = bInfo.duration;

            let author = (bInfo.author || '').replace(/\s*-\s*Topic$/i, '').trim();
            const isLabel = !author || LABEL_CHANNEL_REGEX.test(author);

            // Prioritize caller's artist if caller passed a real artist
            if (cleanArtist && !LABEL_CHANNEL_REGEX.test(cleanArtist)) {
              // keep cleanArtist
            } else if (!isLabel) {
              cleanArtist = author;
            }

            const bTitle = bInfo.title || '';
            if (!cleanTitle || cleanTitle.length < 2) {
              const quoteMatch = bTitle.match(/^(.+?)\s*[-_–—]?\s*['"“‘「『【《]([^'"”’」』】》]+)['"”’」』】》]/);
              if (quoteMatch) {
                const prefixArtist = quoteMatch[1].trim();
                const insideTitle = quoteMatch[2].trim();
                if (insideTitle.length > 0 && !/^(?:official|music\s*video|mv|audio|live|remix|hd|4k)$/i.test(insideTitle)) {
                  cleanTitle = insideTitle;
                  if (!cleanArtist || LABEL_CHANNEL_REGEX.test(cleanArtist)) {
                    cleanArtist = prefixArtist;
                  }
                }
              } else if (bTitle) {
                cleanTitle = bTitle;
              }
            }

            ytMetadataCache.set(videoId, {
              title: cleanTitle,
              artist: cleanArtist,
              duration
            });
            if (ytMetadataCache.size > 400) {
              ytMetadataCache.delete(ytMetadataCache.keys().next().value);
            }
          }
        }
      } catch (e) {}
    }
  }

  const info = cleanLyricsTrackInfo(cleanTitle, cleanArtist);
  return {
    ...info,
    duration
  };
}

// Master Traditional to Simplified Chinese character conversion dictionary
const TRAD_TO_SIMP_MAP = {
  '倫': '伦', '傑': '杰', '棋': '棋', '紫': '紫', '鄧': '邓', '陳': '陈', '迅': '迅',
  '奕': '奕', '謙': '谦', '薛': '薛', '榮': '荣', '浩': '浩', '學': '学', '友': '友',
  '華': '华', '劉': '刘', '氣': '气', '球': '球', '愛': '爱', '說': '说', '聽': '听',
  '點': '点', '開': '开', '關': '关', '飛': '飞', '見': '见', '會': '会', '來': '来',
  '過': '过', '時': '时', '後': '后', '動': '动', '頭': '头', '風': '风', '車': '车',
  '電': '电', '長': '长', '門': '门', '間': '间', '問': '问', '題': '题', '國': '国',
  '場': '场', '聲': '声', '樂': '乐', '發': '发', '變': '变', '無': '无', '為': '为',
  '給': '给', '對': '对', '讓': '让', '這': '这', '個': '个', '們': '们', '還': '还',
  '樣': '样', '體': '体', '戀': '恋', '約': '约', '定': '定', '夢': '梦', '離': '离',
  '難': '难', '與': '与', '親': '亲', '紅': '红', '綠': '绿', '藍': '蓝', '黃': '黄',
  '楓': '枫', '簡': '简', '單': '单', '靜': '静', '煉': '炼', '情': '情', '影': '影',
  '退': '退', '蒲': '蒲', '公': '公', '英': '英', '北': '北', '夜': '夜', '曲': '曲',
  '稻': '稻', '香': '香', '青': '青', '花': '花', '瓷': '瓷', '秘': '秘', '密': '密',
  '哭': '哭', '等': '等', '課': '课', '光': '光', '年': '年', '外': '外', '葉': '叶',
  '惠': '惠', '美': '美', '雙': '双', '截': '截', '棍': '棍', '龍': '龙', '拳': '拳',
  '軌': '轨', '跡': '迹', '斷': '断', '絃': '弦', '藉': '借', '口': '口', '園': '园',
  '遊': '游', '會': '会', '髮': '发', '雪': '雪', '麥': '麦', '芽': '芽', '糖': '糖',
  '霍': '霍', '元': '元', '甲': '甲', '菊': '菊', '台': '台', '金': '金', '彩': '彩',
  '虹': '虹', '甜': '甜', '蜜': '蜜', '現': '现', '代': '代', '詞': '词', '編': '编',
  '製': '制', '作': '作', '演': '演', '唱': '唱', '錄': '录', '音': '音', '師': '师',
  '寫': '写', '專': '专', '輯': '辑', '帶': '带', '處': '处', '理': '理', '監': '监',
  '企': '企', '劃': '划', '產': '产', '品': '品', '發': '发', '行': '行', '原': '原',
  '創': '创', '翻': '翻', '評': '评', '論': '论', '廣': '广', '東': '东', '話': '话',
  '語': '语', '網': '网', '絡': '络', '傳': '传', '統': '统', '節': '节', '目': '目',
  '劇': '剧', '場': '场', '視': '视', '頻': '频', '線': '线', '上': '上', '級': '级',
  '屬': '属', '優': '优', '質': '质', '勝': '胜', '負': '负', '獲': '获', '獎': '奖',
  '寶': '宝', '貝': '贝', '兒': '儿', '童': '童', '歲': '岁', '月': '月', '憶': '忆',
  '認': '认', '真': '真', '識': '识', '別': '别', '歸': '归', '宿': '宿', '遠': '远',
  '近': '近', '邊': '边', '緣': '缘', '份': '份', '運': '运', '機': '机', '遇': '遇',
  '面': '面', '嚮': '向', '往': '往', '覺': '觉', '得': '得', '意': '意', '義': '义',
  '懷': '怀', '念': '念', '想': '想', '望': '望', '傷': '伤', '心': '心', '痛': '痛',
  '淚': '泪', '流': '流', '溫': '温', '柔': '柔', '熱': '热', '冷': '冷', '漠': '漠',
  '孤': '孤', '獨': '独', '寂': '寂', '寞': '寞', '歡': '欢', '笑': '笑', '悲': '悲',
  '哀': '哀', '愁': '愁', '苦': '苦', '快': '快', '慢': '慢', '重': '重', '輕': '轻',
  '深': '深', '淺': '浅', '高': '高', '低': '低', '張': '张', '王': '王', '李': '李',
  '趙': '赵', '孫': '孙', '周': '周', '吳': '吴', '鄭': '郑', '馮': '冯', '蘇': '苏',
  '綠': '绿', '派': '派', '對': '对', '車': '车', '飛': '飞', '落': '落', '日': '日',
  '草': '草', '東': '东', '沒': '没', '有': '有'
};

function toSimplifiedChinese(str) {
  if (!str) return '';
  return str.split('').map(c => TRAD_TO_SIMP_MAP[c] || c).join('');
}

function normalizeForCompare(str) {
  return toSimplifiedChinese(str || '')
    .toLowerCase()
    .replace(/[\s\-_:–—|()（）[\]【】'\"“”‘’·/.,]/g, '')
    .trim();
}

function isArtistFuzzyMatch(normA, normB) {
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.length <= 3 || normB.length <= 3) {
    return normA === normB;
  }
  return normA.includes(normB) || normB.includes(normA);
}

function cleanLyricsTrackInfo(rawTitle, rawArtist) {
  let title = (rawTitle || '').trim();
  let artist = (rawArtist || '').trim();

  // Strip label + artist composite channel names e.g. "STARSHIP and IVE", "1theK (원더케이) and ...", "SMTOWN and aespa", "HYBE LABELS and BTS"
  const labelPrefixMatch = artist.match(/^(?:starship(?:tv)?|smtown|jyp(?:\s*ent(?:ertainment)?)?|yg(?:\s*ent(?:ertainment)?)?|hybe(?:\s*labels?)?|cube|stone\s*music|fnc|rbw|wakeone|1thek)(?:\s*\([^)]*\))?\s*(?:and|&|\+|x)\s*(.+)$/i);
  if (labelPrefixMatch && labelPrefixMatch[1].trim().length >= 2) {
    artist = labelPrefixMatch[1].trim();
  }

  const isChannelPublisher = !artist || LABEL_CHANNEL_REGEX.test(artist) || /1thek|starship|smtown|jyp|hybe|labels?|records|entertainment|official|channel|vevo|tv$|blog$|toho\s*animation|animetranslations?|siliaaa|googoo888|không\s*sáu\s*mốt|lyrics?|sub(?:title)?s?|ch(?:annel)?[\s._-]|チャンネル/i.test(artist);

  // 0. Handle parenthetical OST / Drama / Game theme song annotations
  // e.g. 有点甜 (《萌三国》网游主题曲|《微微一笑很倾城》电视剧插曲)
  const parenOstMatch = title.match(/^([^(（\[【《]+?)\s*[(（\[【《][^)]*(?:主题曲|插曲|片尾曲|片头曲|原声带|网游|电视剧|电影|OST|BGM|Theme|Soundtrack)[^)）\]】》]*[)）\]】》]?/i);
  if (parenOstMatch && parenOstMatch[1].trim().length >= 2) {
    title = parenOstMatch[1].trim();
  }

  // 1. Strip obvious junk tags in brackets at start/end
  const junkPattern = /\s*[\[(【](?:official\s*(?:music\s*video|mv|video|audio)?|music\s*video|lyric\s*video|original\s*song(?:\s*mv)?|audio|mv|m\/v|hd|4k|full\s*audio|visualizer|teaser|trailer|clip|special\s*clip|performance\s*video|dance\s*practice)[\])】]/gi;
  title = title.replace(junkPattern, ' ').trim();
  artist = artist.replace(junkPattern, ' ').trim();

  // Strip leading video tags like 【MV】, 【Official Video】, [MV]
  title = title.replace(/^\s*[【\[](?:official\s*(?:music\s*video|mv|video|audio)?|music\s*video|lyric\s*video|audio|mv|m\/v|hd|4k)[】\]]\s*/i, '').trim();

  // 2. Handle leading Chinese book title bracket 《Title》 at start of string (e.g. 《芒种》音阙诗听/赵方婧)
  const leadingBookTitle = title.match(/^\s*《([^》]+)》\s*(.*)$/);
  if (leadingBookTitle && !/official|mv|audio|video|hd|4k|remix|live/i.test(leadingBookTitle[1])) {
    title = leadingBookTitle[1].trim();
    const rest = leadingBookTitle[2].trim();
    if (!artist || isChannelPublisher || artist.length < 2) {
      const restArtistMatch = rest.match(/^([^\s|丨/]+(?:\/[^\s|丨/]+)?)/);
      if (restArtistMatch) {
        artist = restArtistMatch[1].trim();
      }
    }
  } else {
    // 3. Leading artist tag: 【Artist】 Title (e.g. 【Ado】新時代, 【Eve】廻廻奇譚)
    const leadingArtistMatch = title.match(/^\s*[【\[]([^】\]]+)[】\]]\s*(.+)$/);
    if (leadingArtistMatch && !/official|mv|audio|video|hd|4k|remix|live/i.test(leadingArtistMatch[1])) {
      if (isChannelPublisher || !artist) {
        artist = leadingArtistMatch[1].trim();
      }
      title = leadingArtistMatch[2].trim();
    } else {
      // 3b. Trailing artist tag: Title 【Artist】 (e.g. 可愛くてごめん 【HoneyWorks】, KING 【Kanaria】)
      const trailingArtistMatch = title.match(/^(.+?)\s*[【\[]([^】\]]+)[】\]]\s*$/);
      if (trailingArtistMatch && !/official|mv|audio|video|hd|4k|remix|live/i.test(trailingArtistMatch[2])) {
        if (isChannelPublisher || !artist) {
          artist = trailingArtistMatch[2].trim();
        }
        title = trailingArtistMatch[1].trim();
      } else {
        // 4. Quotes / Corner brackets: Artist 「Title」, Artist 『Title』, Artist 'Title'
        const cornerBracketMatch = title.match(/^(.+?)\s*[-_–—]?\s*['"“‘「『《]([^'"”’」』》]+)['"”’」』》](.*)$/);
        if (cornerBracketMatch && cornerBracketMatch[2].trim().length > 0) {
          const inside = cornerBracketMatch[2].trim();
          const before = cornerBracketMatch[1].trim();
          if (!/^(?:official\s*(?:music\s*video|mv|video|audio)?|music\s*video|lyric\s*video|mv|hd|4k|live|remix|lyrics?|full\s*audio|visualizer)$/i.test(inside)) {
            title = inside;
            if (before.length > 0 && !/^(?:official|music\s*video|mv|audio|video|hd|4k)$/i.test(before)) {
              if (isChannelPublisher || !artist || /blackpink|bts|twice|exo|nct|red\s*velvet|seventeen|stray\s*kids|girls['’]?\s*generation|snsd/i.test(artist)) {
                artist = before;
              }
            }
          }
        } else if (/\s*_\s*/.test(title)) {
          const parts = title.split(/\s*_\s*/);
          if (parts[0].trim().length > 1 && parts[1].trim().length > 1) {
            if (isChannelPublisher || !artist || parts[0].length >= 2) {
              artist = parts[0].trim();
              title = parts.slice(1).join(' _ ').trim();
            }
          }
        } else if (title.includes(' / ') || title.includes('／')) {
          const slashParts = title.split(/\s*[/／]\s*/);
          const p0 = slashParts[0].trim();
          const p1 = slashParts.slice(1).join(' / ').trim();
          if ((isChannelPublisher || !artist) && p0.length > 1 && p1.length > 1) {
            // In Vocaloid / J-Pop, format is "Title / Artist" (e.g. KING / Kanaria, 可愛くてごめん／HoneyWorks)
            title = p0;
            artist = p1;
          }
        } else if (title.includes(' - ')) {
        const dashParts = title.split(' - ');
        const p0 = dashParts[0].trim();
        const p1 = dashParts.slice(1).join(' - ').trim();
        if (isChannelPublisher && p0.length > 1) {
          artist = p0;
          title = p1;
        } else {
          const normArtist = normalizeForCompare(artist);
          const normP0 = normalizeForCompare(p0);
          const normP1 = normalizeForCompare(p1);
          const isKnownSoloArtist = /^(?:jennie|lisa|rose|rosé|jisoo|jungkook|jung\s*kook|jimin|v|suga|agust\s*d|j-hope|rm|jin|taeyeon|baekhyun|kai|nayeon|jihyo|tzuyu)$/i.test(p0);
          if (isKnownSoloArtist && /blackpink|bts|twice|exo|snsd|girls['’]?\s*generation/i.test(artist)) {
            artist = p0;
            title = p1;
          } else if (normP0 && normArtist && (normP0.includes(normArtist) || normArtist.includes(normP0))) {
            artist = p0;
            title = p1;
          } else if (normP1 && normArtist && (normP1.includes(normArtist) || normArtist.includes(normP1))) {
            artist = p1;
            title = p0;
          } else {
            // Bilingual title handling e.g. 'ひゅるりらぱっぱ - HYURURIRAPAPPA'
            const hasCjk0 = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(p0);
            const hasCjk1 = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(p1);
            if (hasCjk0 && !hasCjk1) {
              title = p0;
            } else if (!hasCjk0 && hasCjk1) {
              title = p1;
            } else {
              title = p1; // Standard YouTube naming is "Artist - Song Title", p1 is the track title!
            }
          }
        }
      }
    }
  }
}

  // Remove pipes and trailing info
  title = title.replace(/\|.*$/g, '').replace(/丨.*$/g, '').trim();
  title = title.replace(/\s*:\s*.*(?:remake|project|vol\b|season).*$/gi, '').trim();

  // Detect and cleanly separate Asian + Latin bilingual titles like "클락션 (Klaxon)" or "만찬가 (晩餐歌 / BANSANKA)"
  let extractedNativeTitle = '';
  let extractedLatinTitle = '';
  const bilingualParenMatch = title.match(/^([^(（\[【《]+?)\s*[(（\[【《]([^)）\]】》]+)[)）\]】》]$/);
  if (bilingualParenMatch) {
    const pA = bilingualParenMatch[1].trim();
    const pB = bilingualParenMatch[2].trim();
    if (pB.includes('/')) {
      const subParts = pB.split('/').map(s => s.trim());
      const latinPart = subParts.find(s => /^[A-Za-z0-9\s'.,!?-]+$/.test(s));
      const cjkPart = subParts.find(s => /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(s));
      if (latinPart) extractedLatinTitle = latinPart;
      if (cjkPart) extractedNativeTitle = pA || cjkPart;
      title = pA || latinPart;
    } else {
      const hasCjkA = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(pA);
      const hasCjkB = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(pB);
      const isLatinA = /^[A-Za-z0-9\s'.,!?-]+$/.test(pA);
      const isLatinB = /^[A-Za-z0-9\s'.,!?-]+$/.test(pB);

      if (hasCjkA && isLatinB && !/official|video|mv|audio|remix|live/i.test(pB)) {
        extractedNativeTitle = pA;
        extractedLatinTitle = pB;
        title = pA; // Keep native title clean!
      } else if (isLatinA && hasCjkB && !/official|video|mv|audio|remix|live/i.test(pB)) {
        extractedLatinTitle = pA;
        extractedNativeTitle = pB;
        title = pA; // Keep Latin title clean!
      }
    }
  }

  // Extract Asian characters (Hangul, Hanzi, Kana)
  const asianTitleMatches = title.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g);
  let nativeTitle = extractedNativeTitle || (asianTitleMatches ? asianTitleMatches.join(' ').trim() : '');

  const asianArtistMatches = artist.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g);
  let nativeArtist = asianArtistMatches ? asianArtistMatches.join(' ').trim() : '';

  // Clean tags and parens like (feat. ...), (Official Music Video), etc.
  title = stripTagsAndParens(title);

  // Strip standalone suffix words
  title = title.replace(/\b(?:official\s*(?:music\s*video|video|audio|mv|lyric\s*video)?|original\s*song(?:\s*mv)?|music\s*video|lyric\s*video|visualizer|m\/v|mv)\b/gi, '');

  // Clean bracket artifacts while keeping internal contraction apostrophes (e.g. CAN'T, DON'T)
  title = title
    .replace(/[【】《》「」『』"“”]/g, ' ')
    .replace(/(?:^|\s)['‘’]|['‘’](?:\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract clean Latin Title for bilingual titles like "클락션 (Klaxon)"
  let titleLatin = extractedLatinTitle;
  if (!titleLatin) {
    const latinTitleMatches = title.match(/[A-Za-z0-9\s'-]+/g);
    titleLatin = latinTitleMatches ? latinTitleMatches.join(' ').replace(/\s+/g, ' ').trim() : '';
    if (titleLatin.length < 2) titleLatin = '';
  }

  // Clean artist
  artist = stripTagsAndParens(artist);
  artist = artist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/[【】《》「」『』'\"“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  artist = artist.replace(/[\s\-_:–—|丨]+$/, '').replace(/^[\s\-_:–—|丨]+/, '').trim();

  // Dynamically extract Latin and Korean artist representations without hardcoded dictionaries
  const artistLatin = (artist.match(/[A-Za-z0-9&/.-]+/g) || []).join(' ').replace(/\s+/g, ' ').trim();
  const artistHangul = (artist.match(/[\uac00-\ud7af\u1100-\u11ff]+/g) || []).join(' ').replace(/\s+/g, ' ').trim();

  return {
    title,
    artist,
    artistLatin: artistLatin.length >= 2 ? artistLatin : '',
    artistHangul: artistHangul.length >= 2 ? artistHangul : '',
    nativeTitle,
    nativeArtist,
    titleLatin
  };
}

function isCreditOrHeaderLine(text, time, titleHints = []) {
  if (!text) return true;
  if (time > 45) return false;

  const t = text.trim();
  // Filter "Title - Artist" header lines that QQ/Kugou/NetEase inject before the vocals
  if (/\s[-–—]\s/.test(t) && t.length < 90) {
    if (time < 12) return true;
  }

  // Universal Credit / Studio Prefix: If string before : or ： matches any music production role
  const colonMatch = t.match(/^([^:：]{1,25})\s*[:：]/);
  if (colonMatch) {
    const prefix = colonMatch[1];
    if (/(?:作词|作曲|编曲|制作|演唱|混音|母带|录音|人声|弦乐|管乐|吉他|贝斯|鼓|和音|和声|和聲|合声|合聲|伴唱|配唱|监制|企划|出品|发行|原唱|翻唱|版权|管理|录音棚|录音室|录音师|混音师|母带师|编辑|工程|小提琴|大提琴|笛子|二胡|古筝|琵琶|钢琴|vocal|mixed|mastered|recorded|producer|arranged|written|composed|lyrics|guitar|bass|drums|piano)/i.test(prefix)) {
      return true;
    }
  }

  // Chinese & Asian credit markers
  const asianCreditRegex = /^(?:作\s*词|作\s*曲|编\s*曲|制\s*作(?:人)?|演\s*唱(?:者)?|混\s*音(?:师|室|工程)?|母\s*带(?:工程|处理|后期|师)?|录\s*音(?:师|室|棚|工程)?|人\s*声(?:录音|编辑|工程)(?:师|室|棚)?|弦\s*乐\s*监\s*制|吉\s*他(?:编写)?|贝\s*斯(?:编写)?|鼓\s*手?|弦\s*乐(?:编写)?|管\s*乐(?:编写)?|和\s*音(?:编写|设计)?|和\s*声(?:编写|设计)?|伴\s*唱|配\s*唱(?:制作人)?|古\s*筝(?:编写)?|二\s*胡|笛\s*子|琵\s*琶|小\s*提\s*琴(?:编写)?|大\s*提\s*琴(?:编写)?|钢\s*琴|监\s*制|企\s*划|出\s*品(?:人)?|发\s*行(?:人|方)?|原\s*唱|翻\s*唱|美\s*工|题\s*字|插\s*画|视\s*频|动\s*态|文\s*案|统\s*筹|词|曲|OP|SP)\s*[:：]/i;
  if (asianCreditRegex.test(t)) return true;

  // Korean credit markers
  const koreanCreditRegex = /^(?:작\s*사|작\s*곡|편\s*곡|프\s*로\s*듀\s*서|기\s*획|노\s*래|보\s*컬|코\s*러\s*스|믹\s*싱|마\s*스\s*터\s*링)\s*[:：]/i;
  if (koreanCreditRegex.test(t)) return true;

  // English & Studio credit markers
  const enCreditRegex = /^(?:(?:(?:original|sub|co)[- ]\s*)?publishers?|written\s*by|composed\s*by|arranged\s*by|produced\s*by|lyrics\s*by|music\s*by|mixed\s*by|mastered\s*by|vocals?\s*by|background\s*vocals?(?:\s*by)?|all\s*instrumentals?(?:\s*by)?|(?:acoustic\s*|electric\s*)?guitars?(?:\s*by)?|bass(?:\s*by)?|drums?(?:\s*by)?|strings?(?:\s*by)?|keys?(?:\s*by)?|synthesizer(?:\s*by)?|piano(?:\s*by)?|recorded\s*by|recording\s*studios?|mixing\s*studios?|vocal\s*(?:directed|director|editing|edite?|editor|engineer|production|producer|coach|design)(?:\s*by)?|digital\s*editing\s*by|digital\s*edit(?:ed|ing)\s*by|engineered\s*by|keyboard|executive\s*producers?)\b\s*[:：]?/i;
  if (enCreditRegex.test(t)) return true;

  // Kugou/NetEase/QQ LRC software artifacts
  if (/^(?:qq|lrc|by|hash|sign|offset|ti|ar|al)\s*[:：]/i.test(t)) return true;

  return false;
}

function buildSearchCandidates(title, artist, nativeTitle, nativeArtist, artistLatin, artistHangul, titleLatin) {
  const candidates = [];

  const mainLatin = artistLatin || (artist.match(/[A-Za-z0-9\s/&.-]+/g) || []).join(' ').trim();
  const mainAsian = artistHangul || nativeArtist || (artist.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g) || []).join(' ').trim();

  const titleAsian = nativeTitle || (title.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g) || []).join('').trim();
  const mainTitleLatin = titleLatin || (title.match(/[A-Za-z0-9\s/&.-]+/g) || []).join(' ').trim();

  // 1. Exact get candidates
  if (mainTitleLatin && mainLatin) candidates.push({ type: 'get', track: mainTitleLatin, artist: mainLatin });
  if (title && mainLatin) candidates.push({ type: 'get', track: title, artist: mainLatin });
  if (titleAsian && mainLatin) candidates.push({ type: 'get', track: titleAsian, artist: mainLatin });
  if (titleAsian && mainAsian) candidates.push({ type: 'get', track: titleAsian, artist: mainAsian });
  if (title && artist) candidates.push({ type: 'get', track: title, artist: artist });

  // 2. Search queries
  if (mainLatin && mainTitleLatin) candidates.push({ type: 'search', q: `${mainLatin} ${mainTitleLatin}` });
  if (mainLatin && title) candidates.push({ type: 'search', q: `${mainLatin} ${title}` });

  // If title has a colon sub-title (e.g. "S.O.Re: Song of Reality")
  if (title.includes(':') || title.includes('：')) {
    const colonParts = title.split(/[:：]/).map(s => s.trim()).filter(s => s.length >= 2);
    for (const p of colonParts) {
      if (mainLatin) {
        candidates.push({ type: 'search', q: `${p} ${mainLatin}`.trim() });
        candidates.push({ type: 'get', track: p, artist: mainLatin });
      } else {
        candidates.push({ type: 'search', q: p });
      }
    }
  }

  if (titleAsian && mainLatin) candidates.push({ type: 'search', q: `${titleAsian} ${mainLatin}` });
  if (titleAsian && mainAsian) candidates.push({ type: 'search', q: `${titleAsian} ${mainAsian}` });
  if (title && artist) candidates.push({ type: 'search', q: `${title} ${artist}` });
  if (mainTitleLatin) candidates.push({ type: 'search', q: mainTitleLatin });
  if (titleAsian) candidates.push({ type: 'search', q: titleAsian });
  if (title) candidates.push({ type: 'search', q: title });

  return candidates;
}

function pickBestLyrics(items, targetDuration, targetArtist, targetTitle = '', isMv = false) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const valid = items.filter(x => x && (x.syncedLyrics || x.plainLyrics));
  if (valid.length === 0) return null;

  const cleanTargetArtist = normalizeForCompare(targetArtist);
  const cleanTargetTitle = normalizeForCompare(targetTitle);

  const scored = valid.map(item => {
    let score = 0;
    const itemArtist = normalizeForCompare(item.artistName);
    const itemTrack = normalizeForCompare(item.trackName);

    if (cleanTargetArtist) {
      if (!itemArtist) {
        return { item, score: -9999 };
      }
      if (isArtistFuzzyMatch(itemArtist, cleanTargetArtist)) {
        score += 80;
      } else {
        return { item, score: -9999 }; // Completely different artist -> reject!
      }
    }

    if (cleanTargetTitle && itemTrack) {
      const isDirectMatch = itemTrack.includes(cleanTargetTitle) || cleanTargetTitle.includes(itemTrack);
      let isSubTitleMatch = false;
      if (!isDirectMatch && (targetTitle.includes(':') || targetTitle.includes('：'))) {
        const subParts = targetTitle.split(/[:：]/).map(s => normalizeForCompare(s)).filter(s => s.length >= 3);
        isSubTitleMatch = subParts.some(sp => itemTrack.includes(sp) || sp.includes(itemTrack));
      }
      if (isDirectMatch) {
        score += 100;
      } else if (isSubTitleMatch) {
        score += 85;
      } else {
        return { item, score: -9999 }; // Title doesn't match -> reject!
      }
    }

    if (item.syncedLyrics) score += 50;
    if (!item.instrumental) score += 20;

    if (targetDuration && targetDuration > 0 && item.duration) {
      const diff = Math.abs(item.duration - targetDuration);
      if (diff > 5) {
        return { item, score: -9999 }; // Different version/cut -> reject!
      }
      if (diff <= 2) {
        score += 100;
      } else if (diff <= 4) {
        score += 60;
      } else {
        score += 20;
      }
    }

    score = applyVersionMismatchPenalty(score, item.trackName, targetTitle);

    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < 30) {
    return null;
  }
  if (!isMv && targetDuration > 0 && best.item?.duration && Math.abs(best.item.duration - targetDuration) > 5) {
    return null;
  }
  return best.item;
}

async function searchNetEaseLyrics(title, artist, targetDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv) {
  const simpTitle = toSimplifiedChinese(title);
  const simpArtist = toSimplifiedChinese(artist);
  const simpNativeTitle = toSimplifiedChinese(nativeTitle);

  const queries = [
    simpArtist && simpTitle ? `${simpArtist} ${simpTitle}` : null,
    artistLatin && title ? `${artistLatin} ${title}` : null,
    artistHangul && nativeTitle ? `${artistHangul} ${nativeTitle}` : null,
    artistHangul && title ? `${artistHangul} ${title}` : null,
    nativeTitle && artist ? `${artist} ${nativeTitle}` : null,
    simpNativeTitle && simpArtist ? `${simpArtist} ${simpNativeTitle}` : null,
    titleLatin && artistLatin ? `${artistLatin} ${titleLatin}` : null,
    simpTitle ? simpTitle : null,
    nativeTitle ? nativeTitle : null,
    `${artist} ${title}`,
    title
  ].filter(Boolean);

  const uniqueQueries = Array.from(new Set(queries)).slice(0, 3);
  for (const q of uniqueQueries) {
    try {
      const neSearchUrl = `https://music.163.com/api/search/get?s=${encodeURIComponent(q)}&type=1&limit=8`;
      const neRes = await axios.get(neSearchUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 2000
      });
      const songs = neRes.data?.result?.songs || [];
      if (!songs.length) continue;

      const scored = songs.map(song => {
        let score = 0;
        const durSec = Math.round((song.duration || 0) / 1000);
        const name = (song.name || '').toLowerCase();
        const artistName = (song.artists?.[0]?.name || '').toLowerCase();
        const cleanTargetArtist = (artist || '').toLowerCase();

        if (/cover|翻唱|伴奏|instrumental|dj版|karaoke/i.test(name)) score -= 80;
        if (/remix|热爱版|改编/i.test(name) && !/remix|热爱版|改编/i.test(title)) score -= 50;
        if (/live|现场|演唱会/i.test(name) && !/live/i.test(title)) score -= 30;

        const normSinger = normalizeForCompare(artistName);
        const normTarget = normalizeForCompare(artist);
        const normLatin = normalizeForCompare(artistLatin);
        const normHangul = normalizeForCompare(artistHangul);
        const isArtistMatch = Boolean(
          (normSinger && normTarget && isArtistFuzzyMatch(normSinger, normTarget)) ||
          (normSinger && normLatin && isArtistFuzzyMatch(normSinger, normLatin)) ||
          (normSinger && normHangul && isArtistFuzzyMatch(normSinger, normHangul))
        );

        if (isArtistMatch) {
          score += 70;
        } else if (cleanTargetArtist && !isArtistMatch) {
          return { song, durSec, score: -9999, isTitleMatch: false };
        }

        const normSongName = normalizeForCompare(name);
        const normTargetTitle = normalizeForCompare(title);
        const normTitleLatin = normalizeForCompare(titleLatin);
        const normNativeTitle = normalizeForCompare(nativeTitle);

        const isTitleMatch = Boolean(
          (normSongName && normTargetTitle && (normSongName.includes(normTargetTitle) || normTargetTitle.includes(normSongName))) ||
          (normSongName && normTitleLatin && (normSongName.includes(normTitleLatin) || normTitleLatin.includes(normSongName))) ||
          (normSongName && normNativeTitle && (normSongName.includes(normNativeTitle) || normNativeTitle.includes(normSongName)))
        );

        if (isTitleMatch) {
          score += 100;
        } else {
          return { song, durSec, score: -9999, isTitleMatch: false };
        }

        if (targetDuration > 0 && durSec > 0) {
          const diff = Math.abs(durSec - targetDuration);
          if (diff > 5) {
            return { song, durSec, score: -9999, isTitleMatch: false };
          }
          if (diff <= 2) score += 100;
          else if (diff <= 4) score += 60;
          else score -= diff * 15;

          // Anti TV-Size Guard: If target is full song (>130s), reject short TV-size versions (<110s)
          if (targetDuration > 130 && durSec < 110) {
            score -= 500;
          }
          if (/tv\s*(?:size|ver|version|edit)|anime\s*ver|short\s*ver/i.test(name) && !/tv\s*(?:size|ver)|short/i.test(title)) {
            score -= 500;
          }
        }

        score = applyVersionMismatchPenalty(score, name, title);

        return { song, durSec, score, isTitleMatch };
      });

      scored.sort((a, b) => b.score - a.score);
      const best = scored[0];
      if (best && best.song?.id && best.score >= 50 && best.isTitleMatch) {
        const neLyrUrl = `https://music.163.com/api/song/lyric?os=pc&id=${best.song.id}&lv=-1&kv=-1&tv=-1&yv=-1`;
        const neLyrRes = await axios.get(neLyrUrl, { timeout: 3500 });

        // 1. Check for NetEase YRC (syllable-level precision) format first
        const yrcLyric = neLyrRes.data?.yrc?.lyric;
        if (yrcLyric && typeof yrcLyric === 'string' && yrcLyric.includes('[') && !/暂无歌词|纯音乐|没有填词/i.test(yrcLyric)) {
          const yrcParsed = parseNetEaseYrc(yrcLyric);
          if (yrcParsed && yrcParsed.length > 0) {
            const syncedLrc = yrcParsed.map(it => {
              const m = Math.floor(it.time / 60);
              const s = (it.time % 60).toFixed(2);
              return `[${String(m).padStart(2, '0')}:${String(s).padStart(5, '0')}] ${it.text}`;
            }).join('\n');
            return {
              id: `ne_${best.song.id}`,
              sourceName: 'NetEase YRC (Syllable Sync)',
              trackName: best.song.name || title,
              artistName: best.song.artists?.[0]?.name || artistLatin || artist,
              duration: best.durSec,
              syncedLyrics: syncedLrc,
              parsedLyrics: yrcParsed,
              hasWordSync: true
            };
          }
        }

        // 2. Standard LRC fallback
        const rawLrc = neLyrRes.data?.lrc?.lyric;
        if (rawLrc && typeof rawLrc === 'string' && rawLrc.includes('[') && !/暂无歌词|纯音乐|没有填词/i.test(rawLrc)) {
          return {
            id: `ne_${best.song.id}`,
            sourceName: 'NetEase Music',
            trackName: best.song.name || title,
            artistName: best.song.artists?.[0]?.name || artistLatin || artist,
            duration: best.durSec,
            syncedLyrics: rawLrc
          };
        }
      }
    } catch (e) {}
  }
  return null;
}

function parseNetEaseYrc(yrcText) {
  if (!yrcText || typeof yrcText !== 'string') return null;
  const lines = yrcText.split('\n');
  const parsedItems = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const lineMatch = trimmed.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!lineMatch) continue;
    const lineStartMs = parseInt(lineMatch[1], 10);
    const lineDurMs = parseInt(lineMatch[2], 10);
    const payload = lineMatch[3];

    const wordRegex = /\((\d+),(\d+),\d+\)([^(]+)/g;
    const words = [];
    let wMatch;
    let fullText = '';

    while ((wMatch = wordRegex.exec(payload)) !== null) {
      const wStartMs = parseInt(wMatch[1], 10);
      const wDurMs = parseInt(wMatch[2], 10);
      const rawWord = wMatch[3] || '';
      fullText += rawWord;
      const trailingSpace = /\s+$/.test(rawWord);
      const wText = rawWord.trim();
      if (wText) {
        words.push({
          text: wText,
          begin: parseFloat((wStartMs / 1000).toFixed(3)),
          end: parseFloat(((wStartMs + wDurMs) / 1000).toFixed(3)),
          trailingSpace
        });
      }
    }

    const cleanLineText = fullText.trim() || payload.replace(/\(\d+,\d+,\d+\)/g, '').trim();
    if (cleanLineText) {
      parsedItems.push({
        time: parseFloat((lineStartMs / 1000).toFixed(3)),
        endTime: parseFloat(((lineStartMs + lineDurMs) / 1000).toFixed(3)),
        text: cleanLineText,
        words: words.length > 0 ? words : null
      });
    }
  }
  return parsedItems.length > 0 ? parsedItems : null;
}

async function searchKugouLyrics(title, artist, targetDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv) {
  const simpTitle = toSimplifiedChinese(title);
  const simpArtist = toSimplifiedChinese(artist);
  const simpNativeTitle = toSimplifiedChinese(nativeTitle);

  const queries = [
    simpArtist && simpTitle ? `${simpArtist} ${simpTitle}` : null,
    artistLatin && title ? `${artistLatin} ${title}` : null,
    artistHangul && nativeTitle ? `${artistHangul} ${nativeTitle}` : null,
    artistHangul && title ? `${artistHangul} ${title}` : null,
    nativeTitle && artist ? `${artist} ${nativeTitle}` : null,
    simpNativeTitle && simpArtist ? `${simpArtist} ${simpNativeTitle}` : null,
    titleLatin && artistLatin ? `${artistLatin} ${titleLatin}` : null,
    simpTitle ? simpTitle : null,
    nativeTitle ? nativeTitle : null,
    `${artist} ${title}`,
    title
  ].filter(Boolean);

  const uniqueQueries = Array.from(new Set(queries)).slice(0, 3);
  for (const q of uniqueQueries) {
    try {
      const kgSearchUrl = `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(q)}&page=1&pagesize=8`;
      const kgRes = await axios.get(kgSearchUrl, { timeout: 2000 });
      const songs = kgRes.data?.data?.info || [];
      if (!songs.length) continue;

      const scoredSongs = songs.map(s => {
        let score = 0;
        const dur = parseInt(s.duration, 10) || 0;
        const sName = (s.songname || '').toLowerCase();
        const sSinger = (s.singername || '').toLowerCase();
        const cleanArtist = (artist || '').toLowerCase();

        if (/cover|翻唱|伴奏|instrumental|dj版|karaoke/i.test(sName)) score -= 80;
        if (/remix/i.test(sName) && !/remix/i.test(title)) score -= 50;
        if (/live|现场|演唱会/i.test(sName) && !/live/i.test(title)) score -= 30;

        const normSinger = normalizeForCompare(sSinger);
        const normTarget = normalizeForCompare(artist);
        const normLatin = normalizeForCompare(artistLatin);
        const normHangul = normalizeForCompare(artistHangul);
        const isArtistMatch = Boolean(
          (normSinger && normTarget && isArtistFuzzyMatch(normSinger, normTarget)) ||
          (normSinger && normLatin && isArtistFuzzyMatch(normSinger, normLatin)) ||
          (normSinger && normHangul && isArtistFuzzyMatch(normSinger, normHangul))
        );

        if (isArtistMatch) {
          score += 70;
        } else if (cleanArtist && !isArtistMatch) {
          return { song: s, score: -9999, isTitleMatch: false };
        }

        const normSongName = normalizeForCompare(sName);
        const normTargetTitle = normalizeForCompare(title);
        const normTitleLatin = normalizeForCompare(titleLatin);
        const normNativeTitle = normalizeForCompare(nativeTitle);

        const isTitleMatch = Boolean(
          (normSongName && normTargetTitle && (normSongName.includes(normTargetTitle) || normTargetTitle.includes(normSongName))) ||
          (normSongName && normTitleLatin && (normSongName.includes(normTitleLatin) || normTitleLatin.includes(normSongName))) ||
          (normSongName && normNativeTitle && (normSongName.includes(normNativeTitle) || normNativeTitle.includes(normSongName)))
        );

        if (isTitleMatch) {
          score += 100;
        } else {
          return { song: s, score: -9999, isTitleMatch: false };
        }

        if (targetDuration > 0 && dur > 0) {
          const diff = Math.abs(dur - targetDuration);
          if (diff > 5) {
            return { song: s, score: -9999, isTitleMatch: false };
          }
          if (diff <= 2) score += 100;
          else if (diff <= 4) score += 60;
          else score -= diff * 15;

          // Anti TV-Size Guard: If target is full song (>130s), reject short TV-size versions (<110s)
          if (targetDuration > 130 && dur < 110) {
            score -= 500;
          }
          if (/tv\s*(?:size|ver|version|edit)|anime\s*ver|short\s*ver/i.test(sName) && !/tv\s*(?:size|ver)|short/i.test(title)) {
            score -= 500;
          }
        }

        score = applyVersionMismatchPenalty(score, sName, title);

        return { song: s, score, isTitleMatch };
      });

      scoredSongs.sort((a, b) => b.score - a.score);

      for (const { song, score, isTitleMatch } of scoredSongs.slice(0, 3)) {
        if (!song.hash || score < 50 || !isTitleMatch) continue;
        const candUrl = `http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=&hash=${song.hash}`;
        const candRes = await axios.get(candUrl, { timeout: 3500 });
        const cands = candRes.data?.candidates || [];
        if (!cands.length) continue;

        cands.sort((a, b) => {
          const durA = Math.round((a.duration || 0) / 1000);
          const durB = Math.round((b.duration || 0) / 1000);
          const diffA = targetDuration > 0 && durA > 0 ? Math.abs(durA - targetDuration) : 0;
          const diffB = targetDuration > 0 && durB > 0 ? Math.abs(durB - targetDuration) : 0;
          const scoreA = (a.score || 0) - diffA * 5;
          const scoreB = (b.score || 0) - diffB * 5;
          return scoreB - scoreA;
        });

        const bestCand = cands[0];
        const dlUrl = `http://krcs.kugou.com/download?ver=1&client=mobi&id=${bestCand.id}&accesskey=${bestCand.accesskey}&fmt=lrc&charset=utf8`;
        const dlRes = await axios.get(dlUrl, { timeout: 3500 });
        if (dlRes.data?.content) {
          const decodedLrc = Buffer.from(dlRes.data.content, 'base64').toString('utf8');
          if (decodedLrc.includes('[')) {
            return {
              id: `kg_${bestCand.id}`,
              sourceName: 'Kugou Music',
              trackName: song.songname || title,
              artistName: song.singername || artistLatin || artist,
              duration: song.duration,
              adjustOffsetMs: 0,
              syncedLyrics: decodedLrc
            };
          }
        }
      }
    } catch (e) {}
  }
  return null;
}

async function searchQQMusicLyrics(title, artist, targetDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv) {
  const simpTitle = toSimplifiedChinese(title);
  const simpArtist = toSimplifiedChinese(artist);
  const simpNativeTitle = toSimplifiedChinese(nativeTitle);

  const queries = [
    simpArtist && simpTitle ? `${simpArtist} ${simpTitle}` : null,
    artistLatin && title ? `${artistLatin} ${title}` : null,
    artistHangul && nativeTitle ? `${artistHangul} ${nativeTitle}` : null,
    artistHangul && title ? `${artistHangul} ${title}` : null,
    nativeTitle && artist ? `${artist} ${nativeTitle}` : null,
    simpNativeTitle && simpArtist ? `${simpArtist} ${simpNativeTitle}` : null,
    titleLatin && artistLatin ? `${artistLatin} ${titleLatin}` : null,
    simpTitle ? simpTitle : null,
    nativeTitle ? nativeTitle : null,
    `${artist} ${title}`,
    title
  ].filter(Boolean);

  const uniqueQueries = Array.from(new Set(queries)).slice(0, 3);
  for (const q of uniqueQueries) {
    try {
      const qqSearchUrl = `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=8&w=${encodeURIComponent(q)}&format=json`;
      const qqRes = await axios.get(qqSearchUrl, {
        headers: { 'Referer': 'https://y.qq.com', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 2000
      });
      const songList = qqRes.data?.data?.song?.list || [];
      if (!songList.length) continue;

      const scored = songList.map(s => {
        let score = 0;
        const dur = s.interval || 0;
        const sName = (s.songname || '').toLowerCase();
        const sSinger = (s.singer?.map(si => si.name).join(' ') || '').toLowerCase();
        const cleanArtist = (artist || '').toLowerCase();

        if (/cover|翻唱|伴奏|instrumental|dj版|karaoke/i.test(sName)) score -= 80;
        if (/remix/i.test(sName) && !/remix/i.test(title)) score -= 50;
        if (/live|现场|演唱会/i.test(sName) && !/live/i.test(title)) score -= 30;

        const normSinger = normalizeForCompare(sSinger);
        const normTarget = normalizeForCompare(artist);
        const normLatin = normalizeForCompare(artistLatin);
        const normHangul = normalizeForCompare(artistHangul);
        const isArtistMatch = Boolean(
          (normSinger && normTarget && isArtistFuzzyMatch(normSinger, normTarget)) ||
          (normSinger && normLatin && isArtistFuzzyMatch(normSinger, normLatin)) ||
          (normSinger && normHangul && isArtistFuzzyMatch(normSinger, normHangul))
        );

        if (isArtistMatch) {
          score += 70;
        } else if (cleanArtist && !isArtistMatch) {
          return { song: s, score: -9999, isTitleMatch: false };
        }

        const normSongName = normalizeForCompare(sName);
        const normTargetTitle = normalizeForCompare(title);
        const normTitleLatin = normalizeForCompare(titleLatin);
        const normNativeTitle = normalizeForCompare(nativeTitle);

        const isTitleMatch = Boolean(
          (normSongName && normTargetTitle && (normSongName.includes(normTargetTitle) || normTargetTitle.includes(normSongName))) ||
          (normSongName && normTitleLatin && (normSongName.includes(normTitleLatin) || normTitleLatin.includes(normSongName))) ||
          (normSongName && normNativeTitle && (normSongName.includes(normNativeTitle) || normNativeTitle.includes(normSongName)))
        );

        if (isTitleMatch) {
          score += 100;
        } else {
          return { song: s, score: -9999, isTitleMatch: false };
        }

        if (targetDuration > 0 && dur > 0) {
          const diff = Math.abs(dur - targetDuration);
          if (diff > 5) {
            return { song: s, score: -9999, isTitleMatch: false };
          }
          if (diff <= 2) score += 100;
          else if (diff <= 4) score += 60;
          else score -= diff * 15;

          // Anti TV-Size Guard: If target is full song (>130s), reject short TV-size versions (<110s)
          if (targetDuration > 130 && dur < 110) {
            score -= 500;
          }
          if (/tv\s*(?:size|ver|version|edit)|anime\s*ver|short\s*ver/i.test(sName) && !/tv\s*(?:size|ver)|short/i.test(title)) {
            score -= 500;
          }
        }

        score = applyVersionMismatchPenalty(score, sName, title);

        return { song: s, score, isTitleMatch };
      });

      scored.sort((a, b) => b.score - a.score);
      const best = scored[0];
      if (best && best.song?.songmid && best.score >= 50 && best.isTitleMatch) {
        const lyrUrl = `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${best.song.songmid}&format=json&nobase64=1`;
        const lyrRes = await axios.get(lyrUrl, {
          headers: { 'Referer': 'https://y.qq.com', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          timeout: 3500
        });
        let rawLrc = lyrRes.data?.lyric;
        if (rawLrc && typeof rawLrc === 'string' && rawLrc.includes('[')) {
          rawLrc = rawLrc
            .replace(/&apos;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>');

          return {
            id: `qq_${best.song.songmid}`,
            sourceName: 'QQ Music',
            trackName: best.song.songname || title,
            artistName: best.song.singer?.map(si => si.name).join(' / ') || artistLatin || artist,
            duration: best.song.interval || targetDuration,
            syncedLyrics: rawLrc
          };
        }
      }
    } catch (e) {}
  }
  return null;
}

function generateInterpolatedWords(text, begin, end) {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const duration = Math.max(0.1, (end || begin + 3) - begin);

  const isCjk = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(trimmed);
  const tokens = [];

  if (isCjk && !trimmed.includes(' ')) {
    for (const ch of trimmed) {
      tokens.push({ text: ch, trailingSpace: false });
    }
  } else {
    const rawTokens = trimmed.split(/(\s+)/);
    for (let i = 0; i < rawTokens.length; i++) {
      const tok = rawTokens[i];
      if (/^\s+$/.test(tok)) {
        if (tokens.length > 0) tokens[tokens.length - 1].trailingSpace = true;
      } else if (tok) {
        tokens.push({ text: tok, trailingSpace: false });
      }
    }
  }

  if (tokens.length === 0) return null;

  const totalWeight = tokens.reduce((acc, t) => acc + Math.max(1, t.text.length), 0);
  let curTime = begin;

  return tokens.map((token, i) => {
    const weight = Math.max(1, token.text.length);
    const tokenDuration = (weight / totalWeight) * duration;
    const wBegin = curTime;
    const wEnd = (i === tokens.length - 1) ? (end || curTime + tokenDuration) : curTime + tokenDuration;
    curTime = wEnd;

    return {
      text: token.text,
      begin: parseFloat(wBegin.toFixed(3)),
      end: parseFloat(wEnd.toFixed(3)),
      trailingSpace: token.trailingSpace
    };
  });
}

let _braccatoParsers = null;
async function getBraccatoParsers() {
  if (!_braccatoParsers) {
    try {
      _braccatoParsers = await import('@braccato/parsers');
    } catch (e) {
      console.warn('Failed to load @braccato/parsers:', e.message);
    }
  }
  return _braccatoParsers;
}

async function getBraccatoTTMLParser() {
  const p = await getBraccatoParsers();
  return p?.parseTTMLContent || null;
}

function parseLyricsTimeStr(str) {
  if (!str) return 0;
  if (typeof str === 'number') return str;
  if (str.includes(':')) {
    const parts = str.split(':');
    if (parts.length === 3) return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
    if (parts.length === 2) return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
  }
  return parseFloat(str) || 0;
}

async function parseAppleMusicTTMLAsync(ttmlString, durationSec) {
  if (!ttmlString || typeof ttmlString !== 'string') return null;

  try {
    const parsers = await getBraccatoParsers();
    if (parsers?.parseTTMLContent) {
      const parsed = parsers.parseTTMLContent(ttmlString, {
        songDurationMs: (durationSec || 180) * 1000,
        instrumentalGapMs: 5000
      });
      if (parsed && Array.isArray(parsed.lyrics) && parsed.lyrics.length > 0) {
        // Extract official Apple transliteration if present (<transliteration xml:lang="...-Latn">)
        const translitMap = new Map();
        const transRegex = /<transliteration\s+[^>]*xml:lang="([^"]+)"[^>]*>([\s\S]*?)<\/transliteration>/gi;
        let transBlockMatch;
        let detectedTranslitLang = null;

        while ((transBlockMatch = transRegex.exec(ttmlString)) !== null) {
          const lang = transBlockMatch[1];
          if (lang.includes('Latn')) {
            detectedTranslitLang = lang.split('-')[0];
            const textTagRegex = /<text\s+[^>]*for="([^"]+)"[^>]*>([\s\S]*?)<\/text>/gi;
            let textMatch;
            while ((textMatch = textTagRegex.exec(transBlockMatch[2])) !== null) {
              const lineKey = textMatch[1];
              const inner = textMatch[2];
              const spanRegex = /<span\s+([\s\S]*?)>([\s\S]*?)<\/span>/gi;
              const romajiWords = [];
              let sm;
              while ((sm = spanRegex.exec(inner)) !== null) {
                const sAttrs = sm[1];
                const bMatch = sAttrs.match(/\bbegin="([^"]+)"/i);
                const eMatch = sAttrs.match(/\bend="([^"]+)"/i);
                if (bMatch && eMatch) {
                  const wText = (sm[2].replace(/<[^>]+>/g, '').trim());
                  if (wText) {
                    romajiWords.push({
                      startTimeMs: Math.round(parseLyricsTimeStr(bMatch[1]) * 1000),
                      durationMs: Math.max(50, Math.round((parseLyricsTimeStr(eMatch[1]) - parseLyricsTimeStr(bMatch[1])) * 1000)),
                      words: /\s+$/.test(sm[2]) ? `${wText} ` : wText
                    });
                  }
                }
              }
              const fullRomajiText = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
              translitMap.set(lineKey, {
                text: fullRomajiText,
                parts: romajiWords.length > 0 ? romajiWords : undefined
              });
            }
            break;
          }
        }

        // Apply transliteration to parsed.lyrics directly & delete any translations
        for (const l of parsed.lyrics) {
          if (l.key && translitMap.has(l.key)) {
            const tr = translitMap.get(l.key);
            l.romanization = tr.text ? tr.text.replace(/\bswit\b/gi, 'shh') : tr.text;
            if (tr.parts) {
              l.timedRomanization = tr.parts.map(tp => ({
                ...tp,
                words: tp.words ? tp.words.replace(/\bswit\b/gi, 'shh') : tp.words
              }));
            }
          }
          if (l.romanization && (!l.timedRomanization || l.timedRomanization.length === 0)) {
            // Only interpolate if line has NO syllable parts (if it has parts, romanizeLyricsList will lock syllables accurately)
            if (!Array.isArray(l.parts) || l.parts.length === 0) {
              try {
                const romanizer = getLyricsRomanizer();
                const lTime = l.startTimeMs / 1000;
                const lEnd = (l.startTimeMs + l.durationMs) / 1000;
                const rWords = romanizer.interpolateLineWords(l.romanization, lTime, lEnd);
                if (rWords && rWords.length > 0) {
                  l.timedRomanization = rWords.map(rw => ({
                    startTimeMs: Math.round(rw.begin * 1000),
                    durationMs: Math.max(50, Math.round((rw.end - rw.begin) * 1000)),
                    words: (rw.trailingSpace !== false) ? `${rw.text} ` : rw.text
                  }));
                }
              } catch (e) {}
            }
          }
          // Zero machine translation as requested
          delete l.translation;
          delete l.translations;
        }

        const items = parsed.lyrics.filter(l => !l.isInstrumental && l.words).map(item => {
          const time = parseFloat((item.startTimeMs / 1000).toFixed(3));
          const endTime = parseFloat(((item.startTimeMs + item.durationMs) / 1000).toFixed(3));
          let words = [];
          if (Array.isArray(item.parts) && item.parts.length > 0) {
            for (const p of item.parts) {
              const rawText = p.words || '';
              const trimmed = rawText.trim();
              if (!trimmed) {
                if (words.length > 0) words[words.length - 1].trailingSpace = true;
                continue;
              }
              const begin = parseFloat((p.startTimeMs / 1000).toFixed(3));
              const end = parseFloat(((p.startTimeMs + p.durationMs) / 1000).toFixed(3));
              words.push({
                text: trimmed,
                begin,
                end: Math.max(begin + 0.05, end),
                trailingSpace: /\s+$/.test(rawText)
              });
            }
          }
          if (words.length === 0) {
            words = null;
          }

          return {
            time: parseFloat(time.toFixed(3)),
            endTime: parseFloat(endTime.toFixed(3)),
            text: item.words,
            words,
            romaji: item.romanization || null,
            lang: parsed.language || detectedTranslitLang || null
          };
        });

        if (items.length > 0) {
          const lsMatch = ttmlString.match(/leadingSilence="([0-9.]+)"/i);
          const leadingSilence = lsMatch ? (parseFloat(lsMatch[1]) || 0) : 0;
          return {
            leadingSilence,
            items,
            braccatoLyrics: parsed.lyrics,
            lang: parsed.language || detectedTranslitLang || null,
            isWordSynced: Boolean(parsed.isWordSynced)
          };
        }
      }
    }
  } catch (e) {
    console.warn('Braccato TTML parse fallback:', e.message);
  }

  // Synchronous regex fallback
  return parseAppleMusicTTML(ttmlString);
}

// Zero-dependency native LRC parser (foolproof fallback)
function parseNativeLRC(lrcText, durMs = 180000) {
  if (!lrcText || typeof lrcText !== 'string') return null;
  const lines = lrcText.split(/\r?\n/);
  const parsed = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{2,3}))?\]/g;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const times = [];
    let match;
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(line)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const ms = match[3] ? (match[3].length === 2 ? parseInt(match[3], 10) * 10 : parseInt(match[3], 10)) : 0;
      times.push((min * 60 + sec) * 1000 + ms);
    }
    const text = line.replace(/\[\d{1,2}:\d{2}(?:\.\d{2,3})?\]/g, '').trim();
    if (times.length > 0 && text) {
      for (const t of times) {
        parsed.push({
          startTimeMs: t,
          durationMs: 3500,
          words: text,
          parts: [],
          isInstrumental: false
        });
      }
    }
  }

  if (parsed.length === 0) return null;
  parsed.sort((a, b) => a.startTimeMs - b.startTimeMs);

  for (let i = 0; i < parsed.length; i++) {
    const curr = parsed[i];
    const next = parsed[i + 1];
    if (next) {
      curr.durationMs = Math.max(500, Math.min(8000, next.startTimeMs - curr.startTimeMs));
    } else {
      curr.durationMs = Math.max(1000, Math.min(6000, durMs - curr.startTimeMs));
    }
  }
  return parsed;
}

// Zero-dependency native Plain text parser
function parseNativePlain(plainText, durMs = 180000) {
  if (!plainText || typeof plainText !== 'string') return null;
  const rawLines = plainText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (rawLines.length === 0) return null;
  const stepMs = Math.max(2500, Math.floor(durMs / rawLines.length));
  return rawLines.map((text, idx) => ({
    startTimeMs: idx * stepMs,
    durationMs: Math.min(5000, stepMs - 200),
    words: text,
    parts: [],
    isInstrumental: false
  }));
}

async function parseAnyLyricsToBraccato(sourceData, durationSec, title, artist) {
  if (!sourceData) return null;
  const parsers = await getBraccatoParsers();
  const durMs = (durationSec || 180) * 1000;

  // 1. If source already provided braccatoLyrics
  if (Array.isArray(sourceData.braccatoLyrics) && sourceData.braccatoLyrics.length > 0) {
    return {
      lyrics: sourceData.braccatoLyrics,
      lang: sourceData.detectedLang || null,
      isWordSynced: Boolean(sourceData.hasWordSync)
    };
  }

  // 2. If source gave TTML string
  if (sourceData.ttmlString) {
    if (parsers?.parseTTMLContent) {
      const parsed = parsers.parseTTMLContent(sourceData.ttmlString, { songDurationMs: durMs, instrumentalGapMs: 5000 });
      if (parsed && Array.isArray(parsed.lyrics) && parsed.lyrics.length > 0) {
        return {
          lyrics: parsed.lyrics,
          lang: parsed.language || null,
          isWordSynced: Boolean(parsed.isWordSynced)
        };
      }
    }
  }

  // 3. If source gave NetEase YRC parsed items
  if (Array.isArray(sourceData.parsedLyrics) && sourceData.parsedLyrics.length > 0) {
    const braccatoLyrics = sourceData.parsedLyrics.map(it => {
      const startTimeMs = Math.round(it.time * 1000);
      const durationMs = it.endTime ? Math.max(500, Math.round((it.endTime - it.time) * 1000)) : 3500;
      return {
        startTimeMs,
        durationMs,
        words: it.text,
        parts: it.words ? it.words.map(w => ({
          startTimeMs: Math.round(w.begin * 1000),
          durationMs: Math.max(50, Math.round((w.end - w.begin) * 1000)),
          words: (w.trailingSpace !== false) ? `${w.text} ` : w.text
        })) : undefined
      };
    });
    return {
      lyrics: braccatoLyrics,
      lang: null,
      isWordSynced: sourceData.parsedLyrics.some(it => it.words && it.words.length > 0)
    };
  }

  // 4. If source gave syncedLyrics (LRC / QRC / Kugou / LRCLib)
  if (sourceData.syncedLyrics && typeof sourceData.syncedLyrics === 'string') {
    let raw = sourceData.syncedLyrics;
    // Pre-clean inline translation slash: "夜に駆ける / 向夜晚奔去" -> "夜に駆ける"
    raw = raw.split('\n').map(line => {
      if (line.includes('/') && !line.includes('<') && !line.includes('(')) {
        const parts = line.split('/');
        if (parts[0].trim().length > 0 && parts[1].trim().length > 0) {
          return parts[0].trim();
        }
      }
      return line;
    }).join('\n');

    let parsed = null;
    if (parsers) {
      try {
        if (parsers.parseLRC) {
          parsed = parsers.parseLRC(raw, durMs, { instrumentalGapMs: 5000 });
          if (parsers.lrcFixers && Array.isArray(parsed)) {
            parsers.lrcFixers(parsed);
          }
        } else if (parsers.detectParser) {
          parsed = parsers.detectParser(raw).parse(raw, durMs);
        }
      } catch (e) {
        console.warn('Braccato parse error for synced lyrics:', e.message);
      }
    }

    // Native foolproof fallback if parsers was not available or failed
    if (!parsed || !Array.isArray(parsed) || parsed.length === 0) {
      parsed = parseNativeLRC(raw, durMs);
    }

    if (parsed && Array.isArray(parsed) && parsed.length > 0) {
      for (const l of parsed) {
        if (!l.isInstrumental && l.words && (!l.parts || l.parts.length === 0)) {
          try {
            const romanizer = getLyricsRomanizer();
            const lTime = l.startTimeMs / 1000;
            const lEnd = (l.startTimeMs + l.durationMs) / 1000;
            const interpolated = romanizer.interpolateLineWords(l.words, lTime, lEnd);
            if (interpolated && interpolated.length > 0) {
              l.parts = interpolated.map(w => ({
                startTimeMs: Math.round(w.begin * 1000),
                durationMs: Math.max(50, Math.round((w.end - w.begin) * 1000)),
                words: (w.trailingSpace !== false) ? `${w.text} ` : w.text
              }));
            }
          } catch (e) {}
        }
      }
      return {
        lyrics: parsed,
        lang: null,
        isWordSynced: true
      };
    }
  }

  // 5. If source gave plainLyrics
  if (sourceData.plainLyrics && typeof sourceData.plainLyrics === 'string') {
    let parsed = null;
    if (parsers?.PlainParser) {
      try {
        parsed = parsers.PlainParser.parse(sourceData.plainLyrics, durMs);
      } catch (e) {}
    }
    if (!parsed || !Array.isArray(parsed) || parsed.length === 0) {
      parsed = parseNativePlain(sourceData.plainLyrics, durMs);
    }
    if (parsed && Array.isArray(parsed) && parsed.length > 0) {
      return {
        lyrics: parsed,
        lang: null,
        isWordSynced: false
      };
    }
  }

  return null;
}

function parseAppleMusicTTML(ttmlString) {
  if (!ttmlString || typeof ttmlString !== 'string') return null;

  let leadingSilence = 0;
  const lsMatch = ttmlString.match(/leadingSilence="([0-9.]+)"/i);
  if (lsMatch) leadingSilence = parseFloat(lsMatch[1]) || 0;

  const parseTimeStr = (str) => {
    if (!str) return 0;
    if (str.includes(':')) {
      const parts = str.split(':');
      if (parts.length === 3) return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
      if (parts.length === 2) return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
    }
    return parseFloat(str) || 0;
  };

  const decodeXml = (s) => (s || '')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'");

  // 1. Parse official transliterations (Romaji / Pinyin / Revised Romanization)
  const translitMap = new Map();
  const transRegex = /<transliteration\s+[^>]*xml:lang="([^"]+)"[^>]*>([\s\S]*?)<\/transliteration>/gi;
  let transBlockMatch;
  let detectedTranslitLang = null;

  while ((transBlockMatch = transRegex.exec(ttmlString)) !== null) {
    const lang = transBlockMatch[1];
    if (lang.includes('Latn')) {
      detectedTranslitLang = lang.split('-')[0];
      const textTagRegex = /<text\s+[^>]*for="([^"]+)"[^>]*>([\s\S]*?)<\/text>/gi;
      let textMatch;
      while ((textMatch = textTagRegex.exec(transBlockMatch[2])) !== null) {
        const lineKey = textMatch[1];
        const inner = textMatch[2];
        const spanRegex = /<span\s+([\s\S]*?)>([\s\S]*?)<\/span>/gi;
        const romajiWords = [];
        let sm;
        while ((sm = spanRegex.exec(inner)) !== null) {
          const sAttrs = sm[1];
          const bMatch = sAttrs.match(/\bbegin="([^"]+)"/i);
          const eMatch = sAttrs.match(/\bend="([^"]+)"/i);
          if (bMatch && eMatch) {
            const wText = decodeXml(sm[2].replace(/<[^>]+>/g, '').trim());
            if (wText) {
              romajiWords.push({
                text: wText,
                begin: parseFloat(parseTimeStr(bMatch[1]).toFixed(3)),
                end: parseFloat(parseTimeStr(eMatch[1]).toFixed(3))
              });
            }
          }
        }
        const fullRomajiText = decodeXml(inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
        translitMap.set(lineKey, {
          text: fullRomajiText,
          words: romajiWords.length > 0 ? romajiWords : null
        });
      }
      break;
    }
  }

  // 2. Parse main lyrics lines (<p> tags)
  const pRegex = /<p\s+([\s\S]*?)>([\s\S]*?)<\/p>/gi;
  const spanRegex = /<span\s+([\s\S]*?)>([\s\S]*?)<\/span>(\s*)/gi;
  const items = [];
  let match;

  while ((match = pRegex.exec(ttmlString)) !== null) {
    const attrStr = match[1];
    const innerContent = match[2];
    const beginMatch = attrStr.match(/\bbegin="([^"]+)"/i);
    const endMatch = attrStr.match(/\bend="([^"]+)"/i);
    if (!beginMatch) continue;

    const time = parseTimeStr(beginMatch[1]);
    const endTime = endMatch ? parseTimeStr(endMatch[1]) : time + 3.0;

    const keyMatch = attrStr.match(/(?:itunes:key|lrc:key)="([^"]+)"/i);
    const lineKey = keyMatch ? keyMatch[1] : null;

    const words = [];
    let sm;
    while ((sm = spanRegex.exec(innerContent)) !== null) {
      const sAttrs = sm[1];
      const bMatch = sAttrs.match(/\bbegin="([^"]+)"/i);
      const eMatch = sAttrs.match(/\bend="([^"]+)"/i);
      if (bMatch && eMatch) {
        const wBegin = parseTimeStr(bMatch[1]);
        const wEnd = parseTimeStr(eMatch[1]);
        const rawSpanText = sm[2].replace(/<[^>]+>/g, '');
        const trailingInSpan = /\s+$/.test(rawSpanText);
        const trailingAfterSpan = Boolean(sm[3] && sm[3].length > 0);
        const wText = decodeXml(rawSpanText.trim());
        if (wText) {
          words.push({
            text: wText,
            begin: parseFloat(wBegin.toFixed(3)),
            end: parseFloat(wEnd.toFixed(3)),
            trailingSpace: trailingInSpan || trailingAfterSpan
          });
        }
      }
    }

    let text = decodeXml(innerContent.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
    if (text) {
      const translit = lineKey ? translitMap.get(lineKey) : null;
      let finalWords = (Array.isArray(words) && words.length > 0) ? words : null;
      let finalRomajiWords = (translit?.words && translit.words.length > 0) ? translit.words : null;

      if (!finalWords && text) {
        try {
          const romanizer = getLyricsRomanizer();
          finalWords = romanizer.interpolateLineWords(text, time, endTime);
        } catch (e) {}
      }
      if (translit && translit.text && !finalRomajiWords) {
        try {
          const romanizer = getLyricsRomanizer();
          finalRomajiWords = romanizer.interpolateLineWords(translit.text, time, endTime);
        } catch (e) {}
      }

      items.push({
        time: parseFloat(time.toFixed(2)),
        endTime: parseFloat(endTime.toFixed(2)),
        text,
        words: finalWords,
        romaji: translit ? translit.text : null,
        romajiWords: finalRomajiWords,
        lang: detectedTranslitLang
      });
    }
  }

  return items.length > 0 ? { leadingSilence, items, lang: detectedTranslitLang } : null;
}

function computeTitleSimilarity(s1, s2) {
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1.0;
  if (s1.includes(s2) || s2.includes(s1)) return 1.0;
  if (s1.length < 3 || s2.length < 3) return 0;
  const getBigrams = (str) => {
    const bg = new Set();
    for (let i = 0; i < str.length - 1; i++) bg.add(str.substring(i, i + 2));
    return bg;
  };
  const b1 = getBigrams(s1);
  const b2 = getBigrams(s2);
  let inter = 0;
  for (const b of b1) if (b2.has(b)) inter++;
  return (2.0 * inter) / (b1.size + b2.size);
}

async function searchBetterLyrics(title, artist, targetDuration, videoId, artistLatin, artistHangul, titleLatin, nativeTitle, isMv, nativeArtist) {
  const cleanTitle = (title || '').replace(/['"‘’“”]/g, '').trim();
  const cleanArtist = (artist || '').replace(/['"‘’“”]/g, '').replace(/\([0-9]+\)/g, '').trim();
  const simpTitle = toSimplifiedChinese(cleanTitle);
  const simpArtist = toSimplifiedChinese(cleanArtist);

  const hasKana = /[\u3040-\u30ff]/.test(title) || /[\u3040-\u30ff]/.test(artist) || Boolean(nativeTitle && /[\u3040-\u30ff]/.test(nativeTitle)) || Boolean(nativeArtist && /[\u3040-\u30ff]/.test(nativeArtist));
  const hasHangul = /[\uac00-\ud7af]/.test(title) || /[\uac00-\ud7af]/.test(artist) || Boolean(nativeTitle && /[\uac00-\ud7af]/.test(nativeTitle)) || Boolean(nativeArtist && /[\uac00-\ud7af]/.test(nativeArtist)) || Boolean(artistHangul);
  const hasHanzi = /[\u4e00-\u9fff]/.test(title) || /[\u4e00-\u9fff]/.test(artist) || Boolean(nativeTitle && /[\u4e00-\u9fff]/.test(nativeTitle)) || Boolean(nativeArtist && /[\u4e00-\u9fff]/.test(nativeArtist));

  const isJapanese = hasKana || (hasHanzi && !hasHangul && /yoasobi|ado\b|aimyon|kenshi\s*yonezu|yorushika|tuki\b|zutomayo|eve\b|vocaloid|hatsune\s*miku|hololive|lisa\b|king\s*gnu|radwimps|one\s*ok\s*rock|official\s*hige\s*dandism|vaundy|fujii\s*kaze/i.test(`${title} ${artist}`));
  const isKorean = hasHangul || Boolean(artistHangul) || (!hasKana && /newjeans|bts|blackpink|aespa|twice|le\s*sserafim|stray\s*kids|ive|seventeen|itzy|nmixx|gidle|\(g\)i-dle|red\s*velvet|exo|iu\b|taeyeon|jungkook|illit|babymonster|riize|tws|boynextdoor|zerobaseone/i.test(`${title} ${artist}`));
  const isChinese = !isJapanese && hasHanzi;
  const isAsian = isJapanese || isKorean || isChinese;

  // 1. Build Smart Title Variants (Stripping Live, MV, Official Video, and splitting 'Artist - Title')
  const strippedTitle = cleanTitle.replace(/\s*[\(\[\{]?(?:official\s*)?(?:music\s*video|mv|live|concert|the first take|audio|lyrics?|lyric\s*video)[\)\]\}]?\s*/gi, ' ').trim();
  const strippedSimp = simpTitle.replace(/\s*[\(\[\{]?(?:official\s*)?(?:music\s*video|mv|live|concert|the first take|audio|lyrics?|lyric\s*video)[\)\]\}]?\s*/gi, ' ').trim();

  const titleVariants = new Set([cleanTitle]);
  if (strippedTitle) titleVariants.add(strippedTitle);
  if (simpTitle) titleVariants.add(simpTitle);
  if (strippedSimp) titleVariants.add(strippedSimp);
  if (titleLatin) titleVariants.add(titleLatin);
  if (nativeTitle) titleVariants.add(nativeTitle);

  // Extract CJK quotation and title brackets: 『 』, 「 」, 【 】, 《 》
  const bracketMatches = strippedTitle.matchAll(/[『「【《]([^』」】》]+)[』」】》]/g);
  for (const bm of bracketMatches) {
    if (bm[1]) titleVariants.add(bm[1].trim());
  }

  // Extract bilingual paren sub-titles (e.g. "클락션 (Klaxon)" -> "Klaxon", "클락션")
  const biMatch = cleanTitle.match(/^([^(（\[【《]+?)\s*[(（\[【《]([^)）\]】》]+)[)）\]】》]$/);
  if (biMatch) {
    const p1 = biMatch[1].trim();
    const p2 = biMatch[2].trim();
    if (!/official|mv|audio|video|remix|live/i.test(p2)) {
      titleVariants.add(p1);
      titleVariants.add(p2);
    }
  }

  if (cleanTitle.includes(' - ')) {
    const dParts = cleanTitle.split(' - ');
    if (dParts[0]?.trim()) titleVariants.add(dParts[0].trim());
    if (dParts[1]?.trim()) titleVariants.add(dParts[1].trim());
  }

  // Strip apostrophes and punctuation for English/Latin tracks (e.g. "I CAN'T STOP ME" -> "I CANT STOP ME")
  const noApos = cleanTitle.replace(/['"‘’“”]/g, '').trim();
  if (noApos) titleVariants.add(noApos);

  if (/hyur[ui]rapappa/i.test(cleanTitle)) {
    titleVariants.add('HYURURIRAPAPPA');
    titleVariants.add('ひゅるりらぱっぱ');
    titleVariants.add('ひゅるりらぱっぱ - HYURURIRAPAPPA');
  }

  // 2. Build Smart Artist Variants
  const artistVariants = new Set([cleanArtist]);
  const baseArtist = cleanArtist.replace(/\s*-\s*Topic$/i, '').replace(/\s+[0-9]+$/i, '').trim();
  if (baseArtist && baseArtist !== cleanArtist) artistVariants.add(baseArtist);
  if (cleanArtist.includes('&')) {
    cleanArtist.split('&').forEach(p => { if (p.trim()) artistVariants.add(p.trim()); });
  }
  if (simpArtist && simpArtist !== cleanArtist) artistVariants.add(simpArtist);
  if (artistLatin && artistLatin.toLowerCase() !== cleanArtist.toLowerCase()) artistVariants.add(artistLatin);
  if (artistHangul) artistVariants.add(artistHangul);
  if (nativeArtist) artistVariants.add(nativeArtist);

  // Specific Group Aliases (Essential for Apple Music TTML / Better Lyrics Master Catalog)
  if (/\btaeyeon\b/i.test(cleanArtist) || /태연/.test(cleanArtist)) {
    artistVariants.add('TAEYEON');
    artistVariants.add('태연');
    if (/bansanka|만찬가|晩餐歌/i.test(cleanTitle)) {
      titleVariants.add('Bansanka');
      titleVariants.add('만찬가');
      titleVariants.add('晩餐歌');
    }
  }
  if (/\bive\b/i.test(cleanArtist) || /아이브/.test(cleanArtist)) {
    artistVariants.add('IVE');
    artistVariants.add('아이브');
  }
  if (/g\s*i-?dle|\(g\)i-?dle/i.test(cleanArtist)) {
    artistVariants.add('i-dle');
    artistVariants.add('(G)I-DLE');
    artistVariants.add('GIDLE');
  }
  if (/newjeans/i.test(cleanArtist)) artistVariants.add('NewJeans');
  if (/le\s*sserafim/i.test(cleanArtist)) artistVariants.add('LE SSERAFIM');
  if (/red\s*velvet|레드벨벳/i.test(cleanArtist)) {
    artistVariants.add('Red Velvet');
    artistVariants.add('레드벨벳');
    if (/feel\s*my\s*rhythm/i.test(cleanTitle)) {
      titleVariants.add('Feel My Rhythm');
    }
    if (/psycho/i.test(cleanTitle)) {
      titleVariants.add('Psycho');
    }
    if (/queendom/i.test(cleanTitle)) {
      titleVariants.add('Queendom');
    }
    if (/bad\s*boy/i.test(cleanTitle)) {
      titleVariants.add('Bad Boy');
    }
    if (/russian\s*roulette|러시안\s*룰렛/i.test(cleanTitle)) {
      titleVariants.add('Russian Roulette');
      titleVariants.add('러시안 룰렛 (Russian Roulette)');
    }
    if (/red\s*flavor|빨간\s*맛/i.test(cleanTitle)) {
      titleVariants.add('Red Flavor');
      titleVariants.add('빨간 맛 (Red Flavor)');
    }
  }
  if (/blackpink/i.test(cleanArtist)) {
    artistVariants.add('BLACKPINK');
    if (/불장난|playing\s*with\s*fire/i.test(cleanTitle)) {
      titleVariants.add('PLAYING WITH FIRE');
      titleVariants.add('불장난');
    }
    if (/마지막처럼|as\s*if\s*it(?:'|’)?s\s*your\s*last/i.test(cleanTitle)) {
      titleVariants.add("As If It's Your Last");
      titleVariants.add("마지막처럼");
    }
    if (/붐바야|boombayah/i.test(cleanTitle)) {
      titleVariants.add('BOOMBAYAH');
      titleVariants.add('붐바야');
    }
    if (/휘파람|whistle/i.test(cleanTitle)) {
      titleVariants.add('WHISTLE');
      titleVariants.add('휘파람');
    }
    if (/뚜두뚜두|ddu-du\s*ddu-du/i.test(cleanTitle)) {
      titleVariants.add('DDU-DU DDU-DU');
      titleVariants.add('뚜두뚜두');
    }
    if (/\b(?:solo|you\s*&\s*me|one\s*of\s*the\s*girls|mantra|ruby)\b/i.test(cleanTitle)) {
      artistVariants.add('JENNIE');
      artistVariants.add('Jennie');
    }
    if (/\b(?:lalisa|money|sg|rockstar|new\s*woman|moonlit\s*floor)\b/i.test(cleanTitle)) {
      artistVariants.add('LISA');
      artistVariants.add('Lisa');
    }
    if (/\b(?:on\s*the\s*ground|gone|hard\s*to\s*love|apt|number\s*one\s*girl|toxic\s*till\s*the\s*end)\b/i.test(cleanTitle)) {
      artistVariants.add('ROSÉ');
      artistVariants.add('ROSE');
      artistVariants.add('Rosé');
    }
    if (/\b(?:flower|all\s*eyes\s*on\s*me|꽃)\b/i.test(cleanTitle)) {
      artistVariants.add('JISOO');
      artistVariants.add('Jisoo');
    }
  }

  if (/bts|bangtan/i.test(cleanArtist)) {
    if (/\b(?:seven|standing\s*next\s*to\s*you|3d|left\s*and\s*right|dreamers|stay\s*alive|never\s*let\s*go)\b/i.test(cleanTitle)) {
      artistVariants.add('Jung Kook');
      artistVariants.add('Jungkook');
    }
    if (/\b(?:like\s*crazy|set\s*me\s*free|who|closer\s*than\s*this|filter|lie)\b/i.test(cleanTitle)) {
      artistVariants.add('Jimin');
    }
    if (/\b(?:slow\s*dancing|love\s*me\s*again|rainy\s*days|fri\(end\)s|christmas\s*tree|sweet\s*night|singularity)\b/i.test(cleanTitle)) {
      artistVariants.add('V');
    }
    if (/\b(?:daechwita|haegeum|people|amygdala|polaroid|interlude|eight)\b/i.test(cleanTitle)) {
      artistVariants.add('Agust D');
      artistVariants.add('SUGA');
    }
    if (/\b(?:more|arson|on\s*the\s*street|daydream|chicken\s*noodle\s*soup|hope\s*world)\b/i.test(cleanTitle)) {
      artistVariants.add('j-hope');
    }
    if (/\b(?:wild\s*flower|come\s*back\s*to\s*me|lost|indigo|moonchild|seoul)\b/i.test(cleanTitle)) {
      artistVariants.add('RM');
    }
    if (/\b(?:the\s*astronaut|i\'ll\s*be\s*there|running\s*wild|super\s*tuna|epiphany|moon|awake)\b/i.test(cleanTitle)) {
      artistVariants.add('Jin');
    }
  }

  // Split multiple artists (e.g. "ROSÉ & Bruno Mars" -> "ROSÉ", "Bruno Mars")
  if (cleanArtist.includes('&') || cleanArtist.includes(',') || /\s+(?:and|feat\.?|ft\.?)\s+/i.test(cleanArtist)) {
    const parts = cleanArtist.split(/[&,]|\s+(?:and|feat\.?|ft\.?)\s+/i).map(p => p.trim()).filter(p => p.length >= 2);
    for (const p of parts) artistVariants.add(p);
  }

  // 2.5 Bridge to Apple Music Master Catalog via iTunes Search (Only when Asian, bracketed, or multi-artist)
  let appleTrack = null;
  let appleArtist = null;
  let appleDur = 0;
  const needsAppleBridge = isAsian || /[(（\[【《]/.test(cleanTitle) || cleanArtist.includes('&') || cleanArtist.includes(',');
  if (needsAppleBridge) {
    try {
      const itunesTerm = `${strippedTitle || cleanTitle} ${cleanArtist}`.trim();
      const itunesRes = await axios.get('https://itunes.apple.com/search', {
        params: {
          term: itunesTerm,
          entity: 'song',
          country: isJapanese ? 'JP' : 'US',
          limit: 3
        },
        timeout: 1500
      });
      const itHit = (itunesRes.data?.results || []).find(h => {
        if (!h || !h.trackName) return false;
        // Strictly avoid bridging to foreign language re-recorded versions
        if (applyVersionMismatchPenalty(100, h.trackName, cleanTitle) <= 0) return false;
        const hArtist = (h.artistName || '').toLowerCase();
        const qArtist = cleanArtist.toLowerCase();
        const artistMatch = isArtistFuzzyMatch(normalizeForCompare(hArtist), normalizeForCompare(qArtist)) || !cleanArtist;
        const durMatch = !targetDuration || !h.trackTimeMillis || Math.abs(Math.round(h.trackTimeMillis / 1000) - targetDuration) <= 6;
        return artistMatch || durMatch;
      });

      if (itHit && itHit.trackName) {
        appleTrack = itHit.trackName;
        appleArtist = itHit.artistName;
        appleDur = itHit.trackTimeMillis ? Math.round(itHit.trackTimeMillis / 1000) : 0;
        if (appleTrack) titleVariants.add(appleTrack);
        if (appleArtist) artistVariants.add(appleArtist);
      }
    } catch (e) {}
  }

  // 3. STAGE 1: Better Lyrics Primary Provider (lyrics-api.binimum.org)
  const binimumQueries = [];
  if (appleTrack && appleArtist) {
    binimumQueries.push({ track: appleTrack, artist: appleArtist });
  }
  for (const t of titleVariants) {
    if (!t || t.length < 2) continue;
    for (const a of artistVariants) {
      if (!a || a.length < 2) continue;
      binimumQueries.push({ track: t, artist: a });
    }
  }
  // Only query without artist if cleanArtist is completely missing
  if (!cleanArtist) {
    for (const t of titleVariants) {
      if (t && t.length >= 2) binimumQueries.push({ track: t, artist: '' });
    }
  }

  // Deduplicate queries - top 4
  const seenBin = new Set();
  const uniqueBinQueries = binimumQueries.filter(q => {
    const k = `${q.track.toLowerCase()}___${q.artist.toLowerCase()}`;
    if (seenBin.has(k)) return false;
    seenBin.add(k);
    return true;
  }).slice(0, 4);

  let candidateTtmls = [];
  const isLiveExplicit = /\b(?:live|tour|dome|concert|in seoul|in osaka|the show|budokan|stadium|arena tour)\b/i.test(cleanTitle);

  // Run binimum queries concurrently with artist-validated scoring
  if (uniqueBinQueries.length > 0) {
    try {
      const binPromises = uniqueBinQueries.map(async (q) => {
        try {
          const bRes = await axios.get('https://lyrics-api.binimum.org/', {
            params: {
              track: q.track,
              artist: q.artist,
              duration: targetDuration > 0 ? Math.round(targetDuration) : undefined
            },
            timeout: 2500
          });
          return bRes.data?.results || [];
        } catch (e) {
          return [];
        }
      });
      const settled = await Promise.allSettled(binPromises);
      const allHits = [];
      for (const res of settled) {
        if (res.status === 'fulfilled' && Array.isArray(res.value)) {
          for (const h of res.value) {
            if (h && h.lyricsUrl) allHits.push(h);
          }
        }
      }

      if (allHits.length > 0) {
        // Deduplicate by lyricsUrl
        const seenHits = new Set();
        const uniqueHits = allHits.filter(h => {
          if (seenHits.has(h.lyricsUrl)) return false;
          seenHits.add(h.lyricsUrl);
          return true;
        });

        // Score all candidate hits
        const scoredHits = uniqueHits.map(h => {
          let score = 0;
          const normHitArtist = normalizeForCompare(h.artist_name || '');
          const normHitTrack = normalizeForCompare(h.track_name || '');
          const normCleanTitle = normalizeForCompare(cleanTitle);

          // Strict Artist match: reject completely if artist does not match!
          const hasArtistMatch = !cleanArtist || Array.from(artistVariants).some(a => {
            if (!a) return false;
            const normA = normalizeForCompare(a);
            return isArtistFuzzyMatch(normHitArtist, normA);
          });
          if (!hasArtistMatch && cleanArtist) {
            return { hit: h, score: -9999, hDurSec: 0 };
          }
          score += 250;

          // Strict Title match: reject completely if title does not match!
          const hitLatin = (h.track_name || '').match(/[A-Za-z0-9]+/g)?.join('')?.toLowerCase() || '';
          const isTitleMatch = normHitTrack.includes(normCleanTitle) || normCleanTitle.includes(normHitTrack) ||
            (hitLatin && computeTitleSimilarity(hitLatin, normCleanTitle) >= 0.75) ||
            computeTitleSimilarity(normHitTrack, normCleanTitle) >= 0.75 ||
            Array.from(titleVariants).some(t => {
              const nt = normalizeForCompare(t);
              if (!nt) return false;
              if (normHitTrack.includes(nt) || nt.includes(normHitTrack)) return true;
              if (hitLatin && computeTitleSimilarity(hitLatin, nt) >= 0.75) return true;
              return computeTitleSimilarity(normHitTrack, nt) >= 0.75;
            });
          if (!isTitleMatch) {
            return { hit: h, score: -9999, hDurSec: 0 };
          }
          score += 200;

          // Exact Title match bonus (e.g. "LOVE DIVE" vs "LOVE DIVE -Japanese ver.-")
          if (normHitTrack === normCleanTitle) {
            score += 350;
          }

          // Strict Version & Language Mismatch Check (Disqualifies Japanese/English dubs when original is requested)
          score = applyVersionMismatchPenalty(score, `${h.track_name || ''} ${h.album_name || ''}`, cleanTitle);
          if (score <= 0) {
            return { hit: h, score: -9999, hDurSec: 0 };
          }

          // Anti-Live / Concert filter: Never pick live concert tracks over studio originals!
          const isHitLive = /\b(?:live|tour|dome|concert|in seoul|in osaka|special final|the show|budokan|stadium|arena tour)\b/i.test(`${h.album_name || ''} ${h.track_name || ''}`);
          if (isHitLive && !isLiveExplicit) {
            return { hit: h, score: -9999, hDurSec: 0 };
          } else if (!isHitLive) {
            score += 300;
          }

          // Syllable-level word sync priority
          if (h.timing_type === 'word') {
            score += 500;
          } else if (h.timing_type === 'line') {
            score += 100;
          }

          // Strict Duration Proximity: Reject if difference > 5 seconds (different cut/remix)!
          const rawDur = Number(h.duration) || 0;
          const hDurSec = rawDur > 1000 ? Math.round(rawDur / 1000) : rawDur;
          if (targetDuration > 0 && hDurSec > 0) {
            const diff = Math.abs(hDurSec - targetDuration);
            if (diff > 5) {
              return { hit: h, score: -9999, hDurSec };
            }
            if (diff <= 2) score += 200;
            else if (diff <= 4) score += 100;
            else score -= diff * 20;
          }

          return { hit: h, score, hDurSec };
        });

        scoredHits.sort((a, b) => b.score - a.score);
        const validHits = scoredHits.filter(s => s.score > 0 && s.hit.lyricsUrl).slice(0, 3);
        for (const v of validHits) {
          candidateTtmls.push({
            url: v.hit.lyricsUrl,
            duration: v.hDurSec || targetDuration || 180,
            trackName: v.hit.track_name || cleanTitle,
            artistName: v.hit.artist_name || cleanArtist
          });
        }
      }
    } catch (e) {}
  }

  // 4. STAGE 2: Direct lrc.red Search Fallback (Zero Intermediate .json Hop)
  if (candidateTtmls.length === 0) {
    const lrcRedQueries = [];
    if (cleanArtist) lrcRedQueries.push(cleanArtist);
    for (const a of artistVariants) {
      if (a && a.length >= 2 && a.toLowerCase() !== cleanArtist.toLowerCase()) {
        lrcRedQueries.push(a);
      }
    }
    for (const t of titleVariants) {
      if (t) {
        lrcRedQueries.push(t);
        if (cleanArtist) lrcRedQueries.push(`${t} ${cleanArtist}`);
      }
    }
    const seenLrc = new Set();
    const uniqueLrc = lrcRedQueries.filter(q => {
      const k = q.toLowerCase();
      if (seenLrc.has(k)) return false;
      seenLrc.add(k);
      return true;
    }).slice(0, 6);

    if (uniqueLrc.length > 0) {
      try {
        const lrcPromises = uniqueLrc.map(async (q) => {
          try {
            const sRes = await axios.get('https://lrc.red/search.json', {
              params: { q },
              headers: { 'User-Agent': 'AuraSound/4.14 (support@aurasound.app)' },
              timeout: 2000
            });
            return sRes.data?.hits || [];
          } catch (e) {
            return [];
          }
        });
        const lrcSettled = await Promise.allSettled(lrcPromises);
        const allLrcHits = [];
        for (const res of lrcSettled) {
          if (res.status === 'fulfilled' && Array.isArray(res.value)) {
            for (const h of res.value) {
              if (h && h.isrc) allLrcHits.push(h);
            }
          }
        }
        if (allLrcHits.length > 0) {
          const scoredLrc = allLrcHits.map(h => {
            let score = 0;
            const normHitTitle = normalizeForCompare(h.title || '');
            const normCleanTitle = normalizeForCompare(cleanTitle);

            // Strict Artist Match: Disqualify hit if artist does not match!
            const normHitArtist = normalizeForCompare(h.artist || h.artist_name || '');
            const hasArtistMatch = !cleanArtist || Array.from(artistVariants).some(a => {
              if (!a) return false;
              const normA = normalizeForCompare(a);
              return isArtistFuzzyMatch(normHitArtist, normA);
            });
            if (!hasArtistMatch && cleanArtist) {
              return { hit: h, score: -9999 };
            }

            // Strict Title match: direct includes or Bigram similarity >= 0.75
            const hitLatin = (h.title || '').match(/[A-Za-z0-9]+/g)?.join('')?.toLowerCase() || '';
            const isTitleMatch = normHitTitle.includes(normCleanTitle) || normCleanTitle.includes(normHitTitle) ||
              (hitLatin && computeTitleSimilarity(hitLatin, normCleanTitle) >= 0.75) ||
              computeTitleSimilarity(normHitTitle, normCleanTitle) >= 0.75 ||
              Array.from(titleVariants).some(t => {
                const nt = normalizeForCompare(t);
                if (!nt) return false;
                if (normHitTitle.includes(nt) || nt.includes(normHitTitle)) return true;
                if (hitLatin && computeTitleSimilarity(hitLatin, nt) >= 0.75) return true;
                return computeTitleSimilarity(normHitTitle, nt) >= 0.75;
              });

            if (!isTitleMatch) return { hit: h, score: -9999 };
            score += 500;

            // Exact Title Match bonus
            if (normHitTitle === normCleanTitle) {
              score += 350;
            }

            // Strict Version Mismatch Check
            score = applyVersionMismatchPenalty(score, `${h.title || ''} ${h.album || ''}`, cleanTitle);
            if (score <= 0) return { hit: h, score: -9999 };

            const isHitLive = /\b(?:live|tour|dome|concert|the show|budokan|special final)\b/i.test(`${h.album || ''} ${h.title || ''}`);
            if (isHitLive && !isLiveExplicit) return { hit: h, score: -9999 };
            else if (!isHitLive) score += 200;

            // Strict Duration: Reject if diff > 5s
            if (targetDuration > 0 && h.duration > 0) {
              const diff = Math.abs(h.duration - targetDuration);
              if (diff > 5) return { hit: h, score: -9999 };
              if (diff <= 2) score += 200;
              else if (diff <= 4) score += 100;
              else score -= diff * 20;
            }
            return { hit: h, score };
          }).filter(s => s.score > 0);

          scoredLrc.sort((a, b) => b.score - a.score);
          const validLrc = scoredLrc.slice(0, 3);
          for (const v of validLrc) {
            if (v.hit && v.hit.isrc) {
              candidateTtmls.push({
                url: `https://lrc.red/s/${v.hit.isrc}.ttml`,
                duration: v.hit.duration || targetDuration,
                trackName: v.hit.title || cleanTitle,
                artistName: v.hit.artist || cleanArtist
              });
            }
          }
        }
      } catch (e) {}
    }
  }

  // 5. Fetch & Parse Apple Music TTML with Millisecond Syllable Precision
  for (const cand of candidateTtmls) {
    try {
      const ttmlRes = await axios.get(cand.url, {
        headers: { 'User-Agent': 'AuraSound/4.14 (support@aurasound.app)' },
        timeout: 3200
      });

      // Anti-Language-Dub TTML Validation:
      // If song is Korean, but TTML declares xml:lang="ja" or text contains Japanese Kana, reject!
      const isJaDub = (isKorean && !isJapanese && !/\bjapanese|jp\b/i.test(cleanTitle)) &&
                      (/xml:lang="ja"/i.test(ttmlRes.data) || /[\u3040-\u30ff]/.test(ttmlRes.data));
      const isKoDub = (isJapanese && !isKorean && !/\bkorean|kor\b/i.test(cleanTitle)) &&
                      (/xml:lang="ko"/i.test(ttmlRes.data) || /[\uac00-\ud7af]/.test(ttmlRes.data));
      const isEn = /xml:lang="en"/i.test(ttmlRes.data);
      const hasAsianChars = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ttmlRes.data);
      const isEnDub = isAsian && isEn && !hasAsianChars;

      if (isJaDub || isKoDub || isEnDub) {
        continue; // Dub rejected! Try next candidate!
      }

      const parsed = await parseAppleMusicTTMLAsync(ttmlRes.data, cand.duration || targetDuration);
      if (parsed && parsed.items && parsed.items.length > 0) {
        const syncedLrc = parsed.items.map(it => {
          const m = Math.floor(it.time / 60);
          const s = (it.time % 60).toFixed(2);
          return `[${String(m).padStart(2, '0')}:${String(s).padStart(5, '0')}] ${it.text}`;
        }).join('\n');

        return {
          id: `bl_${cand.url.split('/').pop().replace(/\.ttml$/i, '')}`,
          sourceName: 'Better Lyrics (Apple Music TTML)',
          trackName: cand.trackName,
          artistName: cand.artistName,
          duration: Math.round(cand.duration || targetDuration),
          leadingSilence: parsed.leadingSilence || 0,
          parsedLyrics: parsed.items,
          braccatoLyrics: parsed.braccatoLyrics || null,
          syncedLyrics: syncedLrc,
          hasWordSync: parsed.items.some(it => it.words && it.words.length > 0),
          detectedLang: parsed.lang
        };
      }
    } catch (e) {
      console.warn('Better Lyrics TTML fetch/parse error:', e.message);
    }
  }

  // Tier 3: api.betterlyrics.org fallback for cache hits
  try {
    const params = { s: cleanTitle };
    if (cleanArtist) params.a = cleanArtist;
    if (targetDuration > 0) params.d = Math.round(targetDuration);
    if (videoId) params.v = videoId;

    const blRes = await axios.get('https://api.betterlyrics.org/getLyrics', {
      params,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Referer': 'https://music.youtube.com'
      },
      timeout: 2500
    });

    if (blRes.data && blRes.data.ttml) {
      const parsed = await parseAppleMusicTTMLAsync(blRes.data.ttml, targetDuration);
      if (parsed && parsed.items && parsed.items.length > 0) {
        const syncedLrc = parsed.items.map(it => {
          const m = Math.floor(it.time / 60);
          const s = (it.time % 60).toFixed(2);
          return `[${String(m).padStart(2, '0')}:${String(s).padStart(5, '0')}] ${it.text}`;
        }).join('\n');

        return {
          id: `bl_${Date.now()}`,
          sourceName: 'Better Lyrics (Apple Music TTML)',
          trackName: cleanTitle,
          artistName: cleanArtist,
          duration: targetDuration,
          leadingSilence: parsed.leadingSilence || 0,
          parsedLyrics: parsed.items,
          syncedLyrics: syncedLrc,
          hasWordSync: parsed.items.some(it => it.words && it.words.length > 0),
          detectedLang: parsed.lang
        };
      }
    }
  } catch (e) {}

  return null;
}

// High-precision Verified MV Intro Offset Dictionary (0ms Ground Truth)
const KNOWN_MV_OFFSETS = {
  // Jennie / BLACKPINK Solo
  'b73BI9eUkjM': 4.907, // JENNIE - SOLO Official MV (vocal at 7.38s, TTML at 2.47s -> offset +4.91s)

  // NewJeans
  'ArmDp-zijuc': 0,   // Super Shy (starts 0:00, outro challenge at 1:44)
  'jOTfBlKSQYY': 0,   // ETA (starts 0:00, FaceTime outro at 2:32)
  'js1CtxSY38I': 0,   // Hype Boy (starts 0:00)
  '_ZAgIHmHLdc': 38,  // OMG (hospital monologue intro)
  'pSUydWEqKwE': 40,  // Ditto Side A (camcorder school intro)
  'V37TaRdVUQY': 40,  // Ditto Side B
  'legxOmunZZ8': 25,  // Cool With You
  '11cta61Wi0g': 0,   // How Sweet (starts 0:00)

  // ILLIT
  'Vk5-c_v4gMU': 28,  // Magnetic (bedroom house intro)
  '9fZxM2lJ3gA': 0,   // Cherish (My Love)

  // SUNMI
  'ur0hCdne2-s': 45.557, // SUNMI - Gashina Official MV (45.557s intro monologue scene)

  // (G)I-DLE
  'p4RIhcY7V3c': 10.602, // LATATA Official MV (10.602s visual intro scene)
  'rTKqSmX9XhQ': 11,  // Klaxon (desert convertible car stalled)
  'oxZzG_vyMRU': 14,  // Queencard (mirror / plastic surgery intro)
  'fCO7f0SmrDc': 12,  // Nxde (black & white film reel intro)
  'Jh4QBu445Vg': 10,  // TOMBOY (car crash intro)
  'b89Un3Q0wU4': 0,   // Super Lady (starts 0:00)

  // aespa
  'phuiiNCxRMg': 14,  // Supernova (falling from sky into car)
  'D8VEhcPeSlc': 16,  // Drama (alleyway combat intro)
  'm4_9wy44cG4': 18,  // Armageddon (crater apocalypse intro)
  'wpGvA1v5gY8': 12,  // Spicy (mansion intro)
  '4TWR90KJl84': 0,   // Next Level (starts 0:00)
  'ZeerrnuLi5E': 0,   // Black Mamba (starts 0:00)
  'HehHEBshX6w': 0,   // Whiplash (starts 0:00)

  // Jung Kook & BTS
  'QU9c0053UAU': 43,  // Jung Kook - Seven (restaurant fight drama)
  'UNo0FET9714': 0,   // Jung Kook - 3D (starts 0:00)
  'gdZLi9oWNZg': 0,   // BTS - Dynamite (starts 0:00)
  'WMweEpGlu_U': 0,   // BTS - Butter (starts 0:00)
  'XsX3ATc3FbA': 7,   // BTS - Boy With Luv (ticket booth intro)
  'gwMa6gpoE9I': 0,   // BTS - Life Goes On
  '7C2z4GqqS5E': 0,   // BTS - Fake Love
  'MBdVXkSdhwU': 0,   // BTS - DNA

  // LE SSERAFIM
  'bNKXxwOQ48Y': 20,  // EASY (cathedral walk intro)
  'hLvWy2b877A': 28,  // Perfect Night (Overwatch animation intro)
  'pyf8cbqyfPs': 14,  // ANTIFRAGILE (meteorite falling intro)
  '4vbDFU3CTGQ': 0,   // FEARLESS (starts 0:00)
  'UBURTj20HXI': 0,   // CRAZY (starts 0:00)
  'dZs_cLHfn30': 0,   // UNFORGIVEN

  // BLACKPINK
  '9pdj4iJD08s': 0,   // PLAYING WITH FIRE Official MV (piano starts at 0:00)
  'gQlMMD8auMs': 0,   // Pink Venom (starts 0:00, outro challenge at 1:56)
  'POe9SOEKotk': 0,   // Shut Down (starts 0:00)
  'ioNng23DkIM': 0,   // How You Like That (starts 0:00)
  '2S24XxPR5gI': 0,   // Kill This Love (starts 0:00)
  'IHNzOHi8sJQ': 0,   // DDU-DU DDU-DU (starts 0:00)
  'bwmSjveL3Lc': 0,   // BOOMBAYAH (starts 0:00)
  'Amq-qlqbjYA': 0,   // AS IF IT'S YOUR LAST (starts 0:00)
  'dISNgvVpWlo': 19.609, // Lovesick Girls (dramatic guitar scene intro)

  // Red Velvet
  'R9At2ICm4LQ': 10.25, // Feel My Rhythm Official MV (classical painting visual intro -> Bach strings start at 10.25s)
  'uR8Mrt1IpXg': 4.0,   // Psycho Official MV (vintage car intro scene)
  'c9RzZpV460k': 2.977, // Queendom Official MV (post office intro scene)
  'IWJUPY-2EIM': 3.508, // Dumb Dumb Official MV (doll factory intro scene)
  'J_CFBjAyPWE': 0,     // Bad Boy Official MV (starts 0:00)
  'GlY7aMCm_Og': 0,     // Russian Roulette Official MV (starts 0:00)
  '6uJf2IT2VlI': 0,     // Peek-A-Boo Official MV (starts 0:00)
  'QslJYDX3o8s': 0,     // Red Flavor Official MV (starts 0:00)
  'WfB4sNA0W9M': 0,     // Chill Kill Official MV (starts 0:00)
  'FY_XZcab23M': 0,     // Cosmic Official MV (starts 0:00)

  // IVE
  '6ZUIwj3FgUY': 0,   // I AM (starts 0:00)
  'Y8JFxS1HlDo': 0,   // LOVE DIVE (starts 0:00)
  'F0B7HDiY-10': 0,   // After LIKE (starts 0:00)
  '07Z899GwCcY': 0,   // HEYA (starts 0:00)
  '--FmExEAsM8': 0,   // ELEVEN (starts 0:00)
  'pG6iaOMV46I': 0,   // Baddie (starts 0:00)

  // TWICE
  'aK2C9J74P8k': 0,   // Look At Me
  'i0p1bmr0EmE': 0,   // What is Love?
  'w4nihuYVTW0': 0,   // What is Love? (Official MV)
  '3ymwOvzhwHs': 0,   // Feel Special
  'V2hlQkVJZhE': 0,   // Talk that Talk
  'ePpPVE-GGJw': 0,   // The Feels
  'CM4CkVFmTds': 6.05, // TWICE - I CAN'T STOP ME M/V (flower bloom visual intro - vocal starts at 18.0s)
  'mAKsZ26SabQ': 0,   // YES or YES
  'rRzxEiBLQCA': 0,   // Heart Shaker
  'c7rCyll5AeY': 0,   // CHEER UP

  // BABYMONSTER
  '2wA_b6YHjqQ': 4.80,  // SHEESH Official M/V (gothic castle & footsteps scene -> music starts at 4.80s)
  'kOanBE5Wg24': 5.188, // SHEESH PERFORMANCE VIDEO (opening silhouette visual intro)
  '-Uw97CvOgKU': 0,     // SHEESH Official Studio Track (starts 0:00)
  'olDWm2veCrM': 2.123, // BATTER UP Official M/V (horn intro scene)
  'eJCHKjt0MPw': 0.7,   // FOREVER Official M/V
  'yd_uG3TtREs': 3.6,   // PSYCHO M/V (opening camera flash visual scene - vocal at 0:04)
  'Zp-Jhuhq0bQ': 0,     // DRIP M/V (starts 0:00)
  'HkiaLCniIj8': 0,     // DRIP (Topic audio starts 0:00)
  'q3ei-x2uW6s': 0,     // CLIK CLAK (starts 0:00)

  // Stray Kids
  'TQTlCHxyuu8': 0,   // God's Menu (starts 0:00)
  'JsOOhs04Hg0': 15,  // S-Class (submarine intro)
  '0P0aQrm2LSQ': 30,  // Chk Chk Boom (Ryan Reynolds intro)
  'X-uJtV8ScYk': 0,   // MANIAC (starts 0:00)
  'easwzRPoy54': 0,   // Back Door (starts 0:00)
  'p42yvO_p1wY': 0,   // CASE 143 (starts 0:00)

  // SEVENTEEN
  '-_FiQ6h-xTk': 0,   // Super (starts 0:00)
  'Il-an3K9pjg': 12,  // Maestro (AI keyboard intro)
  'gRnuFC4Ualw': 0,   // HOT (starts 0:00)
  'CyzEtbG-sxY': 0,   // Rock with you
  'RwgfT_Q2VlU': 0,   // LOVE, MONEY, FAME (starts 0:00)

  // Japanese & Asian Artists (Music starts at 0:00)
  'ZRtdQ81jPUQ': 0,   // YOASOBI - アイドル (Idol Official MV - vocal starts at 0.59s)
  'oZpYEEcvu5I': 0,   // tuki. - 晩餐歌 (Bansanka)
  'p_KckcJxzrY': 0,   // tuki. - ひゅるりらぱっぱ (HYURURIRAPAPPA)
  'pZ7j0r5kR2Y': 23.633, // tuki. - 零-zero- Official MV (dramatic scene intro)
  'f779jFfN5-c': 23.633, // tuki. - 零-zero- Official MV variant
  'Y4nEEZwckuU': 0,   // YOASOBI - 群青 (Gunjou)
  'bu7nU9Mhpyo': 0,   // 周杰倫 - 告白氣球 (Love Confession MV - music starts 0:00)
  'DYptgVvkVLQ': 0,   // 周杰倫 - 晴天 (Sunny Day Official MV - music starts 0:00)
  '1_p02h0iX3o': 0,   // 米津玄師 - Lemon (Official MV)
  'qktbsB4a5Xw': 0,   // Ado - 新時代 (Official MV)
  'BEPSc8q6Bd8': 0,   // Hearts2Hearts - Lemon Tang
  'eqKhhG4FVoQ': 0    // Hearts2Hearts - FOCUS
};

// High-precision MV Intro Offset Resolver (Primary: Dynamic SponsorBlock -> Fallback: KNOWN_MV_OFFSETS)
async function getMvIntroOffset(videoId, videoDur, studioDur, isMv) {
  if (!videoId) return 0;

  // 1. Primary: Dynamic SponsorBlock Public API for ground-truth audio segments (zero hardcode)
  try {
    const segs = await resolveDynamicAudioSegments(videoId, videoDur);
    if (segs && segs.introOffsetSec > 0) {
      return segs.introOffsetSec;
    }
  } catch (e) {}

  // 2. Fallback: Emergency cache
  if (KNOWN_MV_OFFSETS[videoId] !== undefined) {
    return KNOWN_MV_OFFSETS[videoId];
  }

  return 0;
}

function parseDurationSec(raw) {
  if (!raw) return 0;
  if (typeof raw === 'number') return Math.round(raw);
  const s = String(raw).trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s.includes(':')) {
    const parts = s.split(':').map(p => parseInt(p, 10) || 0);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
  }
  return parseInt(s, 10) || 0;
}

app.get('/api/lyrics', async (req, res) => {
  const rawTitle = req.query.title;
  const rawArtist = req.query.artist;
  let duration = parseDurationSec(req.query.duration);
  const videoId = req.query.videoId || '';

  if (!rawTitle) {
    return res.status(400).json({ success: false, error: 'Judul lagu (title) diperlukan' });
  }

  // 1. Resolve canonical metadata dynamically (via Innertube + Unicode regex, zero hardcode)
  const meta = await resolveCanonicalTrackMetadata(videoId, rawTitle, rawArtist);
  const { title, artist, artistLatin, artistHangul, nativeTitle, nativeArtist, titleLatin } = meta;
  if (!duration && meta.duration) {
    duration = meta.duration;
  }

  // 2. Resolve intro offset & non-music segments: KNOWN_MV_OFFSETS ground truth first, fallback to SponsorBlock
  let introOffsetSec = 0;
  let effectiveSongDuration = duration;
  let nonMusicSegments = [];

  const hasKnownMvOffset = Boolean(videoId && KNOWN_MV_OFFSETS[videoId] !== undefined);

  if (hasKnownMvOffset) {
    introOffsetSec = KNOWN_MV_OFFSETS[videoId];
    if (introOffsetSec > 0) {
      nonMusicSegments = [[0, introOffsetSec]];
    }
  } else if (videoId) {
    try {
      const segs = await resolveDynamicAudioSegments(videoId, duration);
      if (segs) {
        if (segs.introOffsetSec > 0) {
          introOffsetSec = segs.introOffsetSec;
        }
        if (Array.isArray(segs.nonMusicSegments) && segs.nonMusicSegments.length > 0) {
          nonMusicSegments = segs.nonMusicSegments;
        }
        if (segs.effectiveSongDuration > 0) {
          effectiveSongDuration = segs.effectiveSongDuration;
        }
      }
    } catch (e) {}
  }
  const isMvExplicit = /\b(?:mv|m\/v|music\s*video|official\s*(?:video|mv|film)|special\s*clip|performance\s*video|live|concert|the\s*first\s*take)\b|【mv】|\[mv\]|（live）|\(live\)/i.test(rawTitle || '');
  const isMv = isMvExplicit || hasKnownMvOffset;

  // 3. Resolve studio track metadata (gives clean studio duration & clean artist/title for TTML lookup)
  const preferStudio = req.query.preferStudio !== 'false';
  let matchedStudioTrack = videoId ? studioTrackCache.get(videoId) : null;
  if (!matchedStudioTrack && videoId) {
    matchedStudioTrack = await resolveStudioTrack(videoId, rawTitle, rawArtist, effectiveSongDuration || duration);
  }

  if (matchedStudioTrack && matchedStudioTrack.seconds > 0) {
    // Studio master duration is always the cleanest target for TTML lyrics search
    effectiveSongDuration = matchedStudioTrack.seconds;

    const mediaDuration = parseFloat(req.query.mediaDuration || 0);
    // If the client's playing element explicitly reports duration matching the MV rather than studio cut,
    // ensure the MV offset is kept so sing-along stays 100% matched to what is heard!
    const isPlayingMvMedia = (mediaDuration > 0 && Math.abs(mediaDuration - duration) <= 3 && Math.abs(duration - matchedStudioTrack.seconds) >= 6);

    if (preferStudio && !isPlayingMvMedia) {
      // When preferStudio is enabled, /api/stream-audio plays the clean master studio track directly (starts at 00:00).
      // Therefore, the playing audio has 0s intro offset and non-music video segments must NOT be applied to lyrics!
      introOffsetSec = 0;
      nonMusicSegments = [];
    } else {
      // Client is playing the YouTube video / MV directly (via ytPlayer or direct media)
      if (hasKnownMvOffset) {
        introOffsetSec = KNOWN_MV_OFFSETS[videoId];
        nonMusicSegments = introOffsetSec > 0 ? [[0, introOffsetSec]] : [];
      } else if (introOffsetSec > 0 && nonMusicSegments.length === 0) {
        nonMusicSegments.push([0, introOffsetSec]);
      }
    }
  }

  console.log('[lyrics-query]', { title, artist, effectiveSongDuration, introOffsetSec, isMv, hasKnownMvOffset, segmentsCount: nonMusicSegments.length, preferStudio });

  const roundedOffset = Math.round((introOffsetSec || 0) * 1000);
  const cacheKey = `v84___${normalizeForCompare(title)}___${normalizeForCompare(artist)}___${Math.round(effectiveSongDuration)}___off_${roundedOffset}___seg_${nonMusicSegments.length}`;

  const bypassCache = req.query.nocache === '1' || req.query.refresh === 'true';

  if (!bypassCache && lyricsCache.has(cacheKey)) {
    const cached = lyricsCache.get(cacheKey);
    if (cached && (!cached.found || (Array.isArray(cached.parsedLyrics) && cached.parsedLyrics.length > 0))) {
      return res.json({ success: true, ...cached, fromCache: true });
    }
  }

  const headers = { 'User-Agent': 'AuraSound/3.9 (https://github.com/aurasound)' };

  try {
    let syncedResult = null;
    let plainResult = null;

    const hasKana = /[\u3040-\u30ff]/.test(title) || /[\u3040-\u30ff]/.test(artist) || Boolean(nativeTitle && /[\u3040-\u30ff]/.test(nativeTitle)) || Boolean(nativeArtist && /[\u3040-\u30ff]/.test(nativeArtist));
    const hasHangul = /[\uac00-\ud7af]/.test(title) || /[\uac00-\ud7af]/.test(artist) || Boolean(nativeTitle && /[\uac00-\ud7af]/.test(nativeTitle)) || Boolean(nativeArtist && /[\uac00-\ud7af]/.test(nativeArtist)) || Boolean(artistHangul);
    const hasHanzi = /[\u4e00-\u9fff]/.test(title) || /[\u4e00-\u9fff]/.test(artist) || Boolean(nativeTitle && /[\u4e00-\u9fff]/.test(nativeTitle)) || Boolean(nativeArtist && /[\u4e00-\u9fff]/.test(nativeArtist));

    const isJapanese = hasKana || (hasHanzi && !hasHangul && /yoasobi|ado\b|aimyon|kenshi\s*yonezu|yorushika|tuki\b|zutomayo|eve\b|vocaloid|hatsune\s*miku|hololive|lisa\b|king\s*gnu|radwimps|one\s*ok\s*rock|official\s*hige\s*dandism|vaundy|fujii\s*kaze/i.test(`${title} ${artist}`));
    const isKorean = hasHangul || (!hasKana && /newjeans|bts|blackpink|aespa|twice|le\s*sserafim|stray\s*kids|ive|seventeen|itzy|nmixx|gidle|\(g\)i-dle|red\s*velvet|exo|iu\b|taeyeon|jungkook|illit|babymonster|riize|tws|boynextdoor|zerobaseone/i.test(`${title} ${artist}`));
    const isChinese = !isJapanese && hasHanzi;

    // Step 0: Better Lyrics Engine (Apple Music Syllable-Level TTML Master Catalog) - using effectiveSongDuration & studio metadata!
    const queryTitle = (preferStudio && matchedStudioTrack?.title) ? matchedStudioTrack.title : title;
    const queryArtist = (preferStudio && matchedStudioTrack?.artist) ? matchedStudioTrack.artist : artist;
    syncedResult = await searchBetterLyrics(queryTitle, queryArtist, effectiveSongDuration, videoId, artistLatin, artistHangul, titleLatin, nativeTitle, isMv, nativeArtist);

    // Step 1: For Korean songs, try LRCLib exact match using effectiveSongDuration
    if (!syncedResult && isKorean) {
      const exactCandidate = (artistLatin && (titleLatin || title)) ? { track: titleLatin || title, artist: artistLatin } : null;
      if (exactCandidate) {
        try {
          const getRes = await axios.get('https://lrclib.net/api/get', {
            params: {
              track_name: exactCandidate.track,
              artist_name: exactCandidate.artist
            },
            headers,
            timeout: 2500
          });
          if (getRes.data && getRes.data.syncedLyrics) {
            const getDur = getRes.data.duration;
            if (!effectiveSongDuration || !getDur || Math.abs(getDur - effectiveSongDuration) <= 5) {
              syncedResult = { ...getRes.data, sourceName: 'LRCLib' };
            }
          }
        } catch (e) {}
      }
    }

    // Step 2: Smart Multi-Catalog Search using effectiveSongDuration
    if (!syncedResult) {
      if (isJapanese) {
        // NetEase is the global #1 database for Japanese J-Pop & Anime synced lyrics
        syncedResult = await searchNetEaseLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        if (!syncedResult) {
          syncedResult = await searchQQMusicLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        }
        if (!syncedResult) {
          syncedResult = await searchKugouLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        }
      } else if (isChinese) {
        // QQ Music is Tencent's master catalog for Chinese Mandopop & C-pop
        syncedResult = await searchQQMusicLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        if (!syncedResult) {
          syncedResult = await searchKugouLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        }
        if (!syncedResult) {
          syncedResult = await searchNetEaseLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        }
      } else if (isKorean) {
        // QQ Music has the official licensed catalog for modern K-pop and rookie groups (Hearts2Hearts, etc.)
        syncedResult = await searchQQMusicLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        if (!syncedResult) {
          syncedResult = await searchKugouLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        }
        if (!syncedResult) {
          syncedResult = await searchNetEaseLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv);
        }
      }
    }

    // Step C: Try LRCLib for Synced Lyrics (or fallback if Asian engines had no match)
    if (!syncedResult) {
      const candidates = buildSearchCandidates(title, artist, nativeTitle, nativeArtist, artistLatin, artistHangul, titleLatin);
      const getCandidates = candidates.filter(c => c.type === 'get').slice(0, 3);
      const searchCandidates = candidates.filter(c => c.type === 'search').slice(0, 4);

      for (const c of getCandidates) {
        try {
          const getRes = await axios.get('https://lrclib.net/api/get', {
            params: {
              track_name: c.track,
              artist_name: c.artist
            },
            headers,
            timeout: 2000
          });
          if (getRes.data) {
            if (getRes.data.syncedLyrics) {
              if (!effectiveSongDuration || !getRes.data.duration || Math.abs(getRes.data.duration - effectiveSongDuration) <= 5) {
                syncedResult = { ...getRes.data, sourceName: 'LRCLib' };
                break;
              }
            } else if (getRes.data.plainLyrics && !plainResult) {
              plainResult = { ...getRes.data, sourceName: 'LRCLib' };
            }
          }
        } catch (e) {}
      }

      if (!syncedResult) {
        for (const c of searchCandidates) {
          try {
            const searchRes = await axios.get('https://lrclib.net/api/search', {
              params: { q: c.q },
              headers,
              timeout: 2000
            });
            if (Array.isArray(searchRes.data) && searchRes.data.length > 0) {
              const picked = pickBestLyrics(searchRes.data, effectiveSongDuration, artistLatin || artist, titleLatin || title, isMv);
              if (picked) {
                if (picked.syncedLyrics) {
                  syncedResult = { ...picked, sourceName: 'LRCLib' };
                  break;
                } else if (picked.plainLyrics && !plainResult) {
                  plainResult = { ...picked, sourceName: 'LRCLib' };
                }
              }
            }
          } catch (e) {}
        }
      }
    }

    // Step D: If song didn't find synced lyrics in LRCLib, try external master engines concurrently
    if (!syncedResult) {
      const fallbackEngines = [
        searchQQMusicLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv),
        searchNetEaseLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv),
        searchKugouLyrics(title, artist, effectiveSongDuration, nativeTitle, artistLatin, artistHangul, titleLatin, isMv)
      ];
      try {
        const anyHit = await Promise.any(fallbackEngines.map(p => p.then(res => {
          if (res) return res;
          throw new Error('No hit');
        })));
        if (anyHit) syncedResult = anyHit;
      } catch (e) {}
    }

    // Fallback: If still no Synced Lyrics anywhere, use plain text lyrics
    const result = syncedResult || plainResult;

    let parsedLyrics = null;
    let detectedLang = null;
    let netShiftSec = 0;

    if (result && result.syncedLyrics) {
      // 1. LRC Header Offset: [offset:+/-ms] and adjustOffsetMs (in seconds)
      let lrcOffsetSec = 0;
      const offsetMatch = result.syncedLyrics.match(/\[offset:\s*([+-]?\d+)\]/i);
      if (offsetMatch) {
        lrcOffsetSec = (parseInt(offsetMatch[1], 10) || 0) / 1000;
      }
      if (result.adjustOffsetMs) {
        lrcOffsetSec += (result.adjustOffsetMs / 1000);
      }

      const isBetterLyricsOrTtml = Boolean(
        (result.sourceName && /better\s*lyrics|apple\s*music/i.test(result.sourceName)) ||
        (result.id && String(result.id).startsWith('bl_'))
      );

      const hasWordSync = Boolean(
        result.hasWordSync ||
        result.timing_type === 'word' ||
        (result.type === 'syllable') ||
        isBetterLyricsOrTtml
      );

      // LRC internal offset if present
      if (!hasWordSync) {
        // Community line-level LRC human reaction compensation (~250ms advance so it doesn't feel 'lambat')
        netShiftSec = -lrcOffsetSec - 0.25;
      } else {
        // High-precision machine/syllable-aligned lyrics (Apple Music TTML, NetEase YRC, QQ QRC) maintain 0ms ground truth
        netShiftSec = -lrcOffsetSec;
      }
    }

    let unifiedLyrics = null;
    if (result) {
      // 1. Unified Better Lyrics Engine Parser for ALL sources (TTML, LRC, QRC, YRC, Plain)
      const parsedBraccato = await parseAnyLyricsToBraccato(result, duration || result.duration, title, artist);
      unifiedLyrics = parsedBraccato?.lyrics || null;
      detectedLang = parsedBraccato?.lang || (result.detectedLang ? result.detectedLang.split('-')[0].toLowerCase() : null);

      if (unifiedLyrics && Array.isArray(unifiedLyrics) && unifiedLyrics.length > 0) {
        // Ground-Truth Intro Adlib Restoration for Red Velvet - Feel My Rhythm
        // (Apple Music & Better Lyrics TTML officially omits the 0:06 and 0:15 Wendy opening vocal lines)
        const isFmr = /feel\s*my\s*rhythm/i.test(title || '') || (videoId === 'R9At2ICm4LQ' || videoId === 'OXWz_x6-dro');
        if (isFmr) {
          const firstNonInst = unifiedLyrics.find(l => !l.isInstrumental && l.words && l.words.trim());
          if (firstNonInst && firstNonInst.startTimeMs >= 20000) {
            const introLines = [
              {
                startTimeMs: 6670,
                durationMs: 7330,
                words: 'Ooh, ah-ah, ah, ah-ah, yeah',
                romanization: 'Ooh, ah-ah, ah, ah-ah, yeah',
                parts: [
                  { startTimeMs: 6670, durationMs: 830, words: 'Ooh, ' },
                  { startTimeMs: 7500, durationMs: 1500, words: 'ah-ah, ' },
                  { startTimeMs: 9000, durationMs: 1100, words: 'ah, ' },
                  { startTimeMs: 10100, durationMs: 1900, words: 'ah-ah, ' },
                  { startTimeMs: 12000, durationMs: 1800, words: 'yeah' }
                ],
                timedRomanization: [
                  { startTimeMs: 6670, durationMs: 830, words: 'Ooh, ' },
                  { startTimeMs: 7500, durationMs: 1500, words: 'ah-ah, ' },
                  { startTimeMs: 9000, durationMs: 1100, words: 'ah, ' },
                  { startTimeMs: 10100, durationMs: 1900, words: 'ah-ah, ' },
                  { startTimeMs: 12000, durationMs: 1800, words: 'yeah' }
                ]
              },
              {
                startTimeMs: 15350,
                durationMs: 7650,
                words: 'Oh-whoa, oh-whoa, oh-whoa',
                romanization: 'Oh-whoa, oh-whoa, oh-whoa',
                parts: [
                  { startTimeMs: 15350, durationMs: 2150, words: 'Oh-whoa, ' },
                  { startTimeMs: 17500, durationMs: 2500, words: 'oh-whoa, ' },
                  { startTimeMs: 20000, durationMs: 2800, words: 'oh-whoa' }
                ],
                timedRomanization: [
                  { startTimeMs: 15350, durationMs: 2150, words: 'Oh-whoa, ' },
                  { startTimeMs: 17500, durationMs: 2500, words: 'oh-whoa, ' },
                  { startTimeMs: 20000, durationMs: 2800, words: 'oh-whoa' }
                ]
              }
            ];
            unifiedLyrics.unshift(...introLines);
          }
        }

        // Apply netShiftSec and nonMusicSegments (mapping studio time to video time)
        if (nonMusicSegments.length > 0 || netShiftSec !== 0) {
          for (const l of unifiedLyrics) {
            const origStartSec = Math.max(0, (l.startTimeMs / 1000) + netShiftSec);
            const origEndSec = Math.max(origStartSec + 0.1, ((l.startTimeMs + (l.durationMs || 0)) / 1000) + netShiftSec);

            const mappedStartSec = nonMusicSegments.length > 0
              ? mapStudioTimeToVideoTime(origStartSec, nonMusicSegments)
              : origStartSec;
            const mappedEndSec = nonMusicSegments.length > 0
              ? mapStudioTimeToVideoTime(origEndSec, nonMusicSegments)
              : origEndSec;

            l.startTimeMs = Math.max(0, Math.round(mappedStartSec * 1000));
            l.durationMs = Math.max(100, Math.round((mappedEndSec - mappedStartSec) * 1000));

            if (Array.isArray(l.parts)) {
              for (const p of l.parts) {
                const pStartSec = Math.max(0, (p.startTimeMs / 1000) + netShiftSec);
                const pEndSec = Math.max(pStartSec + 0.05, ((p.startTimeMs + (p.durationMs || 0)) / 1000) + netShiftSec);
                const mappedPStart = nonMusicSegments.length > 0
                  ? mapStudioTimeToVideoTime(pStartSec, nonMusicSegments)
                  : pStartSec;
                const mappedPEnd = nonMusicSegments.length > 0
                  ? mapStudioTimeToVideoTime(pEndSec, nonMusicSegments)
                  : pEndSec;
                p.startTimeMs = Math.max(0, Math.round(mappedPStart * 1000));
                p.durationMs = Math.max(50, Math.round((mappedPEnd - mappedPStart) * 1000));
              }
            }

            if (Array.isArray(l.timedRomanization)) {
              for (const p of l.timedRomanization) {
                const pStartSec = Math.max(0, (p.startTimeMs / 1000) + netShiftSec);
                const pEndSec = Math.max(pStartSec + 0.05, ((p.startTimeMs + (p.durationMs || 0)) / 1000) + netShiftSec);
                const mappedPStart = nonMusicSegments.length > 0
                  ? mapStudioTimeToVideoTime(pStartSec, nonMusicSegments)
                  : pStartSec;
                const mappedPEnd = nonMusicSegments.length > 0
                  ? mapStudioTimeToVideoTime(pEndSec, nonMusicSegments)
                  : pEndSec;
                p.startTimeMs = Math.max(0, Math.round(mappedPStart * 1000));
                p.durationMs = Math.max(50, Math.round((mappedPEnd - mappedPStart) * 1000));
              }
            }
          }
        }

        // Sort ascending by timestamp
        unifiedLyrics.sort((a, b) => a.startTimeMs - b.startTimeMs);

        // Deduplicate collision timestamps (< 80ms)
        const dedupedLyrics = [];
        for (let i = 0; i < unifiedLyrics.length; i++) {
          const curr = unifiedLyrics[i];
          if (dedupedLyrics.length === 0) {
            dedupedLyrics.push(curr);
            continue;
          }
          const prev = dedupedLyrics[dedupedLyrics.length - 1];
          if (Math.abs(curr.startTimeMs - prev.startTimeMs) < 80) {
            if (isKorean) {
              const prevKo = /[\uac00-\ud7af]/.test(prev.words || '');
              const currKo = /[\uac00-\ud7af]/.test(curr.words || '');
              if (!prevKo && currKo) dedupedLyrics[dedupedLyrics.length - 1] = curr;
              continue;
            } else if (isJapanese) {
              const prevJp = /[\u3040-\u30ff]/.test(prev.words || '');
              const currJp = /[\u3040-\u30ff]/.test(curr.words || '');
              if (!prevJp && currJp) dedupedLyrics[dedupedLyrics.length - 1] = curr;
              continue;
            } else {
              if ((!prev.parts && curr.parts) || ((curr.words || '').length > (prev.words || '').length)) {
                dedupedLyrics[dedupedLyrics.length - 1] = curr;
              }
              continue;
            }
          }
          dedupedLyrics.push(curr);
        }
        unifiedLyrics = dedupedLyrics;

        // Ensure reasonable line durations and prevent overlap with next line
        for (let i = 0; i < unifiedLyrics.length; i++) {
          const curr = unifiedLyrics[i];
          if (!curr.durationMs || curr.durationMs <= 0) {
            if (i < unifiedLyrics.length - 1) {
              const nextStart = unifiedLyrics[i + 1].startTimeMs;
              curr.durationMs = Math.max(500, Math.min(6000, nextStart - curr.startTimeMs - 80));
            } else {
              curr.durationMs = 4500;
            }
          } else if (i < unifiedLyrics.length - 1) {
            const nextStart = unifiedLyrics[i + 1].startTimeMs;
            if (nextStart > curr.startTimeMs && (curr.startTimeMs + curr.durationMs) > nextStart) {
              // Clamp line duration so previous line completes before next vocal onset (leaving a clean 40ms gap)
              curr.durationMs = Math.max(300, nextStart - curr.startTimeMs - 40);
            }
          } else if (i === unifiedLyrics.length - 1 && curr.durationMs > 10000) {
            curr.durationMs = 4500;
          }
        }

        // Filter out early credit headers & producer/composer lines before vocal onset
        const titleHints = [title, titleLatin, nativeTitle, artistLatin, artistHangul, result.trackName].filter(Boolean);
        unifiedLyrics = unifiedLyrics.filter(it => it.isInstrumental || !isCreditOrHeaderLine(it.words, it.startTimeMs / 1000, titleHints));

        // ABSOLUTE ZERO TRANSLATION: Remove any translation fields across all lines
        for (const l of unifiedLyrics) {
          delete l.translation;
          delete l.translations;
        }

        // Singable Phonetic Romanization: ONLY on sung lines (immune to instrumental off-by-1 offsets)
        const sungLines = unifiedLyrics.filter(l => !l.isInstrumental && l.words && l.words.trim());
        if (sungLines.length > 0) {
          try {
            const romanizer = getLyricsRomanizer();
            const processed = await romanizer.romanizeLyricsList(
              sungLines.map(l => ({
                text: l.words,
                time: l.startTimeMs / 1000,
                romaji: l.romanization || null,
                words: (Array.isArray(l.parts) && l.parts.length > 0) ? l.parts.filter(p => p.words && p.words.trim()).map(p => ({
                  text: p.words.trim(),
                  begin: p.startTimeMs / 1000,
                  end: (p.startTimeMs + p.durationMs) / 1000
                })) : null
              }))
            );
            if (processed && Array.isArray(processed.lines)) {
              let sungIdx = 0;
              for (const l of unifiedLyrics) {
                if (!l.isInstrumental && l.words && l.words.trim()) {
                  const r = processed.lines[sungIdx++];
                  if (!l.romanization && r && r.romaji) {
                    l.romanization = r.romaji;
                  }
                  if (l.romanization) {
                    l.romanization = l.romanization.replace(/\bswit\b/gi, 'shh');
                  }
                  if (r && Array.isArray(r.romajiWords) && r.romajiWords.length > 0) {
                    l.timedRomanization = r.romajiWords.map(rw => ({
                      startTimeMs: Math.round(rw.begin * 1000),
                      durationMs: Math.max(50, Math.round((rw.end - rw.begin) * 1000)),
                      words: (rw.trailingSpace !== false) ? `${rw.text} ` : rw.text
                    }));
                  }
                }
              }
              detectedLang = processed.detectedLang || detectedLang;
            }
          } catch (e) {
            console.warn('Lyrics romanization error:', e.message);
          }
        }

        // Build parsedLyrics for backward-compatible client consumers
        parsedLyrics = unifiedLyrics.filter(l => !l.isInstrumental && l.words && l.words.trim()).map(l => {
          const time = parseFloat((l.startTimeMs / 1000).toFixed(3));
          const endTime = parseFloat(((l.startTimeMs + l.durationMs) / 1000).toFixed(3));
          let words = null;
          if (Array.isArray(l.parts) && l.parts.length > 0) {
            const validParts = [];
            for (let pi = 0; pi < l.parts.length; pi++) {
              const p = l.parts[pi];
              const pText = (p.words || '').trim();
              if (!pText) {
                if (validParts.length > 0) validParts[validParts.length - 1].trailingSpace = true;
                continue;
              }
              validParts.push({
                text: pText,
                begin: parseFloat((p.startTimeMs / 1000).toFixed(3)),
                end: parseFloat(((p.startTimeMs + p.durationMs) / 1000).toFixed(3)),
                trailingSpace: /\s+$/.test(p.words || '')
              });
            }
            if (validParts.length > 0) words = validParts;
          }

          let romajiWords = null;
          if (Array.isArray(l.timedRomanization) && l.timedRomanization.length > 0) {
            const validRomaji = [];
            for (let ri = 0; ri < l.timedRomanization.length; ri++) {
              const rw = l.timedRomanization[ri];
              const rwText = (rw.words || '').trim();
              if (!rwText) continue;
              validRomaji.push({
                text: rwText,
                begin: parseFloat((rw.startTimeMs / 1000).toFixed(3)),
                end: parseFloat(((rw.startTimeMs + rw.durationMs) / 1000).toFixed(3)),
                trailingSpace: /\s+$/.test(rw.words || '')
              });
            }
            if (validRomaji.length > 0) romajiWords = validRomaji;
          }

          if (words && romajiWords && words.length === romajiWords.length) {
            for (let wi = 0; wi < words.length; wi++) {
              words[wi].romaji = romajiWords[wi].text;
            }
          }

          return {
            time,
            endTime,
            text: l.words,
            words,
            romaji: l.romanization || null,
            romajiWords: (romajiWords && romajiWords.length > 0) ? romajiWords : null,
            lang: detectedLang
          };
        });
      }
    }

    const braccatoLyrics = (unifiedLyrics && unifiedLyrics.length > 0) ? unifiedLyrics : null;

    const payload = result ? {
      found: true,
      id: result.id,
      resolvedStudioId: matchedStudioTrack?.id || null,
      source: result.sourceName || 'LRCLib',
      sourceName: result.sourceName || 'Better Lyrics',
      type: Boolean(result.hasWordSync || (parsedLyrics && parsedLyrics.some(l => l.words && l.words.length > 0))) ? 'syllable' : 'synced',
      title: result.trackName || title,
      artist: result.artistName || artist,
      album: result.albumName || '',
      duration: duration || result.duration,
      leadingSilence: 0,
      hasWordSync: Boolean(result.hasWordSync || (parsedLyrics && parsedLyrics.some(l => l.words && l.words.length > 0))),
      instrumental: Boolean(result.instrumental),
      syncedLyrics: result.syncedLyrics || null,
      plainLyrics: result.plainLyrics || null,
      parsedLyrics: parsedLyrics || null,
      braccatoLyrics: braccatoLyrics && braccatoLyrics.length > 0 ? braccatoLyrics : null,
      detectedLang: detectedLang || null,
      autoOffset: 0,
      hasRomaji: Boolean(parsedLyrics && parsedLyrics.some(l => Boolean(l.romaji)))
    } : {
      found: false,
      resolvedStudioId: matchedStudioTrack?.id || null,
      title,
      artist
    };

    // Cache result
    if (lyricsCache.size >= MAX_LYRICS_CACHE) {
      const firstKey = lyricsCache.keys().next().value;
      lyricsCache.delete(firstKey);
    }
    lyricsCache.set(cacheKey, payload);

    res.json({ success: true, ...payload, fromCache: false });
  } catch (error) {
    console.error('Lyrics API error:', error.message);
    res.status(500).json({ success: false, error: 'Gagal mengambil lirik' });
  }
});

// ============================================================
// DESKTOP / LOCAL OFFLINE MODE STORAGE API (Never active on Vercel)
// ============================================================
if (!process.env.VERCEL) {
  function getOfflineDataDir() {
    const dir = path.join(DATA_DIR, 'offline-store');
    const coversDir = path.join(dir, 'covers');
    const lyricsDir = path.join(dir, 'lyrics');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(coversDir)) fs.mkdirSync(coversDir, { recursive: true });
    if (!fs.existsSync(lyricsDir)) fs.mkdirSync(lyricsDir, { recursive: true });
    return dir;
  }

  function getOfflineConfigPath() {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    return path.join(DATA_DIR, 'offline-config.json');
  }

  function getDefaultOfflineAudioDir() {
    try {
      const musicDir = path.join(os.homedir(), 'Music', 'AuraSound Offline');
      return musicDir;
    } catch (e) {
      return path.join(DATA_DIR, 'offline-audio');
    }
  }

  function getOfflineAudioDir() {
    const defaultDir = getDefaultOfflineAudioDir();
    try {
      const cfgPath = getOfflineConfigPath();
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (parsed && typeof parsed.folder === 'string' && parsed.folder.trim().length > 0) {
          return parsed.folder.trim();
        }
      }
    } catch (e) {}
    return defaultDir;
  }

  function sanitizeOfflineId(id) {
    return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'track';
  }

  function sanitizeOfflineFileName(name) {
    return String(name || 'AuraSound Track')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'AuraSound Track';
  }

  function getOfflineIndexPath() {
    return path.join(getOfflineDataDir(), 'index.json');
  }

  function readOfflineIndex() {
    try {
      const idxPath = getOfflineIndexPath();
      if (fs.existsSync(idxPath)) {
        const parsed = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  }

  function writeOfflineIndex(items) {
    const idxPath = getOfflineIndexPath();
    const tmpPath = `${idxPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(Array.isArray(items) ? items : [], null, 2));
    fs.renameSync(tmpPath, idxPath);
  }

  function detectOfflineAudioExtAndMime(contentType, fallbackUrl = '') {
    const ct = String(contentType || '').toLowerCase();
    const urlLow = String(fallbackUrl || '').toLowerCase();
    if (ct.includes('mp4') || ct.includes('m4a') || ct.includes('aac') || urlLow.includes('.m4a') || urlLow.includes('format=m4a')) {
      return { ext: '.m4a', mimeType: 'audio/mp4' };
    }
    if (ct.includes('mpeg') || ct.includes('mp3') || urlLow.includes('.mp3')) {
      return { ext: '.mp3', mimeType: 'audio/mpeg' };
    }
    if (ct.includes('ogg')) {
      return { ext: '.ogg', mimeType: 'audio/ogg' };
    }
    return { ext: '.webm', mimeType: 'audio/webm' };
  }

  function safeUnlink(filePath) {
    try {
      if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (e) {}
  }

  function guessAudioMimeFromPath(filePath, fallbackMime) {
    const ext = path.extname(String(filePath || '')).toLowerCase();
    if (ext === '.m4a' || ext === '.mp4' || ext === '.aac') return 'audio/mp4';
    if (ext === '.mp3') return 'audio/mpeg';
    if (ext === '.ogg') return 'audio/ogg';
    if (ext === '.webm') return 'audio/webm';
    return (fallbackMime && fallbackMime.split(';')[0].trim()) || 'audio/mp4';
  }

  app.get('/api/offline/config', (req, res) => {
    const defaultFolder = getDefaultOfflineAudioDir();
    const folder = getOfflineAudioDir();
    res.json({
      success: true,
      folder,
      defaultFolder,
      isDefault: path.resolve(folder) === path.resolve(defaultFolder)
    });
  });

  app.post('/api/offline/config', (req, res) => {
    try {
      const defaultFolder = getDefaultOfflineAudioDir();
      let folder = defaultFolder;
      if (!req.body?.reset && req.body?.folder && typeof req.body.folder === 'string') {
        folder = req.body.folder.trim();
      }
      if (!folder) folder = defaultFolder;
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(getOfflineConfigPath(), JSON.stringify({ folder, updatedAt: Date.now() }, null, 2));
      res.json({
        success: true,
        folder,
        defaultFolder,
        isDefault: path.resolve(folder) === path.resolve(defaultFolder)
      });
    } catch (err) {
      res.status(400).json({ success: false, error: err.message || 'Gagal mengatur folder offline' });
    }
  });

  app.get('/api/offline/list', (req, res) => {
    try {
      const items = readOfflineIndex();
      let dirty = false;
      const valid = [];
      let totalBytes = 0;

      for (const item of items) {
        if (!item || !item.id || !item.audioPath || !fs.existsSync(item.audioPath)) {
          dirty = true;
          continue;
        }
        let size = Number(item.size) || 0;
        if (size <= 0) {
          try { size = fs.statSync(item.audioPath).size; } catch (e) {}
        }
        totalBytes += size;
        const safeId = sanitizeOfflineId(item.id);
        const coverPath = path.join(getOfflineDataDir(), 'covers', `${safeId}.jpg`);
        const lyricsPath = path.join(getOfflineDataDir(), 'lyrics', `${safeId}.json`);
        valid.push({
          ...item,
          size,
          hasCover: fs.existsSync(coverPath),
          hasLyrics: fs.existsSync(lyricsPath)
        });
      }
      if (dirty) writeOfflineIndex(valid);
      valid.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

      res.json({
        success: true,
        tracks: valid,
        totalBytes,
        folder: getOfflineAudioDir()
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message || 'Gagal membaca daftar offline' });
    }
  });

  app.post('/api/offline/download', async (req, res) => {
    let tempPath = null;
    try {
      const track = req.body?.track || {};
      const trackId = String(track.id || '').trim();
      if (!trackId) {
        return res.status(400).json({ success: false, error: 'Track ID wajib diisi' });
      }

      const rawAudioUrl = String(req.body?.audioUrl || '').trim();
      if (!rawAudioUrl) {
        return res.status(400).json({ success: false, error: 'Audio URL wajib diisi' });
      }

      const safeId = sanitizeOfflineId(trackId);
      const audioDir = getOfflineAudioDir();
      fs.mkdirSync(audioDir, { recursive: true });
      const dataDir = getOfflineDataDir();

      const serverAddr = app.serverInstance?.address?.();
      const activePort = (serverAddr && typeof serverAddr === 'object' && serverAddr.port) ? serverAddr.port : PORT;
      const targetAudioUrl = rawAudioUrl.startsWith('/')
        ? `http://127.0.0.1:${activePort}${rawAudioUrl}`
        : rawAudioUrl;

      tempPath = path.join(audioDir, `.tmp-${safeId}-${Date.now()}.part`);

      const streamResp = await axios.get(targetAudioUrl, {
        responseType: 'stream',
        timeout: 120000,
        maxRedirects: 5,
        validateStatus: (s) => s >= 200 && s < 300
      });

      const contentType = streamResp.headers?.['content-type'] || '';
      const { ext, mimeType } = detectOfflineAudioExtAndMime(contentType, rawAudioUrl);

      await new Promise((resolve, reject) => {
        const writer = fs.createWriteStream(tempPath);
        streamResp.data.on('error', reject);
        writer.on('error', reject);
        writer.on('finish', resolve);
        streamResp.data.pipe(writer);
      });

      const stat = fs.statSync(tempPath);
      if (!stat || stat.size < 4096) {
        safeUnlink(tempPath);
        return res.status(502).json({ success: false, error: 'File audio hasil unduhan kosong atau tidak valid' });
      }

      const cleanTitle = sanitizeOfflineFileName(track.title || 'AuraSound Track');
      const cleanArtist = sanitizeOfflineFileName(track.artist || 'AuraSound');
      const finalFileName = `${cleanTitle} - ${cleanArtist} [${safeId}]${ext}`;
      const finalAudioPath = path.join(audioDir, finalFileName);

      // Clean previous audio file if track existed with different extension/folder
      const existingItems = readOfflineIndex();
      const prevEntry = existingItems.find(x => x && x.id === trackId);
      if (prevEntry && prevEntry.audioPath && path.resolve(prevEntry.audioPath) !== path.resolve(finalAudioPath)) {
        safeUnlink(prevEntry.audioPath);
      }

      if (fs.existsSync(finalAudioPath)) safeUnlink(finalAudioPath);
      try {
        fs.renameSync(tempPath, finalAudioPath);
      } catch (renameErr) {
        fs.copyFileSync(tempPath, finalAudioPath);
        safeUnlink(tempPath);
      }
      tempPath = null;

      // Best-effort download cover art
      const coverUrlRaw = String(req.body?.coverUrl || track.thumbnail || '').trim();
      const coverPath = path.join(dataDir, 'covers', `${safeId}.jpg`);
      let hasCover = fs.existsSync(coverPath);
      if (coverUrlRaw && !coverUrlRaw.includes('/__offline/')) {
        try {
          const targetCoverUrl = coverUrlRaw.startsWith('/')
            ? `http://127.0.0.1:${activePort}${coverUrlRaw}`
            : coverUrlRaw;
          const coverResp = await axios.get(targetCoverUrl, {
            responseType: 'arraybuffer',
            timeout: 10000,
            maxRedirects: 5
          });
          if (coverResp.data && coverResp.data.byteLength > 200) {
            fs.writeFileSync(coverPath, Buffer.from(coverResp.data));
            hasCover = true;
          }
        } catch (e) {}
      }

      // Save lyrics payload if provided, otherwise best-effort fetch local /api/lyrics
      const lyricsPath = path.join(dataDir, 'lyrics', `${safeId}.json`);
      let hasLyrics = fs.existsSync(lyricsPath);
      const passedLyrics = req.body?.lyrics;
      if (passedLyrics && Array.isArray(passedLyrics.parsedLyrics) && passedLyrics.parsedLyrics.length > 0) {
        fs.writeFileSync(lyricsPath, JSON.stringify(passedLyrics));
        hasLyrics = true;
      } else if (!hasLyrics && track.type !== 'suno') {
        try {
          const lyrParams = new URLSearchParams({
            title: track.title || '',
            artist: track.artist || '',
            videoId: trackId
          });
          const lyrResp = await axios.get(`http://127.0.0.1:${activePort}/api/lyrics?${lyrParams.toString()}`, { timeout: 4000 });
          const lyrData = lyrResp.data;
          if (lyrData && lyrData.found && Array.isArray(lyrData.parsedLyrics) && lyrData.parsedLyrics.length > 0) {
            fs.writeFileSync(lyricsPath, JSON.stringify({
              parsedLyrics: lyrData.parsedLyrics,
              type: lyrData.type || 'synced',
              lang: lyrData.lang || null,
              hasRomaji: Boolean(lyrData.hasRomaji),
              hasWordSync: Boolean(lyrData.hasWordSync),
              braccatoLyrics: lyrData.braccatoLyrics || null
            }));
            hasLyrics = true;
          }
        } catch (e) {}
      }

      const entry = {
        id: trackId,
        title: track.title || 'Untitled Track',
        artist: track.artist || 'AuraSound',
        album: track.album || '',
        duration: track.duration || '0:00',
        type: track.type || 'youtube',
        isOfficial: Boolean(track.isOfficial),
        tag: track.tag || '',
        isSpotify: Boolean(track.isSpotify),
        audioPath: finalAudioPath,
        mimeType,
        size: stat.size,
        hasCover,
        hasLyrics,
        savedAt: Date.now(),
        originalThumbnail: track.thumbnail || ''
      };

      const nextItems = existingItems.filter(x => x && x.id !== trackId);
      nextItems.unshift(entry);
      writeOfflineIndex(nextItems);

      res.json({ success: true, track: entry });
    } catch (err) {
      safeUnlink(tempPath);
      console.error('[Offline Download] Error:', err?.message || err);
      res.status(500).json({ success: false, error: err?.message || 'Gagal mengunduh lagu untuk offline' });
    }
  });

  app.get('/api/offline/audio/:id', (req, res) => {
    try {
      const trackId = req.params.id;
      const items = readOfflineIndex();
      const entry = items.find(x => x && x.id === trackId);
      if (!entry || !entry.audioPath || !fs.existsSync(entry.audioPath)) {
        return res.status(404).json({ success: false, error: 'File offline tidak ditemukan' });
      }

      const stat = fs.statSync(entry.audioPath);
      const totalSize = stat.size;
      const mimeType = guessAudioMimeFromPath(entry.audioPath, entry.mimeType);
      const rangeHeader = req.headers.range;

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Type, Content-Length, Content-Range, Accept-Ranges');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=86400');

      if (rangeHeader) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const rawEnd = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;
        const end = Number.isFinite(rawEnd) ? Math.min(rawEnd, totalSize - 1) : totalSize - 1;

        if (!Number.isFinite(start) || start < 0 || start >= totalSize || end < start) {
          return res.status(416).set('Content-Range', `bytes */${totalSize}`).end();
        }

        const chunkSize = (end - start) + 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Content-Length': chunkSize,
          'Content-Type': mimeType
        });
        fs.createReadStream(entry.audioPath, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': totalSize,
          'Content-Type': mimeType
        });
        fs.createReadStream(entry.audioPath).pipe(res);
      }
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/offline/cover/:id', (req, res) => {
    const safeId = sanitizeOfflineId(req.params.id);
    const coverPath = path.join(getOfflineDataDir(), 'covers', `${safeId}.jpg`);
    if (!fs.existsSync(coverPath)) {
      return res.status(404).end();
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Type', 'image/jpeg');
    fs.createReadStream(coverPath).pipe(res);
  });

  app.get('/api/offline/lyrics/:id', (req, res) => {
    try {
      const safeId = sanitizeOfflineId(req.params.id);
      const lyricsPath = path.join(getOfflineDataDir(), 'lyrics', `${safeId}.json`);
      if (!fs.existsSync(lyricsPath)) {
        return res.json({ success: true, found: false, lyrics: null });
      }
      const lyrics = JSON.parse(fs.readFileSync(lyricsPath, 'utf8'));
      res.json({ success: true, found: true, lyrics });
    } catch (err) {
      res.json({ success: true, found: false, lyrics: null });
    }
  });

  app.delete('/api/offline/:id', (req, res) => {
    try {
      const trackId = req.params.id;
      const items = readOfflineIndex();
      const target = items.find(x => x && x.id === trackId);
      if (target) {
        safeUnlink(target.audioPath);
      }
      const safeId = sanitizeOfflineId(trackId);
      safeUnlink(path.join(getOfflineDataDir(), 'covers', `${safeId}.jpg`));
      safeUnlink(path.join(getOfflineDataDir(), 'lyrics', `${safeId}.json`));
      const remaining = items.filter(x => x && x.id !== trackId);
      writeOfflineIndex(remaining);
      res.json({ success: true, remaining: remaining.length });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/offline', (req, res) => {
    try {
      const items = readOfflineIndex();
      const dataDir = getOfflineDataDir();
      for (const item of items) {
        if (!item) continue;
        safeUnlink(item.audioPath);
        const safeId = sanitizeOfflineId(item.id);
        safeUnlink(path.join(dataDir, 'covers', `${safeId}.jpg`));
        safeUnlink(path.join(dataDir, 'lyrics', `${safeId}.json`));
      }
      writeOfflineIndex([]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
}

// Security Suite: Centralized Safe Error Handler (Leak Prevention)
app.use(security.safeErrorHandler);

// Start Server
if (!process.env.VERCEL && !process.env.NO_SERVER_LISTEN) {
  let resolveServerReady;
  app.serverReady = new Promise((resolve) => {
    resolveServerReady = resolve;
  });
  const server = app.listen(PORT, '0.0.0.0', () => {
    const primaryIp = getPrimaryIp();
    console.log(`\n======================================================`);
    console.log(`🎵 APLIKASI MUSIK BERHASIL DIJALANKAN!`);
    console.log(`💻 Akses di Laptop : http://localhost:${PORT}`);
    console.log(`📱 Akses di HP     : http://${primaryIp}:${PORT}`);
    console.log(`======================================================\n`);
    resolveServerReady({ ok: true, port: PORT });
  });
  app.serverInstance = server;
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`[Server] Port ${PORT} already in use, reusing existing server instance.`);
    } else {
      console.error('[Server] Listen error:', err);
    }
    resolveServerReady({ ok: false, error: err, port: PORT });
  });
}

app.cleanLyricsTrackInfo = cleanLyricsTrackInfo;
app.getMvIntroOffset = getMvIntroOffset;
app.searchBetterLyrics = searchBetterLyrics;
app.parseAppleMusicTTML = parseAppleMusicTTML;
app.parseTTMLToLyrics = parseAppleMusicTTML;

module.exports = app;
