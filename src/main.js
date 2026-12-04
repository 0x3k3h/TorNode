const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const torBinary = require('./torBinary');
const torProcess = require('./torProcess');
const torControl = require('./torControl');
const statsStore = require('./statsStore');
const lastConfigStore = require('./lastConfigStore');
const { buildTorrc, validateFamilyConfig } = require('./torrc');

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
  const validationErrors = validateFamilyConfig(opts);
  if (validationErrors.length) throw new Error(validationErrors.join('\n'));
  const torrc = buildTorrc(opts, torBinary.DATA_DIRECTORY, torBinary.LOG_PATH);
  fs.writeFileSync(torBinary.TORRC_PATH, torrc, 'utf8');
  if (!currentTorPath) currentTorPath = torBinary.systemTorPath();
  if (!currentTorPath) throw new Error('Tor binary not found; cannot verify configuration');
  await new Promise((resolve, reject) => {
    execFile(currentTorPath, ['-f', torBinary.TORRC_PATH, '--verify-config'], (err, stdout, stderr) => {
      if (err) {
        const output = String(stderr || stdout || err.message || err).trim();
        return reject(new Error(`Tor rejected the configuration:\n${output}`));
      }
      resolve();
    });
  });
  return { torrcPath: torBinary.TORRC_PATH, torrc };
});

ipcMain.handle('tor:lastConfig', async () => {
  return lastConfigStore.load(torBinary.DATA_DIR);
});

ipcMain.handle('tor:start', async (_e, opts) => {
ipcMain.handle('tor:generateFamilyKey', async () => {
  if (!currentTorPath) currentTorPath = torBinary.systemTorPath();
  if (!currentTorPath) throw new Error('Tor binary not found');
  torBinary.ensureDirs();
  const keyName = `tornode-family-${Date.now()}`;
  const generatedPath = path.join(torBinary.DATA_DIRECTORY, `${keyName}.secret_family_key`);
  const output = await new Promise((resolve, reject) => {
    execFile(currentTorPath, ['--keygen-family', keyName], { cwd: torBinary.DATA_DIRECTORY }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message || err).trim()));
      resolve(String(stdout));
    });
  });
  if (!fs.existsSync(generatedPath)) throw new Error('Tor did not create a family key.');
  fs.renameSync(generatedPath, path.join(torBinary.KEY_DIRECTORY, path.basename(generatedPath)));
  const match = output.match(/FamilyId\s+([^\s]+)/i);
  if (!match) throw new Error('Tor generated a family key but did not return its FamilyId.');
  return { familyId: match[1] };
});

ipcMain.handle('tor:importFamilyKey', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select your Tor family key',
    properties: ['openFile'],
    filters: [{ name: 'Tor family key', extensions: ['secret_family_key'] }],
  });
  if (res.canceled || !res.filePaths[0]) return { imported: false };
  const source = res.filePaths[0];
  if (!path.basename(source).endsWith('.secret_family_key')) {
    throw new Error('The selected file is not a Tor family key');
  }
  torBinary.ensureDirs();
  fs.copyFileSync(source, path.join(torBinary.KEY_DIRECTORY, path.basename(source)));
  return { imported: true };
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
});})
