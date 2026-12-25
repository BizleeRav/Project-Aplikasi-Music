const { app, BrowserWindow, ipcMain, session, screen, dialog, shell } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');
const { DEFAULT_PORT, resolveDesktopPort } = require('./desktop-port');

const crashLog = path.join(os.homedir(), 'aurasound-crash.txt');
function logCrash(msg) {
  try {
    fs.appendFileSync(crashLog, `[${new Date().toISOString()}] ${msg}\n`);
  } catch (e) {}
}
try {
  fs.writeFileSync(crashLog, `[${new Date().toISOString()}] App started. PID: ${process.pid}\n`);
} catch (e) {}

process.on('uncaughtException', (err) => {
  logCrash(`FATAL uncaughtException: ${err?.stack || err}`);
});
process.on('unhandledRejection', (err) => {
  logCrash(`FATAL unhandledRejection: ${err?.stack || err}`);
});

// Cap Chromium disk/media caches & V8 heap for lower desktop RAM footprint.
// (Background Suno engine sets backgroundThrottling: false per-window so main app can throttle normally in background.)
app.commandLine.appendSwitch('disk-cache-size', String(50 * 1024 * 1024));
app.commandLine.appendSwitch('media-cache-size', String(50 * 1024 * 1024));
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');

if (process.env.RUN_SCRIPT) {
  try {
    require(process.env.RUN_SCRIPT);
  } catch (err) {
    console.error('Failed to run RUN_SCRIPT:', err);
  }
  return;
}

// CRITICAL: Ensure app name is unified to PascalCase 'AuraSound' so userData is consistently C:\Users\<User>\AppData\Roaming\AuraSound
try {
  app.setName('AuraSound');
  const userDataDir = path.join(app.getPath('userData'), 'data');
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }
  process.env.AURASOUND_DATA_DIR = userDataDir;
} catch (e) {
  console.warn('Could not set AURASOUND_DATA_DIR in electron:', e);
}

// Load authentic in-app Suno generator globally before server starts
try {
  require('./electron-suno-generator');
  console.log('[Electron Main] Loaded electron-suno-generator successfully!');
} catch (e) {
  console.warn('[Electron Main] Could not load electron-suno-generator:', e);
}

let mainWindow = null;
global.getMainWindow = () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null);
let sunoLoginWin = null;
let dynamicIslandWindow = null;
let dynamicIslandDestroyTimer = null;
const DYNAMIC_ISLAND_IDLE_DESTROY_MS = 45 * 1000;
let lastDynamicIslandState = null;
let activeServerPort = DEFAULT_PORT;
let internalServerStarted = false;

function getLocalBaseUrl() {
  return `http://localhost:${activeServerPort}`;
}

const ISLAND_WIDTH = 560;
const ISLAND_HEIGHT = 290;

function getDynamicIslandConfigPath() {
  try {
    return path.join(app.getPath('userData'), 'dynamic-island-config.json');
  } catch (e) {
    return path.join(__dirname, 'dynamic-island-config.json');
  }
}

function readDynamicIslandEnabled() {
  try {
    const cfgPath = getDynamicIslandConfigPath();
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (typeof parsed.enabled === 'boolean') return parsed.enabled;
    }
  } catch (e) {}
  return true;
}

function writeDynamicIslandEnabled(enabled) {
  try {
    const cfgPath = getDynamicIslandConfigPath();
    fs.writeFileSync(cfgPath, JSON.stringify({ enabled: Boolean(enabled) }, null, 2));
  } catch (e) {}
}

function positionDynamicIslandWindow() {
  if (!dynamicIslandWindow || dynamicIslandWindow.isDestroyed()) return;
  try {
    const primary = screen.getPrimaryDisplay();
    const bounds = primary.bounds || primary.workArea;
    const x = Math.round(bounds.x + (bounds.width - ISLAND_WIDTH) / 2);
    const y = Math.round(bounds.y + 6);
    dynamicIslandWindow.setBounds({ x, y, width: ISLAND_WIDTH, height: ISLAND_HEIGHT });
  } catch (e) {}
}

