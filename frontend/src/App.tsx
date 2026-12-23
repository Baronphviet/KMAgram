import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { api, clearSession } from './api';
import type { User } from './types';
import { AppShell } from './components/AppShell';
import { ConfirmProvider } from './components/ConfirmDialog';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import { UpdateBanner } from './components/UpdateBanner';
import { AuthPage } from './pages/AuthPage';
import { FeedPage } from './pages/FeedPage';
import { ProfilePage } from './pages/ProfilePage';
import { SearchPage } from './pages/SearchPage';
import { ActivityPage } from './pages/ActivityPage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminPage } from './pages/AdminPage';
import { ShortsPage } from './pages/ShortsPage';
import { PostPage } from './pages/PostPage';
import { DownloadPage } from './pages/DownloadPage';
import { MessagesPage } from './pages/MessagesPage';
import { TagPage } from './pages/TagPage';
import { EditProfilePage } from './pages/EditProfilePage';
import { getApiOrigin, getPlatformVersionLabel, isDesktopApp } from './utils/urls';

type AuthValue = { user: User | null; setUser: (user: User | null) => void; logout: () => Promise<void> };
const AuthContext = createContext<AuthValue | null>(null);
export const useAuth = () => useContext(AuthContext)!;

function Protected() {
  const { user } = useAuth();
  return user ? <AppShell><Outlet /></AppShell> : <Navigate to="/auth" replace />;
}

export default function App() {
  const location = useLocation();
  const [user, updateUser] = useState<User | null>(() => {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
  });
  const [maintenance, setMaintenance] = useState(false);
  const [versionLabel, setVersionLabel] = useState(() => (isDesktopApp() ? getPlatformVersionLabel() : 'web'));
  const setUser = useCallback((next: User | null) => {
    updateUser(next);
    if (next) localStorage.setItem('user', JSON.stringify(next));
    else localStorage.removeItem('user');
  }, []);
  const checkHealth = useCallback(async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const origin = getApiOrigin();
      const res = await fetch(`${origin}/health`, { cache: 'no-store', signal: controller.signal });
      if (res.ok) {
        setMaintenance(false);
        return true;
      }
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        setMaintenance(true);
        return false;
      }
      setMaintenance(false);
      return true;
    } catch {
      setMaintenance(true);
      return false;
    } finally {
      window.clearTimeout(timer);
    }
  }, []);
  useEffect(() => {
    if (!isDesktopApp() || !window.electronAPI?.getAppVersion) return;
    window.electronAPI.getAppVersion().then((ver) => {
      setVersionLabel(getPlatformVersionLabel(window.electronAPI?.platform, ver));
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    const onMaintenance = () => setMaintenance(true);
    window.addEventListener('kma:maintenance', onMaintenance);
    if (location.pathname !== '/download') {
      void checkHealth();
    }
    return () => window.removeEventListener('kma:maintenance', onMaintenance);
  }, [checkHealth, location.pathname]);
  useEffect(() => {
    const savedTheme = localStorage.getItem('theme') || 'dark';
    document.documentElement.dataset.theme = savedTheme;
    if (savedTheme === 'system') {
      const media = window.matchMedia('(prefers-color-scheme: light)');
      const apply = () => { document.documentElement.dataset.theme = media.matches ? 'light' : 'dark'; };
      apply(); media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
  }, []);
  useEffect(() => {
    if (!user?.id || !localStorage.getItem('access_token')) return;
    let active = true;
    api<User>('/users/me').then((next) => { if (active) setUser(next); }).catch(() => {
      if (active && !localStorage.getItem('access_token')) setUser(null);
    });
    return () => { active = false; };
  }, [user?.id, setUser]);
  const logout = async () => {
    const refresh_token = localStorage.getItem('refresh_token');
    if (refresh_token) await api('/auth/logout', { method: 'POST', body: JSON.stringify({ refresh_token }) }).catch(() => null);
    clearSession(); setUser(null);
  };
  if (maintenance && location.pathname !== '/download') {
    return (
      <>
        {isDesktopApp() && <UpdateBanner />}
        <MaintenanceScreen versionLabel={versionLabel} onRetry={checkHealth} />
      </>
    );
  }
  return (
    <AuthContext.Provider value={{ user, setUser, logout }}>
      <ConfirmProvider>
        {isDesktopApp() && <UpdateBanner />}
        <Routes>
          <Route path="/auth" element={user ? <Navigate to="/" replace /> : <AuthPage />} />
          <Route path="/forgot-password" element={user ? <Navigate to="/" replace /> : <AuthPage initialMode="forgot" />} />
          <Route path="/reset-password" element={user ? <Navigate to="/" replace /> : <AuthPage initialMode="reset" />} />
          <Route path="/download" element={<DownloadPage />} />
          <Route element={<Protected />}>
            <Route path="/" element={<FeedPage mode="home" />} />
            <Route path="/following" element={<FeedPage mode="following" />} />
            <Route path="/posts" element={<FeedPage mode="all" />} />
            <Route path="/posts/:postId" element={<PostPage />} />
            <Route path="/saved" element={<FeedPage mode="saved" />} />
            <Route path="/shorts" element={<ShortsPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/tags/:tag" element={<TagPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/messages/:conversationId" element={<MessagesPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/edit-profile" element={<EditProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/moderation" element={<AdminPage />} />
            <Route path="/:username" element={<ProfilePage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ConfirmProvider>
    </AuthContext.Provider>
  );
}

