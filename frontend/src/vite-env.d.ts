/// <reference types="vite/client" />

declare module '*.css';

type DesktopUpdateStatus = {
  state: 'idle' | 'checking' | 'available' | 'portable-available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  releaseUrl?: string;
  releasePageUrl?: string;
  releaseNotes?: string;
  message?: string;
};

interface ElectronAPI {
  isDesktop: boolean;
  platform: string;
  isPortable?: boolean;
  getAppVersion: () => Promise<string>;
  openExternal: (url: string) => Promise<void>;
  writeClipboard: (text: string) => Promise<boolean>;
  showNotification: (payload: { title: string; body: string; route?: string }) => Promise<void>;
  setUnreadCount: (count: number) => Promise<void>;
  checkForUpdates: () => Promise<{ ok: boolean; state?: string; version?: string; error?: string }>;
  downloadUpdate: () => Promise<{ ok: boolean; error?: string }>;
  installUpdate: () => Promise<boolean>;
  onUpdateStatus: (callback: (payload: DesktopUpdateStatus) => void) => () => void;
  onNavigate: (callback: (route: string) => void) => () => void;
}

interface Window {
  electronAPI?: ElectronAPI;
}

