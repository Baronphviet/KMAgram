import { Download, LoaderCircle, RefreshCw, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isDesktopApp, openExternalLink } from '../utils/urls';

export function UpdateBanner() {
  const [status, setStatus] = useState<DesktopUpdateStatus | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!isDesktopApp() || !window.electronAPI?.onUpdateStatus) return;
    return window.electronAPI.onUpdateStatus((payload) => {
      if (payload.state === 'available' || payload.state === 'portable-available' || payload.state === 'downloading' || payload.state === 'downloaded') {
        setStatus(payload);
        setDismissed(false);
      }
    });
  }, []);

  if (!status || dismissed) return null;

  return (
    <div className="update-banner" role="status" aria-live="polite">
      <div className="update-banner-icon">
        {status.state === 'downloading' ? (
          <LoaderCircle size={17} className="spin" />
        ) : (
          <Sparkles size={17} />
        )}
      </div>
      <div className="update-banner-copy">
        {status.state === 'available' && (
          <>
            <b>Đã có bản cập nhật mới (v{status.version})</b>
            <small>Nhấn tải về để tự động cài đặt bản nâng cấp mới nhất.</small>
          </>
        )}
        {status.state === 'portable-available' && (
          <>
            <b>Đã có bản cập nhật mới (v{status.version})</b>
            <small>Bạn đang dùng bản Portable — bấm tải file mới nhất từ GitHub Releases.</small>
          </>
        )}
        {status.state === 'downloading' && (
          <>
            <b>Đang tải bản cập nhật… {status.percent ?? 0}%</b>
            <div className="update-progress-track">
              <span style={{ width: `${Math.min(100, Math.max(0, status.percent ?? 0))}%` }} />
            </div>
          </>
        )}
        {status.state === 'downloaded' && (
          <>
            <b>Đã tải xong v{status.version}</b>
            <small>Khởi động lại ứng dụng để áp dụng bản cập nhật ngay.</small>
          </>
        )}
      </div>
      <div className="update-banner-actions">
        {status.state === 'available' && (
          <button
            type="button"
            className="primary-btn"
            onClick={() => window.electronAPI?.downloadUpdate().catch(() => undefined)}
          >
            <Download size={14} /> Tải về
          </button>
        )}
        {status.state === 'portable-available' && status.releaseUrl && (
          <button
            type="button"
            className="primary-btn"
            onClick={() => openExternalLink(status.releaseUrl!)}
          >
            <Download size={14} /> Tải bản mới
          </button>
        )}
        {status.state === 'downloaded' && (
          <button
            type="button"
            className="primary-btn"
            onClick={() => window.electronAPI?.installUpdate().catch(() => undefined)}
          >
            <RefreshCw size={14} /> Khởi động lại
          </button>
        )}
        {status.state !== 'downloading' && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Ẩn thông báo cập nhật"
            onClick={() => setDismissed(true)}
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
