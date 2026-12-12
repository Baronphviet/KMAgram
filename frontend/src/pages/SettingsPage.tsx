import { Ban, ChevronRight, KeyRound, LoaderCircle, Moon, Shield, ShieldCheck, Trash2, UserPen } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { Dialog } from '../components/Dialog';
import type { Page, User } from '../types';

export function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const [notice, setNotice] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark');
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<User[]>([]);
  const [blockedLoading, setBlockedLoading] = useState(false);
  const [unblockingId, setUnblockingId] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  if (!user) return null;

  const persistUser = (next: User) => {
    setUser(next);
    localStorage.setItem('user', JSON.stringify(next));
  };

  const changeTheme = (value: string) => {
    setTheme(value);
    localStorage.setItem('theme', value);
    document.documentElement.dataset.theme = value === 'system'
      ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : value;
  };

  const togglePrivacy = async () => {
    setPrivacyBusy(true);
    setNotice('');
    try {
      const next = await api<User>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ is_private: !user.is_private }),
      });
      persistUser(next);
      setNotice(next.is_private ? 'Đã chuyển tài khoản sang riêng tư.' : 'Tài khoản hiện công khai.');
    } catch (reason) {
      setNotice((reason as Error).message);
    } finally {
      setPrivacyBusy(false);
    }
  };

  const deactivate = async () => {
    if (!confirm('Tạm vô hiệu hóa tài khoản? Bạn có thể kích hoạt lại bằng cách đăng nhập.')) return;
    try {
      await api('/users/me', { method: 'DELETE' });
      logout();
    } catch (reason) {
      setNotice((reason as Error).message);
    }
  };

  const openBlockedDialog = async () => {
    setBlockedOpen(true);
    setBlockedLoading(true);
    try {
      const data = await api<Page<User>>('/users/me/blocked?limit=100');
      setBlockedUsers(data.items);
    } catch (reason) {
      setNotice((reason as Error).message);
    } finally {
      setBlockedLoading(false);
    }
  };

  const unblock = async (targetId: string) => {
    if (unblockingId) return;
    setUnblockingId(targetId);
    try {
      await api(`/users/${targetId}/block`, { method: 'DELETE' });
      setBlockedUsers((prev) => prev.filter((item) => item.id !== targetId));
    } catch (reason) {
      setNotice((reason as Error).message);
    } finally {
      setUnblockingId('');
    }
  };

  const openPasswordDialog = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
    setPasswordOpen(true);
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (passwordBusy) return;
    if (newPassword.length < 8) {
      setPasswordError('Mật khẩu mới cần tối thiểu 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setPasswordBusy(true);
    setPasswordError('');
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setPasswordOpen(false);
      setNotice('Đã đổi mật khẩu thành công.');
    } catch (reason) {
      setPasswordError((reason as Error).message);
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <p className="eyebrow">TÙY CHỌN ỨNG DỤNG & BẢO MẬT</p>
        <h1>Cài đặt</h1>
      </div>

      {notice && <p className="settings-notice settings-page-notice">{notice}</p>}

      <section className="settings-links surface">
        <Link to="/edit-profile" className="settings-link-row">
          <UserPen />
          <span>
            <b>Chỉnh sửa trang cá nhân</b>
            <small>Cập nhật ảnh đại diện, tên hiển thị, tiểu sử và liên kết</small>
          </span>
          <ChevronRight />
        </Link>

        {user.role === 'admin' && (
          <Link to="/moderation" className="settings-link-row">
            <Shield />
            <span>
              <b>Quản trị hệ thống (Admin)</b>
              <small>Quản lý tài khoản, vô hiệu hóa, xóa người dùng và xử lý báo cáo</small>
            </span>
            <ChevronRight />
          </Link>
        )}

        <div className="settings-option">
          <Moon />
          <span>
            <b>Giao diện</b>
            <small>Chọn giao diện cho ứng dụng</small>
          </span>
          <select aria-label="Giao diện" value={theme} onChange={(event) => changeTheme(event.target.value)}>
            <option value="dark">Tối</option>
            <option value="light">Sáng</option>
            <option value="system">Theo hệ thống</option>
          </select>
        </div>

        <div className="settings-option">
          <ShieldCheck />
          <span>
            <b>Tài khoản riêng tư</b>
            <small>{user.is_private ? 'Chỉ người theo dõi mới xem được bài viết' : 'Bài viết hiển thị công khai'}</small>
          </span>
          <button
            className={user.is_private ? 'toggle-switch active' : 'toggle-switch'}
            onClick={togglePrivacy}
            disabled={privacyBusy}
            role="switch"
            aria-checked={Boolean(user.is_private)}
            aria-label="Tài khoản riêng tư"
          >
            <span />
          </button>
        </div>

        <button type="button" onClick={openPasswordDialog}>
          <KeyRound />
          <span>
            <b>Đổi mật khẩu</b>
            <small>Cập nhật mật khẩu đăng nhập tài khoản</small>
          </span>
          <ChevronRight />
        </button>

        <button type="button" onClick={openBlockedDialog}>
          <Ban />
          <span>
            <b>Tài khoản đã chặn</b>
            <small>Xem danh sách và bỏ chặn người dùng</small>
          </span>
          <ChevronRight />
        </button>

        {user.role !== 'admin' && (
          <button className="danger" onClick={deactivate}>
            <Trash2 />
            <span>
              <b>Vô hiệu hóa tài khoản</b>
              <small>Ẩn hồ sơ và nội dung của bạn</small>
            </span>
            <ChevronRight />
          </button>
        )}
      </section>

      {passwordOpen && (
        <Dialog title="Đổi mật khẩu" onClose={() => setPasswordOpen(false)} busy={passwordBusy}>
          <form className="feature-form" onSubmit={submitPassword}>
            <label>
              Mật khẩu hiện tại
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
                autoFocus
                disabled={passwordBusy}
              />
            </label>
            <label>
              Mật khẩu mới (tối thiểu 8 ký tự)
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                minLength={8}
                required
                disabled={passwordBusy}
              />
            </label>
            <label>
              Xác nhận mật khẩu mới
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                minLength={8}
                required
                disabled={passwordBusy}
              />
            </label>
            {passwordError && <p className="form-error" role="alert">{passwordError}</p>}
            <footer>
              <button type="button" className="secondary-btn" onClick={() => setPasswordOpen(false)} disabled={passwordBusy}>
                Hủy
              </button>
              <button type="submit" className="primary-btn" disabled={passwordBusy}>
                {passwordBusy ? 'Đang lưu...' : 'Cập nhật mật khẩu'}
              </button>
            </footer>
          </form>
        </Dialog>
      )}

      {blockedOpen && (
        <Dialog title="Tài khoản đã chặn" onClose={() => setBlockedOpen(false)}>
          {blockedLoading ? (
            <div className="replies-loading"><LoaderCircle className="spin" /> Đang tải danh sách...</div>
          ) : blockedUsers.length === 0 ? (
            <p className="story-viewers-empty">Bạn chưa chặn tài khoản nào.</p>
          ) : (
            <div className="blocked-list">
              {blockedUsers.map((person) => (
                <div key={person.id} className="blocked-row">
                  <Link to={`/${person.username}`} className="follow-request-user" onClick={() => setBlockedOpen(false)}>
                    <Avatar user={person} size={40} />
                    <div>
                      <b>{person.display_name}</b>
                      <small>@{person.username}</small>
                    </div>
                  </Link>
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={unblockingId === person.id}
                    onClick={() => unblock(person.id)}
                  >
                    {unblockingId === person.id ? 'Đang xử lý...' : 'Bỏ chặn'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