function createDynamicIslandWindow() {
  if (dynamicIslandWindow && !dynamicIslandWindow.isDestroyed()) {
    return dynamicIslandWindow;
  }

  const primary = screen.getPrimaryDisplay();
  const bounds = primary.bounds || primary.workArea;
  const x = Math.round(bounds.x + (bounds.width - ISLAND_WIDTH) / 2);
  const y = Math.round(bounds.y + 6);

  dynamicIslandWindow = new BrowserWindow({
    width: ISLAND_WIDTH,
    height: ISLAND_HEIGHT,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    }
  });

  dynamicIslandWindow.setMenuBarVisibility(false);
  if (typeof dynamicIslandWindow.removeMenu === 'function') {
    dynamicIslandWindow.removeMenu();
  }
  try {
    dynamicIslandWindow.setAlwaysOnTop(true, 'screen-saver');
    dynamicIslandWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    dynamicIslandWindow.setIgnoreMouseEvents(false);
  } catch (e) {}

  dynamicIslandWindow.loadURL(`${getLocalBaseUrl()}/dynamic-island.html`).catch((err) => {
    console.warn('[DynamicIsland] Failed to load overlay URL:', err?.message || err);
  });

  dynamicIslandWindow.webContents.on('did-finish-load', () => {
    if (lastDynamicIslandState && dynamicIslandWindow && !dynamicIslandWindow.isDestroyed()) {
      dynamicIslandWindow.webContents.send('dynamic-island-state', lastDynamicIslandState);
    }
    const shouldShowNow = readDynamicIslandEnabled() && isMainWindowMinimizedOrHidden();
    if (shouldShowNow && dynamicIslandWindow && !dynamicIslandWindow.isDestroyed()) {
      positionDynamicIslandWindow();
      dynamicIslandWindow.showInactive();
    }
  });

  dynamicIslandWindow.on('closed', () => {
    dynamicIslandWindow = null;
  });

  return dynamicIslandWindow;
}

function isMainWindowMinimizedOrHidden() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  return mainWindow.isMinimized() || !mainWindow.isVisible();
}

function cancelDynamicIslandDestroyTimer() {
  if (dynamicIslandDestroyTimer) {
    clearTimeout(dynamicIslandDestroyTimer);
    dynamicIslandDestroyTimer = null;
  }
}

function destroyDynamicIslandWindow() {
  cancelDynamicIslandDestroyTimer();
  if (dynamicIslandWindow && !dynamicIslandWindow.isDestroyed()) {
    try {
      dynamicIslandWindow.setIgnoreMouseEvents(false);
    } catch (e) {}
    dynamicIslandWindow.destroy();
  }
  dynamicIslandWindow = null;
}

function showDynamicIslandOverlay() {
  if (!readDynamicIslandEnabled()) return;
  cancelDynamicIslandDestroyTimer();
  const win = createDynamicIslandWindow();
  positionDynamicIslandWindow();
  if (win && !win.isDestroyed()) {
    try {
      win.setIgnoreMouseEvents(true, { forward: true });
    } catch (e) {}
    win.showInactive();
    if (lastDynamicIslandState) {
      win.webContents.send('dynamic-island-state', lastDynamicIslandState);
    }
  }
}

function hideDynamicIslandOverlay(immediateDestroy = false) {
  if (dynamicIslandWindow && !dynamicIslandWindow.isDestroyed()) {
    // Release WH_MOUSE_LL forwarding hook immediately so Windows mouse cursor never stutters
    try {
      dynamicIslandWindow.setIgnoreMouseEvents(false);
    } catch (e) {}
    if (dynamicIslandWindow.isVisible()) {
      dynamicIslandWindow.hide();
    }
    if (immediateDestroy) {
      destroyDynamicIslandWindow();
    } else {
      cancelDynamicIslandDestroyTimer();
      dynamicIslandDestroyTimer = setTimeout(() => {
        dynamicIslandDestroyTimer = null;
        if (dynamicIslandWindow && !dynamicIslandWindow.isDestroyed() && !dynamicIslandWindow.isVisible()) {
          destroyDynamicIslandWindow();
        }
      }, DYNAMIC_ISLAND_IDLE_DESTROY_MS);
    }
  } else {
    cancelDynamicIslandDestroyTimer();
  }
}

function setDynamicIslandVisible(enabled) {
  writeDynamicIslandEnabled(enabled);
  if (enabled) {
    if (isMainWindowMinimizedOrHidden()) {
      showDynamicIslandOverlay();
    } else {
      hideDynamicIslandOverlay();
    }
  } else {
    hideDynamicIslandOverlay(true);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dynamic-island-visibility-changed', Boolean(enabled));
  }
  return Boolean(enabled);
}

