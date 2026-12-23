<div align="center">

# KMAgram

**Mạng xã hội đa nền tảng tích hợp AI Assistant (`@KMAI`), Nhắn tin Realtime, Quản trị đa Admin và Xác thực Email OTP**

<p>
  <img alt="FastAPI" src="https://img.shields.io/badge/Backend-FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/Database-PostgreSQL%2017-4169E1?style=flat-square&logo=postgresql&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/Frontend-React%2019%20%2B%20TypeScript-61DAFB?style=flat-square&logo=react&logoColor=black" />
  <img alt="Electron" src="https://img.shields.io/badge/Desktop-Electron%20(Linux%20%2B%20Windows)-47848F?style=flat-square&logo=electron&logoColor=white" />
  <img alt="NVIDIA NIM" src="https://img.shields.io/badge/AI-NVIDIA%20NIM%20%2B%20Vision-76B900?style=flat-square&logo=nvidia&logoColor=white" />
</p>

<p align="center">
  <b>Live Demo (Web / PWA):</b> <a href="https://kmagram.tail72efea.ts.net">https://kmagram.tail72efea.ts.net</a> &nbsp;·&nbsp;
  <b>Tải App Desktop (Linux / Windows):</b> <a href="https://github.com/Baronphviet/KMAgram/releases">GitHub Releases</a>
</p>

<img src="docs/screenshots/kmai-chatbot.png" width="860" alt="KMAgram — Giao diện Tin nhắn & Chatbot AI KMAI" />

</div>

---

## Mục lục

