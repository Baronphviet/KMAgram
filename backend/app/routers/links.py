from fastapi import APIRouter, Depends, HTTPException, Query

from app.deps import get_current_user
from app.link_preview import UnsafeURLError, fetch_link_preview
from app.models import User
from app.schemas import LinkPreviewOut

router = APIRouter(prefix="/links", tags=["Links"])


@router.get("/preview", response_model=LinkPreviewOut)
async def get_link_preview(
    url: str = Query(min_length=8, max_length=2000),
    _: User = Depends(get_current_user),
):
    try:
        data = await fetch_link_preview(url)
    except UnsafeURLError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LinkPreviewOut(
        url=data.url,
        domain=data.domain,
        site_name=data.site_name,
        title=data.title,
        description=data.description,
        image=data.image,
        is_accessible=data.is_accessible,
    )
