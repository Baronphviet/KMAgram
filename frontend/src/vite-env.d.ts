/// <reference types="vite/client" />

declare module '*.css';

interface ElectronAPI {
  isDesktop: boolean;
  platform: string;
  getAppVersion: () => Promise<string>;
  openExternal: (url: string) => Promise<void>;
  writeClipboard: (text: string) => Promise<boolean>;
  showNotification: (payload: { title: string; body: string; route?: string }) => Promise<void>;
  setUnreadCount: (count: number) => Promise<void>;
  onNavigate: (callback: (route: string) => void) => () => void;
}

interface Window {
  electronAPI?: ElectronAPI;
}

