#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT_DIR="$(cd "$DESKTOP_DIR/.." && pwd)"
RELEASE_DIR="$DESKTOP_DIR/release"

BUILD_LINUX=1
BUILD_WIN=1
API_URL=""
PUBLIC_WEB_URL=""

# Tự đọc KMAGRAM_PUBLIC_URL từ ../.env nếu có (không cần gắn API tay cho Desktop)
if [[ -f "$ROOT_DIR/.env" ]]; then
  ENV_PUBLIC_URL="$(grep -E '^KMAGRAM_PUBLIC_URL=' "$ROOT_DIR/.env" | tail -n 1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" | xargs || true)"
  if [[ -n "$ENV_PUBLIC_URL" ]]; then
    PUBLIC_WEB_URL="${ENV_PUBLIC_URL%/}"
    API_URL="${PUBLIC_WEB_URL}/api/v1"
  fi
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --linux-only)
      BUILD_WIN=0
      shift
      ;;
    --win-only)
      BUILD_LINUX=0
      shift
      ;;
    --api-url)
      API_URL="${2:-}"
      if [[ -z "$API_URL" ]]; then
        echo "Lỗi: --api-url cần một giá trị URL." >&2
        exit 1
      fi
      PUBLIC_WEB_URL="${API_URL%/api/v1}"
      shift 2
      ;;
    *)
      echo "Tham số không hợp lệ: $1" >&2
      echo "Cách dùng: bash scripts/build-all.sh [--linux-only | --win-only] [--api-url <url>]" >&2
      exit 1
      ;;
  esac
done

echo "==> [1/4] Build frontend/dist (dùng chung cho cả Linux & Windows)..."
if [[ -n "$API_URL" ]]; then
  echo "    VITE_API_URL=$API_URL"
  echo "    VITE_PUBLIC_WEB_URL=$PUBLIC_WEB_URL"
  (cd "$ROOT_DIR/frontend" && npx tsc --noEmit && VITE_API_URL="$API_URL" VITE_PUBLIC_WEB_URL="$PUBLIC_WEB_URL" npm run build)
else
  (cd "$ROOT_DIR/frontend" && npx tsc --noEmit && npm run build)
fi

echo "==> [2/4] Dọn file build cũ trong desktop/release/..."
mkdir -p "$RELEASE_DIR"
if [[ "$BUILD_LINUX" -eq 1 && "$BUILD_WIN" -eq 1 ]]; then
  rm -f "$RELEASE_DIR"/*.AppImage "$RELEASE_DIR"/*.exe "$RELEASE_DIR"/*.blockmap "$RELEASE_DIR"/*.yml 2>/dev/null || true
elif [[ "$BUILD_LINUX" -eq 1 ]]; then
  rm -f "$RELEASE_DIR"/*.AppImage "$RELEASE_DIR"/latest-linux.yml 2>/dev/null || true
elif [[ "$BUILD_WIN" -eq 1 ]]; then
  rm -f "$RELEASE_DIR"/*.exe "$RELEASE_DIR"/*.blockmap "$RELEASE_DIR"/latest.yml 2>/dev/null || true
fi

if [[ "$BUILD_LINUX" -eq 1 ]]; then
  echo "==> [3/4] Đóng gói bản Linux (.AppImage)..."
  (cd "$DESKTOP_DIR" && npx electron-builder --linux)
else
  echo "==> [3/4] Bỏ qua bản Linux (--win-only)."
fi

if [[ "$BUILD_WIN" -eq 1 ]]; then
  echo "==> [4/4] Đóng gói bản Windows (.exe Setup + Portable) qua Docker electronuserland/builder:wine..."
  mkdir -p "$HOME/.cache/electron" "$HOME/.cache/electron-builder"
  docker run --rm \
    -v "$ROOT_DIR":/project \
    -v "$HOME/.cache/electron":/root/.cache/electron \
    -v "$HOME/.cache/electron-builder":/root/.cache/electron-builder \
    -w /project/desktop \
    electronuserland/builder:wine \
    sh -c "rm -f release/*.exe release/*.blockmap && npx electron-builder --win && chown -R $(id -u):$(id -g) release"
else
  echo "==> [4/4] Bỏ qua bản Windows (--linux-only)."
fi

echo ""
echo "==> Hoàn tất! Danh sách tệp build trong $RELEASE_DIR:"
ls -lh "$RELEASE_DIR"/*.AppImage "$RELEASE_DIR"/*.exe "$RELEASE_DIR"/*.yml 2>/dev/null || true
echo ""
echo "==> SHA256:"
sha256sum "$RELEASE_DIR"/*.AppImage "$RELEASE_DIR"/*.exe 2>/dev/null || true
