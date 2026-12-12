# KMAgram Design System (MASTER)

> Single Source of Truth cho toàn bộ giao diện Web, Desktop (Electron) và Mobile/iPhone PWA của **KMAgram**.

## 1. Phong cách & Nguyên tắc cốt lõi
- **Phong cách:** Clean Modern Social — **OLED Dark** (mặc định) & **Crisp Light** (tương phản cao).
- **Mọi màu nền, chữ, viền và bóng đổ** bắt buộc đi qua CSS semantic tokens (`frontend/src/styles/tokens.css`). Tuyệt đối không hardcode `#111`, `#262626`, `white`, `#eee` trong các component hoặc rule bề mặt.
- **Độ tương phản:** Tối thiểu `4.5:1` cho văn bản thường và `3:1` cho icon/viền tương tác ở cả Dark Mode và Light Mode.
- **Vùng chạm (Touch Target):** Mọi nút bấm/liên kết tương tác trên mobile đạt tối thiểu `44×44px` (`40×40px` trên desktop).
- **Accessibility:** Mọi phần tử tương tác hỗ trợ bàn phím với `:focus-visible` rõ nét (`--ring`) và tôn trọng `@media (prefers-reduced-motion: reduce)`.

## 2. Semantic Color Tokens

| Token | Dark Mode (Default) | Light Mode (`[data-theme='light']`) | Mục đích |
| --- | --- | --- | --- |
| `--bg` | `#090b0e` | `#ffffff` | Nền trang chính |
| `--surface` | `#111419` | `#ffffff` | Thẻ nội dung, khung chính |
| `--surface-2` | `#181d24` | `#f3f5f8` | Nền phụ, ô tìm kiếm, badge |
| `--surface-hover` | `#1f2630` | `#e9edf2` | Trạng thái hover |
| `--dialog-bg` | `#14181f` | `#ffffff` | Modal, dropdown, popover |
| `--input-bg` | `#151921` | `#f5f7fa` | Trường nhập liệu |
| `--line` | `#232933` | `#e2e6ec` | Đường kẻ phân cách |
| `--line-strong` | `#323b48` | `#cbd2dc` | Viền input/button nổi |
| `--text` | `#f3f5f7` | `#0f1419` | Chữ chính |
| `--text-secondary` | `#cfd5dd` | `#334155` | Chữ phụ, mô tả dài |
| `--muted` | `#8b949e` | `#64748b` | Nhãn phụ, thời gian |
| `--primary` | `#0095f6` | `#0095f6` | Nút hành động chính |
| `--like` | `#e11d48` | `#e11d48` | Tim / Thích |
| `--repost` | `#10b981` | `#059669` | Đăng lại |
| `--bookmark` | `#f59e0b` | `#d97706` | Lưu bài viết |
| `--brand-gradient` | `linear-gradient(145deg, #833ab4, #fd1d1d 58%, #fcb045)` | giữ nguyên | Logo & story ring |

## 3. Typography
- **Body (`--font-sans`):** `'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
- **Display/Headings (`--font-display`):** `'Outfit', 'Inter', system-ui, sans-serif`
- **Mobile Input Guard:** `input, textarea, select` giữ `font-size: 16px` tại `<= 767px` để ngăn iOS Safari auto-zoom.

## 4. Video & Media Experience (Instagram-Smooth)
- **Feed Video (`FeedVideo`):** Auto-play mặc định ở trạng thái tắt tiếng (`muted`) khi cuộn vào khung nhìn (`IntersectionObserver`), tạm dừng khi cuộn ra, chạm/click để phát hoặc tạm dừng, nút bật/tắt tiếng ở góc dưới phải, thanh tiến trình mảnh ở cạnh đáy, luôn gắn `playsInline` + `preload="metadata"`.
- **Multi-Media Carousel:** Cuộn ngang snap (`scroll-snap-type: x mandatory`), badge chỉ số `1 / N` ở góc trên phải, nút điều hướng trái/phải trên desktop và chấm tròn pagination phía dưới.
- **Shorts:** Khung `9:16`, double-tap thả tim kèm hiệu ứng heart burst, thanh tiến trình mượt ở cạnh đáy.
