import { LoaderCircle, RefreshCw, Wrench } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { getApiUrl, setApiUrl } from '../api';
import { getPlatformVersionLabel, isDesktopApp } from '../utils/urls';
import { Dialog } from './Dialog';

type Props = {
  versionLabel?: string;
  onRetry: () => Promise<boolean>;
};

export function MaintenanceScreen({ versionLabel, onRetry }: Props) {
  const [countdown, setCountdown] = useState(15);
  const [checking, setChecking] = useState(false);
  const [serverOpen, setServerOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getApiUrl());
  const [serverStatus, setServerStatus] = useState('');
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const label = versionLabel || (isDesktopApp() ? getPlatformVersionLabel() : 'web');

  const triggerRetry = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const ok = await onRetry();
      if (!ok) setCountdown(15);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void triggerRetry();
          return 15;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleVersionTap = () => {
    if (!isDesktopApp()) return;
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

  const saveServer = async (event: FormEvent) => {
    event.preventDefault();
    setServerStatus('');
    const normalized = setApiUrl(serverUrl);
    const ok = await onRetry();
    if (ok) {
      setServerOpen(false);
    } else {
      setServerStatus(`Đã lưu ${normalized} nhưng máy chủ chưa phản hồi.`);
    }
  };

  return (
    <main className="maintenance-page">
      <div className="auth-glow one" />
      <div className="auth-glow two" />
      <section className="maintenance-card">
        <div className="auth-logo maintenance-logo">K</div>
        <div className="maintenance-pill">
          <Wrench size={13} /> Đang bảo trì hệ thống
        </div>
        <h1>KMAgram tạm ngừng để nâng cấp</h1>
        <p>
          Máy chủ đang được bảo trì hoặc cập nhật module mới. Vui lòng chờ ít phút — ứng dụng sẽ tự động kết nối lại ngay khi hệ thống sẵn sàng.
        </p>
        <button type="button" className="primary-btn maintenance-retry-btn" onClick={triggerRetry} disabled={checking}>
          {checking ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}
          {checking ? 'Đang kiểm tra...' : 'Thử kết nối lại ngay'}
        </button>
        <small className="maintenance-meta">
          Tự động thử lại sau <b>{countdown}s</b> ·{' '}
          <button type="button" className="version-tap-btn" onClick={handleVersionTap}>
            {label}
          </button>
        </small>
      </section>

      {serverOpen && (
        <Dialog title="Cấu hình máy chủ (Dev)" onClose={() => setServerOpen(false)}>
          <form className="feature-form" onSubmit={saveServer}>
            <label>
              Địa chỉ API Server
              <input
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                required
                placeholder="https://kmagram.tail72efea.ts.net/api/v1"
              />
            </label>
            {serverStatus && <p className="form-error">{serverStatus}</p>}
            <footer>
              <button type="button" className="secondary-btn" onClick={() => setServerOpen(false)}>Đóng</button>
              <button type="submit" className="primary-btn">Lưu &amp; Kết nối</button>
            </footer>
          </form>
        </Dialog>
      )}
    </main>
  );
}
