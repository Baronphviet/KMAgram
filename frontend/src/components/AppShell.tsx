import { Bookmark, Camera, Clapperboard, Heart, Home, LogOut, MessageCircle, PlusSquare, Search, Settings, Shield, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../App';
import type { Post, UserSummary } from '../types';
import { Avatar } from './Avatar';
import { Composer } from './Composer';
import { api, getWsUrl } from '../api';
import { playMessageSound, playNotificationSound } from '../utils/sound';

type RealtimeToast = {
  id: number;
  kind?: 'notification' | 'message' | 'success';
  title?: string;
  message: string;
  route: string;
  actor?: UserSummary | null;
};

const nav = [
  ['/', Home, 'Trang chủ'], ['/shorts', Clapperboard, 'Shorts'], ['/search', Search, 'Khám phá'], ['/messages', MessageCircle, 'Tin nhắn'], ['/activity', Heart, 'Thông báo'],
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<'post' | 'short'>('post');
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [toast, setToast] = useState<RealtimeToast | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  useEffect(() => {
    let active = true;
    const refreshNotifs = () => api<{ unread_count: number }>('/notifications?limit=1').then((result) => {
      if (active) setUnreadNotifications(result.unread_count);
    }).catch(() => undefined);
    const refreshMsgs = () => api<{ unread_count: number }>('/messages/unread-count').then((result) => {
      if (active) setUnreadMessages(result.unread_count);
    }).catch(() => undefined);
    const refreshAll = () => { refreshNotifs(); refreshMsgs(); };
    window.addEventListener('kma:notifications-changed', refreshNotifs);
    window.addEventListener('kma:messages-changed', refreshMsgs);
    refreshAll();
    const timer = window.setInterval(refreshAll, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('kma:notifications-changed', refreshNotifs);
      window.removeEventListener('kma:messages-changed', refreshMsgs);
    };
  }, [location.pathname]);
  useEffect(() => {
    window.electronAPI?.setUnreadCount(unreadNotifications + unreadMessages).catch(() => undefined);
  }, [unreadNotifications, unreadMessages]);
  useEffect(() => {
    if (!window.electronAPI?.onNavigate) return;
    return window.electronAPI.onNavigate((route) => {
      if (route) navigate(route);
    });
  }, [navigate]);
  const locationRef = useRef(location.pathname);
  locationRef.current = location.pathname;

  const pushToast = (next: RealtimeToast) => {
    setToast(next);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5000);
  };

  useEffect(() => {
    if (!user?.id) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      const token = localStorage.getItem('access_token');
      if (!token || closed) return;
      ws = new WebSocket(`${getWsUrl('/ws/chat')}?token=${encodeURIComponent(token)}`);
      ws.onopen = () => { attempt = 0; };
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'notification.created') {
            setUnreadNotifications((c) => c + 1);
            window.dispatchEvent(new CustomEvent('kma:notification-received', { detail: payload }));
            const route = payload.post_id
              ? `/posts/${payload.post_id}${payload.reply_id ? `?reply=${payload.reply_id}` : ''}`
              : '/activity';
            playNotificationSound();
            pushToast({
              id: Date.now(),
              kind: 'notification',
              title: 'Thông báo mới',
              message: payload.message || 'Bạn có thông báo mới',
              route,
              actor: payload.actor,
            });
            if (window.electronAPI?.isDesktop && (document.hidden || !document.hasFocus())) {
              window.electronAPI.showNotification({
                title: 'KMAgram',
                body: payload.message || 'Bạn có thông báo mới',
                route,
              }).catch(() => undefined);
            }
          } else if (payload.type === 'post.reply_created') {
            window.dispatchEvent(new CustomEvent('kma:reply-created', { detail: payload }));
          } else if (payload.type === 'message.created' || payload.type === 'conversation.read') {
            window.dispatchEvent(new Event('kma:messages-changed'));
            if (payload.type === 'message.created' && payload.message?.sender?.id !== user.id) {
              const sender = payload.message?.sender?.display_name || 'Tin nhắn mới';
              const body = payload.message?.content
                || (payload.message?.shared_post_id ? 'Đã chia sẻ một bài viết' : 'Đã gửi một hình ảnh');
              const convRoute = `/messages/${payload.conversation_id}`;
              const viewingThisConv = locationRef.current === convRoute;
              if (!viewingThisConv) {
                playMessageSound();
                pushToast({
                  id: Date.now(),
                  kind: 'message',
                  title: sender,
                  message: body,
                  route: convRoute,
                  actor: payload.message?.sender,
                });
              }
              if (window.electronAPI?.isDesktop && (document.hidden || !document.hasFocus())) {
                window.electronAPI.showNotification({
                  title: sender,
                  body,
                  route: convRoute,
                }).catch(() => undefined);
              }
            }
          }
        } catch {
          // ignore malformed WS payload
        }
      };
      ws.onclose = () => {
        if (closed) return;
        const delay = Math.min(10000, 1000 * Math.pow(2, attempt));
        attempt += 1;
        retryTimer = window.setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (ws) ws.close();
    };
  }, [user?.id]);
  useEffect(() => {
    if (!createOpen) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setCreateOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [createOpen]);
  useEffect(() => {
    const openShortComposer = () => { setCreateKind('short'); setCreateOpen(true); };
    window.addEventListener('kma:create-short', openShortComposer);
    return () => window.removeEventListener('kma:create-short', openShortComposer);
  }, []);

  const created = (post: Post) => {
    window.dispatchEvent(new CustomEvent('kma:post-created', { detail: post }));
    setCreateOpen(false);
    if (post.is_short) {
      navigate('/shorts');
      return;
    }
    const onFeedOrOwnProfile =
      location.pathname === '/' ||
      location.pathname === '/posts' ||
      location.pathname === `/${user?.username}`;
    if (!onFeedOrOwnProfile) {
      pushToast({
        id: Date.now(),
        kind: 'success',
        title: 'Đã đăng bài viết mới',
        message: post.content ? post.content.slice(0, 80) : 'Nhấn để xem bài viết vừa đăng.',
        route: `/posts/${post.id}`,
        actor: user,
      });
    }
  };

  const feedRoute = ['/', '/following', '/saved', '/shorts', '/posts'].includes(location.pathname);
  const messagesRoute = location.pathname.startsWith('/messages');
  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="KMAgram">
          <span className="brand-mark"><Camera /></span>
          <span className="mobile-title">KMAgram</span>
        </NavLink>
        <div className="topbar-actions">
          <NavLink to="/messages" className="icon-btn topbar-msg-btn" aria-label="Tin nhắn">
            <MessageCircle size={21} />
            {unreadMessages > 0 && <b className="nav-badge topbar-badge">{unreadMessages > 99 ? '99+' : unreadMessages}</b>}
          </NavLink>
          <NavLink to="/saved" className="icon-btn" aria-label="Đã lưu"><Bookmark size={21} /></NavLink>
          <NavLink to="/settings" className="icon-btn" aria-label="Cài đặt"><Settings size={21} /></NavLink>
          {user?.role === 'admin' && <NavLink to="/moderation" className="icon-btn" aria-label="Quản trị"><Shield size={21} /></NavLink>}
        </div>
      </header>
      <nav className="sidebar">
        <NavLink to="/" className="brand sidebar-brand"><span className="brand-mark"><Camera /></span><b>KMAgram</b></NavLink>
        <div className="nav-list">
          {nav.map(([to, Icon, label]) => {
            const badge = to === '/activity' ? unreadNotifications : to === '/messages' ? unreadMessages : 0;
            return (
              <NavLink key={to} to={to} end={to === '/'} className="nav-item">
                <Icon />
                <span>{label}</span>
                {badge > 0 && <b className="nav-badge">{badge > 99 ? '99+' : badge}</b>}
              </NavLink>
            );
          })}
          <button className="nav-item" onClick={() => { setCreateKind('post'); setCreateOpen(true); }}><PlusSquare /><span>Tạo</span></button>
          <NavLink to={`/${user?.username}`} className="nav-item"><UserRound /><span>Trang cá nhân</span></NavLink>
        </div>
        <div className="nav-secondary">
          <NavLink to="/saved" className="nav-item"><Bookmark /><span>Đã lưu</span></NavLink>
          <NavLink to="/settings" className="nav-item"><Settings /><span>Cài đặt</span></NavLink>
          {user?.role === 'admin' && <NavLink to="/moderation" className="nav-item"><Shield /><span>Quản trị</span></NavLink>}
          <button className="nav-item logout" onClick={logout}><LogOut /><span>Đăng xuất</span></button>
        </div>
      </nav>
      <main className={`main-column ${feedRoute ? 'feed-route' : ''} ${messagesRoute ? 'messages-route' : ''}`} key={messagesRoute ? 'messages' : location.pathname}>{children}</main>
      <nav className="bottom-nav">
        <NavLink to="/" end aria-label="Trang chủ"><Home /></NavLink>
        <NavLink to="/shorts" aria-label="Shorts"><Clapperboard /></NavLink>
        <NavLink to="/search" aria-label="Khám phá"><Search /></NavLink>
        <button onClick={() => { setCreateKind('post'); setCreateOpen(true); }} aria-label="Tạo bài viết"><PlusSquare /></button>
        <NavLink to="/activity" aria-label="Thông báo"><Heart />{unreadNotifications > 0 && <b className="nav-badge mobile-badge">{unreadNotifications > 99 ? '99+' : unreadNotifications}</b>}</NavLink>
        <NavLink to={`/${user?.username}`} aria-label="Trang cá nhân"><UserRound /></NavLink>
      </nav>
      {toast && (
        <div
          key={toast.id}
          className={`realtime-toast prominent toast-${toast.kind || 'notification'}`}
          role="status"
          aria-live="polite"
        >
          <button
            type="button"
            className="realtime-toast-body"
            onClick={() => {
              const target = toast.route || '/activity';
              setToast(null);
              navigate(target);
            }}
          >
            {toast.actor ? <Avatar user={toast.actor} size={36} /> : <Heart size={18} />}
            <span className="realtime-toast-copy">
              {toast.title && <b>{toast.title}</b>}
              <small>{toast.message}</small>
            </span>
          </button>
          <button type="button" className="icon-btn" onClick={() => setToast(null)} aria-label="Đóng thông báo">
            <X size={16} />
          </button>
          <span className="realtime-toast-progress" aria-hidden="true" />
        </div>
      )}
      {createOpen && (
        <div className="create-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setCreateOpen(false)}>
          <section className="create-dialog" role="dialog" aria-modal="true" aria-labelledby="create-title">
            <header><button className="icon-btn" onClick={() => setCreateOpen(false)} aria-label="Đóng"><X /></button><h2 id="create-title">Tạo nội dung mới</h2><span /></header>
            <div className="create-kind-tabs" role="tablist" aria-label="Loại nội dung">
              <button role="tab" aria-selected={createKind === 'post'} className={createKind === 'post' ? 'active' : ''} onClick={() => setCreateKind('post')}>Bài viết</button>
              <button role="tab" aria-selected={createKind === 'short'} className={createKind === 'short' ? 'active' : ''} onClick={() => setCreateKind('short')}><Clapperboard /> Short video</button>
            </div>
            <Composer key={createKind} variant={createKind} onCreated={created} />
          </section>
        </div>
      )}
    </div>
  );
}