// Ensure local server is running (prefers default port 3000, falls back to 41300+ if occupied by another app)
async function ensureServerRunning() {
  if (internalServerStarted) {
    return activeServerPort;
  }

  const decision = await resolveDesktopPort();
  activeServerPort = decision.port;

  if (decision.port !== DEFAULT_PORT) {
    const msg = `Port ${DEFAULT_PORT} occupied by another app; falling back to port ${decision.port} (${decision.action}).`;
    logCrash(msg);
    console.log(`[Electron Main] ${msg}`);
  } else {
    const msg = `Resolved local server port ${decision.port} (${decision.action}).`;
    logCrash(msg);
    console.log(`[Electron Main] ${msg}`);
  }

  if (decision.action === 'reuse') {
    return activeServerPort;
  }

  try {
    process.env.PORT = String(decision.port);
    logCrash(`Requiring ./server on port ${decision.port}...`);
    const serverApp = require('./server');
    logCrash('./server required successfully!');

    if (serverApp && serverApp.serverReady) {
      await Promise.race([
        serverApp.serverReady,
        new Promise((resolve) => setTimeout(resolve, 3000))
      ]);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }

    internalServerStarted = true;
    return activeServerPort;
  } catch (err) {
    logCrash('Error starting internal server: ' + (err?.stack || err));
    console.error('Error starting internal server:', err);
    return null;
  }
}

async function createMainWindow() {
  logCrash('createMainWindow started. Calling ensureServerRunning...');
  await ensureServerRunning();
  logCrash('ensureServerRunning resolved. Creating BrowserWindow...');

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    title: 'AuraSound Music Hub',
    backgroundColor: '#070a12',
    icon: path.join(__dirname, 'public', 'icons', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    }
  });
  logCrash('mainWindow created successfully!');

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-maximized-changed', true);
    }
  });
  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-maximized-changed', false);
    }
  });

  // Auto-show Dynamic Island when AuraSound is minimized/hidden; auto-hide when opened/restored
  // Also notify renderer so visual/animation loops pause cleanly while hidden
  const sendBackgroundState = (isBg) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app-window-background', Boolean(isBg));
    }
  };
  mainWindow.on('minimize', () => {
    sendBackgroundState(true);
    showDynamicIslandOverlay();
  });
  mainWindow.on('hide', () => {
    sendBackgroundState(true);
    showDynamicIslandOverlay();
  });
  mainWindow.on('restore', () => {
    sendBackgroundState(false);
    hideDynamicIslandOverlay();
  });
  mainWindow.on('show', () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
      sendBackgroundState(false);
      hideDynamicIslandOverlay();
    }
  });
  mainWindow.on('focus', () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
      sendBackgroundState(false);
      hideDynamicIslandOverlay();
    }
  });

  // Clean User-Agent globally and on window so no service detects Electron/AuraSound
  try {
    const rawUa = mainWindow.webContents.getUserAgent();
    const cleanUa = rawUa.replace(/Electron\/[0-9.]+\s*/i, '').replace(/AuraSound\/[0-9.]+\s*/i, '');
    mainWindow.webContents.setUserAgent(cleanUa);
  } catch (e) {}

  const LOCAL_URL = getLocalBaseUrl();

  // Load native local server for direct low-latency audio streaming & Web Audio DSP processing
  mainWindow.loadURL(LOCAL_URL).catch((err) => {
    console.error('Failed to load local server in Electron window:', err);
  });

  // Log any renderer console messages and load failures for debugging
  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    console.log(`[Renderer Console] ${message} (${sourceId}:${line})`);
  });
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.warn(`[Renderer Load Error] Failed to load ${validatedURL}: ${errorCode} - ${errorDescription}. Retrying in 1.2s...`);
    if (validatedURL && (validatedURL.includes(`localhost:${activeServerPort}`) || validatedURL.includes(`127.0.0.1:${activeServerPort}`))) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(getLocalBaseUrl()).catch(() => {});
        }
      }, 1200);
    }
  });

  // Handle any popup windows cleanly in Electron (prevent blank white windows)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    console.log(`[WindowOpenHandler] Blocked child window for: ${url}`);
    if (url.startsWith('http:') || url.startsWith('https:')) {
      const { shell } = require('electron');
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Enable F5 and Ctrl+R reload shortcuts
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      mainWindow.reload();
    }
  });

  // Remove default menu bar for sleek modern desktop look
  mainWindow.setMenuBarVisibility(false);
  if (typeof mainWindow.removeMenu === 'function') {
    mainWindow.removeMenu();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    cancelDynamicIslandDestroyTimer();
    if (dynamicIslandWindow && !dynamicIslandWindow.isDestroyed()) {
      dynamicIslandWindow.destroy();
      dynamicIslandWindow = null;
    }
    if (typeof global.destroyWarmSunoEngine === 'function') {
      global.destroyWarmSunoEngine();
    }
    app.quit();
  });

  // Dynamic Island overlay is created lazily on minimize/hide so no WH_MOUSE_LL hook runs while mainWindow is active
  try {
    screen.on('display-metrics-changed', positionDynamicIslandWindow);
    screen.on('display-added', positionDynamicIslandWindow);
    screen.on('display-removed', positionDynamicIslandWindow);
  } catch (e) {}

  // Check for updates if electron-updater is installed and running in packaged .exe
  if (app.isPackaged) {
    try {
      const { autoUpdater } = require('electron-updater');
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;

      autoUpdater.on('error', (err) => {
        console.warn('[AutoUpdater] Update check ignored:', err?.message || err);
      });

      autoUpdater.on('update-available', (info) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update-available', info);
      });

      autoUpdater.on('update-downloaded', (info) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update-downloaded', info);
      });

      // Quietly check for updates in background
      setTimeout(() => {
        autoUpdater.checkForUpdatesAndNotify().catch(() => {});
      }, 4000);
    } catch (e) {
      console.warn('[AutoUpdater] Init failed:', e?.message || e);
    }
  }
}

