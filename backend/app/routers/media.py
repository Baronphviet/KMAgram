import io
import mimetypes
import os
import shutil
import subprocess
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from PIL import Image, ImageOps
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.deps import get_current_user
from app.models import Media, User
from app.schemas import MediaOut, Message

router = APIRouter(prefix="/media", tags=["Media"])

IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/heic": ".heic",
    "image/heif": ".heif",
}
VIDEO_TYPES = {
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
    "video/x-m4v": ".m4v",
    "video/3gpp": ".3gp",
}
ALLOWED_TYPES = IMAGE_TYPES | VIDEO_TYPES
EXT_TO_MIME = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".m4v": "video/x-m4v",
    ".webm": "video/webm",
    ".3gp": "video/3gpp",
}


def _resolve_content_type(file: UploadFile) -> str:
    content_type = (file.content_type or "").split(";")[0].strip().lower()
    if content_type in ALLOWED_TYPES:
        return content_type
    suffix = Path(file.filename or "").suffix.lower()
    if suffix in EXT_TO_MIME:
        return EXT_TO_MIME[suffix]
    guessed, _ = mimetypes.guess_type(file.filename or "")
    if guessed and guessed.lower() in ALLOWED_TYPES:
        return guessed.lower()
    return content_type


@router.post("", response_model=MediaOut, status_code=status.HTTP_201_CREATED)
async def upload_media(
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    content_type = _resolve_content_type(file)
    if content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=415, detail="Định dạng tệp không được hỗ trợ")

    content = await file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    if len(content) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Tệp vượt quá {settings.max_upload_mb} MB")

    is_ai_generated = None

    suffix = ALLOWED_TYPES[content_type]
    if content_type in {"image/jpeg", "image/jpg", "image/png", "image/webp"}:
        try:
            with Image.open(io.BytesIO(content)) as img:
                img = ImageOps.exif_transpose(img)
                if max(img.size) > 1920:
                    img.thumbnail((1920, 1920), Image.Resampling.LANCZOS)
                has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
                img = img.convert("RGBA" if has_alpha else "RGB")
                out = io.BytesIO()
                img.save(out, format="WEBP", quality=82, method=4)
                content = out.getvalue()
                content_type = "image/webp"
                suffix = ".webp"
        except Exception:
            pass

    stem = uuid.uuid4().hex
    filename = f"{stem}{suffix}"
    upload_dir = Path(settings.upload_dir)
    upload_dir.mkdir(parents=True, exist_ok=True)
    path = upload_dir / filename
    path.write_bytes(content)

    def _public_url(name: str) -> str:
        return (
            f"{settings.media_base_url.rstrip('/')}/{name}"
            if settings.media_base_url.startswith("/")
            else str(request.base_url).rstrip("/") + f"/uploads/{name}"
        )

    media_url = _public_url(filename)
    thumbnail_url: str | None = None
    if content_type.startswith("video/") and shutil.which("ffmpeg"):
        thumb_name = f"{stem}_thumb.jpg"
        thumb_path = upload_dir / thumb_name
        try:
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-ss",
                    "0.5",
                    "-i",
                    str(path),
                    "-vf",
                    "scale=720:-2",
                    "-frames:v",
                    "1",
                    str(thumb_path),
                ],
                timeout=10,
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            if thumb_path.exists():
                thumbnail_url = _public_url(thumb_name)
        except Exception:
            thumb_path.unlink(missing_ok=True)

    media = Media(
        owner_id=user.id,
        url=media_url,
        thumbnail_url=thumbnail_url,
        storage_path=str(path),
        mime_type=content_type,
        size_bytes=len(content),
        is_ai_generated=is_ai_generated,
    )
    try:
        db.add(media)
        db.commit()
        db.refresh(media)
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise
    return media


@router.get("/{media_id}", response_model=MediaOut)
def get_media(media_id: uuid.UUID, db: Session = Depends(get_db)):
    media = db.get(Media, media_id)
    if not media:
        raise HTTPException(status_code=404, detail="Media not found")
    return media


@router.delete("/{media_id}", response_model=Message)
def delete_media(
    media_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    media = db.get(Media, media_id)
    if not media:
        raise HTTPException(status_code=404, detail="Media not found")
    if media.owner_id != user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own media")
    if media.post_id:
        raise HTTPException(status_code=409, detail="Delete the post that uses this media")
    path = Path(media.storage_path).resolve()
    root = Path(settings.upload_dir).resolve()
    if root in path.parents and path.exists():
        os.remove(path)
    db.delete(media)
    db.commit()
    return Message(message="Media deleted")
