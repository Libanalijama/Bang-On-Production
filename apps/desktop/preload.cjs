const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bangOnDesktop', {
  isDesktop: true,
  platform: process.platform,
  getConfig: () => ipcRenderer.invoke('desktop:get-config'),
  saveConfig: (partial) => ipcRenderer.invoke('desktop:save-config', partial),
  chooseStudioFolder: () => ipcRenderer.invoke('desktop:choose-folder'),
  retryBoot: () => ipcRenderer.invoke('desktop:retry-boot'),
  restartServices: () => ipcRenderer.invoke('desktop:restart-services'),
  openMediaFolder: () => ipcRenderer.invoke('desktop:open-media-folder'),
  openLogsFolder: () => ipcRenderer.invoke('desktop:open-logs-folder'),
  openInBrowser: () => ipcRenderer.invoke('desktop:open-in-browser'),
  closeSettings: () => ipcRenderer.invoke('desktop:close-settings'),
  onStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:status', handler);
    return () => ipcRenderer.removeListener('desktop:status', handler);
  },
});
