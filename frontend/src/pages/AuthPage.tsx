import { ArrowRight, Download, Eye, EyeOff, LoaderCircle, MailCheck } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiUrl, saveSession, setApiUrl } from '../api';
import { useAuth } from '../App';
import { Dialog } from '../components/Dialog';
import type { User } from '../types';
import { getPlatformVersionLabel, isDesktopApp } from '../utils/urls';

type TokenPair = { access_token: string; refresh_token: string; user: User };
type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthPage({ initialMode = 'login' }: { initialMode?: AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [message, setMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { setUser } = useAuth();

  // Registration 2-step OTP state
  const [regStep, setRegStep] = useState<'form' | 'otp'>('form');
  const [regData, setRegData] = useState({ display_name: '', username: '', email: '', password: '' });
  const [regCode, setRegCode] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [devCodeHint, setDevCodeHint] = useState('');

  // Hidden desktop server config dialog (tap version 5x or press Ctrl+Shift+S)
  const [serverDialogOpen, setServerDialogOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getApiUrl());
  const [serverStatus, setServerStatus] = useState('');
  const [serverBusy, setServerBusy] = useState(false);
  const [versionLabel, setVersionLabel] = useState(() => (isDesktopApp() ? getPlatformVersionLabel() : ''));
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const register = mode === 'register';
  const recovering = mode === 'forgot' || mode === 'reset';

  useEffect(() => {
    if (!isDesktopApp()) return;
    window.electronAPI?.getAppVersion?.().then((ver) => {
      setVersionLabel(getPlatformVersionLabel(window.electronAPI?.platform, ver));
    }).catch(() => undefined);
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        setServerUrl(getApiUrl());
        setServerStatus('');
        setServerDialogOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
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
      setServerDialogOpen(true);
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 2200);
  };

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  const changeMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setMessage('');
    setDevCodeHint('');
    if (next === 'register') {
      setRegStep('form');
      setRegCode('');
    }
  };

  const requestRegisterOtp = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    setDevCodeHint('');
    try {
      const res = await api<{
        message: string;
        cooldown_seconds?: number;
        dev_code?: string;
      }>('/auth/register/request-code', {
        method: 'POST',
        body: JSON.stringify({
          email: regData.email.trim(),
          username: regData.username.trim(),
        }),
        auth: false,
      });
      setRegStep('otp');
      setOtpCooldown(res.cooldown_seconds || 60);
      setMessage(res.message || 'Đã gửi mã xác thực 6 chữ số tới email của bạn.');
      if (res.dev_code) setDevCodeHint(res.dev_code);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    if (mode === 'register' && regStep === 'form') {
      if (!regData.display_name.trim() || regData.username.trim().length < 3 || regData.password.length < 8) {
        setError('Vui lòng kiểm tra lại tên hiển thị, username (tối thiểu 3 ký tự) và mật khẩu (tối thiểu 8 ký tự).');
        return;
      }
      await requestRegisterOtp();
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (mode === 'register' && regStep === 'otp') {
        const data = await api<TokenPair>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            display_name: regData.display_name.trim(),
            username: regData.username.trim(),
            email: regData.email.trim(),
            password: regData.password,
            verification_code: regCode.trim(),
          }),
          auth: false,
        });
        saveSession(data);
        setUser(data.user);
        return;
      }

      if (mode === 'forgot') {
        const emailVal = forgotEmail.trim() || String(values.email || '').trim();
        const data = await api<{ message: string; dev_code?: string }>('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: emailVal }),
          auth: false,
        });
        setForgotEmail(emailVal);
        setForgotCode('');
        setMode('reset');
        setMessage(
          data.message ||
            `Đã gửi mã xác thực 6 chữ số tới ${emailVal}. Vui lòng kiểm tra hộp thư (kể cả thư rác).`,
        );
        if (data.dev_code) {
          setDevCodeHint(data.dev_code);
        }
        return;
      }

      if (mode === 'reset') {
        if (values.password !== values.confirm_password) {
          throw new Error('Mật khẩu xác nhận chưa khớp.');
        }
        if (forgotCode.trim().length !== 6) {
          throw new Error('Vui lòng nhập đủ mã xác thực 6 chữ số đã gửi tới email của bạn.');
        }
        await api('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({
            email: forgotEmail.trim(),
            verification_code: forgotCode.trim(),
            new_password: values.password,
          }),
          auth: false,
        });
        setForgotCode('');
        setDevCodeHint('');
        setMode('login');
        setMessage('Đã đặt lại mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.');
        return;
      }

      const data = await api<TokenPair>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ login: String(values.login || '').trim(), password: values.password }),
        auth: false,
      });
      saveSession(data);
      setUser(data.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const testAndSaveServer = async (event: FormEvent) => {
    event.preventDefault();
    setServerBusy(true);
    setServerStatus('');
    try {
      const normalized = setApiUrl(serverUrl);
      const origin = normalized.startsWith('http') ? new URL(normalized).origin : window.location.origin;
      const res = await fetch(`${origin}/health`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setServerStatus(`Kết nối thành công tới ${normalized}`);
    } catch (reason) {
      setServerStatus(`Đã lưu URL nhưng không kiểm tra được /health: ${(reason as Error).message}`);
    } finally {
      setServerBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-glow one" /><div className="auth-glow two" />
      <section className="auth-intro">
        <div className="auth-logo">K</div><p className="eyebrow">KMAGRAM</p>
        <h1>Chia sẻ những<br />khoảnh khắc <em>đáng nhớ.</em></h1>
        <p>Kết nối bạn bè, đăng ảnh, video ngắn và khám phá cảm hứng từ cộng đồng KMA.</p>
      </section>
      <section className="auth-card-wrap"><div className="auth-card">
        <div>
          <p className="eyebrow">
            {recovering
              ? 'KHÔI PHỤC TÀI KHOẢN'
              : register
                ? (regStep === 'otp' ? 'XÁC THỰC EMAIL' : 'TẠO TÀI KHOẢN')
                : 'CHÀO MỪNG TRỞ LẠI'}
          </p>
          <h2>
            {mode === 'forgot'
              ? 'Quên mật khẩu'
              : mode === 'reset'
                ? 'Đặt lại mật khẩu'
                : register
                  ? (regStep === 'otp' ? 'Nhập mã xác thực' : 'Tham gia KMAgram')
                  : 'Đăng nhập'}
          </h2>
        </div>

        <form onSubmit={submit} key={`${mode}-${regStep}`}>
          <fieldset className="feature-fieldset" disabled={busy}>
            {mode === 'register' && regStep === 'form' && (
              <>
                <label>
                  Tên hiển thị
                  <input
                    name="display_name"
                    required
                    value={regData.display_name}
                    onChange={(e) => setRegData({ ...regData, display_name: e.target.value })}
                    placeholder="Nhập tên hiển thị của bạn"
                  />
                </label>
                <label>
                  Username
                  <input
                    name="username"
                    required
                    minLength={3}
                    maxLength={30}
                    pattern="^[a-zA-Z0-9_.]+$"
                    value={regData.username}
                    onChange={(e) => setRegData({ ...regData, username: e.target.value })}
                    placeholder="Nhập username (chỉ chữ, số, . và _)"
                  />
                </label>
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={regData.email}
                    onChange={(e) => setRegData({ ...regData, email: e.target.value })}
                    placeholder="Nhập địa chỉ email để xác thực"
                  />
                </label>
                <label>
                  Mật khẩu
                  <div className="password-field">
                    <input
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      value={regData.password}
                      onChange={(e) => setRegData({ ...regData, password: e.target.value })}
                      placeholder="Nhập mật khẩu (tối thiểu 8 ký tự)"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                </label>
              </>
            )}

            {mode === 'register' && regStep === 'otp' && (
              <>
                <div className="otp-info-box">
                  <MailCheck size={18} />
                  <span>
                    Chúng tôi đã gửi mã xác thực 6 chữ số tới <b>{regData.email}</b>. Vui lòng kiểm tra hộp thư (kể cả thư rác).
                  </span>
                </div>
                <label>
                  Mã xác thực email (6 chữ số)
                  <input
                    name="verification_code"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    autoFocus
                    value={regCode}
                    onChange={(e) => setRegCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Nhập mã 6 chữ số"
                    className="otp-input"
                  />
                </label>
                <div className="otp-actions-row">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => { setRegStep('form'); setError(''); }}
                  >
                    Sửa thông tin
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={otpCooldown > 0 || busy}
                    onClick={requestRegisterOtp}
                  >
                    {otpCooldown > 0 ? `Gửi lại (${otpCooldown}s)` : 'Gửi lại mã'}
                  </button>
                </div>
                {devCodeHint && <p className="dev-hint">Mã test (debug): <b>{devCodeHint}</b></p>}
              </>
            )}

            {mode === 'login' && (
              <>
                <label>
                  Email hoặc tên đăng nhập
                  <input
                    name="login"
                    required
                    autoComplete="username"
                    placeholder="Nhập email hoặc tên đăng nhập"
                  />
                </label>
                <label>
                  Mật khẩu
                  <div className="password-field">
                    <input
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      maxLength={128}
                      autoComplete="current-password"
                      placeholder="Nhập mật khẩu"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                </label>
              </>
            )}

            {mode === 'forgot' && (
              <>
                <p className="auth-helper-text">
                  Hệ thống sẽ gửi <b>mã xác thực OTP 6 chữ số</b> tới email đăng ký của bạn (tương tự bước đổi mật khẩu). Giới hạn <b>1 lần / 5 giờ</b> cho mỗi tài khoản.
                </p>
                <label>
                  Email đăng ký
                  <input
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={forgotEmail}
                    onChange={(event) => setForgotEmail(event.target.value)}
                    placeholder="Nhập email đã đăng ký tài khoản"
                  />
                </label>
              </>
            )}

            {mode === 'reset' && (
              <>
                {forgotEmail && (
                  <div className="otp-info-box">
                    <MailCheck size={18} />
                    <span>
                      Nhập mã xác thực 6 chữ số đã gửi tới <b>{forgotEmail}</b> (kiểm tra cả thư rác) và mật khẩu mới.
                    </span>
                  </div>
                )}
                <label>
                  Email đăng ký
                  <input
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={forgotEmail}
                    onChange={(event) => setForgotEmail(event.target.value)}
                    placeholder="Nhập email đã đăng ký tài khoản"
                  />
                </label>
                <label>
                  Mã xác thực email (6 chữ số)
                  <input
                    name="verification_code"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    autoFocus={Boolean(forgotEmail)}
                    value={forgotCode}
                    onChange={(event) => setForgotCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Nhập mã 6 chữ số"
                    className="otp-input"
                  />
                </label>
                {devCodeHint && <p className="dev-hint">Mã test (debug): <b>{devCodeHint}</b></p>}
                <label>
                  Mật khẩu mới
                  <div className="password-field">
                    <input
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="Nhập mật khẩu mới (tối thiểu 8 ký tự)"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                </label>
                <label>
                  Xác nhận mật khẩu mới
                  <input
                    name="confirm_password"
                    type="password"
                    required
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder="Nhập lại mật khẩu mới"
                  />
                </label>
              </>
            )}
          </fieldset>

          {error && <p className="form-error">{error}</p>}
          {message && <p className="form-success" role="status">{message}</p>}

          <button className="auth-submit" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" />
            ) : (
              <>
                <span>
                  {mode === 'forgot'
                    ? 'Gửi mã xác nhận'
                    : mode === 'reset'
                      ? 'Xác nhận & Đặt lại mật khẩu'
                      : register
                        ? (regStep === 'otp' ? 'Xác nhận & Tạo tài khoản' : 'Gửi mã xác thực email')
                        : 'Tiếp tục'}
                </span>
                <ArrowRight />
              </>
            )}
          </button>
        </form>

        {mode === 'login' && (
          <p className="auth-switch">
            <button disabled={busy} onClick={() => changeMode('forgot')}>Quên mật khẩu?</button>
          </p>
        )}

        {recovering ? (
          <>
            <p className="auth-switch">
              <button disabled={busy} onClick={() => changeMode(mode === 'forgot' ? 'reset' : 'forgot')}>
                {mode === 'forgot' ? 'Tôi đã có mã xác nhận' : 'Gửi lại mã xác nhận'}
              </button>
            </p>
            <p className="auth-switch">
              <button disabled={busy} onClick={() => changeMode('login')}>Quay lại đăng nhập</button>
            </p>
          </>
        ) : (
          <p className="auth-switch">
            {register ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'}{' '}
            <button disabled={busy} onClick={() => changeMode(register ? 'login' : 'register')}>
              {register ? 'Đăng nhập' : 'Đăng ký ngay'}
            </button>
          </p>
        )}

        <div className="auth-download-wrap">
          {isDesktopApp() ? (
            <button
              type="button"
              className="version-tap-btn"
              onClick={handleVersionTap}
              aria-label={`Phiên bản ${versionLabel}`}
            >
              {versionLabel}
            </button>
          ) : (
            <Link to="/download" className="auth-download-link">
              <Download size={14} /> Tải ứng dụng
            </Link>
          )}
        </div>
      </div></section>

      {serverDialogOpen && (
        <Dialog title="Cấu hình máy chủ API (Desktop)" onClose={() => setServerDialogOpen(false)} busy={serverBusy}>
          <form className="feature-form" onSubmit={testAndSaveServer}>
            <label>
              Địa chỉ API Server
              <input
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                required
                placeholder="Nhập địa chỉ API (VD: http://localhost:8000/api/v1)"
              />
            </label>
            <small>Dùng khi ứng dụng Desktop kết nối tới server LAN hoặc domain riêng.</small>
            {serverStatus && <p className={serverStatus.includes('thành công') ? 'form-success' : 'form-error'}>{serverStatus}</p>}
            <footer>
              <button type="button" className="secondary-btn" onClick={() => setServerDialogOpen(false)}>
                Đóng
              </button>
              <button type="submit" className="primary-btn" disabled={serverBusy}>
                {serverBusy ? 'Đang kiểm tra...' : 'Lưu & Kiểm tra'}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </main>
  );
}