1. [Tổng quan & Hình ảnh Demo](#tổng-quan--hình-ảnh-demo)
2. [Kiến trúc hệ thống](#kiến-trúc-hệ-thống)
3. [Tính năng nổi bật](#tính-năng-nổi-bật)
4. [Công nghệ sử dụng](#công-nghệ-sử-dụng)
5. [Cấu trúc thư mục](#cấu-trúc-thư-mục)
6. [Chạy nhanh bằng Docker Compose (Cổng thống nhất)](#chạy-nhanh-bằng-docker-compose-cổng-thống-nhất)
7. [Ứng dụng Desktop (Linux & Windows)](#ứng-dụng-desktop-linux--windows)
8. [Cài đặt PWA trên điện thoại & Public HTTPS](#cài-đặt-pwa-trên-điện-thoại--public-https)
9. [Chạy thủ công không dùng Docker](#chạy-thủ-công-không-dùng-docker)
10. [Cấu hình biến môi trường (`.env`)](#cấu-hình-biến-môi-trường-env)
11. [API chính (`/api/v1`)](#api-chính-apiv1)
12. [Kiểm thử & Chất lượng mã nguồn](#kiểm-thử--chất-lượng-mã-nguồn)

---

## Tổng quan & Hình ảnh Demo

**KMAgram** là đồ án **Phát triển Phần mềm Ứng dụng (PTPMUD)** hướng tới trải nghiệm mạng xã hội hiện đại tương đương Instagram/Threads, hoạt động đồng nhất trên **Web**, **Desktop App (Linux `.AppImage` & Windows `.exe`)** và **Mobile PWA**.

| Chatbot AI `@KMAI` trong Tin nhắn | Thả Emoji Reaction cho từng tin nhắn |
| :---: | :---: |
| <img src="docs/screenshots/kmai-chatbot.png" width="430" alt="Chatbot AI KMAI" /> | <img src="docs/screenshots/message-reactions.png" width="430" alt="Thả cảm xúc tin nhắn" /> |

| Quản trị đa Admin (Khóa cứng `<= 2` & Tích xanh) | Luồng Báo cáo 3 tab thống nhất & Tự động xóa |
| :---: | :---: |
| <img src="docs/screenshots/admin-users.png" width="430" alt="Quản trị đa Admin" /> | <img src="docs/screenshots/admin-reports.png" width="430" alt="Quản trị báo cáo 3 tab" /> |

---

## Kiến trúc hệ thống

Toàn bộ Web, Desktop Linux, Desktop Windows và Mobile PWA kết nối vào **một cổng duy nhất** qua Nginx Reverse Proxy (`:5173` hoặc Cloudflare Tunnel `https://*.trycloudflare.com`):

```mermaid
flowchart LR
    subgraph Clients["Đa nền tảng (Chung 1 backend)"]
        Web["Web / Mobile PWA"]
        Linux["Desktop Linux (.AppImage)"]
        Win["Desktop Windows (.exe)"]
    end

    Nginx["Nginx Gateway (:5173)<br/>/ · /api/ (HTTP+WS) · /uploads/ · /health"]
    API["FastAPI Backend (:8000)<br/>Auth · Posts · AI · WS Hub · Moderation"]
    DB["PostgreSQL 17"]
    AI["NVIDIA NIM API<br/>(LLM + VL Fallback + Florence-2)"]
    SMTP["SMTP Email Server<br/>(OTP & Report Response)"]

    Web --> Nginx
    Linux --> Nginx
    Win --> Nginx
    Nginx --> API
    API --> DB
    API --> AI
    API --> SMTP
```

---

## Tính năng nổi bật

### 1. Xác thực Email OTP & Bảo mật tài khoản
- **Đăng ký bắt buộc xác thực Email (2 bước OTP 6 chữ số)**: kiểm tra trùng **email** và **username** không phân biệt chữ hoa/thường (`409` thông báo riêng biệt), cooldown gửi lại 60s, giới hạn 5 lần nhập sai.
- **Đăng nhập linh hoạt**: chấp nhận cả **Email** lẫn **Username** (không phân biệt hoa/thường).
- **Quên mật khẩu bằng OTP 6 chữ số** (không cần domain riêng): kiểm tra `404` ngay nếu email không có trong DB, **khóa cứng 1 lần / 5 giờ / tài khoản** (`429`), đặt lại xong tự thu hồi toàn bộ refresh token cũ.
- **Đổi Email & Đổi Mật khẩu trong Cài đặt (`/settings`)**: đều bắt buộc xác thực **OTP 6 chữ số** gửi về **email hiện tại**.
- Gửi email thật qua **SMTP (STARTTLS/SSL)**, kèm chế độ console fallback khi chạy dev (`THREADS_DEBUG=true` và chưa điền SMTP).

### 2. Trợ lý AI `@KMAI` (NVIDIA NIM + Fallback Model + Vision)
- **Dịch bài viết thông minh** theo ngôn ngữ cài đặt riêng của từng user (9 ngôn ngữ: VI, EN, JA, KO, ZH, FR, DE, ES, TH), tăng tốc bằng `enable_thinking=false`, cache theo `(post_id, updated_at, language)`. Nếu bài viết chứa liên kết, AI **tóm lược nội dung link trước rồi mới dịch**.
- **Bình luận `@KMAI` công khai & an toàn 3 lớp**:
  - Tự nhiên với cả lời chào ngắn (`@KMAI chào bạn`, `hi`, `alo`, `cảm ơn`) lẫn tóm tắt/giải thích bài viết.
  - **Chỉ dùng dữ liệu công khai** (từ chối bài private/bị ẩn).
  - Pre-filter chống prompt injection/tấn công mạng, rate limit `10 lượt / 10 phút`, output filter chặn rò rỉ API key/token.
  - **Không làm phiền thông báo**: phản hồi AI hiện realtime trong khung bình luận mà không tạo notification/âm thanh/toast.
- **Đọc hình ảnh thông minh 2 tầng (`vision_service.py`)**: bỏ qua ảnh khi chỉ chào hỏi; đọc đúng ảnh được nêu (VD: *"xem ảnh thứ 2"*); chọn ngẫu nhiên 1–2 ảnh mặc định với bài nhiều ảnh (tối đa 4 khi hỏi sâu); tự fallback từ NVIDIA VL sang **Florence-2 cục bộ** (cache theo `media_id`).
- **Chatbot AI trong Tin nhắn**: `@KMAI` **không có trang cá nhân** (`/kmai` chuyển thẳng vào khung chat); bấm `@KMAI` bất kỳ đâu hoặc nút **`KMAI`** trong Tin nhắn sẽ mở hội thoại trò chuyện, gửi ảnh và chia sẻ bài viết để nhờ phân tích.
- **Tự động chuyển model dự phòng** (`THREADS_NVIDIA_FALLBACK_MODELS`) khi model chính chậm/timeout.

### 3. Mạng xã hội, `@Mention`, Liên kết & Tương tác Realtime
- **Đăng bài & cập nhật tức thì không cần reload** (`FeedPage`, `ProfilePage`, `SearchPage`, `MessagesPage`).
- **Gợi ý `@mention` & in đậm tức thì (`MentionTextarea`)**: hỗ trợ phím mũi tên/`Tab`/`Enter`/`Esc`, bôi đậm `@username` & `@KMAI` ngay khi gõ bằng lớp phủ faux-bold khớp từng pixel không lệch con trỏ; gửi thông báo `MENTION` kèm deep-link highlight bình luận.
- **Liên kết đậm, bấm được & Xem trước Metadata (`LinkPreviewCard`)**: hỗ trợ URL dài chứa query/hash phức tạp (VD Google Sheets `?gid=...#gid=...`) và dạng `www.`; chống **SSRF** (chặn IP nội bộ/loopback/redirect độc hại), cache TTL 1 giờ.
- **Hiệu ứng & Âm thanh nhẹ (`Web Audio API`)**: hiệu ứng `like-pop`, `repost-pop`, Toast nổi bật kèm thanh tiến trình và âm thanh dịu nhẹ khi thả tim, đăng lại, nhận tin nhắn/thông báo (có công tắc bật/tắt trong **Cài đặt**).
- **Chia sẻ 2 tầng (`SharePostDialog`)**: ưu tiên **gửi thẳng vào Tin nhắn nội bộ** (chọn nhiều người + lời nhắn kèm thẻ preview bài viết), sau đó mới chia sẻ ra ngoài (copy link, Facebook, X, Telegram, Web Share).
- **Stories 24h, Shorts (≤ 60s), Hashtag `#`, Nested Replies, Block 2 chiều, Tài khoản riêng tư & Duyệt Follow**.

### 4. Tin nhắn trực tiếp Realtime & Emoji Reactions
- Chat 1-1 qua WebSocket (`/api/v1/ws/chat`) hỗ trợ chữ, ảnh, **thẻ bài viết chia sẻ**, trạng thái **Đã xem**, đếm tin chưa đọc.
- **Bộ chọn Emoji 4 tab** trong khung soạn tin nhắn **VÀ** **thả Emoji Reaction trực tiếp lên từng tin nhắn** (6 emote nhanh `❤️ 😂 😮 😢 😡 👍` + 6 emote mở rộng `🔥 👏 🎉 💯 🙏 😍`, đồng bộ realtime qua WebSocket `message.reaction_updated`, pill nhóm theo emoji & số lượng).

### 5. Hệ thống Đa Admin, Tích xanh & Báo cáo 3 tab thống nhất
- **Đa Quản trị viên (`ADMIN` + Tích xanh mặc định)**: Admin có thể cấp/gỡ quyền Admin và **gắn/gỡ tích xanh** cho người dùng thường.
- **Khóa cứng bảo vệ (`<= 2` Admin)**: chặn (`409`) mọi thao tác xóa, khóa, vô hiệu hóa hoặc gỡ quyền Admin khi tổng số Admin còn `<= 2`.
- **Nhắn tin Admin 1 chiều** (Admin gửi đi, user gửi báo cáo/hỗ trợ từ **Cài đặt**).
- **Luồng Báo cáo 3 tab thống nhất**:
  1. **`Chưa xử lý`** (mặc định): sắp xếp **lâu nhất ở trên cùng**, hiện rõ thời gian tương đối (`21 phút trước`, `1 ngày trước`...).
  2. **`Xử lý của tôi`**: khi Admin bấm **Nhận xử lý**, thẻ biến mất khỏi `Chưa xử lý` và **chỉ Admin đó mới thấy/xử lý được**.
  3. **`Đã xử lý`**: hoàn thành gửi phản hồi **đồng thời qua Tin nhắn 1 chiều & Email (SMTP)** kèm đầy đủ **múi giờ Việt Nam (`GMT+7`)** (`Thời gian gửi báo cáo`, `Thời gian phản hồi`, `Người xử lý`).
- **Xóa tay** chỉ áp dụng cho thẻ đã hoàn thành; **tự động xóa** (mặc định `10 ngày`, chỉnh linh hoạt trực tiếp trên thanh công cụ) cũng chỉ dọn thẻ đã hoàn thành quá hạn.

### 6. Đồng nhất Desktop App (Electron)
- **Single Instance Lock**, lưu/khôi phục kích thước & vị trí cửa sổ (`window-state.json`), menu chuột phải tiếng Việt, phím tắt chuẩn (`Ctrl+R`, `Alt+Left/Right`, `Ctrl +/-/0`), IPC clipboard, thông báo hệ điều hành (bấm nhảy thẳng tới route), badge `(N) KMAgram`.
- **Zero-Config & Cấu hình ẩn**: gắn sẵn domain cứng `https://kmagram.tail72efea.ts.net`; ẩn mục cấu hình server thủ công khỏi giao diện chính, thay bằng nhãn phiên bản (`windows-v1.0.1`, `linux-v1.0.1`). Nhấn vào nhãn phiên bản **5 lần** (hoặc **`Ctrl+Shift+S`**) để mở hộp cấu hình dev server.
- **Tự động cập nhật trong ứng dụng (`electron-updater`)**: tự kiểm tra ngầm sau 5s khi mở app cho **Linux `.AppImage`** & **Windows `setup.exe`** (thanh tiến trình `%`, nút **Khởi động lại & Cập nhật**); riêng bản **Windows Portable `.exe`** tự kiểm tra GitHub Releases và mở liên kết tải trực tiếp.
- **Trang bảo trì tĩnh**: Web tự phục vụ `maintenance.html` qua Nginx khi dừng API (`make maintenance-on` / `make maintenance-off`); Desktop tự hiển thị màn hình bảo trì với đồng hồ đếm ngược tự kết nối lại 15s ngay cả khi tắt toàn bộ `docker compose down`.

---

## Công nghệ sử dụng

| Lớp | Công nghệ |
| --- | --- |
| **Backend** | FastAPI, SQLAlchemy 2, PostgreSQL 17, Alembic, WebSockets, JWT, Argon2, httpx, Pillow, FFmpeg |
| **AI & Vision** | NVIDIA NIM OpenAI-compatible API (LLM + Fallback + VL), local Florence-2 fallback |
| **Email** | SMTP (`STARTTLS`/`SSL`) HTML tiếng Việt + console fallback khi dev |
| **Frontend** | React 19, TypeScript, Vite, React Router, `date-fns`, Lucide Icons, Web Audio API |
| **Desktop & Mobile** | Electron 35 (Linux `.AppImage`, Windows `.exe` NSIS/Portable), PWA (`sw.js`, manifest) |
| **Hạ tầng & CI/CD** | Docker Compose, Nginx, Cloudflare Tunnel, GitHub Actions (`release.yml`) |

---

## Cấu trúc thư mục

```text
KMAgram/
├── backend/                     # FastAPI API, WebSocket hub, AI services & migrations
│   ├── alembic/versions/        # Lịch sử migration PostgreSQL (đến 20261223_12)
│   ├── app/
│   │   ├── routers/             # auth, users, posts, feed, messages, moderation, ai, links...
│   │   ├── email_service.py     # Gửi OTP & phản hồi báo cáo qua SMTP
│   │   ├── kmai_service.py      # Dịch bài viết, @KMAI bình luận & chatbot DM
│   │   ├── nvidia_ai.py         # Client NVIDIA NIM + fallback chain
│   │   ├── vision_service.py    # Phân tích ảnh 2 tầng (NVIDIA VL -> Florence-2)
│   │   ├── link_preview.py      # Trích xuất metadata URL an toàn (chống SSRF)
│   │   └── main.py, models.py, schemas.py, config.py...
│   └── tests/                   # pytest (test_new_features.py, test_api.py...)
├── frontend/                    # React 19 + TypeScript + Vite + PWA
│   ├── src/
│   │   ├── components/          # PostCard, MentionTextarea, LinkPreviewCard, EmojiPicker...
│   │   ├── pages/               # AuthPage, FeedPage, MessagesPage, SettingsPage, AdminPage...
│   │   ├── styles/              # base.css & pages.css (OLED Dark / Crisp Light)
│   │   ├── utils/               # urls.ts, sound.ts, kmai.ts
│   │   └── api.ts, types.ts
│   ├── public/                  # Icons & PWA manifest/service worker
│   └── nginx.conf               # Reverse proxy thống nhất / · /api/ · /uploads/ · /health
├── desktop/                     # Electron shell & script build đa nền tảng
│   ├── build/                   # icon.png (Linux) & icon.ico (Windows)
│   ├── scripts/build-all.sh     # Build đồng bộ Linux .AppImage + Windows .exe qua Docker Wine
│   └── main.js, preload.js, package.json
├── docs/
│   └── screenshots/             # Hình ảnh demo dùng trong README
├── design-system/kmagram/       # Design tokens (MASTER.md)
├── tailscale/
│   └── serve.json               # Cấu hình Tailscale Funnel HTTPS -> http://web:80
├── .github/workflows/           # release.yml (CI build artifacts & release theo tag v*)
├── docker-compose.yml           # db + api + web (gateway) + tailscale (domain cứng miễn phí)
├── .env.example                 # Mẫu biến môi trường (không chứa secret thật)
└── Makefile
```

---

## Chạy Demo nhanh nhất (Zero-Config)

### Cách 1: Trải nghiệm ngay không cần cài đặt Server
- **Web / Mobile PWA:** Mở trực tiếp **[https://kmagram.tail72efea.ts.net](https://kmagram.tail72efea.ts.net)** *(hoạt động khi máy chủ demo đang bật)*.
- **Desktop App (Linux & Windows):** Tải bản dựng mới nhất tại **[GitHub Releases](https://github.com/Baronphviet/KMAgram/releases)** — đã **gắn sẵn API domain cứng**, mở lên là dùng ngay, không cần nhập URL thủ công:
  - **Linux (x86_64):** `chmod +x KMAgram-*.AppImage && ./KMAgram-*.AppImage`
  - **Windows (Portable):** Mở thẳng `KMAgram-*-win-x64-portable.exe` (không cần cài đặt)
  - **Windows (Setup):** Cài đặt bằng `KMAgram-*-win-x64-setup.exe`

### Cách 2: Tự chạy toàn bộ hệ thống bằng Docker Compose
```bash
cp .env.example .env
# Điền THREADS_NVIDIA_API_KEY, THREADS_SMTP_* và TS_AUTHKEY (tùy chọn Tailscale Funnel) trong .env
docker compose up -d --build
```

- **Web / PWA (Local):** `http://localhost:5173`
- **Cùng mạng LAN:** `http://<IP-LAN-của-máy>:5173` (mở port `5173` trên tường lửa nếu cần)
- **Public HTTPS cố định (Tailscale Funnel):** tự động chạy cùng `docker compose up -d` khi đã cấu hình `TS_AUTHKEY` & `tailscale/serve.json`
- **Kiểm tra sức khỏe qua gateway:** `http://localhost:5173/health`
- **Swagger API:** `http://localhost:8000/docs`

> **Chế độ bảo trì khi cập nhật module mới:**
> ```bash
> make maintenance-on    # Dừng API, giữ Nginx + Tailscale chạy để Web hiện trang bảo trì tĩnh
> make maintenance-off   # Khởi động lại API sau khi cập nhật xong
> ```
>
> **Khởi tạo dữ liệu mẫu (tùy chọn):**
> ```bash
> docker compose exec api python -m app.seed
> ```

---

## Ứng dụng Desktop (Linux & Windows)

Cả **Linux** và **Windows** build từ cùng một bản `frontend/dist` và kết nối chung Backend.

### Build đồng bộ cục bộ ngay trên Linux (1 lệnh)
```bash
cd desktop
npm install
npm run dist:all    # Tự build cả Linux (.AppImage) + Windows (.exe Setup & Portable via Docker Wine)
```
Các cờ hữu ích:
```bash
bash scripts/build-all.sh --linux-only              # Chỉ build Linux .AppImage
bash scripts/build-all.sh --win-only                # Chỉ build Windows .exe
bash scripts/build-all.sh --api-url https://...     # Gắn sẵn URL server mặc định
```
File build xuất ra tại `desktop/release/` (tự dọn bản cũ và in kèm mã `SHA256`).

### Build tự động trên GitHub Actions ([`.github/workflows/release.yml`](.github/workflows/release.yml))
- **Push thường (`main`, `feat/**`) có sửa `frontend/` hoặc `desktop/`**: chỉ build **Workflow Artifacts** (`kmagram-linux`, `kmagram-windows`, lưu 14 ngày) để tải về test — **không** tạo Release.
- **Phát hành chính thức**: đẩy tag `v*` (`git tag v1.1.0 && git push origin v1.1.0`) để tự động tạo **GitHub Release** cho cả 2 bản.

> **Lưu ý khi mở lại App Desktop Linux:** Do `requestSingleInstanceLock()`, hãy **đóng hẳn** cửa sổ KMAgram Desktop cũ trước khi chạy file `.AppImage` mới để tránh focus lại phiên bản cũ trong bộ nhớ.

---

## Cài đặt PWA trên điện thoại & Public HTTPS

1. Khởi động kèm profile `tunnel` (không cần domain riêng):
   ```bash
   docker compose --profile tunnel up -d
   docker compose logs tunnel | grep trycloudflare.com
   ```
   *(Khi đã có domain riêng, điền `CLOUDFLARE_TUNNEL_TOKEN` vào `.env` để dùng URL cố định.)*
2. Dùng **cùng 1 URL `https://*.trycloudflare.com`** đó cho cả:
   - **Web / iPhone Safari** → *Chia sẻ* → *Thêm vào Màn hình chính*
   - **Android Chrome** → menu `⋮` → *Cài đặt ứng dụng*
   - **Desktop Linux / Windows** → *Cấu hình máy chủ kết nối* (dán thẳng URL, app tự chuẩn hóa `/api/v1`)

---

## Chạy thủ công không dùng Docker

```bash
# Backend
cp .env.example .env
cd backend && python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload

# Frontend (terminal khác)
cd frontend && npm install && npm run dev

# Desktop dev (terminal khác)
cd desktop && npm install && npm run dev
```

---

## Cấu hình biến môi trường (`.env`)

Xem đầy đủ tại [`.env.example`](.env.example). Các nhóm chính:
- **Database & Auth:** `POSTGRES_*`, `THREADS_DATABASE_URL`, `THREADS_JWT_SECRET`, `THREADS_FORGOT_PASSWORD_COOLDOWN_HOURS=5`, `THREADS_OTP_EXPIRE_MINUTES=10`.
- **Media:** `THREADS_MEDIA_BASE_URL=/uploads`, `THREADS_MAX_UPLOAD_MB=50`.
- **AI NVIDIA NIM:** `THREADS_NVIDIA_API_KEY`, `THREADS_NVIDIA_MODEL`, `THREADS_NVIDIA_FALLBACK_MODELS`, `THREADS_NVIDIA_VISION_MODELS`, `THREADS_NVIDIA_TIMEOUT_SECONDS`.
- **SMTP Email:** `THREADS_SMTP_HOST`, `THREADS_SMTP_PORT`, `THREADS_SMTP_USER`, `THREADS_SMTP_PASSWORD`, `THREADS_SMTP_FROM`, `THREADS_SMTP_USE_TLS`.
- **Tunnel (tùy chọn):** `CLOUDFLARE_TUNNEL_TOKEN`.

---

## API chính (`/api/v1`)

| Module | Endpoint tiêu biểu |
| --- | --- |
| **Auth & OTP** | `POST /auth/register/request-code`, `/register`, `/login`, `/refresh`, `/logout`, `/forgot-password`, `/reset-password`, `/change-password/request-code`, `/change-password`, `/change-email/request-code`, `/change-email` |
| **User & Social** | `GET/PATCH/DELETE /users/me`, `GET /users/{username}`, `POST/DELETE /users/{id}/follow`, `POST/DELETE /users/{id}/block`, `GET /users/me/follow-requests` |
| **Posts, Shorts & Links** | `POST/GET /posts`, `GET/PATCH/DELETE /posts/{id}`, `GET /feed/home\|following\|shorts`, `GET /links/preview?url=...` |
| **Replies & Search** | `POST/GET /posts/{id}/replies`, `POST/DELETE /posts/{id}/replies/{reply_id}/likes`, `GET /search/mentions`, `/search/users`, `/search/posts`, `/search/tags/{tag}` |
| **AI (`@KMAI`)** | `POST /ai/posts/{post_id}/translate`, `POST /messages/kmai` (Chatbot DM) |
| **Messages & Reactions** | `GET /messages/conversations`, `POST /messages/share-post`, `POST /messages/conversations/{cid}/messages`, `POST /messages/conversations/{cid}/messages/{mid}/reactions`, `WS /ws/chat` |
| **Stories & Notifications** | `POST /stories`, `GET /stories/feed`, `GET /notifications`, `PATCH /notifications/{id}/read` |
| **Reports & Multi-Admin** | `POST /reports`, `GET /admin/users`, `PATCH /admin/users/{id}/role\|verify\|ban\|deactivate\|unban`, `DELETE /admin/users/{id}`, `GET /admin/reports?tab=open\|processing\|resolved`, `POST /admin/reports/{id}/claim`, `PATCH/DELETE /admin/reports/{id}`, `GET/PATCH /admin/reports/settings` |

---

## Kiểm thử & Chất lượng mã nguồn

```bash
# Kiểm tra toàn bộ test backend (trong container api)
docker exec ptpmud-api-1 pytest -v

# Kiểm tra lint backend
docker exec ptpmud-api-1 ruff check --ignore E501 app/ tests/

# Kiểm tra typecheck & build frontend
cd frontend && npx tsc --noEmit && npm run build
```

---

## Giấy phép & Đóng góp

Dự án được xây dựng phục vụ học tập & báo cáo môn **Phát triển Phần mềm Ứng dụng (PTPMUD)**. Mọi thông tin bí mật (`.env`, API key, tài liệu demo nội bộ `Demodocs.md`, file build `desktop/release/`) đều được loại trừ qua `.gitignore`.
