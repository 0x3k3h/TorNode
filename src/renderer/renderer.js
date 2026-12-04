const app = document.getElementById('app');
const statusPill = document.getElementById('statusPill');

const state = {
  step: 'loading', // loading | fetchBinary | wizard | review | dashboard
  nodeType: null,
  nickname: '',
  orPort: 9001,
  contactEmail: '',
  familyId: '',
  familyKeyReady: false,
  myFamily: '',
  bandwidthRateKB: 1024,
  bandwidthBurstKB: 2048,
  exitPolicy: '',
  exitConfirmed: false,
  platform: null,
  torAvailable: false,
  running: false,
  fetchProgress: 0,
  logLines: [],
  traffic: null, // { live, sessionRead, sessionWritten, lifetimeRead, lifetimeWritten }
  hasSavedConfig: false,
};

function setPill(text, cls) {
  statusPill.textContent = text;
  statusPill.className = 'pill ' + (cls || '');
}

function formatBytes(n) {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  return (n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
}

function validateFamilyConfigInput() {
  const errors = [];
  const familyIds = state.familyId.split(/[\s,]+/).filter(Boolean);
  const fingerprints = state.myFamily.split(/[\s,]+/).filter(Boolean);
  const familyIdPattern = /^[A-Za-z0-9+/]{43}=?$/;
  const fingerprintPattern = /^\$?[A-Fa-f0-9]{40}$/;
  if (familyIds.some((id) => !familyIdPattern.test(id))) {
    errors.push('FamilyId must be a 43-character base64 value.');
  }
  if (fingerprints.some((fingerprint) => !fingerprintPattern.test(fingerprint))) {
    errors.push('MyFamily fingerprints must be 40 hexadecimal characters, optionally prefixed with $.');
  }
  return errors;
}

function currentConfigOptions() {
  return {
    nodeType: state.nodeType,
    nickname: state.nickname,
    orPort: state.orPort,
    contactEmail: state.contactEmail,
    familyId: state.familyId,
    myFamily: state.myFamily,
    bandwidthRateKB: state.bandwidthRateKB,
    bandwidthBurstKB: state.bandwidthBurstKB,
    exitPolicy: state.exitPolicy,
  };
}

const STEPS = ['fetchBinary', 'wizard', 'review', 'dashboard'];
const STEP_LABELS = { fetchBinary: 'Setup', wizard: 'Node type', review: 'Review', dashboard: 'Live' };

function stepper(current) {
  const relevant = state.torAvailable ? STEPS.slice(1) : STEPS;
  return `<div class="stepper">${relevant
    .map((s, i) => {
      const idx = relevant.indexOf(current);
      const cls = s === current ? 'active' : i < idx ? 'done' : '';
      return `<div class="step ${cls}"><span class="dot">${i < idx ? '✓' : i + 1}</span>${STEP_LABELS[s]}</div>${
        i < relevant.length - 1 ? '<div class="step-line"></div>' : ''
      }`;
    })
    .join('')}</div>`;
}

function render() {
  if (state.step === 'loading') return renderLoading();
  if (state.step === 'fetchBinary') return renderFetchBinary();
  if (state.step === 'wizard') return renderWizard();
  if (state.step === 'review') return renderReview();
  if (state.step === 'dashboard') return renderDashboard();
}

function renderLoading() {
  app.innerHTML = `<p class="eyebrow">TorNode</p><div class="card">Checking for a local Tor installation…</div>`;
}

function renderFetchBinary() {
  const isWin = state.platform === 'win32';
  app.innerHTML = `
    ${stepper('fetchBinary')}
    <p class="eyebrow">Setup</p>
    <h1>Tor isn't installed yet</h1>
    <p class="lead">TorNode needs the Tor daemon to run a relay. ${
      isWin
        ? 'Click below to download the official Tor Expert Bundle directly from the Tor Project over HTTPS.'
        : `On ${state.platform}, install Tor via your package manager, then relaunch TorNode:`
    }</p>
    ${
      isWin
        ? `<div class="card">
            <p style="font-size:12px;color:#8fd6a2;margin-top:0;">Already have Tor or Tor Browser installed somewhere
            we didn't find automatically (a custom folder, a portable copy, etc.)? Point us straight at it instead.</p>
            <div class="actions" style="justify-content:flex-start;">
              <button id="locateBtn">Locate tor.exe manually</button>
            </div>
            <div style="border-top:1px solid var(--border);margin:16px 0;"></div>
            <p style="font-size:12px;color:#8fd6a2;">Or let TorNode download the official Tor Expert Bundle directly
            from the Tor Project over HTTPS:</p>
            <button class="primary" id="fetchBtn">Download &amp; install Tor</button>
            <div class="progress"><div id="progressBar"></div></div>
          </div>`
        : `<div class="card log" style="height:auto;">${
            state.platform === 'darwin'
              ? 'brew install tor'
              : 'sudo apt install tor obfs4proxy   # Debian/Ubuntu\nsudo dnf install tor          # Fedora'
          }</div><div class="actions"><button id="locateBtn">Locate tor manually</button><button class="primary" id="recheckBtn">I installed it — recheck</button></div>`
    }
  `;
  document.getElementById('locateBtn').onclick = async () => {
    const res = await window.torAPI.locateManually();
    if (res.error) return alert(res.error);
    if (!res.path) return; // cancelled
    state.torAvailable = true;
    state.step = 'wizard';
    render();
  };
  if (isWin) {
    document.getElementById('fetchBtn').onclick = async () => {
      document.getElementById('fetchBtn').disabled = true;
      try {
        await window.torAPI.fetchWindowsBinary();
        state.torAvailable = true;
        state.step = 'wizard';
        render();
      } catch (e) {
        alert('Download failed: ' + e.message);
        document.getElementById('fetchBtn').disabled = false;
      }
    };
  } else {
    document.getElementById('recheckBtn').onclick = async () => {
      const res = await window.torAPI.checkAvailable();
      if (res.available) {
        state.torAvailable = true;
        state.step = 'wizard';
        render();
      } else {
        alert('Still not found. Make sure `tor` is on your PATH.');
      }
    };
  }
}

const NODE_TYPES = [
  {
    id: 'bridge',
    title: 'Bridge',
    desc: 'Helps users in censored regions reach Tor. Not listed in the public relay directory. Lowest abuse/legal exposure — recommended default.',
  },
  {
    id: 'middle',
    title: 'Middle / Guard relay',
    desc: 'Adds capacity to the Tor network. Publicly listed, but never sends traffic to the open internet, so it carries very low abuse-complaint risk.',
  },
  {
    id: 'exit',
    title: 'Exit relay',
    desc: 'Sends traffic to its final internet destination. Provides the most value to the network, but you may receive abuse complaints or legal inquiries tied to your IP.',
    warn: 'Requires extra confirmation — understand the risks before choosing this.',
  },
];

function renderWizard() {
  app.innerHTML = `
    ${stepper('wizard')}
    <p class="eyebrow">Step 1</p>
    <h1>Choose your node type</h1>
    <p class="lead">You can change this later by re-running setup. All three help the Tor network; they differ in operator exposure.</p>
    <div class="options">
      ${NODE_TYPES.map(
        (t) => `
        <div class="option ${state.nodeType === t.id ? 'selected' : ''}" data-id="${t.id}">
          <h3>${t.title}</h3>
          <p>${t.desc}</p>
          ${t.warn ? `<span class="warn-tag">⚠ ${t.warn}</span>` : ''}
        </div>`
      ).join('')}
    </div>

    <div class="card" id="detailsCard" style="display:${state.nodeType ? 'block' : 'none'}">
      ${state.hasSavedConfig ? '<div class="notice">Loaded your last successfully started relay configuration. You can edit it before continuing.</div>' : ''}
      <label>Nickname (public, alphanumeric)</label>
      <input type="text" id="nickname" value="${state.nickname}" placeholder="MyRelay01" />
      <div id="nicknameError" class="field-error" role="alert" hidden></div>

      <div class="row">
        <div>
          <label>OR Port</label>
          <input type="number" id="orPort" value="${state.orPort}" />
        </div>
        <div>
          <label>Contact email (optional, shown to Tor directory ops)</label>
          <input type="text" id="contactEmail" value="${state.contactEmail}" placeholder="you@example.com" />
        </div>
      </div>

      <label>Happy Family (optional)</label>
      <input type="text" id="familyId" value="${state.familyId}" placeholder="FamilyId from Tor" />
      <div class="hint">Use the same FamilyId and secret family key on every relay you operate.</div>
      <div class="actions inline-actions">
        <button id="generateFamilyKeyBtn" type="button">Generate new family key</button>
        <button id="importFamilyKeyBtn" type="button">Import existing family key</button>
      </div>
      <div id="familyKeyStatus" class="hint">${state.familyKeyReady ? 'Family key installed.' : 'No family key installed.'}</div>
      <label>Legacy MyFamily fingerprints (optional)</label>
      <input type="text" id="myFamily" value="${state.myFamily}" placeholder="Only needed for older versions (before 0.4.9.2-alpha) of Tor clients" />
      <div class="hint">Optional compatibility with clients that do not understand Happy Family certificates.</div>
      <div id="familyConfigError" class="field-error" role="alert" hidden></div>

      <div class="row">
        <div>
          <label>Bandwidth rate (KB/s sustained)</label>
          <input type="number" id="rateKB" value="${state.bandwidthRateKB}" />
        </div>
        <div>
          <label>Bandwidth burst (KB/s)</label>
          <input type="number" id="burstKB" value="${state.bandwidthBurstKB}" />
        </div>
      </div>

      ${
        state.nodeType === 'exit'
          ? `<label>Exit policy (one rule per line — leave blank for a conservative default: HTTP/HTTPS only)</label>
             <textarea id="exitPolicy" placeholder="accept *:80\naccept *:443\nreject *:*">${state.exitPolicy}</textarea>
             <div class="notice legal">
               Exit relays route other people's traffic onto the open internet under your IP address.
               You may receive DMCA notices, abuse reports, or law-enforcement inquiries — none of which
               typically implicate you personally, but you should be prepared to respond to them, and check
               your local laws before proceeding. The Tor Project's exit-relay legal FAQ is worth reading first.
             </div>
             <label class="check-row" style="text-transform:none;font-weight:400;">
               <input type="checkbox" id="exitConfirm" ${state.exitConfirmed ? 'checked' : ''} />
               I understand the risks of running an exit relay and want to proceed.
             </label>`
          : ''
      }
    </div>

    <div class="actions">
      <button class="primary" id="nextBtn" ${state.nodeType ? '' : 'disabled'}>Review &amp; generate config</button>
    </div>
  `;

  document.querySelectorAll('.option').forEach((el) => {
    el.onclick = () => {
      state.nodeType = el.dataset.id;
      render();
    };
  });

  if (state.nodeType) {
    const nicknameInput = document.getElementById('nickname');
    const nicknameError = document.getElementById('nicknameError');
    const clearNicknameError = () => {
      nicknameError.hidden = true;
      nicknameError.textContent = '';
      nicknameInput.removeAttribute('aria-invalid');
    };
    nicknameInput.oninput = (e) => {
      state.nickname = e.target.value;
      if (state.nickname.trim()) clearNicknameError();
    };
    document.getElementById('orPort').oninput = (e) => (state.orPort = Number(e.target.value));
    document.getElementById('contactEmail').oninput = (e) => (state.contactEmail = e.target.value);
    const familyConfigError = document.getElementById('familyConfigError');
    const clearFamilyConfigError = () => {
      familyConfigError.hidden = true;
      familyConfigError.textContent = '';
    };
    document.getElementById('familyId').oninput = (e) => {
      state.familyId = e.target.value;
      clearFamilyConfigError();
    };
    document.getElementById('myFamily').oninput = (e) => {
      state.myFamily = e.target.value;
      clearFamilyConfigError();
    };
    document.getElementById('generateFamilyKeyBtn').onclick = async () => {
      try {
        const result = await window.torAPI.generateFamilyKey();
        state.familyId = result.familyId;
        state.familyKeyReady = true;
        render();
      } catch (e) {
        alert('Could not generate family key: ' + e.message);
      }
    };
    document.getElementById('importFamilyKeyBtn').onclick = async () => {
      try {
        const result = await window.torAPI.importFamilyKey();
        if (result.imported) {
          state.familyKeyReady = true;
          render();
        }
      } catch (e) {
        alert('Could not import family key: ' + e.message);
      }
    };
    document.getElementById('rateKB').oninput = (e) => (state.bandwidthRateKB = Number(e.target.value));
    document.getElementById('burstKB').oninput = (e) => (state.bandwidthBurstKB = Number(e.target.value));
    if (state.nodeType === 'exit') {
      document.getElementById('exitPolicy').oninput = (e) => (state.exitPolicy = e.target.value);
      document.getElementById('exitConfirm').onchange = (e) => (state.exitConfirmed = e.target.checked);
    }
    document.getElementById('nextBtn').onclick = () => {
      if (!state.nickname.trim()) {
        nicknameError.textContent = 'Please choose a nickname.';
        nicknameError.hidden = false;
        nicknameInput.setAttribute('aria-invalid', 'true');
        nicknameInput.focus();
        return;
      }
      const familyErrors = validateFamilyConfigInput();
      if (familyErrors.length) {
        familyConfigError.textContent = familyErrors.join(' ');
        familyConfigError.hidden = false;
        return;
      }
      if (state.nodeType === 'exit' && !state.exitConfirmed) {
        return alert('Please confirm you understand the exit-relay risks before continuing.');
      }
      state.step = 'review';
      render();
    };
  }
}

function renderReview() {
  app.innerHTML = `
    ${stepper('review')}
    <p class="eyebrow">Step 2</p>
    <h1>Review your setup</h1>
    <p class="lead">This becomes your <code>torrc</code>. Nothing starts until you confirm.</p>
    <div class="card">
      <div class="kv">
        <div class="k">Node type</div><div class="v">${state.nodeType}</div>
        <div class="k">Nickname</div><div class="v">${state.nickname}</div>
        <div class="k">OR Port</div><div class="v">${state.orPort}</div>
        <div class="k">Contact</div><div class="v">${state.contactEmail || '—'}</div>
        <div class="k">Family ID</div><div class="v">${state.familyId || '—'}</div>
        <div class="k">Legacy family</div><div class="v">${state.myFamily || '—'}</div>
        <div class="k">Bandwidth</div><div class="v">${state.bandwidthRateKB} KB/s sustained · ${state.bandwidthBurstKB} KB/s burst</div>
        ${state.nodeType === 'exit' ? `<div class="k">Exit policy</div><div class="v">${(state.exitPolicy || 'accept 80/443 only').replace(/\n/g, ', ')}</div>` : ''}
      </div>
    </div>
    <div class="actions">
      <button id="backBtn">Back</button>
      <button class="primary" id="launchBtn">Generate config &amp; start relay</button>
    </div>
  `;
  document.getElementById('backBtn').onclick = () => {
    state.step = 'wizard';
    render();
  };
  document.getElementById('launchBtn').onclick = async () => {
    try {
      await window.torAPI.generateConfig(currentConfigOptions());
      await window.torAPI.start(currentConfigOptions());
      state.running = true;
      state.step = 'dashboard';
      render();
    } catch (e) {
      alert(e.message || String(e));
    }
  };
}

function contribStatInner() {
  const t = state.traffic;
  if (!t) return `<div class="n">—</div><div class="l">Data contributed</div>`;
  const total = (t.lifetimeRead || 0) + (t.lifetimeWritten || 0);
  const sessionLine =
    t.live && (t.sessionRead || t.sessionWritten)
      ? `<div class="s">this session: ${formatBytes((t.sessionRead || 0) + (t.sessionWritten || 0))}</div>`
      : '';
  return `<div class="n">${formatBytes(total)}</div><div class="l">Data contributed</div>${sessionLine}`;
}

async function refreshTraffic() {
  try {
    state.traffic = await window.torAPI.trafficStats();
  } catch {
    return;
  }
  const el = document.getElementById('contribStat');
  if (el) el.innerHTML = contribStatInner();
}

function renderDashboard() {
  app.innerHTML = `
    ${stepper('dashboard')}
    <p class="eyebrow">${state.running ? 'Live' : 'Idle'}</p>
    <h1>Relay ${state.running ? 'running' : 'stopped'}</h1>
    <p class="lead"><b>${state.nickname}</b> · ${state.nodeType} · port ${state.orPort}</p>

    <div class="stat-grid">
      <div class="stat"><div class="n">${state.nodeType}</div><div class="l">Node type</div></div>
      <div class="stat"><div class="n">${state.orPort}</div><div class="l">OR Port</div></div>
      <div class="stat"><div class="n">${state.bandwidthRateKB}</div><div class="l">KB/s cap</div></div>
      <div class="stat" id="contribStat">${contribStatInner()}</div>
    </div>

    <div class="card">
      <div class="actions" style="justify-content:flex-start;margin-top:0;">
        <button class="${state.running ? 'danger' : 'primary'}" id="toggleBtn">${state.running ? 'Stop relay' : 'Start relay'}</button>
        <button id="reconfigBtn">Change configuration</button>
      </div>
      <label style="margin-top:20px;">Log output</label>
      <div class="log" id="logBox">${state.logLines.join('')}</div>
    </div>
  `;
  const logBox = document.getElementById('logBox');
  logBox.scrollTop = logBox.scrollHeight;

  document.getElementById('toggleBtn').onclick = async () => {
    if (state.running) {
      await window.torAPI.stop();
      state.running = false;
    } else {
      await window.torAPI.start();
      state.running = true;
    }
    render();
  };
  document.getElementById('reconfigBtn').onclick = async () => {
    if (state.running) {
      await window.torAPI.stop();
      state.running = false;
    }
    state.step = 'wizard';
    render();
  };
}

window.torAPI.onLog((line) => {
  state.logLines.push(line);
  if (state.logLines.length > 500) state.logLines.shift();
  if (state.step === 'dashboard') {
    const logBox = document.getElementById('logBox');
    if (logBox) {
      logBox.textContent += line;
      logBox.scrollTop = logBox.scrollHeight;
    }
  }
});

window.torAPI.onFetchProgress((p) => {
  state.fetchProgress = p;
  const bar = document.getElementById('progressBar');
  if (bar) bar.style.width = Math.round(p * 100) + '%';
});

async function init() {
  const savedConfig = await window.torAPI.lastConfig();
  if (savedConfig) {
    Object.assign(state, {
      nodeType: savedConfig.nodeType || null,
      nickname: savedConfig.nickname || '',
      orPort: savedConfig.orPort || 9001,
      contactEmail: savedConfig.contactEmail || '',
      familyId: savedConfig.familyId || '',
      myFamily: savedConfig.myFamily || '',
      bandwidthRateKB: savedConfig.bandwidthRateKB || 1024,
      bandwidthBurstKB: savedConfig.bandwidthBurstKB || 2048,
      exitPolicy: savedConfig.exitPolicy || '',
      hasSavedConfig: true,
    });
  }
  const { platform } = await window.torAPI.platform();
  state.platform = platform;
  const res = await window.torAPI.checkAvailable();
  state.torAvailable = res.available;

  const statusRes = await window.torAPI.status();
  state.running = statusRes.running;

  if (!state.torAvailable) {
    state.step = 'fetchBinary';
  } else {
    state.step = state.running ? 'dashboard' : 'wizard';
  }
  render();

  if (state.step === 'dashboard') refreshTraffic();

  setInterval(async () => {
    const s = await window.torAPI.status();
    state.running = s.running;
    setPill(s.running ? 'relay running' : 'relay stopped', s.running ? 'running' : 'stopped');
    if (state.step === 'dashboard') refreshTraffic();
  }, 2000);
}

init();
