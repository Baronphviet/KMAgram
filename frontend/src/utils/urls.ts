import { getApiUrl } from '../api';

export function getApiOrigin(): string {
  const apiUrl = getApiUrl();
  if (apiUrl.startsWith('http://') || apiUrl.startsWith('https://')) {
    try {
      return new URL(apiUrl).origin;
    } catch {
      return 'http://localhost:8000';
    }
  }
  if (typeof window !== 'undefined' && window.location.protocol !== 'kmagram:') {
    return window.location.origin;
  }
  return 'http://localhost:8000';
}

export function isDesktopApp(): boolean {
  return (
    typeof window !== 'undefined' &&
    (Boolean(window.electronAPI?.isDesktop) || window.location.protocol === 'kmagram:')
  );
}

export function getPlatformVersionLabel(platform?: string, version?: string): string {
  const raw = (platform || (typeof window !== 'undefined' ? window.electronAPI?.platform : '') || '').toLowerCase();
  const osLabel = raw.includes('win') ? 'windows' : raw.includes('darwin') || raw.includes('mac') ? 'macos' : 'linux';
  const ver = (version || '1.0.1').replace(/^v/i, '');
  return `${osLabel}-v${ver}`;
}

export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  const apiOrigin = getApiOrigin();
  if (/^https?:\/\/(localhost|127\.0\.0\.1):8000\/uploads\//i.test(url)) {
    const pathPart = url.replace(/^https?:\/\/(localhost|127\.0\.0\.1):8000/i, '');
    if (isDesktopApp() || (typeof window !== 'undefined' && apiOrigin !== 'http://localhost:8000')) {
      return `${apiOrigin}${pathPart}`;
    }
    return url;
  }
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  if (url.startsWith('/uploads')) {
    if (isDesktopApp() || (typeof window !== 'undefined' && apiOrigin !== window.location.origin)) {
      return `${apiOrigin}${url}`;
    }
  }
  return url;
}

export function getPublicPostUrl(postId: string): string {
  if (isDesktopApp()) {
    const base = (import.meta.env.VITE_PUBLIC_WEB_URL || 'http://localhost:5173').replace(/\/+$/, '');
    return `${base}/posts/${postId}`;
  }
  return `${window.location.origin}/posts/${postId}`;
}

export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    if (window.electronAPI?.writeClipboard) {
      await window.electronAPI.writeClipboard(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', 'true');
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function openExternalLink(url: string): void {
  if (window.electronAPI?.openExternal) {
    window.electronAPI.openExternal(url).catch(() => undefined);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
