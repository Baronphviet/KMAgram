# KMAGRAM

<p align="center">
  <img src="demo.png" width="700">
</p>

Ứng dụng mạng xã hội dạng instagram, lấy cảm hứng về bố cục và trải nghiệm từ
[burakorkmez/threads-clone](https://github.com/burakorkmez/threads-clone), nhưng được xây dựng mới với
FastAPI, PostgreSQL và React/TypeScript.

## Công nghệ

- Backend: FastAPI, SQLAlchemy 2, PostgreSQL, Alembic, JWT access/refresh, Argon2, Gemini API.
- Frontend: React 19, TypeScript, Vite, React Router, Lucide icons.
- Hạ tầng: Docker Compose, PostgreSQL 17, local media storage.
- Chất lượng: pytest, Ruff, TypeScript strict, production build.

## Chạy nhanh bằng Docker

```bash
cp .env.example .env
docker compose up --build
```

Sau khi các container chạy:

- Frontend: http://localhost:5173
- Swagger API: http://localhost:8000/docs
- Health check: http://localhost:8000/health
- PostgreSQL: `localhost:5432`

Tạo dữ liệu demo từ snapshot của 10 hồ sơ Instagrams công khai (40 bài, đúng 4 bài/tài khoản,
kèm ảnh được lưu cục bộ, trả lời và đăng lại mẫu):

```bash
docker compose exec api python -m app.seed
```

Tất cả tài khoản seed dùng mật khẩu `Password123!`; tài khoản quản trị là
`threads / Password123!`. Lệnh seed chạy lặp lại an toàn và tự dọn bộ tài khoản/bài demo cũ.

Snapshot nằm tại `backend/app/seed_data/threads_seed.json`. Để crawl lại 4 bài mới nhất của
10 hồ sơ đã cấu hình và tải media về snapshot:

```bash
cd backend
python -m app.crawl_threads
```

Crawler chỉ đọc hồ sơ công khai. `THREADS_MEDIA_BASE_URL` phải là URL public trỏ tới route
`/uploads` của API (mặc định `http://localhost:8000/uploads`).

> Phần kiểm thử tự động dùng SQLite in-memory để cô lập test. Runtime và migration mặc định vẫn dùng
> PostgreSQL qua `postgresql+psycopg`.

## Chạy từng phần không dùng Docker

Yêu cầu PostgreSQL đang chạy và đã tạo database `threads`.

```powershell
Copy-Item .env.example .env
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload
```

Terminal khác:

```powershell
cd frontend
npm install
npm run dev
```

Khi chạy frontend ngoài Docker, chỉnh `VITE_API_URL` trong `.env` nếu API không ở
`http://localhost:8000/api/v1`.

## Desktop App (Electron) & Đa nền tảng

Ứng dụng Desktop đóng gói giao diện React (`frontend/dist`) bằng Electron theo mô hình Client-Server
(cần khởi động backend FastAPI qua Docker `docker compose up -d` hoặc trỏ tới máy chủ từ xa ngay tại nút **Cấu hình máy chủ** ở màn hình Đăng nhập hoặc trong **Cài đặt**):

```bash
cd desktop
npm install
npm run dev         # Chạy chế độ phát triển (Vite + Electron)
npm start           # Build frontend và mở cửa sổ Electron từ bản build
npm run dist:linux  # Đóng gói AppImage cho Linux vào desktop/release/
npm run dist:win    # Đóng gói bộ cài đặt Windows (.exe NSIS & Portable) vào desktop/release/
```

- **Build tự động Windows & Linux (GitHub Actions):** Workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) tự động build file `.exe` (Windows) và `.AppImage` (Linux) khi chạy thủ công từ tab **Actions** hoặc khi push tag `v*` (tự động tạo GitHub Release).
- **Mobile (PWA):** Giao diện hỗ trợ PWA (`manifest.webmanifest`, `apple-touch-icon.png`, `sw.js` và safe-area cho tai thỏ/gesture bar) để cài đặt trực tiếp lên màn hình chính trên điện thoại qua trình duyệt.

### Cài đặt PWA trên iPhone (Cloudflare Tunnel HTTPS)

Để chạy bản PWA chuẩn HTTPS trên iPhone (cài được qua 4G/5G và kích hoạt đầy đủ Service Worker mà không cần máy Mac hay tài khoản Apple Developer):