const FIREFOX_DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0';

function getCleanNativeUserAgent() {
  try {
    if (session && session.defaultSession) {
      const rawUa = session.defaultSession.getUserAgent() || '';
      const cleaned = rawUa
        .replace(/\s*Electron\/[^\s]+/gi, '')
        .replace(/\s*AuraSound\/[^\s]+/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (cleaned) return cleaned;
    }
  } catch (e) {}
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome || '134.0.0.0'} Safari/537.36`;
}
global.getCleanNativeUserAgent = getCleanNativeUserAgent;

// IPC: Custom Frameless Window Controls (Minimize, Maximize/Restore, Close)
ipcMain.on('window-minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});

ipcMain.on('window-maximize-toggle', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  }
});

ipcMain.on('window-close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

ipcMain.handle('window-is-maximized', () => {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized());
});

// IPC: Desktop Dynamic Island Overlay
ipcMain.on('dynamic-island-sync', (_event, state) => {
  lastDynamicIslandState = state;
  if (dynamicIslandWindow && !dynamicIslandWindow.isDestroyed()) {
    dynamicIslandWindow.webContents.send('dynamic-island-state', state);
  }
});

ipcMain.on('dynamic-island-request-state', () => {
  if (lastDynamicIslandState && dynamicIslandWindow && !dynamicIslandWindow.isDestroyed()) {
    dynamicIslandWindow.webContents.send('dynamic-island-state', lastDynamicIslandState);
  }
});

ipcMain.on('dynamic-island-ignore-mouse', (_event, ignore) => {
  if (!dynamicIslandWindow || dynamicIslandWindow.isDestroyed()) return;
  try {
    if (ignore && dynamicIslandWindow.isVisible()) {
      dynamicIslandWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      dynamicIslandWindow.setIgnoreMouseEvents(false);
    }
  } catch (e) {}
});

ipcMain.on('dynamic-island-control-from-ui', (_event, payload) => {
  if (!payload || !payload.action) return;
  if (payload.action === 'hide') {
    hideDynamicIslandOverlay();
    return;
  }
  if (payload.action === 'focus-app') {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    hideDynamicIslandOverlay();
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dynamic-island-control', payload);
  }
});

ipcMain.handle('dynamic-island-toggle', () => {
  const nextEnabled = !readDynamicIslandEnabled();
  return setDynamicIslandVisible(nextEnabled);
});

ipcMain.handle('dynamic-island-get-enabled', () => {
  return readDynamicIslandEnabled();
});

// IPC: Automatic Suno Login Window & Token Extraction (In-App Google OAuth Anti-Block!)
ipcMain.handle('open-suno-login', async () => {
  if (sunoLoginWin && !sunoLoginWin.isDestroyed()) {
    sunoLoginWin.focus();
    return { status: 'already_open' };
  }

  const cleanNativeUa = getCleanNativeUserAgent();
  const sunoSession = session.fromPartition('persist:suno_auth_session');
  sunoSession.setUserAgent(cleanNativeUa);

  // Only disguise User-Agent on Google OAuth domains; keep Suno & Cloudflare 100% native so Sec-CH-UA matches!
  sunoSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const u = (details.url || '').toLowerCase();
    const isGoogle = u.includes('accounts.google.com') || u.includes('google.com/o/oauth2') || u.includes('googleusercontent.com');
    if (isGoogle) {
      details.requestHeaders['User-Agent'] = FIREFOX_DESKTOP_UA;
      delete details.requestHeaders['Sec-CH-UA'];
      delete details.requestHeaders['Sec-CH-UA-Mobile'];
      delete details.requestHeaders['Sec-CH-UA-Platform'];
      delete details.requestHeaders['sec-ch-ua'];
      delete details.requestHeaders['sec-ch-ua-mobile'];
      delete details.requestHeaders['sec-ch-ua-platform'];
    }
    callback({ cancel: false, requestHeaders: details.requestHeaders });
  });

  sunoLoginWin = new BrowserWindow({
    width: 960,
    height: 740,
    title: 'Login ke Akun Resmi Suno.com',
    parent: mainWindow,
    modal: true,
    backgroundColor: '#0a0d14',
    webPreferences: {
      session: sunoSession,
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  sunoLoginWin.webContents.setUserAgent(cleanNativeUa);

  sunoLoginWin.setMenuBarVisibility(false);
  if (typeof sunoLoginWin.removeMenu === 'function') {
    sunoLoginWin.removeMenu();
  }

  // Allow Google OAuth popup windows to function naturally without breaking window.opener
  const childWindows = new Set();
  sunoLoginWin.webContents.setWindowOpenHandler(({ url }) => {
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: sunoLoginWin,
        modal: false,
        backgroundColor: '#ffffff',
        autoHideMenuBar: true,
        webPreferences: {
          session: sunoSession,
          nodeIntegration: false,
          contextIsolation: true
        }
      }
    };
  });

  sunoLoginWin.webContents.on('did-create-window', (childWin) => {
    childWindows.add(childWin);
    childWin.setMenuBarVisibility(false);
    if (typeof childWin.removeMenu === 'function') {
      childWin.removeMenu();
    }
    childWin.webContents.setUserAgent(FIREFOX_DESKTOP_UA);
    childWin.webContents.on('will-navigate', (event, navUrl) => {
      const u = (navUrl || '').toLowerCase();
      if (u.includes('google.com') || u.includes('googleusercontent.com')) {
        childWin.webContents.setUserAgent(FIREFOX_DESKTOP_UA);
      } else {
        childWin.webContents.setUserAgent(cleanNativeUa);
      }
    });
    childWin.on('closed', () => {
      childWindows.delete(childWin);
    });
  });

  sunoLoginWin.loadURL('https://suno.com/me').catch(() => {});

  let tokenPoller = null;
  let tokenCaptured = false;

  tokenPoller = setInterval(async () => {
    if ((!sunoLoginWin || sunoLoginWin.isDestroyed()) && childWindows.size === 0) {
      clearInterval(tokenPoller);
      return;
    }

    try {
      let token = null;

      // 1. Directly query Electron in-memory cookies (instant & 100% reliable)
      try {
        const cookies = await sunoSession.cookies.get({});
        const sessCookie = cookies.find(c => c.name === '__session' || c.name.startsWith('__session'));
        if (sessCookie && sessCookie.value && sessCookie.value.length > 20) {
          token = sessCookie.value;
        }

        // 1b. If no direct __session, look for __client to exchange with Clerk auth endpoint
        if (!token) {
          const clientCookie = cookies.find(c => c.name === '__client' || c.name.startsWith('__client'));
          if (clientCookie && clientCookie.value && clientCookie.value.length > 20) {
            try {
              const axios = require('axios');
              for (const host of ['auth.suno.com', 'clerk.suno.com']) {
                try {
                  const res = await axios.get(`https://${host}/v1/client`, {
                    headers: {
                      'Cookie': `__client=${clientCookie.value}`,
                      'Origin': 'https://suno.com'
                    },
                    timeout: 3000
                  });
                  const session = res.data?.response?.sessions?.[0];
                  const jwt = session?.last_active_token?.jwt;
                  if (jwt && jwt.length > 20) {
                    token = jwt;
                    break;
                  }
                } catch (e) {}
              }
            } catch (e) {}
          }
        }
      } catch (e) {}

      // 2. Also check defaultSession cookies as fallback
      if (!token) {
        try {
          const cookies = await session.defaultSession.cookies.get({});
          const sessCookie = cookies.find(c => c.name === '__session' || c.name.startsWith('__session'));
          if (sessCookie && sessCookie.value && sessCookie.value.length > 20) {
            token = sessCookie.value;
          }
        } catch (e) {}
      }

      // 3. Fallback: Execute within Suno.com context on sunoLoginWin AND any child window
      if (!token) {
        const allTargets = [];
        if (sunoLoginWin && !sunoLoginWin.isDestroyed()) allTargets.push(sunoLoginWin);
        for (const cw of childWindows) {
          if (cw && !cw.isDestroyed()) allTargets.push(cw);
        }

        for (const win of allTargets) {
          try {
            const t = await win.webContents.executeJavaScript(`
              (async () => {
                try {
                  if (window.Clerk && window.Clerk.session) {
                    const tok = await window.Clerk.session.getToken();
                    if (tok && typeof tok === 'string' && tok.length > 20) {
                      return tok;
                    }
                  }
                  const match = document.cookie.match(/__session=([^;]+)/);
                  if (match && match[1] && match[1].length > 20) return match[1];
                } catch (e) {}
                return null;
              })()
            `);
            if (t && typeof t === 'string' && t.length > 20 && t.startsWith('eyJ')) {
              token = t;
              break;
            }
          } catch (e) {}
        }
      }

      if (token && !tokenCaptured) {
        tokenCaptured = true;
        clearInterval(tokenPoller);

        // Also save to sunoService config directly
        try {
          const sunoService = require('./suno-service');
          sunoService.saveConfig({
            suno_api_key: token,
            suno_provider: 'suno_official'
          });
          await sunoSession.cookies.flushStore().catch(() => {});
          // syncOfficialFeed removed
        } catch (e) {}

        // Send token to mainWindow to store in client state & server config
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('suno-token-captured', token);
        }

        // Pre-warm Suno engine with newly authenticated session
        if (typeof global.initWarmSunoEngine === 'function') {
          setTimeout(() => {
            global.initWarmSunoEngine({ forceReload: true }).catch(() => {});
          }, 800);
        }

        // Close all child popup windows & login window automatically!
        for (const cw of childWindows) {
          try {
            if (cw && !cw.isDestroyed()) cw.close();
          } catch (e) {}
        }
        childWindows.clear();

        if (sunoLoginWin && !sunoLoginWin.isDestroyed()) {
          sunoLoginWin.close();
        }
      }
    } catch (err) {
      // Ignore cross-origin transition errors while page loads
    }
  }, 1000);

    sunoLoginWin.on('closed', () => {
    if (tokenPoller) clearInterval(tokenPoller);
    sunoLoginWin = null;
  });

  return { status: 'opened' };
});

