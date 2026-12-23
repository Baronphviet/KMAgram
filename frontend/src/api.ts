const DEFAULT_API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1').replace(/\/+$/, '');
export const API_URL_STORAGE_KEY = 'kmagram_api_url';

export function getDefaultApiUrl(): string {
  if (typeof window !== 'undefined' && !window.electronAPI?.isDesktop) {
    const host = window.location.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return '/api/v1';
    }
  }
  return DEFAULT_API_URL;
}

export function getApiUrl(): string {
  const fallback = getDefaultApiUrl();
  try {
    const saved = localStorage.getItem(API_URL_STORAGE_KEY)?.trim().replace(/\/+$/, '');
    return saved || fallback;
  } catch {
    return fallback;
  }
}

export function normalizeApiUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    return trimmed === '/api/v1' || trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
  }
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    const isLocalOrIp = /^(localhost|127\.0\.0\.1|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/|$)/i.test(candidate);
    candidate = `${isLocalOrIp ? 'http' : 'https'}://${candidate}`;
  }
  if (!candidate.toLowerCase().endsWith('/api/v1')) {
    candidate = `${candidate.replace(/\/+$/, '')}/api/v1`;
  }
  return candidate;
}

export function setApiUrl(url: string): string {
  const fallback = getDefaultApiUrl();
  const normalized = normalizeApiUrl(url);
  if (!normalized || normalized === fallback) {
    localStorage.removeItem(API_URL_STORAGE_KEY);
    return fallback;
  }
  localStorage.setItem(API_URL_STORAGE_KEY, normalized);
  return normalized;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type Options = RequestInit & { auth?: boolean };
let refreshInFlight: Promise<boolean> | null = null;

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  return request<T>(path, options, true);
}

async function request<T>(path: string, options: Options, canRefresh: boolean): Promise<T> {
  const baseUrl = getApiUrl();
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (options.auth !== false) {
    const token = localStorage.getItem('access_token');
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers });
  if ((response.status === 502 || response.status === 503 || response.status === 504) && path !== '/auth/login') {
    window.dispatchEvent(new CustomEvent('kma:maintenance', { detail: { status: response.status } }));
  }
  if (response.status === 401 && options.auth !== false && !path.includes('/auth/refresh')) {
    if (canRefresh && localStorage.getItem('refresh_token')) {
      if (!refreshInFlight) {
        refreshInFlight = (async () => {
          const refreshHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
          const refreshed = await fetch(`${baseUrl}/auth/refresh`, {
            method: 'POST', headers: refreshHeaders,
            body: JSON.stringify({ refresh_token: localStorage.getItem('refresh_token') }),
          });
          if (!refreshed.ok) return false;
          saveSession(await refreshed.json());
          return true;
        })().finally(() => { refreshInFlight = null; });
      }
      if (await refreshInFlight) return request<T>(path, options, false);
    }
    clearSession();
    window.location.href = '/auth';
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const detail = Array.isArray(body.detail)
      ? body.detail.map((item: { msg?: string }) => item.msg || '').filter(Boolean).join('; ')
      : typeof body.detail === 'string' ? body.detail : '';
    const errCode = response.headers.get('X-Error-Code') || undefined;
    throw new ApiError(detail || 'Có lỗi xảy ra. Vui lòng thử lại.', response.status, errCode);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

export function saveSession(data: { access_token: string; refresh_token: string; user: unknown }) {
  localStorage.setItem('access_token', data.access_token);
  localStorage.setItem('refresh_token', data.refresh_token);
  localStorage.setItem('user', JSON.stringify(data.user));
}

export function getWsUrl(path: string): string {
  const apiUrl = getApiUrl();
  if (apiUrl.startsWith('http://') || apiUrl.startsWith('https://')) {
    return apiUrl.replace(/^http/, 'ws') + path;
  }
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = typeof window !== 'undefined' ? window.location.host : 'localhost:5173';
  return `${proto}//${host}${apiUrl}${path}`;
}

export function clearSession() {
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  localStorage.removeItem('user');
}