1. Khởi động kèm Cloudflare Quick Tunnel (đặt `THREADS_MEDIA_BASE_URL=/uploads` nếu cần nạp lại dữ liệu ảnh mẫu cho điện thoại):
   ```bash
   docker compose --profile tunnel up -d
   docker compose logs tunnel | grep trycloudflare.com
   ```
2. Mở đường dẫn `https://<sub-domain>.trycloudflare.com` bằng **Safari trên iPhone** (giao diện tự động dùng same-origin `/api/v1` qua Vite proxy).
3. Bấm nút **Chia sẻ (Share)** → **Thêm vào Màn hình chính (Add to Home Screen)** → **Thêm (Add)**.

### Tên miền cố định miễn phí bằng Ngrok

Để có tên miền HTTPS cố định (không bị đổi khi restart Docker, giữ nguyên shortcut PWA trên iPhone):

1. Đăng ký tài khoản miễn phí tại https://dashboard.ngrok.com → lấy **Authtoken** và tạo 1 **Static Domain** miễn phí (`<ten-co-dinh>.ngrok-free.app`).
2. Dán `NGROK_AUTHTOKEN` và `NGROK_DOMAIN` vào file `.env`.
3. Chạy Docker kèm profile `ngrok`:
   ```bash
   docker compose --profile ngrok up -d
   ```
4. Mở `https://<NGROK_DOMAIN>` trên Safari iPhone → **Chia sẻ** → **Thêm vào Màn hình chính**.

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
| AI Assistant | `POST /ai/write`, `/ai/caption-image`, `/ai/posts/{id}/fact-check`, `/ask`, `/summarize`, `/suggest-reply` |
| Notification | `GET /notifications`, `PATCH /notifications/{id}/read`, `PATCH /notifications/read-all` |
| Search | `GET /search/users?q=...`, `GET /search/posts?q=...` |
| Feed | `GET /feed/home`, `/feed/following`, `/feed/shorts`, `/feed/users/{username}`, `/feed/users/{username}/replies`, `/reposts` |
| Report | `POST /reports` |
| Admin | `GET/PATCH /admin/reports`, block/delete post, ban/unban user |

Swagger tại `/docs` là nguồn mô tả đầy đủ request, response, validation và cơ chế Bearer token cho 40
nhóm đường dẫn API.

## Auth và bảo mật

- Mật khẩu được băm bằng Argon2, không lưu plain text.
- Access token sống ngắn; refresh token có `jti`, được lưu trong database, rotate sau mỗi lần refresh và
  revoke khi logout/reset mật khẩu.
- Forgot password luôn trả cùng một thông báo để tránh dò email. Ở `THREADS_DEBUG=true`, reset token được
  trả trong response để phát triển local; production cần nối hook gửi email và để debug là `false`.
- Route admin kiểm tra role ở server; ban/deactivate cũng được kiểm tra tại dependency xác thực.
- Upload giới hạn loại file và kích thước (`THREADS_MAX_UPLOAD_MB`, mặc định 25 MB).
- Short video chỉ nhận đúng một tệp MP4/WebM; giao diện kiểm tra thời lượng tối đa 60 giây trước khi tải lên.

## Phát hiện ảnh do AI tạo

Mọi ảnh tải lên qua `POST /api/v1/media` được kiểm tra bằng EfficientNet-B0 đã huấn luyện trong
`deepfake-ai-generate.ipynb` trước khi ghi file và tạo bản ghi media. Backend nạp trọng số từ
`best_model.pth`, dùng cùng preprocessing của notebook (resize bilinear `224x224` và ImageNet normalization),
với thứ tự nhãn `real=0`, `fake=1`. Kết quả nhận diện được lưu trên từng media và ảnh có điểm `fake` từ ngưỡng
cấu hình trở lên được gắn nhãn “Ảnh do AI tạo” trong bài viết. Việc nhận diện không chặn đăng ảnh; nếu model
không khả dụng, ảnh vẫn được lưu nhưng không có nhãn nhận diện. Video không đi qua model ảnh.

- `THREADS_IMAGE_MODEL_PATH`: đường dẫn checkpoint, mặc định là `best_model.pth` ở thư mục gốc dự án.
- `THREADS_AI_GENERATED_THRESHOLD`: ngưỡng điểm `fake`, mặc định `0.5`, hợp lệ từ `0` đến `1`.
- `THREADS_IMAGE_MODEL_DEVICE`: thiết bị inference của PyTorch, mặc định `cpu` (có thể đặt `cuda`).
- Model được tải lười ở lần upload ảnh đầu tiên và được giữ trong bộ nhớ cho các lần suy luận sau.

