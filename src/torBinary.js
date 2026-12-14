// Locates or fetches the platform Tor binary, and the app data dir for config/logs.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app } = require('electron');
const https = require('https');
const { execFile } = require('child_process');

const DATA_DIR = path.join(app.getPath('userData'), 'tor');
const BIN_DIR = path.join(DATA_DIR, 'bin');
const DATA_DIRECTORY = path.join(DATA_DIR, 'data');
const KEY_DIRECTORY = path.join(DATA_DIRECTORY, 'keys');
const TORRC_PATH = path.join(DATA_DIR, 'torrc');
const LOG_PATH = path.join(DATA_DIR, 'notices.log');
const STATS_PATH = path.join(DATA_DIR, 'stats.json');

function ensureDirs() {
  for (const d of [DATA_DIR, BIN_DIR, DATA_DIRECTORY, KEY_DIRECTORY]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
}

// Windows: we bundle nothing (no internet download of arbitrary binaries here without
// user consent) — instead we look for a system Tor install, and if absent, tell the
// user to run the fetch step which pulls the official Tor Expert Bundle over HTTPS
// from the Tor Project's own CDN, matching Tor Browser's own updater practice.
//
// A very common case: the user already has the Tor Browser bundle (not a standalone
// Tor Expert install), whose tor.exe lives several folders deep under wherever they
// unzipped it (Desktop, Downloads, ...). We search those common roots too, since a
// standalone Tor Browser's tor.exe works fine for running a relay.
function windowsSearchRoots() {
  const home = os.homedir();
  return [home, path.join(home, 'Desktop'), path.join(home, 'Downloads'), path.join(home, 'Documents')];
}

function findTorInTorBrowserFolders() {
  const relSuffixes = [
    ['Browser', 'TorBrowser', 'Tor', 'tor.exe'],
    ['TorBrowser', 'Tor', 'tor.exe'],
  ];
  for (const root of windowsSearchRoots()) {
    if (!fs.existsSync(root)) continue;
    let entries;
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !/tor\s*browser/i.test(entry.name)) continue;
      for (const suffix of relSuffixes) {
        const candidate = path.join(root, entry.name, ...suffix);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function systemTorPath() {
  const plat = process.platform;
  if (plat === 'win32') {
    const candidates = [
      path.join(BIN_DIR, 'tor', 'tor.exe'),
      'C:/Program Files/Tor/tor.exe',
      'C:/Program Files (x86)/Tor/tor.exe',
      'C:/Program Files/Tor Browser/Browser/TorBrowser/Tor/tor.exe',
      'C:/Program Files (x86)/Tor Browser/Browser/TorBrowser/Tor/tor.exe',
    ];
    const fixed = candidates.find((p) => fs.existsSync(p));
    if (fixed) return fixed;
    const saved = readSavedPath();
    if (saved && fs.existsSync(saved)) return saved;
    return findTorInTorBrowserFolders();
  }
  const candidates = ['/usr/bin/tor', '/usr/sbin/tor', '/opt/homebrew/bin/tor', '/usr/local/bin/tor'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const MANUAL_PATH_FILE = () => path.join(DATA_DIR, 'manual-tor-path.txt');

function readSavedPath() {
  try {
    return fs.readFileSync(MANUAL_PATH_FILE(), 'utf8').trim();
  } catch {
    return null;
  }
}

function saveManualPath(p) {
  ensureDirs();
  fs.writeFileSync(MANUAL_PATH_FILE(), p, 'utf8');
}

function isTorAvailable() {
  return !!systemTorPath();
}

const TOR_EXPERT_BUNDLE_WIN =
  'https://www.torproject.org/dist/torbrowser/16.0.3/tor-expert-bundle-windows-x86_64-16.0.3.tar.gz';

function download(url, destFile, onProgress) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(destFile);
    https
      .get(url, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          file.close();
          fs.unlinkSync(destFile);
          return resolve(download(res.headers.location, destFile, onProgress));
        }
        if (res.statusCode !== 200) {
          return reject(new Error(`Download failed: HTTP ${res.statusCode}`));
        }
        const total = parseInt(res.headers['content-length'] || '0', 10);
        let received = 0;
        res.on('data', (chunk) => {
          received += chunk.length;
          if (onProgress && total) onProgress(received / total);
        });
        res.pipe(file);
        file.on('finish', () => file.close(resolve));
      })
      .on('error', reject);
  });
}

async function fetchWindowsTor(onProgress) {
  ensureDirs();
  const tarPath = path.join(BIN_DIR, 'tor-bundle.tar.gz');
  await download(TOR_EXPERT_BUNDLE_WIN, tarPath, onProgress);
  const tar = require('tar');
  const destDir = path.join(BIN_DIR, 'tor');
  fs.mkdirSync(destDir, { recursive: true });
  await tar.x({ file: tarPath, cwd: destDir });
  fs.unlinkSync(tarPath);
  return systemTorPath();
}

function checkVersion(torPath) {
  return new Promise((resolve, reject) => {
    execFile(torPath, ['--version'], (err, stdout) => {
      if (err) return reject(err);
      resolve(stdout.trim());
    });
  });
}

module.exports = {
  DATA_DIR,
  BIN_DIR,
  DATA_DIRECTORY,
  KEY_DIRECTORY,
  TORRC_PATH,
  LOG_PATH,
  STATS_PATH,
  ensureDirs,
  systemTorPath,
  isTorAvailable,
  fetchWindowsTor,
  checkVersion,
  saveManualPath,
};
