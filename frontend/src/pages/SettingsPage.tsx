import { Ban, ChevronRight, Download, Flag, Globe, Info, KeyRound, LoaderCircle, Mail, MailCheck, Moon, RefreshCw, Shield, ShieldCheck, Trash2, UserPen, Volume2 } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, getApiUrl, setApiUrl } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { Dialog } from '../components/Dialog';
import { UserBadges } from '../components/UserBadges';
import type { Page, User } from '../types';
import { isSoundEnabled, playNotificationSound, setSoundEnabled } from '../utils/sound';
import { getPlatformVersionLabel, isDesktopApp, openExternalLink } from '../utils/urls';

const LANGUAGES = [
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語 (Tiếng Nhật)' },
  { code: 'ko', label: '한국어 (Tiếng Hàn)' },
  { code: 'zh', label: '中文 (Tiếng Trung)' },
  { code: 'fr', label: 'Français (Tiếng Pháp)' },
  { code: 'de', label: 'Deutsch (Tiếng Đức)' },
  { code: 'es', label: 'Español (Tiếng Tây Ban Nha)' },
  { code: 'th', label: 'ไทย (Tiếng Thái)' },
];

const SYSTEM_REPORT_REASONS = [
  'Báo lỗi kỹ thuật / sự cố ứng dụng',
  'Khiếu nại tài khoản / bài viết bị ẩn',
  'Góp ý tính năng mới',
  'Báo cáo vi phạm bảo mật / nội dung',
  'Liên hệ hỗ trợ khác',
];