Nếu model không tải được hoặc inference lỗi, API trả `503` và không lưu ảnh. Với môi trường production nên
đánh giá lại ngưỡng trên dữ liệu thực tế trước khi triển khai.

## Gemini AI Assistant

AI Assistant là tính năng opt-in theo từng tài khoản và mặc định tắt. Người dùng bật hoặc tắt trong trang
**Cài đặt**. Khi tắt, frontend ẩn các công cụ AI và backend từ chối toàn bộ endpoint AI của tài khoản đó.
Mỗi người dùng nhập Google API key của riêng họ trong **Cài đặt**. Backend mã hóa key trước khi lưu database,
chỉ trả về trạng thái đã/chưa cấu hình và không bao giờ trả lại giá trị key cho frontend. Biến
`THREADS_API_KEY_ENCRYPTION_SECRET` phải được giữ ổn định; nếu không cấu hình, ứng dụng dùng
`THREADS_JWT_SECRET` để dẫn xuất khóa mã hóa.

Model caption ảnh được tải lazy từ Hugging Face ở lần dùng đầu tiên và dùng chung volume cache:

```dotenv
THREADS_GEMINI_MODEL=gemini-2.5-flash
THREADS_FLORENCE_MODEL=florence-community/Florence-2-large
```

Các chức năng:

- Fact-check bài đăng bằng Gemini kết hợp Google Search grounding, kèm nguồn và cảnh báo kết quả chỉ mang
  tính tham khảo.
- Viết lại, sửa chính tả, rút gọn và đổi giọng bài viết ngay trong Composer.
- Hỏi đáp RAG trên nội dung một bài đăng và phản hồi của bài đăng đó.
- Tóm tắt quan điểm đồng thuận, bất đồng và vấn đề còn bỏ ngỏ trong bài đăng.
- Sinh ba gợi ý phản hồi theo các sắc thái khác nhau.
- Trò chuyện để tạo và tinh chỉnh caption theo phong cách người dùng yêu cầu. Florence-2-large tạo mô tả
  tiếng Anh ban đầu từ ảnh bằng pipeline `image-text-to-text`, sau đó Gemini kết hợp mô tả này với yêu cầu
  trong cuộc trò chuyện để viết caption cuối. Ứng dụng dùng checkpoint
  `florence-community/Florence-2-large`, bản native Transformers của Florence-2, để tương thích
  Transformers v5 và không phải thực thi remote code.

Ngữ cảnh RAG được giới hạn bởi `THREADS_AI_MAX_CONTEXT_REPLIES` (mặc định 100) và
`THREADS_AI_MAX_CONTEXT_CHARS` (mặc định 30000). Dữ liệu bài đăng/phản hồi được đánh dấu là nội dung
không tin cậy trong system instruction để giảm rủi ro prompt injection. Nội dung gửi tới AI sẽ được chuyển
đến dịch vụ Google Gemini; giao diện Cài đặt thông báo rõ điều này trước khi người dùng bật tính năng.

## Database

Schema gồm các bảng `users`, `refresh_tokens`, `password_reset_tokens`, `posts`, `replies`, `likes`,
`follows`, `reposts`, `bookmarks`, `media`, `notifications`, `reports`. Foreign key dùng cascade phù hợp;
các quan hệ social có composite primary key để ngăn thao tác trùng.

Tạo migration mới sau khi chỉnh model:

```bash
cd backend
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

## Kiểm thử

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider
.\.venv\Scripts\python.exe -m ruff check app tests alembic

cd ..\frontend
npm run build
```

Test hiện bao phủ đăng ký/đăng nhập/refresh/reset mật khẩu, hồ sơ, post, reply, like, repost, bookmark,
feed, follow, notification, kiểm tra ảnh real/AI-generated, report và luồng kiểm duyệt admin.

## Cấu trúc

```text
backend/
  app/                  FastAPI app, models, schema, service và routers
  alembic/              Migration database
  tests/                API integration tests với database cô lập
frontend/
  src/components/       App shell, composer, post, states dùng chung
  src/pages/            Auth, feed, profile, search, activity, settings, admin
docker-compose.yml      Web + API + PostgreSQL
```