ipcMain.on('restart-app', () => {
  if (typeof global.destroyWarmSunoEngine === 'function') {
    global.destroyWarmSunoEngine();
  }
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.quitAndInstall(false, true);
  } catch (e) {
    app.relaunch();
    app.exit(0);
  }
});


global.clearSunoElectronSession = async () => {
  try {
    if (typeof global.destroyWarmSunoEngine === 'function') {
      global.destroyWarmSunoEngine();
    }
    const sunoSession = session.fromPartition('persist:suno_auth_session');
    await sunoSession.clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers']
    });
    await sunoSession.cookies.flushStore().catch(() => {});
    console.log('[Electron Main] Suno electron session cleared successfully.');
    return { success: true };
  } catch (err) {
    console.warn('[Electron Main] Error clearing Suno session:', err?.message || err);
    return { success: false, error: err?.message || err };
  }
};

ipcMain.handle('clear-suno-session', async () => {
  return await global.clearSunoElectronSession();
});

// On-demand Suno warm engine lifecycle driven by Suno Studio tab visibility (Create tab only)
ipcMain.on('suno-studio-active', async () => {
  try {
    const sunoSession = session.fromPartition('persist:suno_auth_session');
    const cookies = await sunoSession.cookies.get({});
    const hasSession = cookies.some(c =>
      c && (
        (c.name === '__session' && c.value && c.value.length > 20) ||
        (c.name === '__client' && c.value && c.value.length > 20) ||
        (c.name.startsWith('__client_uat') && c.value && c.value !== '0')
      )
    );
    if (hasSession && typeof global.initWarmSunoEngine === 'function') {
      global.initWarmSunoEngine().catch(() => {});
    }
  } catch (e) {}
});

