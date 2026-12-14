const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('torAPI', {
  checkAvailable: () => ipcRenderer.invoke('tor:checkAvailable'),
  fetchWindowsBinary: () => ipcRenderer.invoke('tor:fetchWindowsBinary'),
  onFetchProgress: (cb) => ipcRenderer.on('tor:fetchProgress', (_e, p) => cb(p)),
  generateConfig: (opts) => ipcRenderer.invoke('tor:generateConfig', opts),
  lastConfig: () => ipcRenderer.invoke('tor:lastConfig'),
  start: (opts) => ipcRenderer.invoke('tor:start', opts),
  generateFamilyKey: () => ipcRenderer.invoke('tor:generateFamilyKey'),
  importFamilyKey: () => ipcRenderer.invoke('tor:importFamilyKey'),
  stop: () => ipcRenderer.invoke('tor:stop'),
  status: () => ipcRenderer.invoke('tor:status'),
  platform: () => ipcRenderer.invoke('tor:platform'),
  locateManually: () => ipcRenderer.invoke('tor:locateManually'),
  trafficStats: () => ipcRenderer.invoke('tor:trafficStats'),
  onLog: (cb) => ipcRenderer.on('tor:log', (_e, line) => cb(line)),
});
