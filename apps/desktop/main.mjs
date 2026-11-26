import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, Notification, shell } from 'electron';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RUNTIME_DIR = path.join(os.homedir(), '.bangon-postprod-runtime');
const LOGS_DIR = path.join(RUNTIME_DIR, 'logs');
const CONFIG_PATH = path.join(RUNTIME_DIR, 'desktop-config.json');
const WINDOW_STATE_PATH = path.join(RUNTIME_DIR, 'desktop-window.json');
const DEFAULT_LOCAL_URL = 'http://127.0.0.1:4000';
const DEFAULT_REPO_CANDIDATES = [
  process.env.BANGON_REPO_DIR,
  '/Volumes/PortableSSD/Bang on post production',
  path.resolve(__dirname, '../..'),
].filter(Boolean);

fs.mkdirSync(LOGS_DIR, { recursive: true });

// Ensure single instance — clicking the Dock icon again focuses the live window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let settingsWindow = null;
let apiProc = null;
let workerProc = null;
let isQuitting = false;
let activeUrl = DEFAULT_LOCAL_URL;

function loadConfig() {
  let saved = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch {
    saved = {};
  }

  let repoDir = saved.repoDir || '';
  if (!repoDir || !isValidStudioRepo(repoDir)) {
    const found = DEFAULT_REPO_CANDIDATES.find((dir) => isValidStudioRepo(dir));
    if (found) repoDir = found;
  }

  return {
    serverMode: saved.serverMode === 'remote' ? 'remote' : 'local',
    repoDir: repoDir || '/Volumes/PortableSSD/Bang on post production',
    remoteUrl: typeof saved.remoteUrl === 'string' ? saved.remoteUrl.trim() : '',
  };
}

function saveConfig(partial) {
  const next = { ...loadConfig(), ...partial };
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function isValidStudioRepo(dir) {
  if (!dir) return false;
  try {
    return (
      fs.existsSync(path.join(dir, 'apps/api/src/server.ts')) &&
      fs.existsSync(path.join(dir, 'package.json'))
    );
  } catch {
    return false;
  }
}

function loadWindowState() {
  try {
    if (fs.existsSync(WINDOW_STATE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(WINDOW_STATE_PATH, 'utf8'));
      if (parsed && typeof parsed.width === 'number' && typeof parsed.height === 'number') {
        return {
          width: Math.max(1100, parsed.width),
          height: Math.max(720, parsed.height),
          x: typeof parsed.x === 'number' ? parsed.x : undefined,
          y: typeof parsed.y === 'number' ? parsed.y : undefined,
          maximized: Boolean(parsed.maximized),
        };
      }
    }
  } catch {
    // ignore corrupt state
  }
  return { width: 1440, height: 920, maximized: false };
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const maximized = win.isMaximized();
    const bounds = win.getNormalBounds();
    fs.writeFileSync(
      WINDOW_STATE_PATH,
      JSON.stringify({ ...bounds, maximized }, null, 2),
      'utf8'
    );
  } catch {
    // ignore
  }
}

/**
 * macOS GUI apps launched from Finder/Dock/Spotlight inherit a minimal PATH (/usr/bin:/bin).
 * Enrich PATH so node, ffmpeg, ffprobe, whisper-cli, llama-mtmd-cli, and yt-dlp all work seamlessly.
 */
function buildStudioEnv() {
  const extraPaths = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/local/sbin',
    path.join(os.homedir(), '.local/bin'),
  ];
  const existing = (process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin').split(':');
  const merged = Array.from(new Set([...extraPaths, ...existing])).filter(Boolean);
  return {
    ...process.env,
    PATH: merged.join(':'),
    PORT: '4000',
    HOST: '127.0.0.1',
  };
}

function findNodeBinary() {
  const candidates = ['/usr/local/bin/node', '/opt/homebrew/bin/node'];
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return 'node';
}