ipcMain.on('suno-studio-inactive', () => {
  if (typeof global.scheduleWarmSunoIdleDestroy === 'function') {
    global.scheduleWarmSunoIdleDestroy(90 * 1000);
  }
});

// Desktop Offline Storage Folder Picker & Config IPC
function getOfflineConfigFilePath() {
  const baseDir = process.env.AURASOUND_DATA_DIR || path.join(app.getPath('userData'), 'data');
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
  return path.join(baseDir, 'offline-config.json');
}

function getDefaultOfflineFolder() {
  try {
    return path.join(app.getPath('music'), 'AuraSound Offline');
  } catch (e) {
    return path.join(os.homedir(), 'Music', 'AuraSound Offline');
  }
}

function readOfflineFolderState() {
  const defaultFolder = getDefaultOfflineFolder();
  let folder = defaultFolder;
  try {
    const cfgPath = getOfflineConfigFilePath();
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed.folder === 'string' && parsed.folder.trim().length > 0) {
        folder = parsed.folder.trim();
      }
    }
  } catch (e) {}
  return {
    folder,
    defaultFolder,
    isDefault: path.resolve(folder) === path.resolve(defaultFolder)
  };
}

function writeOfflineFolderState(folder) {
  const cfgPath = getOfflineConfigFilePath();
  fs.writeFileSync(cfgPath, JSON.stringify({ folder, updatedAt: Date.now() }, null, 2));
}

