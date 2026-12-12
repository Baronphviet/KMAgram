# KMAgram

<p align="center">
  <img src="demo.png" width="700">
</p>

Ứng dụng mạng xã hội chia sẻ bài viết, ảnh và video ngắn theo phong cách Instagram/Threads, được xây dựng với **FastAPI**, **PostgreSQL**, **React/TypeScript**, hỗ trợ chạy trên **Web**, **Desktop App (Electron)** và **PWA trên iPhone**.

## Công nghệ

- **Backend:** FastAPI, SQLAlchemy 2, PostgreSQL 17, Alembic, JWT access/refresh, Argon2.
- **Frontend:** React 19, TypeScript, Vite, React Router, Lucide icons.
- **Desktop & Mobile:** Electron (Windows `.exe` + Linux `.AppImage`), PWA (`manifest.webmanifest`, `apple-touch-icon.png`, Service Worker `sw.js`).
- **Hạ tầng:** Docker Compose, local media storage (`/uploads`).

## Chức năng chính

- **Xác thực & Tài khoản:** Đăng ký, đăng nhập, làm mới token, quên/đặt lại mật khẩu, chỉnh sửa hồ sơ, ảnh đại diện (cắt/căn chỉnh), chế độ tài khoản riêng tư/công khai.
- **Bài viết & Short Video:** Đăng bài viết chữ, nhiều ảnh hoặc video (hỗ trợ ảnh/video quay chụp trên iPhone như JPEG/HEIC, MP4/MOV/WebM tối đa 50 MB), đăng Short video (tối đa 60 giây).
- **Tương tác mạng xã hội:** Thả tim (Like), bình luận (Reply), đăng lại (Repost), lưu bài viết (Bookmark), chia sẻ liên kết.
- **Theo dõi & Khám phá:** Bảng tin *Dành cho bạn*, *Đang theo dõi*, *Tất cả bài viết*, *Shorts*, tìm kiếm người dùng & bài viết, thông báo hoạt động.
- **Báo cáo & Quản trị:** Báo cáo bài viết vi phạm và trang kiểm duyệt dành cho Admin (chặn/xóa bài, khóa/mở khóa tài khoản).

## Chạy nhanh bằng Docker

```bash
cp .env.example .env
docker compose up -d --build
```

Khởi tạo dữ liệu sạch (xóa dữ liệu mẫu cũ và tạo tài khoản quản trị):

```bash
docker compose exec api python -m app.seed
```

Sau khi các container chạy:

- **Web / PWA:** http://localhost:5173
- **Swagger API:** http://localhost:8000/docs
- **Health check:** http://localhost:8000/health
- **PostgreSQL:** `localhost:5432`

## Desktop App (Electron)

Ứng dụng Desktop đóng gói giao diện React (`frontend/dist`) bằng Electron theo mô hình Client-Server (kết nối tới backend FastAPI qua nút **Cấu hình máy chủ** ở màn hình Đăng nhập hoặc trong **Cài đặt**):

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

1. Đăng ký tài khoản miễn phí tại https://dashboard.ngrok.com → lấy **Authtoken** và tạo 1 **Static Domain** (`<ten-co-dinh>.ngrok-free.app`).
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
| Auth | `POST /auth/register`, `/login`, `/logout`, `/refresh`, `/forgot-password`, `/reset-password` |
| User | `POST /users`, `GET/PATCH/DELETE /users/me`, `GET /users/{username}` |
| Follow | `POST/DELETE /users/{id}/follow`, `GET /users/{id}/followers`, `/following` |
| Post | `POST/GET /posts`, `GET/PATCH/DELETE /posts/{id}` |
| Short video | `POST /posts` với `is_short=true`, `GET /feed/shorts` |
| Reply | `POST/GET /posts/{id}/replies`, `PATCH/DELETE /posts/{id}/replies/{reply_id}` |
| Like | `POST/DELETE/GET /posts/{id}/likes` |
| Repost | `POST/DELETE/GET /posts/{id}/reposts` |
| Bookmark | `POST/DELETE /posts/{id}/bookmarks`, `GET /bookmarks` |
| Media | `POST /media`, `GET/DELETE /media/{id}` |
| Notification | `GET /notifications`, `PATCH /notifications/{id}/read`, `PATCH /notifications/read-all` |
| Search | `GET /search/users?q=...`, `GET /search/posts?q=...` |
| Feed | `GET /feed/home`, `/feed/following`, `/feed/users/{username}`, `/feed/users/{username}/replies`, `/reposts` |
| Report & Admin | `POST /reports`, `GET/PATCH /admin/reports`, block/delete post, ban/unban user |

## Cấu trúc dự án

```text
backend/        FastAPI app, models, schemas, migrations và routers
frontend/       React 19 + TypeScript + Vite + PWA assets
desktop/        Electron shell & cấu hình build Windows/Linux
.github/        GitHub Actions workflows
docker-compose.yml
```

## Kiểm thử

```bash
cd frontend && npm run build
cd backend && pytest -q
```
