import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_current_user
from app.kmai_service import SUPPORTED_LANGUAGES, translate_post_content
from app.models import User
from app.nvidia_ai import AIProviderError, AIUnavailableError
from app.schemas import AITranslateRequest, AITranslateResponse
from app.services import get_post_or_404

router = APIRouter(prefix="/ai", tags=["AI Assistant"])


@router.get("/languages")
def list_languages():
    return {
        "items": [
            {"code": code, "label": label} for code, label in SUPPORTED_LANGUAGES.items()
        ]
    }


@router.post("/posts/{post_id}/translate", response_model=AITranslateResponse)
async def translate_post(
    post_id: uuid.UUID,
    data: AITranslateRequest | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    post = get_post_or_404(db, post_id, user)
    target_language = (
        (data.target_language if data and data.target_language else None)
        or user.preferred_language
        or "vi"
    ).lower()
    if target_language not in SUPPORTED_LANGUAGES:
        target_language = "vi"
    try:
        translated, label, cached, link_note = await translate_post_content(post, target_language)
    except AIUnavailableError as exc:
        raise HTTPException(
            status_code=503,
            detail="Tính năng dịch AI chưa được cấu hình NVIDIA API key.",
        ) from exc
    except AIProviderError as exc:
        raise HTTPException(
            status_code=502,
            detail="Dịch vụ AI đang bận hoặc phản hồi quá chậm. Vui lòng thử lại sau.",
        ) from exc
    return AITranslateResponse(
        translated_content=translated,
        target_language=target_language,
        target_language_label=label,
        cached=cached,
        link_note=link_note,
    )