ipcMain.handle('offline-get-folder', async () => {
  return readOfflineFolderState();
});

ipcMain.handle('offline-select-folder', async () => {
  try {
    const current = readOfflineFolderState();
    const res = await dialog.showOpenDialog(mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined, {
      title: 'Pilih Folder Simpan Lagu Offline',
      defaultPath: fs.existsSync(current.folder) ? current.folder : current.defaultFolder,
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { ok: true, canceled: true, ...current };
    }
    const chosen = res.filePaths[0];
    fs.mkdirSync(chosen, { recursive: true });
    writeOfflineFolderState(chosen);
    return {
      ok: true,
      canceled: false,
      folder: chosen,
      defaultFolder: current.defaultFolder,
      isDefault: path.resolve(chosen) === path.resolve(current.defaultFolder)
    };
  } catch (err) {
    return { ok: false, canceled: false, error: err?.message || String(err), ...readOfflineFolderState() };
  }
});

ipcMain.handle('offline-reset-folder', async () => {
  const defaultFolder = getDefaultOfflineFolder();
  try {
    fs.mkdirSync(defaultFolder, { recursive: true });
    writeOfflineFolderState(defaultFolder);
  } catch (e) {}
  return { ok: true, folder: defaultFolder, defaultFolder, isDefault: true };
});

ipcMain.handle('offline-open-folder', async () => {
  try {
    const { folder } = readOfflineFolderState();
    fs.mkdirSync(folder, { recursive: true });
    const errMsg = await shell.openPath(folder);
    return { ok: !errMsg, error: errMsg || null, folder };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

global.getFreshSunoToken = async ({ allowWakeWarmEngine = false } = {}) => {
  try {
    const sunoSession = session.fromPartition('persist:suno_auth_session');
    const cookies = await sunoSession.cookies.get({});
    let token = null;

    const isJwtNonExpired = (jwt) => {
      if (!jwt || typeof jwt !== 'string' || jwt.length < 20) return false;
      try {
        const parts = jwt.split('.');
        if (parts.length >= 2) {
          const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
          const payload = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
          return Boolean(payload?.exp && (payload.exp - 10) > Date.now() / 1000);
        }
      } catch (e) {}
      return false;
    };

    const findValidSessionJwt = (cookieList) => {
      const candidates = cookieList
        .filter(c => c && (c.name === '__session' || c.name.startsWith('__session')) && c.value && c.value.length > 20)
        .sort((a, b) => (a.name === '__session' ? -1 : b.name === '__session' ? 1 : 0));
      for (const sc of candidates) {
        if (isJwtNonExpired(sc.value)) {
          return sc.value;
        }
      }
      return null;
    };

    token = findValidSessionJwt(cookies);

    // If warm engine is running, check if Clerk in page can provide a fresh token
    if (!token && typeof global.getWarmEngineSessionToken === 'function') {
      try {
        const warmTok = await global.getWarmEngineSessionToken();
        if (isJwtNonExpired(warmTok)) {
          token = warmTok;
          await sunoSession.cookies.set({
            url: 'https://suno.com',
            name: '__session',
            value: warmTok,
            domain: '.suno.com',
            path: '/',
            secure: true,
            httpOnly: false,
            sameSite: 'lax'
          }).catch(() => {});
          await sunoSession.cookies.flushStore().catch(() => {});
        }
      } catch (e) {}
    }

    const clientCookies = cookies.filter(c => c.name.startsWith('__client') || c.name.startsWith('__session'));
    const hasClerkClient = cookies.some(c => c.name === '__client' && c.value && c.value.length > 20) ||
      cookies.some(c => c.name.startsWith('__client_uat') && c.value && c.value !== '0');

    if (!token && hasClerkClient) {
      try {
        const axios = require('axios');
        const cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join('; ');
        const cleanUa = getCleanNativeUserAgent();
        for (const host of ['auth.suno.com', 'clerk.suno.com']) {
          try {
            const res = await axios.get(`https://${host}/v1/client`, {
              headers: {
                'Cookie': cookieHeader,
                'Origin': 'https://suno.com',
                'Referer': 'https://suno.com/',
                'User-Agent': cleanUa
              },
              timeout: 4500
            });
            const sess = res.data?.response?.sessions?.[0];
            let candidateJwt = sess?.last_active_token?.jwt;

            if (!isJwtNonExpired(candidateJwt) && sess?.id) {
              try {
                const tokRes = await axios.post(`https://${host}/v1/client/sessions/${sess.id}/tokens`, {}, {
                  headers: {
                    'Cookie': cookieHeader,
                    'Origin': 'https://suno.com',
                    'Referer': 'https://suno.com/',
                    'User-Agent': cleanUa
                  },
                  timeout: 4500
                });
                const minted = tokRes.data?.jwt || tokRes.data?.response?.jwt;
                if (isJwtNonExpired(minted)) {
                  candidateJwt = minted;
                }
              } catch (mintErr) {}
            }

            if (isJwtNonExpired(candidateJwt)) {
              token = candidateJwt;
              await sunoSession.cookies.set({
                url: 'https://suno.com',
                name: '__session',
                value: candidateJwt,
                domain: '.suno.com',
                path: '/',
                secure: true,
                httpOnly: false,
                sameSite: 'lax'
              });
              await sunoSession.cookies.flushStore().catch(() => {});
              break;
            }
          } catch (e) {}
        }
      } catch (e) {}
    }

    // If Clerk client cookies exist (user is logged in) but 60s __session JWT expired while app was closed,
    // only wake the silent warm engine when explicitly allowed (never on passive startup/background checks).
    if (allowWakeWarmEngine && !token && hasClerkClient && typeof global.initWarmSunoEngine === 'function') {
      try {
        await global.initWarmSunoEngine();
        if (typeof global.getWarmEngineSessionToken === 'function') {
          const warmTok = await global.getWarmEngineSessionToken();
          if (isJwtNonExpired(warmTok)) {
            token = warmTok;
          }
        }
        if (!token) {
          const refreshedCookies = await sunoSession.cookies.get({});
          token = findValidSessionJwt(refreshedCookies);
        }
      } catch (e) {}
    }

    if (token) {
      try {
        const sunoService = require('./suno-service');
        const cfg = sunoService.getConfig();
        if (!cfg.suno_api_key || cfg.suno_api_key !== token) {
          sunoService.saveConfig({
            suno_api_key: token,
            suno_provider: 'suno_official'
          });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('suno-token-captured', token);
          }
        }
      } catch (e) {}
      return token;
    }
    return null;
  } catch (err) {
    console.warn('[Electron Main] Error in getFreshSunoToken:', err?.message || err);
    return null;
  }
};

async function checkSunoSessionCookies() {
  // Lightweight cookie/HTTP check only — Suno warm engine boots on-demand when user opens Suno Studio
  await global.getFreshSunoToken({ allowWakeWarmEngine: false });
}

app.on('before-quit', () => {
  logCrash('app event: before-quit');
  if (typeof global.destroyWarmSunoEngine === 'function') {
    global.destroyWarmSunoEngine();
  }
});

app.whenReady().then(() => {
  logCrash('app.whenReady() event fired! Starting createMainWindow (Suno strictly on-demand)...');

  try {
    if (session && session.defaultSession) {
      const defaultUa = session.defaultSession.getUserAgent();
      const cleanUa = defaultUa.replace(/Electron\/[0-9.]+\s*/i, '').replace(/AuraSound\/[0-9.]+\s*/i, '');
      session.defaultSession.setUserAgent(cleanUa);
    }
  } catch (e) {}

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  logCrash('app event: window-all-closed');
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
