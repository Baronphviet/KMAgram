# KMAgram

<p align="center">
  <img src="demo.png" width="700" alt="KMAgram preview">
</p>

Ứng dụng mạng xã hội chia sẻ bài viết, Stories 24h, ảnh, video ngắn và nhắn tin thời gian thực theo phong cách Instagram/Threads, xây dựng bằng **FastAPI**, **PostgreSQL** và **React/TypeScript**, hỗ trợ chạy trên **Web**, **Desktop App (Electron Windows/Linux)** và **PWA trên iPhone**.

## Công nghệ

- **Backend:** FastAPI, SQLAlchemy 2, PostgreSQL 17, Alembic, WebSockets, JWT access/refresh, Argon2, Pillow (tự xoay EXIF & nén ảnh WebP), FFmpeg (trích thumbnail video tùy chọn).
- **Frontend:** React 19, TypeScript, Vite (hỗ trợ proxy HTTP + WebSocket), React Router, Lucide icons, Design System OLED Dark & Crisp Light (`Inter + Outfit`).
- **Desktop & Mobile:** Electron (Windows `.exe` NSIS/Portable + Linux `.AppImage`), PWA (`manifest.webmanifest`, `apple-touch-icon.png`, Service Worker `sw.js`).
- **Hạ tầng:** Docker Compose, lưu trữ media cục bộ (`/uploads`), hỗ trợ Ngrok Static Domain và Cloudflare Tunnel.

## Chức năng chính

- **Xác thực, Hồ sơ & Cài đặt tách riêng:**
  - Đăng ký, đăng nhập, làm mới token, quên/đặt lại mật khẩu, đổi mật khẩu trực tiếp trong phần **Cài đặt** (`/settings`).
  - Trang **Chỉnh sửa trang cá nhân** (`/edit-profile`) tách biệt với **Cài đặt** (`/settings`): đổi/cắt ảnh đại diện, cập nhật tên hiển thị, username, tiểu sử, website; chuyển đổi giao diện **Tối / Sáng / Theo hệ thống**, bật/tắt **Tài khoản riêng tư** và quản lý **Tài khoản đã chặn**.
- **Bảng tin, Carousel & Video chuẩn Instagram:**
  - Đăng bài viết chữ, nhiều ảnh/video dạng carousel (có chỉ số trang & nút điều hướng), tự động phát video khi cuộn vào khung nhìn, chạm đúp (double-tap) thả tim kèm hiệu ứng heart burst trên cả Feed và **Shorts** (tối đa 60 giây).
- **Stories 24h:**
  - Thanh Story đầu trang chủ đăng ảnh/video tự hết hạn sau 24 giờ kèm chú thích, trình xem toàn màn hình có thanh tiến trình từng đoạn, chạm trái/phải chuyển tin và danh sách người đã xem.
- **Nhắn tin trực tiếp (DM Realtime):**
  - Trò chuyện 1-1 thời gian thực qua WebSocket (`/api/v1/ws/chat`), gửi văn bản và hình ảnh, trạng thái **Đã xem**, đếm số tin nhắn chưa đọc theo thời gian thực.
  - Tài khoản **Admin** chỉ gửi tin nhắn đi cho người dùng và không nhận tin nhắn phản hồi.
- **Tài khoản riêng tư & Duyệt yêu cầu Follow:**
  - Gửi/hủy yêu cầu theo dõi (`Đã gửi yêu cầu`) với tài khoản riêng tư; chủ tài khoản bấm **Chấp nhận / Từ chối** ngay trong mục **Hoạt động** (`/activity`).
- **Hashtag `#`, Mention `@`, Bình luận sâu & Chặn người dùng:**
  - Bôi xanh tự động `#hashtag` (mở trang tổng hợp `/tags/:tag`) và `@username` (kèm thông báo khi được nhắc tên).
  - Trả lời bình luận theo nhánh lồng nhau (Nested Replies) và thả tim từng bình luận.
  - Chặn người dùng hai chiều (`Block`): ẩn bài viết, bình luận, story, kết quả tìm kiếm, hồ sơ và chặn nhắn tin qua lại.
