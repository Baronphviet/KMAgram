const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  platform: process.platform,
  isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  writeClipboard: (text) => ipcRenderer.invoke('app:write-clipboard', text),
  setUnreadCount: (count) => ipcRenderer.invoke('app:set-unread-count', count),
  showNotification: (payload) => ipcRenderer.invoke('app:show-notification', payload),
  checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('app:download-update'),
  installUpdate: () => ipcRenderer.invoke('app:install-update'),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:update-status', handler);
    return () => ipcRenderer.removeListener('desktop:update-status', handler);
  },
  onNavigate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, route) => callback(route);
    ipcRenderer.on('desktop:navigate', handler);
    return () => ipcRenderer.removeListener('desktop:navigate', handler);
  },
});
