/// <reference types="vite/client" />

declare module '*.css';

interface ElectronAPI {
  isDesktop: boolean;
  platform: string;
  getAppVersion: () => Promise<string>;
  openExternal: (url: string) => Promise<void>;
}

interface Window {
  electronAPI?: ElectronAPI;
}