- **Thông báo Realtime & Lưới Khám phá 3 cột:**
  - Đẩy thông báo tức thì qua WebSocket (toast nổi + cập nhật badge) khi có like, bình luận, follow, yêu cầu theo dõi hoặc mention.
  - Trang **Khám phá** (`/search`) hiển thị tìm kiếm người dùng/bài viết và lưới vuông 3 cột (**Explore Grid**) mở chi tiết bài viết dạng modal.
- **Tối ưu Media iPhone/4G:**
  - Tự động đọc thông số EXIF để xoay đúng chiều ảnh chụp từ iPhone, thu nhỏ tối đa `1920px` và nén sang `.webp` (`quality=82`), hỗ trợ tải lên ảnh/video `.jpg`, `.png`, `.webp`, `.gif`, `.heic`, `.mp4`, `.mov`, `.m4v`, `.webm`, `.3gp` (tối đa 50 MB).
- **Phân quyền 1 Admin duy nhất & Trung tâm Quản trị (`/moderation`):**
  - Hệ thống chỉ có 1 tài khoản `admin` duy nhất (không thể tự vô hiệu hóa, khóa hay xóa chính mình).
  - Khu vực `/moderation` dành riêng cho Admin gồm 2 tab: **Quản lý tài khoản** (tìm kiếm, lọc trạng thái, nhắn tin, vô hiệu hóa, khóa/mở khóa, xóa vĩnh viễn tài khoản) và **Báo cáo & Kiểm duyệt** (ẩn/khôi phục/xóa bài viết, xử lý báo cáo).
- **Trang tải ứng dụng (`/download`):**
  - Liên kết công khai ngay ngoài màn hình Đăng nhập để tải bản **Windows (.exe)**, **Linux (.AppImage)** hoặc xem hướng dẫn cài PWA trên iPhone (tự động ẩn khi chạy trong ứng dụng Desktop Electron).

## Chạy nhanh bằng Docker

```bash
cp .env.example .env
docker compose up -d --build
```

Khởi tạo dữ liệu sạch (tạo 1 tài khoản quản trị mặc định `admin` / `admin`):

```bash
docker compose exec api python -m app.seed
```

Sau khi các container chạy:

- **Web / PWA:** http://localhost:5173
- **Swagger API:** http://localhost:8000/docs
- **Health check:** http://localhost:8000/health
- **PostgreSQL:** `localhost:5432`

## Desktop App (Electron)

Ứng dụng Desktop đóng gói giao diện React (`frontend/dist`) bằng Electron qua custom protocol `kmagram://app/`:

```bash
cd desktop
npm install
npm run dev         # Chạy chế độ phát triển (Vite + Electron)
npm start           # Build frontend và mở cửa sổ Electron từ bản build
npm run dist:linux  # Đóng gói AppImage cho Linux vào desktop/release/
npm run dist:win    # Đóng gói bộ cài đặt Windows (.exe NSIS & Portable) vào desktop/release/
```

- **Build tự động Windows & Linux (GitHub Actions):** Workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) tự động build file `.exe` (Windows) và `.AppImage` (Linux) khi chạy thủ công từ tab **Actions** hoặc khi push tag `v*` (tự động tạo GitHub Release).

## Cài đặt PWA trên iPhone & Tên miền cố định

Giao diện hỗ trợ PWA chuẩn iOS (`manifest.webmanifest`, `apple-touch-icon.png`, `sw.js`, vùng an toàn tai thỏ/Dynamic Island và chống auto-zoom ô nhập liệu).

### Cách 1: Tên miền cố định miễn phí bằng Ngrok (Khuyên dùng)

1. Đăng ký tài khoản miễn phí tại https://dashboard.ngrok.com → lấy **Authtoken** và tạo 1 **Static Domain** (`<ten-co-dinh>.ngrok-free.dev`).
2. Cập nhật `.env`:
   ```dotenv
   THREADS_MEDIA_BASE_URL=/uploads
   NGROK_AUTHTOKEN=<your-authtoken>
   NGROK_DOMAIN=<your-static-domain>
   ```
