import base64
import io
import logging
import random
import re
import time
from pathlib import Path
from typing import Any

from fastapi.concurrency import run_in_threadpool

from app.config import settings
from app.image_captioning import CaptionGenerationError, CaptionModelUnavailableError, suggest_image_caption
from app.models import Media
from app.nvidia_ai import AIProviderError, AIUnavailableError, vision_completion

logger = logging.getLogger(__name__)

_IMAGE_CAPTION_CACHE: dict[str, tuple[float, str]] = {}
_CACHE_TTL_SECONDS = 6 * 3600
_CACHE_MAX_SIZE = 300

_SPECIFIC_IMAGE_RE = re.compile(
    r"(?:ảnh|hình|tấm|bức|image|photo|pic)\s*(?:số|thứ)?\s*(\d+)",
    re.IGNORECASE,
)
_LAST_IMAGE_RE = re.compile(r"(ảnh|hình|tấm|bức|image|photo)\s*(cuối|sau\s*cùng|last)", re.IGNORECASE)
_FIRST_IMAGE_RE = re.compile(r"(ảnh|hình|tấm|bức|image|photo)\s*(đầu|đầu\s*tiên|first)", re.IGNORECASE)
_DEEP_VISUAL_RE = re.compile(
    r"(tất\s*cả\s*(các\s*)?(ảnh|hình)|mọi\s*(ảnh|hình)|từng\s*(ảnh|hình)|so\s*sánh|"
    r"chi\s*tiết|đọc\s*chữ|chữ\s*trong|ocr|phân\s*tích\s*kỹ|all\s*images|every\s*photo)",
    re.IGNORECASE,
)
_VISUAL_OR_SUMMARY_RE = re.compile(
    r"(ảnh|hình|bức|tấm|màu|người|vật|chữ|đọc|tóm\s*tắt|nội\s*dung|bài\s*này|"
    r"nói\s*gì|gì\s*vậy|là\s*gì|xem|check|image|photo|picture|describe|summarize|summary|read)",
    re.IGNORECASE,
)


def select_post_images(
    media_items: list[Media],
    user_prompt: str,
    post_content: str = "",
) -> tuple[list[tuple[int, Media]], str]:
    images: list[tuple[int, Media]] = []
    idx = 0
    for item in media_items or []:
        if (item.mime_type or "").startswith("image/"):
            idx += 1
            images.append((idx, item))

    total = len(images)
    if total == 0:
        return [], ""

    prompt = (user_prompt or "").strip()

    # Check explicit index requests ("ảnh 2", "hình thứ 3", "ảnh đầu", "ảnh cuối")
    picked_by_index: list[tuple[int, Media]] = []
    for num_str in _SPECIFIC_IMAGE_RE.findall(prompt):
        num = int(num_str)
        if 1 <= num <= total and images[num - 1] not in picked_by_index:
            picked_by_index.append(images[num - 1])
    if _FIRST_IMAGE_RE.search(prompt) and images[0] not in picked_by_index:
        picked_by_index.append(images[0])
    if _LAST_IMAGE_RE.search(prompt) and images[-1] not in picked_by_index:
        picked_by_index.append(images[-1])

    if picked_by_index:
        picked_by_index.sort(key=lambda pair: pair[0])
        picked_by_index = picked_by_index[:4]
        labels = ", ".join(f"#{i}" for i, _ in picked_by_index)
        return picked_by_index, f"Đã xem ảnh {labels} trên tổng số {total} ảnh theo yêu cầu."

    # Skip vision if prompt doesn't touch visual/overview topics and post has substantial text
    if not _VISUAL_OR_SUMMARY_RE.search(prompt) and len((post_content or "").strip()) >= 30:
        return [], ""

    # Deep / multi-image analysis -> up to 4 images
    if _DEEP_VISUAL_RE.search(prompt):
        picked = images[:4]
        return picked, f"Đã phân tích sâu {len(picked)}/{total} ảnh của bài viết."

    # Default optimal strategy: 1 image -> inspect it; >= 2 images -> pick 2 random images
    if total == 1:
        return [images[0]], "Đã xem ảnh duy nhất của bài viết."

    picked = sorted(random.sample(images, 2), key=lambda pair: pair[0])
    labels = ", ".join(f"#{i}" for i, _ in picked)
    return (
        picked,
        f"Để tối ưu tốc độ, mình đã xem nhanh {len(picked)}/{total} ảnh ({labels}). Bạn có thể hỏi cụ thể ảnh số mấy hoặc yêu cầu xem tất cả ảnh nếu muốn phân tích sâu hơn.",
    )


def _encode_resized_jpeg_b64(storage_path: str, max_side: int = 768) -> str | None:
    try:
        from PIL import Image
    except ImportError:
        return None
    path = Path(storage_path)
    if not path.is_file():
        return None
    try:
        with Image.open(path) as img:
            rgb = img.convert("RGB")
            rgb.thumbnail((max_side, max_side))
            buf = io.BytesIO()
            rgb.save(buf, format="JPEG", quality=80)
            return base64.b64encode(buf.getvalue()).decode("ascii")
    except Exception:
        logger.debug("Failed to encode image %s for vision", storage_path)
        return None


