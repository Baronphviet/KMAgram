const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  platform: process.platform,
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  writeClipboard: (text) => ipcRenderer.invoke('app:write-clipboard', text),
  setUnreadCount: (count) => ipcRenderer.invoke('app:set-unread-count', count),
  showNotification: (payload) => ipcRenderer.invoke('app:show-notification', payload),
  onNavigate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, route) => callback(route);
    ipcRenderer.on('desktop:navigate', handler);
    return () => ipcRenderer.removeListener('desktop:navigate', handler);
  },
});
