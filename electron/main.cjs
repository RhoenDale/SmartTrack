'use strict';

/**
 * SmartTrack — Electron Main Process
 *
 * Responsibilities:
 *  - Create and manage the BrowserWindow
 *  - Inject CORS / Origin headers for XAMPP API calls (file:// context)
 *  - System-tray icon with quick actions
 *  - IPC handlers for renderer queries (app info, XAMPP status, file dialogs)
 *  - Graceful crash recovery with user prompt
 *  - Dev-mode: load Vite dev server; production: load dist/index.html
 */

const {
  app,
  BrowserWindow,
  session,
  Menu,
  Tray,
  dialog,
  ipcMain,
  shell,
  nativeImage,
} = require('electron');
const fs   = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net  = require('node:net');
const { spawn, exec, execFileSync } = require('node:child_process');
const { getProcessMemoryInfo } = require('node:process');

// ─── Environment ──────────────────────────────────────────────────────────────
const DEV_SERVER_URL  = process.env.ELECTRON_START_URL || null;
const IS_DEV          = !!DEV_SERVER_URL;
const DIST_INDEX      = path.join(app.getAppPath(), 'dist', 'index.html');
const DIST_DIR        = path.dirname(DIST_INDEX);
const CAN_LOAD_DIST   = fs.existsSync(DIST_INDEX);
const ICON_PATH       = path.join(__dirname, '../build', process.platform === 'darwin' ? 'icon.png' : 'icon.ico');
const API_BASE        = process.env.SMARTTRACK_API_URL || 'http://127.0.0.1/SmartTrack/api';

// ─── State ────────────────────────────────────────────────────────────────────
let mainWindow  = null;
let tray        = null;
let isQuitting  = false;

// Track services/processes SmartTrack started for shutdown and fallback cleanup.
const startedServices = new Set();
const startedProcesses = [];

// ─── XAMPP auto-start ─────────────────────────────────────────────────────────
const DEFAULT_XAMPP_DIR = process.platform === 'win32'
  ? 'C:\\xampp1'
  : '/Applications/XAMPP/xamppfiles';
const XAMPP_DIR = process.env.SMARTTRACK_XAMPP_DIR || DEFAULT_XAMPP_DIR;

/**
 * Run a shell command and resolve with { code, stdout, stderr }.
 * Never rejects — errors are captured in `code` / `stderr`.
 */
