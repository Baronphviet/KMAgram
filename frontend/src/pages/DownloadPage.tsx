import { ArrowLeft, Camera, Download, ExternalLink, Monitor, Smartphone, Terminal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../App';

const RELEASES_URL = 'https://github.com/Baronphviet/KMAgram/releases';
const ACTIONS_URL = 'https://github.com/Baronphviet/KMAgram/actions/workflows/release.yml';

export function DownloadPage() {
  const { user } = useAuth();
  const backPath = user ? '/' : '/auth';

  return (
    <main className="download-page">
      <div className="auth-glow one" />
      <div className="auth-glow two" />
      <header className="download-header">
        <Link to={backPath} className="brand">
          <span className="brand-mark"><Camera /></span>
          <b>KMAgram</b>
        </Link>
        <Link to={backPath} className="secondary-btn">
          <ArrowLeft size={16} />
          <span>{user ? 'Về bảng tin' : 'Quay lại đăng nhập'}</span>
        </Link>
      </header>

      <section className="download-hero">
        <p className="eyebrow">ỨNG DỤNG ĐA NỀN TẢNG</p>
        <h1>Tải <em>KMAgram</em> cho mọi thiết bị</h1>
        <p>Sử dụng cùng một tài khoản trên máy tính Windows, Linux hoặc cài trực tiếp lên màn hình chính điện thoại iPhone và Android.</p>
      </section>

      <section className="download-grid" aria-label="Tùy chọn tải ứng dụng">
        <article className="download-card">
          <div className="download-card-icon"><Monitor size={24} /></div>
          <h2>Windows (.exe)</h2>
          <p>Dành cho Windows 10/11 (64-bit). Hỗ trợ cả bộ cài đặt (Setup) và bản chạy ngay (Portable).</p>
          <ul className="download-steps">
            <li>Tải tệp cài đặt <b>.exe</b> từ trang Releases hoặc Artifacts mới nhất.</li>
            <li>Mở tệp vừa tải để cài đặt hoặc chạy trực tiếp.</li>
            <li>Đăng nhập hoặc bấm <b>Cấu hình máy chủ</b> nếu kết nối server riêng.</li>
          </ul>
          <div className="download-card-actions">
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="primary-btn">
              <Download size={16} /> Tải bản Windows
            </a>
            <a href={ACTIONS_URL} target="_blank" rel="noreferrer" className="secondary-btn">
              <ExternalLink size={15} /> Bản build CI mới nhất
            </a>
          </div>
        </article>

        <article className="download-card">
          <div className="download-card-icon"><Terminal size={24} /></div>
          <h2>Linux (.AppImage)</h2>
          <p>Chạy trực tiếp trên Fedora, Ubuntu, Arch Linux (x64) không cần cài đặt phức tạp.</p>
          <ul className="download-steps">
            <li>Tải tệp <b>KMAgram-*.AppImage</b> từ Releases hoặc Artifacts.</li>
            <li>Cấp quyền thực thi và chạy từ Terminal:</li>
          </ul>
          <code className="download-code">chmod +x KMAgram-*.AppImage && ./KMAgram-*.AppImage</code>
          <div className="download-card-actions">
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="primary-btn">
              <Download size={16} /> Tải bản Linux
            </a>
            <a href={ACTIONS_URL} target="_blank" rel="noreferrer" className="secondary-btn">
              <ExternalLink size={15} /> Bản build CI mới nhất
            </a>
          </div>
        </article>

        <article className="download-card">
          <div className="download-card-icon"><Smartphone size={24} /></div>
          <h2>iPhone & Android (PWA)</h2>
          <p>Cài đặt trực tiếp lên màn hình chính chạy toàn màn hình mượt mà như app native, không cần App Store.</p>
          <ul className="download-steps">
            <li><b>iPhone (Safari):</b> Bấm nút <b>Chia sẻ (Share)</b> → chọn <b>Thêm vào Màn hình chính</b>.</li>
            <li><b>Android (Chrome):</b> Bấm menu <b>⋮</b> → chọn <b>Cài đặt ứng dụng / Thêm vào MH chính</b>.</li>
          </ul>
          <div className="download-card-actions">
            <Link to={backPath} className="primary-btn">
              <Smartphone size={16} /> Mở ngay trên trình duyệt
            </Link>
          </div>
        </article>
      </section>
    </main>
  );
}
