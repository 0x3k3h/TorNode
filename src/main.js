const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const torBinary = require('./torBinary');
const torProcess = require('./torProcess');
const torControl = require('./torControl');
const statsStore = require('./statsStore');
const lastConfigStore = require('./lastConfigStore');
const { buildTorrc } = require('./torrc');

let mainWindow;
let currentTorPath = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  torBinary.ensureDirs();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  torProcess.stop();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => torProcess.stop());

ipcMain.handle('tor:checkAvailable', async () => {
  currentTorPath = torBinary.systemTorPath();
  if (!currentTorPath) return { available: false };
  try {
    const version = await torBinary.checkVersion(currentTorPath);
    return { available: true, version, path: currentTorPath };
  } catch (e) {
    return { available: false, error: String(e) };
  }
});

ipcMain.handle('tor:fetchWindowsBinary', async (event) => {
  if (process.platform !== 'win32') throw new Error('Only supported on Windows');
  const p = await torBinary.fetchWindowsTor((progress) => {
    event.sender.send('tor:fetchProgress', progress);
  });
  currentTorPath = p;
  return { path: p };
});

ipcMain.handle('tor:generateConfig', async (_e, opts) => {
  const torrc = buildTorrc(opts, torBinary.DATA_DIRECTORY, torBinary.LOG_PATH);
  fs.writeFileSync(torBinary.TORRC_PATH, torrc, 'utf8');
  return { torrcPath: torBinary.TORRC_PATH, torrc };
});

ipcMain.handle('tor:lastConfig', async () => {
  return lastConfigStore.load(torBinary.DATA_DIR);
});

ipcMain.handle('tor:start', async (_e, opts) => {
  if (!currentTorPath) currentTorPath = torBinary.systemTorPath();
  if (!currentTorPath) throw new Error('Tor binary not found');
  if (!fs.existsSync(torBinary.TORRC_PATH)) throw new Error('No torrc generated yet');
  torProcess.onLog((line) => {
    if (mainWindow) mainWindow.webContents.send('tor:log', line);
  });
  torProcess.start(currentTorPath, torBinary.TORRC_PATH);
  // Give Tor a moment to reject an invalid configuration before remembering it.
  // A later Tor runtime failure should not erase the last known-good form values.
  if (opts) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (torProcess.isRunning()) lastConfigStore.save(torBinary.DATA_DIR, opts);
  }
  return { started: true };
});

ipcMain.handle('tor:stop', async () => {
  torProcess.stop();
  return { stopped: true };
});

ipcMain.handle('tor:status', async () => {
  return { running: torProcess.isRunning() };
});

ipcMain.handle('tor:platform', async () => {
  return { platform: process.platform };
});

ipcMain.handle('tor:trafficStats', async () => {
  const persisted = statsStore.load(torBinary.STATS_PATH);
  if (!torProcess.isRunning()) {
    return { live: false, lifetimeRead: persisted.lifetimeRead, lifetimeWritten: persisted.lifetimeWritten };
  }
  try {
    const { read, written } = await torControl.queryTraffic(torBinary.DATA_DIRECTORY);
    const updated = statsStore.accumulate(torBinary.STATS_PATH, read, written);
    return {
      live: true,
      sessionRead: read,
      sessionWritten: written,
      lifetimeRead: updated.lifetimeRead,
      lifetimeWritten: updated.lifetimeWritten,
    };
  } catch (e) {
    // Control port isn't up yet right after start, or briefly during restart — not an error state.
    return { live: false, lifetimeRead: persisted.lifetimeRead, lifetimeWritten: persisted.lifetimeWritten };
  }
});

ipcMain.handle('tor:locateManually', async () => {
  const filters =
    process.platform === 'win32' ? [{ name: 'tor.exe', extensions: ['exe'] }] : [{ name: 'tor', extensions: ['*'] }];
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Locate your tor executable',
    properties: ['openFile'],
    filters,
  });
  if (res.canceled || !res.filePaths[0]) return { path: null };
  const chosen = res.filePaths[0];
  try {
    const version = await torBinary.checkVersion(chosen);
    torBinary.saveManualPath(chosen);
    currentTorPath = chosen;
    return { path: chosen, version };
  } catch (e) {
    return { path: null, error: 'That file did not run as tor: ' + String(e.message || e) };
  }
});
