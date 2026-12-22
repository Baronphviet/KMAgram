import { ArrowLeft, Camera, LoaderCircle } from 'lucide-react';
import { FormEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { AvatarCropDialog } from '../components/AvatarCropDialog';
import type { Media, User } from '../types';

export function EditProfilePage() {
  const { user, setUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null);

  if (!user) return null;

  const persistUser = (next: User) => {
    setUser(next);
    localStorage.setItem('user', JSON.stringify(next));
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const next = await api<User>('/users/me', { method: 'PATCH', body: JSON.stringify(values) });
      persistUser(next);
      setNotice('Đã lưu thông tin trang cá nhân.');
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const updateAvatar = async (blob: Blob) => {
    setAvatarBusy(true);
    setNotice('');
    setError('');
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
      setError((reason as Error).message);
    } finally {
      setAvatarBusy(false);
    }
  };

  return (
    <>
      <div className="page-header row">
        <div>
          <p className="eyebrow">HỒ SƠ CÁ NHÂN</p>
          <h1>Chỉnh sửa trang cá nhân</h1>
        </div>
        <Link className="secondary-btn" to={`/${user.username}`}>
          <ArrowLeft size={16} /> Xem hồ sơ
        </Link>
      </div>
      <section className="settings-card surface">
        <form onSubmit={save}>
          <div className="avatar-setting">
            <div className="avatar-picker">
              <button
                type="button"
                className="avatar-picker-trigger"
                onClick={() => setAvatarMenuOpen((open) => !open)}
                aria-label="Mở tùy chọn ảnh đại diện"
              >
                <Avatar user={user} size={74} />
                <i><Camera /></i>
              </button>
              {avatarMenuOpen && (
                <div className="avatar-picker-menu">
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarMenuOpen(false);
                      avatarInput.current?.click();
                    }}
                  >
                    <Camera /> Thay đổi ảnh đại diện
                  </button>
                </div>
              )}
              <input
                ref={avatarInput}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) setAvatarFile(file);
                  event.currentTarget.value = '';
                }}
              />
            </div>
            <span>
              <b>@{user.username}</b>
              <small>Nhấp vào ảnh để tải lên và căn chỉnh ảnh đại diện</small>
            </span>
          </div>

          <div className="form-grid">
            <label>
              Tên hiển thị
              <input name="display_name" defaultValue={user.display_name} required maxLength={80} placeholder="Nhập tên hiển thị của bạn" />
            </label>
            <label>
              Username
              <input name="username" defaultValue={user.username} required minLength={3} maxLength={30} placeholder="Nhập username (chỉ chữ, số, . và _)" />
            </label>
            <label className="full">
              Giới thiệu
              <textarea name="bio" rows={4} maxLength={500} defaultValue={user.bio || ''} placeholder="Viết vài dòng giới thiệu về bạn..." />
            </label>
            <label className="full">
              Website
              <input name="website" defaultValue={user.website || ''} placeholder="Nhập liên kết trang web (VD: https://example.com)" />
            </label>
          </div>
          {error && <p className="form-error action-feedback" role="alert">{error}</p>}
          {notice && <p className="form-success action-feedback" role="status">{notice}</p>}
          <button className="primary-btn save-btn" disabled={busy}>
            {busy && <LoaderCircle className="spin" />} Lưu thay đổi
          </button>
        </form>
      </section>
      {avatarFile && (
        <AvatarCropDialog
          file={avatarFile}
          busy={avatarBusy}
          onCancel={() => setAvatarFile(null)}
          onSave={updateAvatar}
        />
      )}
    </>
  );
}
