import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { api, clearSession } from './api';
import type { User } from './types';
import { AppShell } from './components/AppShell';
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

type AuthValue = { user: User | null; setUser: (user: User | null) => void; logout: () => Promise<void> };
const AuthContext = createContext<AuthValue | null>(null);
export const useAuth = () => useContext(AuthContext)!;

function Protected() {
  const { user } = useAuth();
  return user ? <AppShell><Outlet /></AppShell> : <Navigate to="/auth" replace />;
}

export default function App() {
  const [user, updateUser] = useState<User | null>(() => {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
  });
  const setUser = useCallback((next: User | null) => {
    updateUser(next);
    if (next) localStorage.setItem('user', JSON.stringify(next));
    else localStorage.removeItem('user');
  }, []);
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
  return (
    <AuthContext.Provider value={{ user, setUser, logout }}>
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
    </AuthContext.Provider>
  );
}