3. Khởi động Docker kèm profile `ngrok`:
   ```bash
   docker compose --profile ngrok up -d
   ```
4. Mở `https://<your-static-domain>` bằng **Safari trên iPhone** → bấm **Chia sẻ (Share)** → **Thêm vào Màn hình chính (Add to Home Screen)**.

### Cách 2: Link HTTPS nhanh bằng Cloudflare Quick Tunnel

```bash
docker compose --profile tunnel up -d
docker compose logs tunnel | grep trycloudflare.com
```

## Chạy thủ công không dùng Docker

Yêu cầu PostgreSQL đang chạy và đã tạo database `threads`:

```bash
cp .env.example .env
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload
```

Terminal khác cho Frontend:

```bash
cd frontend
npm install
npm run dev
```

## API chính

Tất cả route nghiệp vụ dùng prefix `/api/v1`.

| Module | Endpoint tiêu biểu |
| --- | --- |
| Auth | `POST /auth/register`, `/login`, `/logout`, `/refresh`, `/forgot-password`, `/reset-password`, `/change-password` |
| User | `POST /users`, `GET/PATCH/DELETE /users/me`, `GET /users/{username}`, `GET /users/suggestions` |
| Follow & Requests | `POST/DELETE /users/{id}/follow`, `GET /users/me/follow-requests`, `POST /users/me/follow-requests/{requester_id}/accept\|reject`, `GET /users/{id}/followers\|following` |
| Block | `GET /users/me/blocked`, `POST/DELETE /users/{id}/block` |
| Stories 24h | `POST /stories`, `GET /stories/feed`, `POST /stories/{id}/view`, `GET /stories/{id}/viewers`, `DELETE /stories/{id}` |
| Direct Messages & WS | `GET /messages/conversations`, `GET /messages/unread-count`, `POST /messages/conversations/{user_id}`, `GET/POST /messages/conversations/{id}/messages`, `PATCH /messages/conversations/{id}/read`, `WS /ws/chat` |
| Post & Short | `POST/GET /posts`, `GET/PATCH/DELETE /posts/{id}`, `GET /feed/shorts` |
| Reply & Likes | `POST/GET /posts/{id}/replies`, `PATCH/DELETE /posts/{id}/replies/{reply_id}`, `POST/DELETE /posts/{id}/replies/{reply_id}/likes` |
| Social | `POST/DELETE/GET /posts/{id}/likes`, `/reposts`, `POST/DELETE /posts/{id}/bookmarks`, `GET /bookmarks` |
| Media | `POST /media`, `GET/DELETE /media/{id}` |
| Notification | `GET /notifications`, `PATCH /notifications/{id}/read`, `PATCH /notifications/read-all`, `DELETE /notifications/{id}` |
| Search & Tags | `GET /search/users?q=...`, `GET /search/posts?q=...`, `GET /search/tags/{tag}` |
| Feed | `GET /feed/home`, `/feed/following`, `/feed/users/{username}`, `/feed/users/{username}/replies`, `/reposts` |
| Report & Admin | `POST /reports`, `GET/PATCH /admin/reports`, `GET /admin/users`, `PATCH /admin/users/{id}/deactivate\|ban\|unban`, `DELETE /admin/users/{id}`, `PATCH /admin/posts/{id}/block\|unblock`, `DELETE /admin/posts/{id}` |

## Cấu trúc dự án

```text
backend/        FastAPI app, models, schemas, realtime WS hub, migrations và routers
frontend/       React 19 + TypeScript + Vite + PWA assets + modular CSS themes
desktop/        Electron shell & cấu hình build Windows/Linux
design-system/  Design tokens & quy chuẩn giao diện KMAgram
.github/        GitHub Actions workflows
docker-compose.yml
```

## Kiểm thử

```bash
cd frontend && npm run build
cd backend && pytest -q
```