export function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark');
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [langBusy, setLangBusy] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<User[]>([]);
  const [blockedLoading, setBlockedLoading] = useState(false);
  const [unblockingId, setUnblockingId] = useState('');

  // Change password with required email OTP
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordCode, setPasswordCode] = useState('');
  const [passwordOtpSent, setPasswordOtpSent] = useState(false);
  const [passwordOtpCooldown, setPasswordOtpCooldown] = useState(0);
  const [passwordOtpBusy, setPasswordOtpBusy] = useState(false);
  const [passwordDevCode, setPasswordDevCode] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  // Sound FX toggle
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());

  // Change Email with OTP sent to CURRENT email
  const [emailOpen, setEmailOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCooldown, setEmailOtpCooldown] = useState(0);
  const [emailOtpBusy, setEmailOtpBusy] = useState(false);
  const [emailDevCode, setEmailDevCode] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState('');

  // Report / Support form for Admin (since Admin DM is 1-way)
  const [reportOpen, setReportOpen] = useState(() => searchParams.get('report') === '1');
  const [reportReason, setReportReason] = useState(SYSTEM_REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');

  // Hidden desktop server settings (tap version 5x or press Ctrl+Shift+S) & auto-update
  const [serverOpen, setServerOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getApiUrl());
  const [serverStatus, setServerStatus] = useState('');
  const [serverBusy, setServerBusy] = useState(false);
  const [versionLabel, setVersionLabel] = useState(() => (isDesktopApp() ? getPlatformVersionLabel() : ''));
  const [updateStatus, setUpdateStatus] = useState<DesktopUpdateStatus>({ state: 'idle' });
  const [updateBusy, setUpdateBusy] = useState(false);
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isDesktopApp()) return;
    window.electronAPI?.getAppVersion?.().then((ver) => {
      setVersionLabel(getPlatformVersionLabel(window.electronAPI?.platform, ver));
    }).catch(() => undefined);
    const unsubscribe = window.electronAPI?.onUpdateStatus?.((payload) => {
      setUpdateStatus(payload);
      if (payload.state !== 'checking') {
        setUpdateBusy(false);
      }
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        setServerUrl(getApiUrl());
        setServerStatus('');
        setServerOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unsubscribe?.();
      window.removeEventListener('keydown', onKeyDown);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  const handleVersionTap = () => {
    tapCountRef.current += 1;
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      setServerUrl(getApiUrl());
      setServerStatus('');
      setServerOpen(true);
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 2200);
  };

  const handleCheckUpdates = async () => {
    if (updateBusy || !window.electronAPI?.checkForUpdates) return;
    setUpdateBusy(true);
    setUpdateStatus({ state: 'checking' });
    try {
      const res = await window.electronAPI.checkForUpdates();
      if (!res.ok && res.error) {
        setUpdateStatus({ state: 'error', message: res.error });
        setUpdateBusy(false);
      } else if (res.state === 'not-available') {
        setUpdateStatus({ state: 'not-available', version: res.version });
        setUpdateBusy(false);
      }
    } catch (reason) {
      setUpdateStatus({ state: 'error', message: (reason as Error).message });
      setUpdateBusy(false);
    }
  };

  useEffect(() => {
    if (searchParams.get('report') === '1') {
      setReportOpen(true);
      searchParams.delete('report');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (passwordOtpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setPasswordOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [passwordOtpCooldown]);

  useEffect(() => {
    if (emailOtpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setEmailOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [emailOtpCooldown]);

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

  const changeLanguage = async (nextLang: string) => {
    setLangBusy(true);
    setNotice('');
    setError('');
    try {
      const next = await api<User>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ preferred_language: nextLang }),
      });
      persistUser(next);
      const label = LANGUAGES.find((l) => l.code === nextLang)?.label || nextLang;
      setNotice(`Đã cập nhật ngôn ngữ dịch bài viết: ${label}.`);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLangBusy(false);
    }
  };

  const togglePrivacy = async () => {
    setPrivacyBusy(true);
    setNotice('');
    setError('');
    try {
      const next = await api<User>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ is_private: !user.is_private }),
      });
      persistUser(next);
      setNotice(next.is_private ? 'Đã chuyển tài khoản sang riêng tư.' : 'Tài khoản hiện công khai.');
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setPrivacyBusy(false);
    }
  };

  const deactivate = async () => {
    if (!confirm('Tạm vô hiệu hóa tài khoản? Bạn có thể kích hoạt lại bằng cách đăng nhập.')) return;
    setError('');
    try {
      await api('/users/me', { method: 'DELETE' });
      logout();
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const openBlockedDialog = async () => {
    setBlockedOpen(true);
    setBlockedLoading(true);
    try {
      const data = await api<Page<User>>('/users/me/blocked?limit=100');
      setBlockedUsers(data.items);
    } catch (reason) {
      setError((reason as Error).message);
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
      setError((reason as Error).message);
    } finally {
      setUnblockingId('');
    }
  };

  const openPasswordDialog = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordCode('');
    setPasswordOtpSent(false);
    setPasswordDevCode('');
    setPasswordError('');
    setPasswordOpen(true);
  };

  const sendPasswordOtp = async () => {
    if (passwordOtpBusy || passwordOtpCooldown > 0) return;
    setPasswordOtpBusy(true);
    setPasswordError('');
    setPasswordDevCode('');
    try {
      const res = await api<{ message: string; cooldown_seconds?: number; dev_code?: string }>(
        '/auth/change-password/request-code',
        { method: 'POST' },
      );
      setPasswordOtpSent(true);
      setPasswordOtpCooldown(res.cooldown_seconds || 60);
      if (res.dev_code) setPasswordDevCode(res.dev_code);
    } catch (reason) {
      setPasswordError((reason as Error).message);
    } finally {
      setPasswordOtpBusy(false);
    }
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
    if (passwordCode.trim().length !== 6) {
      setPasswordError('Vui lòng nhập đủ mã xác thực 6 chữ số gửi tới email của bạn.');
      return;
    }
    setPasswordBusy(true);
    setPasswordError('');
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          verification_code: passwordCode.trim(),
        }),
      });
      setPasswordOpen(false);
      setNotice('Đã đổi mật khẩu thành công.');
    } catch (reason) {
      setPasswordError((reason as Error).message);
    } finally {
      setPasswordBusy(false);
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) {
      playNotificationSound();
      setNotice('Đã bật âm thanh thông báo & tương tác.');
    } else {
      setNotice('Đã tắt âm thanh thông báo & tương tác.');
    }
  };

  const openEmailDialog = () => {
    setNewEmail('');
    setEmailCode('');
    setEmailOtpSent(false);
    setEmailDevCode('');
    setEmailError('');
    setEmailOpen(true);
  };

  const sendChangeEmailOtp = async () => {
    if (emailOtpBusy || emailOtpCooldown > 0) return;
    if (!newEmail.trim()) {
      setEmailError('Vui lòng nhập địa chỉ email mới trước khi gửi mã.');
      return;
    }
    setEmailOtpBusy(true);
    setEmailError('');
    setEmailDevCode('');
    try {
      const res = await api<{ message: string; cooldown_seconds?: number; dev_code?: string }>(
        '/auth/change-email/request-code',
        {
          method: 'POST',
          body: JSON.stringify({ new_email: newEmail.trim() }),
        },
      );
      setEmailOtpSent(true);
      setEmailOtpCooldown(res.cooldown_seconds || 60);
      if (res.dev_code) setEmailDevCode(res.dev_code);
    } catch (reason) {
      setEmailError((reason as Error).message);
    } finally {
      setEmailOtpBusy(false);
    }
  };

  const submitChangeEmail = async (event: FormEvent) => {
    event.preventDefault();
    if (emailBusy) return;
    if (emailCode.trim().length !== 6) {
      setEmailError('Vui lòng nhập đủ mã xác thực 6 chữ số gửi về email hiện tại.');
      return;
    }
    setEmailBusy(true);
    setEmailError('');
    try {
      const next = await api<User>('/auth/change-email', {
        method: 'POST',
        body: JSON.stringify({
          new_email: newEmail.trim(),
          verification_code: emailCode.trim(),
        }),
      });
      persistUser(next);
      setEmailOpen(false);
      setNotice(`Đã cập nhật địa chỉ email sang ${next.email}.`);
    } catch (reason) {
      setEmailError((reason as Error).message);
    } finally {
      setEmailBusy(false);
    }
  };

  const submitSystemReport = async (event: FormEvent) => {
    event.preventDefault();
    if (reportBusy) return;
    if (reportDetails.trim().length < 5) {
      setReportError('Vui lòng mô tả chi tiết vấn đề hoặc yêu cầu (tối thiểu 5 ký tự).');
      return;
    }
    setReportBusy(true);
    setReportError('');
    try {
      await api('/reports', {
        method: 'POST',
        body: JSON.stringify({
          category: 'system',
          reason: reportReason,
          details: reportDetails.trim(),
        }),
      });
      setReportOpen(false);
      setReportDetails('');
      setNotice('Đã gửi báo cáo tới đội ngũ Quản trị viên. Bạn sẽ nhận được thông báo khi có phản hồi.');
    } catch (reason) {
      setReportError((reason as Error).message);
    } finally {
      setReportBusy(false);
    }
  };

  const saveDesktopServer = async (event: FormEvent) => {
    event.preventDefault();
    setServerBusy(true);
    setServerStatus('');
    try {
      const normalized = setApiUrl(serverUrl);
      const origin = normalized.startsWith('http') ? new URL(normalized).origin : window.location.origin;
      const res = await fetch(`${origin}/health`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setServerStatus(`Đã lưu và kết nối thành công tới ${normalized}`);
    } catch (reason) {
      setServerStatus(`Đã lưu nhưng không kiểm tra được /health: ${(reason as Error).message}`);
    } finally {
      setServerBusy(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <p className="eyebrow">TÙY CHỌN ỨNG DỤNG &amp; BẢO MẬT</p>
        <h1>Cài đặt</h1>
      </div>

      {notice && <p className="settings-notice settings-page-notice form-success" role="status">{notice}</p>}
      {error && <p className="settings-notice settings-page-notice form-error" role="alert">{error}</p>}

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
              <small>Quản lý tài khoản, cấp quyền Admin, gắn tích xanh và xử lý báo cáo</small>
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
          <Globe />
          <span>
            <b>Ngôn ngữ dịch bài viết</b>
            <small>Ngôn ngữ đích khi bấm &ldquo;Dịch bài viết&rdquo; bằng AI</small>
          </span>
          <select
            aria-label="Ngôn ngữ dịch bài viết"
            value={user.preferred_language || 'vi'}
            disabled={langBusy}
            onChange={(event) => changeLanguage(event.target.value)}
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>{lang.label}</option>
            ))}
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

        <div className="settings-option">
          <Volume2 />
          <span>
            <b>Âm thanh thông báo &amp; tương tác</b>
            <small>{soundOn ? 'Đang bật âm thanh nhẹ khi tim, đăng lại, nhận tin nhắn & thông báo' : 'Đã tắt âm thanh'}</small>
          </span>
          <button
            className={soundOn ? 'toggle-switch active' : 'toggle-switch'}
            onClick={toggleSound}
            role="switch"
            aria-checked={soundOn}
            aria-label="Âm thanh thông báo và tương tác"
          >
            <span />
          </button>
        </div>

        <button type="button" onClick={openEmailDialog}>
          <Mail />
          <span>
            <b>Đổi địa chỉ email</b>
            <small>Email hiện tại: {user.email} (xác thực OTP về email hiện tại)</small>
          </span>
          <ChevronRight />
        </button>

        <button type="button" onClick={openPasswordDialog}>
          <KeyRound />
          <span>
            <b>Đổi mật khẩu</b>
            <small>Bắt buộc xác thực mã OTP gửi tới {user.email}</small>
          </span>
          <ChevronRight />
        </button>

        <button
          type="button"
          onClick={() => {
            setReportError('');
            setReportOpen(true);
          }}
        >
          <Flag />
          <span>
            <b>Báo cáo &amp; Gửi yêu cầu tới Quản trị viên</b>
            <small>Gửi báo lỗi, khiếu nại hoặc góp ý trực tiếp cho đội ngũ Admin</small>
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

        {isDesktopApp() && (
          <div className="settings-option settings-version-row">
            <Info />
            <span>
              <b>Phiên bản ứng dụng</b>
              <small>
                <button
                  type="button"
                  className="version-tap-btn"
                  onClick={handleVersionTap}
                  aria-label={`Phiên bản ${versionLabel}`}
                >
                  {versionLabel}
                </button>
                {updateStatus.state === 'not-available' && ' · Đã là bản mới nhất'}
                {updateStatus.state === 'available' && ` · Có bản mới v${updateStatus.version}`}
                {updateStatus.state === 'portable-available' && ` · Có bản mới v${updateStatus.version} (Portable)`}
                {updateStatus.state === 'downloading' && ` · Đang tải ${updateStatus.percent ?? 0}%`}
                {updateStatus.state === 'downloaded' && ` · Đã tải xong v${updateStatus.version}`}
                {updateStatus.state === 'error' && ` · ${updateStatus.message || 'Không kiểm tra được cập nhật'}`}
              </small>
            </span>
            <div className="settings-version-actions">
              {updateStatus.state === 'available' ? (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => window.electronAPI?.downloadUpdate().catch(() => undefined)}
                >
                  <Download size={14} /> Tải về
                </button>
              ) : updateStatus.state === 'portable-available' && updateStatus.releaseUrl ? (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => openExternalLink(updateStatus.releaseUrl!)}
                >
                  <Download size={14} /> Tải bản mới
                </button>
              ) : updateStatus.state === 'downloaded' ? (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => window.electronAPI?.installUpdate().catch(() => undefined)}
                >
                  <RefreshCw size={14} /> Khởi động lại
                </button>
              ) : (
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={updateBusy || updateStatus.state === 'downloading'}
                  onClick={handleCheckUpdates}
                >
                  {updateBusy ? (
                    <><LoaderCircle size={14} className="spin" /> Đang kiểm tra…</>
                  ) : (
                    <><RefreshCw size={14} /> Kiểm tra cập nhật</>
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        <button className="danger" onClick={deactivate}>
          <Trash2 />
          <span>
            <b>Vô hiệu hóa tài khoản</b>
            <small>
              {user.role === 'admin'
                ? 'Chỉ thực hiện được khi hệ thống có hơn 2 quản trị viên'
                : 'Ẩn hồ sơ và nội dung của bạn'}
            </small>
          </span>
          <ChevronRight />
        </button>
      </section>

      {passwordOpen && (
        <Dialog title="Đổi mật khẩu" onClose={() => setPasswordOpen(false)} busy={passwordBusy}>
          <form className="feature-form" onSubmit={submitPassword}>
            <div className="otp-info-box">
              <MailCheck size={18} />
              <span>
                Để bảo vệ tài khoản, hãy bấm <b>Gửi mã xác thực</b> để nhận mã OTP 6 chữ số qua email <b>{user.email}</b>.
              </span>
            </div>
            <label>
              Mật khẩu hiện tại
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
                autoFocus
                disabled={passwordBusy}
                placeholder="Nhập mật khẩu hiện tại"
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
                placeholder="Nhập mật khẩu mới"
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
                placeholder="Nhập lại mật khẩu mới"
              />
            </label>
            <label>
              Mã xác thực email (OTP 6 chữ số)
              <div className="otp-row">
                <input
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={passwordCode}
                  onChange={(event) => setPasswordCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  disabled={passwordBusy}
                  placeholder="Nhập mã 6 chữ số"
                  className="otp-code-field"
                />
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={passwordOtpBusy || passwordOtpCooldown > 0}
                  onClick={sendPasswordOtp}
                >
                  {passwordOtpBusy
                    ? 'Đang gửi...'
                    : passwordOtpCooldown > 0
                      ? `Gửi lại (${passwordOtpCooldown}s)`
                      : passwordOtpSent
                        ? 'Gửi lại mã'
                        : 'Gửi mã xác thực'}
                </button>
              </div>
            </label>
            {passwordDevCode && <p className="dev-hint">Mã test (debug): <b>{passwordDevCode}</b></p>}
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

      {emailOpen && (
        <Dialog title="Đổi địa chỉ email" onClose={() => setEmailOpen(false)} busy={emailBusy}>
          <form className="feature-form" onSubmit={submitChangeEmail}>
            <div className="otp-info-box">
              <MailCheck size={18} />
              <span>
                Nhập địa chỉ email mới rồi bấm <b>Gửi mã xác thực</b>. Mã OTP 6 chữ số sẽ được gửi về <b>email hiện tại ({user.email})</b> để xác nhận.
              </span>
            </div>
            <label>
              Địa chỉ email mới
              <input
                type="email"
                required
                autoFocus
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                disabled={emailBusy}
                placeholder="Nhập địa chỉ email mới"
              />
            </label>
            <label>
              Mã xác thực gửi về email hiện tại
              <div className="otp-row">
                <input
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={emailCode}
                  onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  disabled={emailBusy}
                  placeholder="Nhập mã 6 chữ số"
                  className="otp-code-field"
                />
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={emailOtpBusy || emailOtpCooldown > 0}
                  onClick={sendChangeEmailOtp}
                >
                  {emailOtpBusy
                    ? 'Đang gửi...'
                    : emailOtpCooldown > 0
                      ? `Gửi lại (${emailOtpCooldown}s)`
                      : emailOtpSent
                        ? 'Gửi lại mã'
                        : 'Gửi mã xác thực'}
                </button>
              </div>
            </label>
            {emailDevCode && <p className="dev-hint">Mã test (debug): <b>{emailDevCode}</b></p>}
            {emailError && <p className="form-error" role="alert">{emailError}</p>}
            <footer>
              <button type="button" className="secondary-btn" onClick={() => setEmailOpen(false)} disabled={emailBusy}>
                Hủy
              </button>
              <button type="submit" className="primary-btn" disabled={emailBusy}>
                {emailBusy ? 'Đang lưu...' : 'Xác nhận đổi email'}
              </button>
            </footer>
          </form>
        </Dialog>
      )}

      {reportOpen && (
        <Dialog title="Báo cáo &amp; Hỗ trợ" onClose={() => setReportOpen(false)} busy={reportBusy}>
          <form className="feature-form" onSubmit={submitSystemReport}>
            <small>
              Tài khoản Quản trị viên chỉ gửi tin nhắn đi (1 chiều). Mọi báo lỗi, khiếu nại hoặc yêu cầu hỗ trợ sẽ được gửi trực tiếp tới trang Quản trị để Admin xử lý.
            </small>
            <label>
              Loại báo cáo / yêu cầu
              <select value={reportReason} onChange={(event) => setReportReason(event.target.value)} disabled={reportBusy}>
                {SYSTEM_REPORT_REASONS.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              Nội dung chi tiết
              <textarea
                rows={5}
                maxLength={2000}
                required
                value={reportDetails}
                onChange={(event) => setReportDetails(event.target.value)}
                disabled={reportBusy}
                placeholder="Mô tả chi tiết sự cố, đường dẫn hoặc yêu cầu bạn muốn gửi tới quản trị viên..."
              />
            </label>
            {reportError && <p className="form-error" role="alert">{reportError}</p>}
            <footer>
              <button type="button" className="secondary-btn" onClick={() => setReportOpen(false)} disabled={reportBusy}>
                Hủy
              </button>
              <button type="submit" className="primary-btn" disabled={reportBusy || !reportDetails.trim()}>
                {reportBusy ? 'Đang gửi...' : 'Gửi báo cáo'}
              </button>
            </footer>
          </form>
        </Dialog>
      )}

      {serverOpen && (
        <Dialog title="Máy chủ kết nối (Desktop)" onClose={() => setServerOpen(false)} busy={serverBusy}>
          <form className="feature-form" onSubmit={saveDesktopServer}>
            <label>
              Địa chỉ API Server
              <input
                value={serverUrl}
                onChange={(event) => setServerUrl(event.target.value)}
                required
                placeholder="Nhập địa chỉ API (VD: http://localhost:8000/api/v1)"
              />
            </label>
            {serverStatus && (
              <p className={serverStatus.includes('thành công') ? 'form-success' : 'form-error'}>{serverStatus}</p>
            )}
            <footer>
              <button type="button" className="secondary-btn" onClick={() => setServerOpen(false)}>
                Đóng
              </button>
              <button type="submit" className="primary-btn" disabled={serverBusy}>
                {serverBusy ? 'Đang kiểm tra...' : 'Lưu & Kiểm tra'}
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
                      <b>{person.display_name}<UserBadges user={person} compact /></b>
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