function findWorkerPython() {
  const candidates = [
    path.join(RUNTIME_DIR, 'venv/bin/python3'),
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    '/usr/bin/python3',
  ];
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return 'python3';
}

function isWorkerAlreadyRunning() {
  if (workerProc && !workerProc.killed && workerProc.exitCode === null) return true;
  if (process.platform === 'darwin' || process.platform === 'linux') {
    try {
      execFileSync('/usr/bin/pgrep', ['-f', 'python.*services/media-worker/worker\\.py'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

async function checkServerHealth(baseUrl, timeoutMs = 1500) {
  try {
    const clean = baseUrl.replace(/\/+$/, '');
    const res = await fetch(`${clean}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function sendStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:status', payload);
  }
}

function openLogStream(filename) {
  const logPath = path.join(LOGS_DIR, filename);
  return fs.createWriteStream(logPath, { flags: 'a' });
}

function stopManagedServices() {
  if (apiProc && !apiProc.killed) {
    try {
      apiProc.kill('SIGTERM');
    } catch {}
  }
  apiProc = null;

  if (workerProc && !workerProc.killed) {
    try {
      workerProc.kill('SIGTERM');
    } catch {}
  }
  workerProc = null;
}

function startLocalWorker(repoDir, env) {
  const workerScript = path.join(repoDir, 'services/media-worker/worker.py');
  if (!fs.existsSync(workerScript)) return;
  if (isWorkerAlreadyRunning()) return;

  const pyBin = findWorkerPython();
  const logStream = openLogStream('desktop-worker.log');
  logStream.write(`\n--- [${new Date().toISOString()}] Starting AI Clip Factory Worker (${pyBin}) ---\n`);

  const child = spawn(pyBin, [workerScript], {
    cwd: repoDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.pipe(logStream);
  child.stderr?.pipe(logStream);
  child.on('exit', (code) => {
    logStream.write(`--- Worker exited (code=${code}) ---\n`);
    if (workerProc === child) workerProc = null;
  });
  workerProc = child;
}

function startLocalApi(repoDir, env) {
  const nodeBin = findNodeBinary();
  const tsxCli = path.join(repoDir, 'node_modules/tsx/dist/cli.mjs');
  const serverEntry = path.join(repoDir, 'apps/api/src/server.ts');

  const logStream = openLogStream('desktop-api.log');
  logStream.write(`\n--- [${new Date().toISOString()}] Starting Bang On Studio API (${nodeBin}) ---\n`);

  const args = fs.existsSync(tsxCli) ? [tsxCli, serverEntry] : [serverEntry];
  const child = spawn(nodeBin, args, {
    cwd: repoDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrTail = '';
  child.stdout?.pipe(logStream);
  child.stderr?.on('data', (chunk) => {
    logStream.write(chunk);
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-800);
  });
  child.on('exit', (code) => {
    logStream.write(`--- API exited (code=${code}) ---\n`);
    if (apiProc === child) apiProc = null;
  });

  apiProc = child;
  return { child, getStderr: () => stderrTail };
}

async function bootStudio() {
  const cfg = loadConfig();

  if (mainWindow && !mainWindow.isDestroyed()) {
    const current = mainWindow.webContents.getURL();
    if (!current.endsWith('splash.html')) {
      await mainWindow.loadFile(path.join(__dirname, 'splash.html'));
    }
  }

  // Remote / NAS server mode
  if (cfg.serverMode === 'remote' && cfg.remoteUrl) {
    const target = cfg.remoteUrl.replace(/\/+$/, '');
    activeUrl = target;
    sendStatus({ message: `Connecting to ${target}…`, meta: `Remote Studio Server · ${target}` });
    const ok = await checkServerHealth(target, 5000);
    if (!ok) {
      sendStatus({
        message: 'Could not reach remote studio server',
        error: `No healthy response from ${target}/api/health. Check your VPN / network or switch back to Local mode via Studio → Connection Settings.`,
        meta: target,
      });
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(target);
    }
    return;
  }

  // Local studio mode
  activeUrl = DEFAULT_LOCAL_URL;
  sendStatus({ message: 'Checking Bang On Studio server…', meta: 'Local Studio Engine · http://127.0.0.1:4000' });

  const alreadyUp = await checkServerHealth(DEFAULT_LOCAL_URL, 1200);
  const env = buildStudioEnv();

  if (alreadyUp) {
    if (isValidStudioRepo(cfg.repoDir)) {
      startLocalWorker(cfg.repoDir, env);
    }
    sendStatus({ message: 'Opening Bang On Studio…' });
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(DEFAULT_LOCAL_URL);
    }
    return;
  }

  // Verify project folder is mounted & accessible (e.g. PortableSSD plugged in)
  if (!isValidStudioRepo(cfg.repoDir)) {
    sendStatus({
      message: 'Studio drive or project folder not found',
      error: `Expected Bang On Post-Production at:\n${cfg.repoDir}\n\nPlug in your PortableSSD (or click "Locate Studio Folder…" to choose where your studio project lives).`,
      meta: cfg.repoDir,
    });
    return;
  }

  sendStatus({ message: 'Starting local studio server & database…', meta: cfg.repoDir });
  const { child, getStderr } = startLocalApi(cfg.repoDir, env);

  sendStatus({ message: 'Starting AI Clip Factory & Whisper worker…', meta: cfg.repoDir });
  startLocalWorker(cfg.repoDir, env);

  const deadline = Date.now() + 28_000;
  while (Date.now() < deadline) {
    if (await checkServerHealth(DEFAULT_LOCAL_URL, 1000)) {
      sendStatus({ message: 'Studio ready — launching workspace…' });
      if (mainWindow && !mainWindow.isDestroyed()) {
        await mainWindow.loadURL(DEFAULT_LOCAL_URL);
      }
      return;
    }
    if (child.exitCode !== null) {
      const detail = getStderr().trim() || `API process exited early with code ${child.exitCode}.`;
      sendStatus({
        message: 'Studio API failed to start',
        error: `${detail}\n\nOpen Logs to inspect desktop-api.log.`,
        meta: cfg.repoDir,
      });
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  sendStatus({
    message: 'Studio startup timed out',
    error: 'The local API server did not respond on port 4000 within 28 seconds. Click Open Logs to see desktop-api.log.',
    meta: cfg.repoDir,
  });
}

function openSettingsSheet() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 480,
    height: 360,
    resizable: false,
    minimizable: false,
    maximizable: false,
    parent: mainWindow || undefined,
    modal: Boolean(mainWindow),
    backgroundColor: '#141415',
    title: 'Studio Connection Settings',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  settingsWindow.setMenuBarVisibility(false);
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about', label: 'About Bang On Studio' },
              { type: 'separator' },
              {
                label: 'Connection Settings…',
                accelerator: 'Cmd+,',
                click: () => openSettingsSheet(),
              },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide', label: 'Hide Bang On Studio' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit', label: 'Quit Bang On Studio' },
            ],
          },
        ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'Studio',
      submenu: [
        {
          label: 'Open Media / NAS Folder',
          accelerator: 'CmdOrCtrl+Shift+M',
          click: () => {
            const nasDir = path.join(RUNTIME_DIR, 'nas-root');
            fs.mkdirSync(nasDir, { recursive: true });
            shell.openPath(nasDir);
          },
        },
        {
          label: 'Open AI Renders Folder',
          click: () => {
            const rendersDir = path.join(RUNTIME_DIR, 'renders');
            fs.mkdirSync(rendersDir, { recursive: true });
            shell.openPath(rendersDir);
          },
        },
        {
          label: 'Open Desktop Logs',
          click: () => shell.openPath(LOGS_DIR),
        },
        { type: 'separator' },
        {
          label: 'Connection Settings (Local / NAS)…',
          click: () => openSettingsSheet(),
        },
        {
          label: 'Restart Local Services',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: async () => {
            stopManagedServices();
            await bootStudio();
          },
        },
        { type: 'separator' },
        {
          label: 'Open Current View in Web Browser',
          click: () => {
            const url = mainWindow?.webContents.getURL();
            shell.openExternal(url && url.startsWith('http') ? url : activeUrl);
          },
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }]
          : [{ role: 'close' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  nativeTheme.themeSource = 'dark';
  const state = loadWindowState();

  const win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#141415',
    title: 'Bang On Studio',
    icon: path.join(__dirname, 'assets/icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (state.maximized) win.maximize();

  win.once('ready-to-show', () => {
    win.show();
  });

  // Open external URLs (YouTube, GitHub, OAuth) in default macOS browser instead of hijacking Studio window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const targetOrigin = new URL(activeUrl).origin;
      try {
        if (new URL(url).origin !== targetOrigin) {
          shell.openExternal(url);
          return { action: 'deny' };
        }
      } catch {
        shell.openExternal(url);
        return { action: 'deny' };
      }
    }
    return { action: 'allow' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    try {
      const targetOrigin = new URL(activeUrl).origin;
      if (new URL(url).origin !== targetOrigin) {
        event.preventDefault();
        shell.openExternal(url);
      }
    } catch {
      // ignore malformed URL
    }
  });

  // Notify cleanly when raw footage / clip downloads finish
  win.webContents.session.on('will-download', (_event, item) => {
    const fileName = item.getFilename();
    item.once('done', (_e, downloadState) => {
      if (downloadState === 'completed' && Notification.isSupported()) {
        const n = new Notification({
          title: 'Download Complete',
          body: `${fileName} saved to Downloads`,
        });
        n.on('click', () => {
          const savePath = item.getSavePath();
          if (savePath) shell.showItemInFolder(savePath);
        });
        n.show();
      }
    });
  });

  win.on('close', () => saveWindowState(win));
  win.on('closed', () => {
    mainWindow = null;
  });

  mainWindow = win;
  return win;
}

// IPC handlers for splash & settings screens
ipcMain.handle('desktop:get-config', () => loadConfig());
ipcMain.handle('desktop:save-config', async (_event, partial) => {
  const updated = saveConfig(partial);
  stopManagedServices();
  await bootStudio();
  return updated;
});
ipcMain.handle('desktop:choose-folder', async () => {
  const res = await dialog.showOpenDialog(settingsWindow || mainWindow || undefined, {
    title: 'Locate Bang On Post-Production Folder',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const chosen = res.filePaths[0];
  saveConfig({ repoDir: chosen, serverMode: 'local' });
  return chosen;
});
ipcMain.handle('desktop:retry-boot', async () => {
  await bootStudio();
});
ipcMain.handle('desktop:restart-services', async () => {
  stopManagedServices();
  await bootStudio();
});
ipcMain.handle('desktop:open-media-folder', () => {
  const nasDir = path.join(RUNTIME_DIR, 'nas-root');
  fs.mkdirSync(nasDir, { recursive: true });
  return shell.openPath(nasDir);
});
ipcMain.handle('desktop:open-logs-folder', () => shell.openPath(LOGS_DIR));
ipcMain.handle('desktop:open-in-browser', () => shell.openExternal(activeUrl));
ipcMain.handle('desktop:close-settings', () => {
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  app.setName('Bang On Studio');
  if (process.platform === 'darwin' && app.dock) {
    const iconPath = path.join(__dirname, 'assets/icon.png');
    if (fs.existsSync(iconPath)) app.dock.setIcon(iconPath);
  }
  buildAppMenu();
  createMainWindow();
  await bootStudio();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
      await bootStudio();
    } else if (mainWindow) {
      mainWindow.show();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  stopManagedServices();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isQuitting) {
    stopManagedServices();
    app.quit();
  }
});
