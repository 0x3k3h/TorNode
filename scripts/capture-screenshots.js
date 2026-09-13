// One-off script: renders each wizard/dashboard state of preview.html and
// captures a PNG per state, for README screenshots. Not shipped in the app.
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const OUT_DIR = path.join(__dirname, '..', 'assets', 'screenshots');
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

const STATES = [
  {
    name: '01-node-type',
    setup: `
      state.nodeType = 'bridge';
      state.nickname = 'midnight-relay';
      state.orPort = 9001;
      state.contactEmail = 'ops@hermeias.org';
      state.bandwidthRateKB = 1024;
      state.bandwidthBurstKB = 2048;
      state.torAvailable = true;
      state.platform = 'win32';
      setPill('relay stopped', 'stopped');
      renderWizard();
    `,
  },
  {
    name: '02-review',
    setup: `
      state.step = 'review';
      setPill('relay stopped', 'stopped');
      renderReview();
    `,
  },
  {
    name: '03-dashboard',
    setup: `
      state.step = 'dashboard';
      state.running = true;
      state.logLines = [
        'Sep 13 09:41:02.000 [notice] Tor 0.4.8.13 running on Windows 10\\n',
        'Sep 13 09:41:02.100 [notice] Read configuration file "torrc".\\n',
        'Sep 13 09:41:02.400 [notice] Opening OR listener on 0.0.0.0:9001\\n',
        'Sep 13 09:41:03.900 [notice] Bootstrapped 10% (conn_done): Connected to a relay\\n',
        'Sep 13 09:41:05.200 [notice] Bootstrapped 45% (handshake_done): Handshake with a relay done\\n',
        'Sep 13 09:41:07.800 [notice] Bootstrapped 80% (ap_conn_done): Connected to a relay\\n',
        'Sep 13 09:41:08.500 [notice] Bootstrapped 100% (done): Done\\n',
        'Sep 13 09:41:09.000 [notice] Self-testing indicates our ORPort is reachable from the outside.\\n',
        'Sep 13 09:41:09.050 [notice] Performing bandwidth self-test...done.\\n',
      ];
      setPill('relay running', 'running');
      renderDashboard();
      refreshTraffic();
    `,
  },
];

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1040,
    height: 760,
    show: true,
  });

  await win.loadFile(path.join(__dirname, 'preview.html'));
  await new Promise((r) => setTimeout(r, 500)); // let renderer.js's async init() settle first

  for (const s of STATES) {
    await win.webContents.executeJavaScript(s.setup);
    await new Promise((r) => setTimeout(r, 400));
    const contentHeight = await win.webContents.executeJavaScript(
      'Math.min(document.body.scrollHeight, 900)'
    );
    win.setContentSize(1040, contentHeight);
    await new Promise((r) => setTimeout(r, 250));
    let png = (await win.webContents.capturePage()).toPNG();
    if (!png.length) {
      // first capture after a resize can occasionally race the compositor — retry once
      await new Promise((r) => setTimeout(r, 400));
      png = (await win.webContents.capturePage()).toPNG();
    }
    fs.writeFileSync(path.join(OUT_DIR, `${s.name}.png`), png);
    console.log('captured', s.name, contentHeight, png.length, 'bytes');
  }

  app.quit();
});
