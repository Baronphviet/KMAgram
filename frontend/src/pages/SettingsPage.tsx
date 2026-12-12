import { Bot, Camera, ChevronRight, KeyRound, LoaderCircle, Moon, Server, ShieldCheck, Trash2 } from 'lucide-react';
import { FormEvent, useRef, useState } from 'react';
import { api, getApiUrl, getDefaultApiUrl, setApiUrl } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { AvatarCropDialog } from '../components/AvatarCropDialog';
import type { Media, User } from '../types';

export function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [googleApiKey, setGoogleApiKey] = useState('');
  const [notice, setNotice] = useState('');
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark');
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getApiUrl());
  const avatarInput = useRef<HTMLInputElement>(null);
  if (!user) return null;

  const persistUser = (next: User) => {
    setUser(next);
    localStorage.setItem('user', JSON.stringify(next));
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setNotice('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const next = await api<User>('/users/me', { method: 'PATCH', body: JSON.stringify(values) });
      persistUser(next); setNotice('Đã lưu thay đổi.');
    } catch (reason) {
      setNotice((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveApiKey = async (remove = false) => {
    if (!remove && !googleApiKey.trim()) return;
    setKeyBusy(true); setNotice('');
    try {
      const next = await api<User>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ google_api_key: remove ? '' : googleApiKey.trim() }),
      });
      persistUser(next);
      setGoogleApiKey('');
      setNotice(remove ? 'Đã xóa Google API key.' : 'Đã mã hóa và lưu Google API key.');
    } catch (reason) {
      setNotice((reason as Error).message);
    } finally {
      setKeyBusy(false);
    }
  };

  const toggleAi = async () => {
    setAiBusy(true); setNotice('');
    try {
      const next = await api<User>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ ai_assistant_enabled: !user.ai_assistant_enabled }),
      });
      persistUser(next);
      setNotice(next.ai_assistant_enabled ? 'Đã bật AI Assistant.' : 'Đã tắt AI Assistant.');
    } catch (reason) {
      setNotice((reason as Error).message);
    } finally {
      setAiBusy(false);
    }
  };

  const changeTheme = (value: string) => {
    setTheme(value);
    localStorage.setItem('theme', value);
    document.documentElement.dataset.theme = value === 'system'
      ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : value;
  };

  const togglePrivacy = async () => {
    setPrivacyBusy(true); setNotice('');
    try {
      const next = await api<User>('/users/me', { method: 'PATCH', body: JSON.stringify({ is_private: !user.is_private }) });
      persistUser(next); setNotice(next.is_private ? 'Đã chuyển tài khoản sang riêng tư.' : 'Tài khoản hiện công khai.');
    } catch (reason) { setNotice((reason as Error).message); }
    finally { setPrivacyBusy(false); }
  };

  const updateAvatar = async (blob: Blob) => {
    setAvatarBusy(true); setNotice('');
    let uploaded: Media | null = null;
    try {
      const body = new FormData();
      body.append('file', blob, 'avatar.jpg');
      uploaded = await api<Media>('/media', { method: 'POST', body });
      const next = await api<User>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatar_url: uploaded.url }),
      });
      persistUser(next);
      setAvatarFile(null);
      setNotice('Đã cập nhật ảnh đại diện.');
    } catch (reason) {
      if (uploaded) await api(`/media/${uploaded.id}`, { method: 'DELETE' }).catch(() => undefined);
      setNotice((reason as Error).message);
    } finally {
      setAvatarBusy(false);
    }
  };

  const deactivate = async () => {
    if (!confirm('Tạm vô hiệu hóa tài khoản? Bạn có thể kích hoạt lại bằng cách đăng nhập.')) return;
    await api('/users/me', { method: 'DELETE' }); logout();
  };

  return <>
    <div className="page-header"><p className="eyebrow">TÀI KHOẢN CỦA BẠN</p><h1>Cài đặt</h1></div>
    <section className="settings-card surface"><form onSubmit={save}>
      <div className="avatar-setting">
        <div className="avatar-picker">
          <button type="button" className="avatar-picker-trigger" onClick={() => setAvatarMenuOpen((open) => !open)} aria-label="Mở tùy chọn ảnh đại diện">
            <Avatar user={user} size={74} /><i><Camera /></i>
          </button>
          {avatarMenuOpen && <div className="avatar-picker-menu"><button type="button" onClick={() => { setAvatarMenuOpen(false); avatarInput.current?.click(); }}><Camera /> Thay đổi ảnh đại diện</button></div>}
          <input
            ref={avatarInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            hidden
            onChange={(event) => { const file = event.target.files?.[0]; if (file) setAvatarFile(file); event.currentTarget.value = ''; }}
          />
        </div>
        <span><b>Ảnh đại diện</b><small>Nhấp vào ảnh để tải lên và căn chỉnh</small></span>
      </div>
      <div className="form-grid">
        <label>Tên hiển thị<input name="display_name" defaultValue={user.display_name} /></label>
        <label>Username<input name="username" defaultValue={user.username} /></label>
        <label className="full">Giới thiệu<textarea name="bio" rows={4} maxLength={500} defaultValue={user.bio || ''} /></label>
        <label className="full">Website<input name="website" defaultValue={user.website || ''} placeholder="https://..." /></label>
      </div>
      <button className="primary-btn save-btn" disabled={busy}>{busy && <LoaderCircle className="spin" />} Lưu thay đổi</button>
    </form></section>
    <section className="api-key-card surface">
      <div className="ai-setting-icon"><KeyRound /></div>
      <div className="api-key-content">
        <b>Google Gemini API key</b>
        <small>Key riêng của bạn dùng cho viết, hỏi đáp, tóm tắt và fact-check bằng Gemini.</small>
        <div className="api-key-form">
          <input
            type="password"
            autoComplete="off"
            value={googleApiKey}
            onChange={(event) => setGoogleApiKey(event.target.value)}
            placeholder={user.has_google_api_key ? 'Đã cấu hình — nhập key mới để thay thế' : 'Nhập Google API key'}
            aria-label="Google API key"
          />
          <button className="primary-btn" disabled={keyBusy || !googleApiKey.trim()} onClick={() => saveApiKey()}>
            {keyBusy ? <LoaderCircle className="spin" /> : 'Lưu key'}
          </button>
          {user.has_google_api_key && <button className="text-btn danger" disabled={keyBusy} onClick={() => saveApiKey(true)}>Xóa key</button>}
        </div>
        <em>Key được mã hóa trước khi lưu và không bao giờ được gửi lại về trình duyệt.</em>
      </div>
    </section>
    <section className="ai-setting-card surface">
      <div className="ai-setting-icon"><Bot /></div>
      <div><b>AI Assistant</b><small>Trò chuyện với Gemini để tạo caption theo phong cách bạn muốn từ nội dung ảnh do Florence-2-large nhận diện.</small><em>Mô tả ảnh chạy bằng model Hugging Face trên máy chủ.</em></div>
      <button className={user.ai_assistant_enabled ? 'toggle-switch active' : 'toggle-switch'} onClick={toggleAi} disabled={aiBusy} role="switch" aria-checked={Boolean(user.ai_assistant_enabled)} aria-label="Bật hoặc tắt AI Assistant"><span /></button>
    </section>
    {window.electronAPI?.isDesktop && (
      <section className="api-key-card surface">
        <div className="ai-setting-icon"><Server /></div>
        <div className="api-key-content">
          <b>Máy chủ Backend (Desktop)</b>
          <small>Địa chỉ API FastAPI mà ứng dụng Desktop kết nối tới.</small>
          <div className="api-key-form">
            <input
              type="url"
              value={serverUrl}
              onChange={(event) => setServerUrl(event.target.value)}
              placeholder={getDefaultApiUrl()}
              aria-label="Backend API URL"
            />
            <button
              type="button"
              className="primary-btn"
              disabled={!serverUrl.trim()}
              onClick={() => {
                const saved = setApiUrl(serverUrl);
                setServerUrl(saved);
                setNotice(`Đã lưu địa chỉ máy chủ: ${saved}`);
              }}
            >
              Lưu máy chủ
            </button>
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                const reset = setApiUrl('');
                setServerUrl(reset);
                setNotice(`Đã khôi phục máy chủ mặc định: ${reset}`);
              }}
            >
              Mặc định
            </button>
          </div>
          <em>Mặc định: {getDefaultApiUrl()}.</em>
        </div>
      </section>
    )}
    {notice && <p className="settings-notice settings-page-notice">{notice}</p>}
    <section className="settings-links surface">
      <div className="settings-option"><Moon /><span><b>Giao diện</b><small>Chọn giao diện cho ứng dụng</small></span><select aria-label="Giao diện" value={theme} onChange={(event) => changeTheme(event.target.value)}><option value="dark">Tối</option><option value="light">Sáng</option><option value="system">Theo hệ thống</option></select></div>
      <div className="settings-option"><ShieldCheck /><span><b>Tài khoản riêng tư</b><small>{user.is_private ? 'Chỉ người theo dõi mới xem được bài viết' : 'Bài viết hiển thị công khai'}</small></span><button className={user.is_private ? 'toggle-switch active' : 'toggle-switch'} onClick={togglePrivacy} disabled={privacyBusy} role="switch" aria-checked={Boolean(user.is_private)} aria-label="Tài khoản riêng tư"><span /></button></div>
      <button className="danger" onClick={deactivate}><Trash2 /><span><b>Vô hiệu hóa tài khoản</b><small>Ẩn hồ sơ và nội dung của bạn</small></span><ChevronRight /></button>
    </section>
    {avatarFile && <AvatarCropDialog file={avatarFile} busy={avatarBusy} onCancel={() => setAvatarFile(null)} onSave={updateAvatar} />}
  </>;
}