def _get_cached_caption(media_id: str) -> str | None:
    cached = _IMAGE_CAPTION_CACHE.get(media_id)
    if cached and time.monotonic() - cached[0] < _CACHE_TTL_SECONDS:
        return cached[1]
    return None


def _set_cached_caption(media_id: str, text: str) -> None:
    if len(_IMAGE_CAPTION_CACHE) >= _CACHE_MAX_SIZE:
        oldest = min(_IMAGE_CAPTION_CACHE, key=lambda k: _IMAGE_CAPTION_CACHE[k][0])
        _IMAGE_CAPTION_CACHE.pop(oldest, None)
    _IMAGE_CAPTION_CACHE[media_id] = (time.monotonic(), text)


async def analyze_images_for_kmai(
    selected: list[tuple[int, Media]],
    user_prompt: str,
) -> list[str]:
    if not selected:
        return []

    is_deep_query = bool(_DEEP_VISUAL_RE.search(user_prompt or ""))
    vl_cache_key = (
        "vl:" + ",".join(str(media.id) for _, media in selected)
        if not is_deep_query
        else ""
    )
    if vl_cache_key:
        cached_vl = _get_cached_caption(vl_cache_key)
        if cached_vl:
            logger.info("KMAI vision cache hit for %s", vl_cache_key)
            return [cached_vl]

    # Tier 1: NVIDIA NIM Vision-Language model (single batched call)
    content_parts: list[dict[str, Any]] = [
        {
            "type": "text",
            "text": (
                "Hãy mô tả ngắn gọn, trung thực từng bức ảnh bên dưới bằng tiếng Việt "
                "(đối tượng chính, bối cảnh, màu sắc nổi bật, chữ đọc được nếu có) "
                f"để hỗ trợ trả lời câu hỏi: {user_prompt[:250]}"
            ),
        }
    ]
    encoded_count = 0
    for idx, media in selected:
        b64 = await run_in_threadpool(_encode_resized_jpeg_b64, media.storage_path)
        if not b64:
            continue
        encoded_count += 1
        content_parts.append({"type": "text", "text": f"[Ảnh #{idx}]"})
        content_parts.append(
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}}
        )

    if encoded_count > 0 and settings.vision_models:
        try:
            text, used_model = await vision_completion(
                messages=[{"role": "user", "content": content_parts}],
                models=settings.vision_models,
                timeout=18.0,
                max_tokens=500,
            )
            if text:
                logger.info("KMAI vision succeeded with NVIDIA model %s", used_model)
                if vl_cache_key:
                    _set_cached_caption(vl_cache_key, text)
                return [text]
        except (AIUnavailableError, AIProviderError) as exc:
            logger.warning("NVIDIA VL unavailable (%s), falling back to local Florence-2", exc)

    # Tier 2: Local Florence-2 fallback with caching
    descriptions: list[str] = []
    for idx, media in selected:
        cache_key = str(media.id)
        cached = _get_cached_caption(cache_key)
        if cached:
            descriptions.append(f"Ảnh #{idx}: {cached}")
            continue
        try:
            caption = await run_in_threadpool(
                suggest_image_caption,
                media.storage_path,
                "<DETAILED_CAPTION>",
            )
            _set_cached_caption(cache_key, caption)
            descriptions.append(f"Ảnh #{idx}: {caption}")
        except (CaptionModelUnavailableError, CaptionGenerationError) as exc:
            logger.warning("Florence-2 fallback failed for media %s: %s", media.id, exc)
            descriptions.append(f"Ảnh #{idx}: (Chưa thể đọc chi tiết ảnh này lúc này)")
    return descriptions


async def analyze_single_image_path(storage_path: str, user_prompt: str = "") -> str | None:
    cache_key = f"dm:{Path(storage_path).name}"
    cached = _get_cached_caption(cache_key)
    if cached:
        logger.info("KMAI DM vision cache hit for %s", cache_key)
        return cached

    b64 = await run_in_threadpool(_encode_resized_jpeg_b64, storage_path)
    if b64 and settings.vision_models:
        try:
            text, _ = await vision_completion(
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "text",
                                "text": (
                                    "Mô tả ngắn gọn nội dung bức ảnh này bằng tiếng Việt "
                                    f"để trả lời: {(user_prompt or 'Người dùng gửi ảnh này')[:200]}"
                                ),
                            },
                            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                        ],
                    }
                ],
                models=settings.vision_models,
                timeout=18.0,
                max_tokens=350,
            )
            if text:
                _set_cached_caption(cache_key, text)
                return text
        except (AIUnavailableError, AIProviderError):
            pass
    try:
        caption = await run_in_threadpool(suggest_image_caption, storage_path, "<DETAILED_CAPTION>")
        if caption:
            _set_cached_caption(cache_key, caption)
        return caption
    except (CaptionModelUnavailableError, CaptionGenerationError):
        return None