function runCmd(cmd) {
  return new Promise((resolve) => {
    exec(cmd, { windowsHide: true }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

/** Returns true if the named Windows service is currently running. */
async function isServiceRunning(serviceName) {
  const { stdout } = await runCmd(`sc query "${serviceName}"`);
  return stdout.includes('RUNNING');
}

function isPortListening(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let settled = false;
    const finish = (isListening) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(isListening);
    };
    socket.setTimeout(1500);
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('timeout', () => finish(false));
  });
}

async function waitForPort(port, maxMs = 10000, intervalMs = 500) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    if (await isPortListening(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

async function isXamppMysqlRunning() {
  const pidFile = path.join(XAMPP_DIR, 'mysql', 'data', 'mysql.pid');
  if (!fs.existsSync(pidFile)) return false;

  const pid = Number.parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10);
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    log('Ignoring invalid XAMPP MySQL PID file.', pidFile);
    return false;
  }

  const { stdout } = await runCmd(`tasklist /FI "PID eq ${pid}" /NH`);
  return stdout.toLowerCase().includes('mysqld.exe');
}


/**
 * Probe the local API once. Returns true when it responds with db connected.
 */
function probeApi() {
  return new Promise((resolve) => {
    const req = http.get(`${API_BASE}/health`, { timeout: 3000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          resolve(res.statusCode === 200 && json?.database?.status === 'connected');
        } catch { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

/**
 * Wait up to `maxMs` for the API to become ready, polling every `intervalMs`.
 */
async function waitForApi(maxMs = 30000, intervalMs = 1500) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    if (await probeApi()) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

/**
 * Show a non-blocking splash message box while XAMPP services start.
 * Closes automatically when the returned `close()` is called.
 */
function showStartingSplash() {
  // We can't close a showMessageBox programmatically, so we use a minimal
  // BrowserWindow as a splash overlay instead.
  const splash = new BrowserWindow({
    width: 420,
    height: 180,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    center: true,
    backgroundColor: '#0f172a',
    icon: ICON_PATH,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    background: #0f172a; color: #f8fafc;
    display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    height: 100vh; gap: 16px; padding: 24px;
  }
  h2 { font-size: 17px; font-weight: 600; }
  p  { font-size: 13px; color: #94a3b8; text-align: center; }
  .spinner {
    width: 32px; height: 32px; border: 3px solid #334155;
    border-top-color: #f97316; border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
  <div class="spinner"></div>
  <h2>Starting SmartTrack…</h2>
  <p>Waiting for Apache &amp; MySQL to start.<br/>This only takes a moment.</p>
</body>
</html>`;

  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  splash.setMenu(null);
  return {
    close: () => { if (!splash.isDestroyed()) splash.close(); },
  };
}

/**
 * Start Apache independently. Tries the Windows service first,
 * then falls back to launching httpd.exe directly.
 */
async function ensureApacheRunning() {
  if (await isPortListening(80)) {
    log('Apache is already accepting connections on port 80.');
    return true;
  }

  // Try the Windows service (XAMPP installer registers "Apache2.4")
  for (const svcName of ['Apache2.4', 'Apache2', 'Apache']) {
    if (await isServiceRunning(svcName)) {
      log(`Apache service is running (${svcName}); waiting for port 80.`);
      const ready = await waitForPort(80);
      if (!ready) log(`Apache service (${svcName}) did not open port 80.`);
      return ready;
    }
    const { code } = await runCmd(`net start "${svcName}"`);
    if (code === 0) {
      log(`Apache service started (${svcName})`);
      startedServices.add(svcName);
      const ready = await waitForPort(80);
      if (!ready) log(`Apache service (${svcName}) did not open port 80.`);
      return ready;
    }
  }

  // Fallback: launch httpd.exe directly (portable XAMPP)
  const apacheDir = path.join(XAMPP_DIR, 'apache');
  const httpdPath = path.join(apacheDir, 'bin', 'httpd.exe');
  if (fs.existsSync(httpdPath)) {
    log('Launching httpd.exe directly');
    const child = spawn(
      httpdPath,
      ['-d', apacheDir, '-f', path.join(apacheDir, 'conf', 'httpd.conf')],
      { cwd: apacheDir, detached: true, windowsHide: true, stdio: 'ignore' }
    );
    child.once('error', (err) => log('Failed to launch Apache', err.message));
    child.once('exit', (code) => {
      if (code !== 0) log('Apache exited before becoming ready', { code });
    });
    child.unref();
    startedProcesses.push({ name: 'httpd', process: child, exe: httpdPath });
    const ready = await waitForPort(80);
    if (!ready) log('Apache did not open port 80 after launch.');
    return ready;
  }

  log('Could not start Apache — no service or httpd.exe found.');
  return false;
}

/**
 * Start MySQL independently. Tries the Windows service first,
 * then falls back to launching mysqld.exe directly.
 */
async function ensureMysqlRunning() {
  if (await isPortListening(3307)) {
    log('MySQL is already accepting connections on port 3307.');
    return true;
  }

  // Try the Windows service (XAMPP installer registers "mysql")
  for (const svcName of ['mysql', 'MySQL', 'MySQL80', 'MySQL57']) {
    if (await isServiceRunning(svcName)) {
      log(`MySQL service is running (${svcName}); waiting for port 3307.`);
      const ready = await waitForPort(3307);
      if (!ready) log(`MySQL service (${svcName}) did not open port 3307.`);
      return ready;
    }
    const { code } = await runCmd(`net start "${svcName}"`);
    if (code === 0) {
      log(`MySQL service started (${svcName})`);
      startedServices.add(svcName);
      const ready = await waitForPort(3307);
      if (!ready) log(`MySQL service (${svcName}) did not open port 3307.`);
      return ready;
    }
  }

  // Fallback: launch mysqld.exe directly (portable XAMPP)
  const mysqldPath = path.join(XAMPP_DIR, 'mysql', 'bin', 'mysqld.exe');
  if (fs.existsSync(mysqldPath)) {
    if (await isXamppMysqlRunning()) {
      log('The XAMPP MySQL PID is still running but port 3307 is not accepting connections; not starting a duplicate.');
      return false;
    }

    log('Launching mysqld.exe directly');
    const mysqlDir = path.join(XAMPP_DIR, 'mysql');
    const child = spawn(
      mysqldPath,
      ['--defaults-file=' + path.join(mysqlDir, 'bin', 'my.ini'), '--standalone'],
      { cwd: mysqlDir, detached: true, windowsHide: true, stdio: 'ignore' }
    );
    child.once('error', (err) => log('Failed to launch MySQL', err.message));
    child.once('exit', (code) => {
      if (code !== 0) log('MySQL exited before becoming ready', { code });
    });
    child.unref();
    startedProcesses.push({ name: 'mysqld', process: child, exe: mysqldPath });
    const ready = await waitForPort(3307);
    if (!ready) log('MySQL did not open port 3307 after launch.');
    return ready;
  }

  log('Could not start MySQL — no service or mysqld.exe found.');
  return false;
}

/**
 * Stop XAMPP Apache and MySQL before the app exits, including instances started externally.
 */
function stopXamppServices() {
  if (process.platform !== 'win32') return;

  log('Stopping XAMPP Apache and MySQL…');
  let apacheStopped = false;
  let mysqlStopped = false;

  // Stop Windows services (synchronous so they finish before app exits)
  for (const svcName of startedServices) {
    try {
      execFileSync('net', ['stop', svcName], { windowsHide: true, timeout: 15000, stdio: 'ignore' });
      log(`Service stopped: ${svcName}`);
      if (svcName.toLowerCase().includes('apache')) apacheStopped = true;
      if (svcName.toLowerCase().includes('mysql')) mysqlStopped = true;
    } catch (err) {
      log(`Failed to stop service "${svcName}"`, err.message);
    }
  }
  startedServices.clear();

  const apacheDir = path.join(XAMPP_DIR, 'apache');
  const httpdPath = path.join(apacheDir, 'bin', 'httpd.exe');
  if (!apacheStopped && fs.existsSync(httpdPath)) {
    try {
      execFileSync(httpdPath, ['-k', 'shutdown', '-f', path.join(apacheDir, 'conf', 'httpd.conf')],
        { windowsHide: true, timeout: 15000, stdio: 'ignore' });
      log('XAMPP Apache shut down.');
      apacheStopped = true;
    } catch (err) {
      log('Failed to shut down XAMPP Apache', err.message);
    }
  }

  const mysqlDir = path.join(XAMPP_DIR, 'mysql');
  const mysqladmin = path.join(mysqlDir, 'bin', 'mysqladmin.exe');
  if (!mysqlStopped && fs.existsSync(mysqladmin)) {
    try {
      execFileSync(mysqladmin, [
        '--defaults-file=' + path.join(mysqlDir, 'bin', 'my.ini'),
        '-u', 'root', 'shutdown',
      ], { windowsHide: true, timeout: 15000, stdio: 'ignore' });
      log('XAMPP MySQL shut down.');
      mysqlStopped = true;
    } catch (err) {
      log('Failed to shut down XAMPP MySQL', err.message);
    }
  }

  for (const entry of startedProcesses) {
    const stopped = entry.name === 'httpd' ? apacheStopped : mysqlStopped;
    if (stopped) continue;
    try {
      entry.process.kill();
      log(`${entry.name} process killed after graceful shutdown failed`);
    } catch (err) {
      log(`Failed to stop ${entry.name}`, err.message);
    }
  }
  startedProcesses.length = 0;
}

/**
 * Starts Apache and MySQL independently so one already-running service
 * does not block the other from starting.
 * Returns true if the API is ready, false otherwise.
 */
async function ensureXamppRunning() {
  // Quick check — if already fully running, skip everything.
  if (await probeApi()) {
    log('XAMPP API already reachable — skipping auto-start.');
    return true;
  }

  if (process.platform === 'darwin') {
    dialog.showMessageBoxSync({
      type: 'warning',
      title: 'SmartTrack — XAMPP Not Running',
      message: 'Could not connect to the local SmartTrack API.',
      detail: 'Open XAMPP Manager, start Apache and MySQL, and make sure the SmartTrack database is configured before signing in.',
      buttons: ['OK'],
    });
    return false;
  }

  log('API not reachable — attempting to start Apache and MySQL independently…');
  const splash = showStartingSplash();

  try {
    // Start both services independently (parallel) so MySQL already running
    // does not prevent Apache from being started, and vice-versa.
    await Promise.all([ensureApacheRunning(), ensureMysqlRunning()]);

    log('Waiting for API to become ready…');
    const ready = await waitForApi(35000, 1500);
    if (ready) {
      log('XAMPP API is ready.');
    } else {
      log('XAMPP API did not become ready in time.');
      dialog.showMessageBoxSync({
        type:    'warning',
        title:   'SmartTrack — Services Not Ready',
        message: 'Could not start Apache or MySQL automatically.',
        detail:  [
          'Check Apache: ' + path.join(XAMPP_DIR, 'apache', 'logs', 'error.log'),
          'Check MySQL: ' + path.join(XAMPP_DIR, 'mysql', 'data', 'mysql_error.log'),
          'If a server process is listed but its port is not ready, stop it from XAMPP Control Panel before retrying.',
        ].join('\n'),
        buttons: ['OK'],
      });
    }
    return ready;
  } finally {
    splash.close();
  }
}

// ─── Logging ──────────────────────────────────────────────────────────────────
function log(label, data) {
  const ts = new Date().toISOString().slice(11, 23); // HH:MM:SS.mmm
  if (data !== undefined) {
    console.log(`[${ts}] [SmartTrack] ${label}`, data);
  } else {
    console.log(`[${ts}] [SmartTrack] ${label}`);
  }
}

log('Starting', {
  devServerUrl: DEV_SERVER_URL || 'none',
  xamppDir: XAMPP_DIR,
  distIndexPath: DIST_INDEX,
  canLoadDist: CAN_LOAD_DIST,
  isDev: IS_DEV,
  electron: process.versions.electron,
  node: process.versions.node,
  platform: process.platform,
});

// ─── Chromium flags ───────────────────────────────────────────────────────────
// Allow the renderer (file:// origin) to reach the local XAMPP HTTP server.
app.commandLine.appendSwitch('disable-features', 'BlockInsecurePrivateNetworkRequests');
// Improve rendering smoothness
app.commandLine.appendSwitch('enable-features', 'WebRTCHideLocalIpsWithMdns');

// ─── Single-instance lock ─────────────────────────────────────────────────────
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  log('Another instance is already running — quitting.');
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  // Focus existing window when user tries to open a second instance
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

// ─── Session / CORS headers ───────────────────────────────────────────────────
function setupSession() {
  const ses = session.defaultSession;

  // Attach X-Requested-With without spoofing Origin so file:// CORS matches Laravel's response
  ses.webRequest.onBeforeSendHeaders(
    { urls: [`${API_BASE}/*`] },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      headers['X-Requested-With'] = 'XMLHttpRequest';
      callback({ requestHeaders: headers });
    }
  );

  // Log API errors to main-process stdout for easy debugging
  ses.webRequest.onErrorOccurred({ urls: [`${API_BASE}/*`] }, (details) => {
    log(`API error — ${details.url}`, details.error);
  });

  // Permissive CSP only in dev; tighter in production
  if (!IS_DEV) {
    ses.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self' http://localhost; " +
            "script-src 'self'; " +
            "style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' data: http://localhost; " +
            "connect-src 'self' http://localhost http://127.0.0.1;",
          ],
        },
      });
    });
  }
}

// ─── IPC handlers ─────────────────────────────────────────────────────────────
function registerIpcHandlers() {
  // General app information
  ipcMain.handle('get-app-info', async () => ({
    isDev:    IS_DEV,
    apiBase:  API_BASE,
    platform: process.platform,
    version:  app.getVersion(),
    electron: process.versions.electron,
    node:     process.versions.node,
  }));

  // Check whether XAMPP / the local API is reachable
  ipcMain.handle('check-xampp', async () => {
    return new Promise((resolve) => {
      const req = http.get(`${API_BASE}/health`, { timeout: 4000 }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            const json = JSON.parse(body);
            resolve({
              reachable: true,
              dbConnected: json?.database?.status === 'connected',
              raw: json,
            });
          } catch {
            resolve({ reachable: true, dbConnected: false, raw: null });
          }
        });
      });
      req.on('error', (err) => resolve({ reachable: false, dbConnected: false, error: err.message }));
      req.on('timeout', ()  => { req.destroy(); resolve({ reachable: false, dbConnected: false, error: 'timeout' }); });
    });
  });

  // Open a native Save-file dialog (e.g. CSV export)
  ipcMain.handle('dialog-save-file', async (_event, options = {}) => {
    if (!mainWindow) return null;
    const result = await dialog.showSaveDialog(mainWindow, {
      title:       options.title       || 'Save File',
      defaultPath: options.defaultPath || app.getPath('documents'),
      filters:     options.filters     || [{ name: 'All Files', extensions: ['*'] }],
    });
    return result.canceled ? null : result.filePath;
  });

  // Write data to a file path (for CSV exports triggered from renderer)
  ipcMain.handle('write-file', async (_event, { filePath, content }) => {
    if (!filePath || typeof content !== 'string') return { ok: false, error: 'Invalid arguments' };
    try {
      fs.writeFileSync(filePath, content, 'utf-8');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // Open a URL in the user's default browser
  ipcMain.handle('open-external', async (_event, url) => {
    if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
      await shell.openExternal(url);
    }
  });

  // Let renderer ask the main window to reload
  ipcMain.handle('reload-window', () => {
    mainWindow?.webContents.reload();
  });

  ipcMain.handle('toggle-full-screen', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      throw new Error('The SmartTrack window is unavailable.');
    }
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
    return mainWindow.isFullScreen();
  });
}

// ─── Application menu ─────────────────────────────────────────────────────────
function buildAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.webContents.reload(),
        },
        { type: 'separator' },
        {
          label: 'Exit',
          accelerator: 'Alt+F4',
          click: () => { isQuitting = true; app.quit(); },
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+Plus',
          click: () => {
            const wc = mainWindow?.webContents;
            if (wc) wc.setZoomFactor(Math.min(wc.getZoomFactor() + 0.1, 3));
          },
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => {
            const wc = mainWindow?.webContents;
            if (wc) wc.setZoomFactor(Math.max(wc.getZoomFactor() - 0.1, 0.3));
          },
        },
        {
          label: 'Reset Zoom',
          accelerator: 'CmdOrCtrl+0',
          click: () => mainWindow?.webContents.setZoomFactor(1),
        },
        { type: 'separator' },
        {
          label: 'Toggle Full Screen',
          accelerator: 'F11',
          click: () => {
            if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
          },
        },
        { type: 'separator' },
        {
          label: 'Developer Tools',
          accelerator: 'CmdOrCtrl+Shift+I',
          click: () => mainWindow?.webContents.toggleDevTools(),
        },
        { role: 'forceReload' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About SmartTrack',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type:    'info',
              title:   'About SmartTrack',
              message: 'SmartTrack — Pharmacy Inventory Management',
              detail:  [
                `Version: ${app.getVersion()}`,
                `Electron: ${process.versions.electron}`,
                `Node.js: ${process.versions.node}`,
                `Platform: ${process.platform}`,
              ].join('\n'),
              buttons: ['OK'],
            });
          },
        },
        {
          label: 'Check API Health',
          click: () => shell.openExternal(`${API_BASE}/health`),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ─── System tray ─────────────────────────────────────────────────────────────
function setupTray() {
  try {
    const sourceIcon = fs.existsSync(ICON_PATH)
      ? nativeImage.createFromPath(ICON_PATH)
      : nativeImage.createEmpty();
    const iconImg = sourceIcon.isEmpty()
      ? sourceIcon
      : sourceIcon.resize({ width: 16, height: 16 });

    tray = new Tray(iconImg);
    tray.setToolTip('SmartTrack — Pharmacy Inventory');

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Open SmartTrack',
        click: () => {
          if (mainWindow) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Reload',
        click: () => mainWindow?.webContents.reload(),
      },
      {
        label: 'Check API Health',
        click: () => shell.openExternal(`${API_BASE}/health`),
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => { isQuitting = true; app.quit(); },
      },
    ]);

    tray.setContextMenu(contextMenu);

    // Double-click tray icon restores the window
    tray.on('double-click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  } catch (err) {
    log('Tray setup failed (non-fatal)', err.message);
  }
}

// ─── Browser window ───────────────────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width:           1400,
    height:          900,
    minWidth:        1100,
    minHeight:       700,
    autoHideMenuBar: false,
    title:           'SmartTrack — Pharmacy Inventory Management',
    icon:            ICON_PATH,
    show:            false,  // shown after 'ready-to-show' to avoid white flash
    backgroundColor: '#0f172a', // matches app dark bg so splash is seamless
    webPreferences: {
      preload:          path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration:  false,
      sandbox:          false,
      webSecurity:      true,
    },
  });

  // Show only once content is ready (prevents white flash)
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (IS_DEV) mainWindow.webContents.openDevTools();
    log('Window ready and visible');
  });

  // Minimise to tray instead of closing, unless actually quitting
  mainWindow.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
      tray.displayBalloon?.({
        iconType: 'info',
        title:    'SmartTrack',
        content:  'SmartTrack is still running. Right-click the tray icon to quit.',
      });
    }
  });

  mainWindow.on('closed', () => { mainWindow = null; });

  // ── Load URL ────────────────────────────────────────────────────────────────
  if (DEV_SERVER_URL) {
    log('Loading dev server', DEV_SERVER_URL);
    mainWindow.loadURL(DEV_SERVER_URL);
  } else if (CAN_LOAD_DIST) {
    log('Loading built dist', DIST_INDEX);
    mainWindow.loadFile(DIST_INDEX);
  } else {
    log('No dist/ found — falling back to localhost:5173');
    mainWindow.loadURL('http://localhost:5173');
  }

  // ── Renderer diagnostics ────────────────────────────────────────────────────
  mainWindow.webContents.on('console-message', (_e, level, message) => {
    // Only surface warnings/errors to avoid verbose info spam
    if (level >= 2) log(`[Renderer] ${message}`);
  });

  // Auto-recover from renderer crashes
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    log('Renderer process gone', details);
    const choice = dialog.showMessageBoxSync({
      type:    'error',
      title:   'SmartTrack — Unexpected Error',
      message: 'The application encountered an error.',
      detail:  `Reason: ${details.reason}\n\nWould you like to reload?`,
      buttons: ['Reload', 'Quit'],
    });
    if (choice === 0) {
      mainWindow?.webContents.reload();
    } else {
      isQuitting = true;
      app.quit();
    }
  });

  // Prevent navigation away from the app origin
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const isAllowed =
      url.startsWith('http://localhost:5173') ||
      url.startsWith('file://') ||
      url.startsWith(API_BASE);
    if (!isAllowed) {
      e.preventDefault();
      shell.openExternal(url); // open external links in browser
    }
  });

  return mainWindow;
}

// ─── App lifecycle ────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  log('App ready');
  setupSession();
  registerIpcHandlers();
  buildAppMenu();

  // Auto-start XAMPP Apache + MySQL before showing the main window
  if (!IS_DEV) {
    await ensureXamppRunning();
  }

  createWindow();
  setupTray();

  app.on('activate', () => {
    // macOS: re-create window when dock icon is clicked
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else mainWindow?.show();
  });
});

app.on('window-all-closed', () => {
  // On macOS the app stays alive until explicitly quit
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
  stopXamppServices();
});

// ─── Global error handling ────────────────────────────────────────────────────
process.on('uncaughtException', (err) => {
  log('Uncaught exception', err);
  dialog.showErrorBoxSync?.('SmartTrack — Fatal Error', err.message);
});

process.on('unhandledRejection', (reason) => {
  log('Unhandled promise rejection', reason);
});

