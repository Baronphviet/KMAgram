import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import get_current_user
from app.models import Follow, Story, StoryView, User, UserRole, UserStatus
from app.schemas import Message, StoryCreate, StoryGroupOut, StoryOut, StoryViewerOut
from app.services import blocked_ids_subquery, user_summary

router = APIRouter(prefix="/stories", tags=["Stories"])


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _story_out(db: Session, story: Story, viewer_id: uuid.UUID) -> StoryOut:
    views_count = (
        db.scalar(select(func.count()).select_from(StoryView).where(StoryView.story_id == story.id)) or 0
    )
    viewed = bool(db.get(StoryView, {"story_id": story.id, "viewer_id": viewer_id}))
    return StoryOut(
        id=story.id,
        author=user_summary(story.author),
        media_url=story.media_url,
        mime_type=story.mime_type,
        caption=story.caption,
        expires_at=story.expires_at,
        created_at=story.created_at,
        views_count=views_count,
        viewed=viewed,
    )


@router.post("", response_model=StoryOut, status_code=status.HTTP_201_CREATED)
def create_story(
    data: StoryCreate,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = _utcnow()
    story = Story(
        author_id=current.id,
        media_url=data.media_url.strip(),
        mime_type=data.mime_type.strip(),
        caption=data.caption.strip() if data.caption and data.caption.strip() else None,
        expires_at=now + timedelta(hours=24),
    )
    db.add(story)
    db.commit()
    db.refresh(story)
    story.author = current
    return _story_out(db, story, current.id)


@router.get("/feed", response_model=list[StoryGroupOut])
def story_feed(
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = _utcnow()
    following_ids = select(Follow.following_id).where(Follow.follower_id == current.id)
    blocked_ids = select(blocked_ids_subquery(current.id).c[0])
    stories = db.scalars(
        select(Story)
        .join(User, User.id == Story.author_id)
        .options(selectinload(Story.author))
        .where(
            Story.expires_at > now,
            User.status == UserStatus.ACTIVE,
            Story.author_id.not_in(blocked_ids),
            (Story.author_id == current.id)
            | Story.author_id.in_(following_ids)
            | (~User.is_private),
        )
        .order_by(Story.created_at.asc())
    ).all()

    if not stories:
        return []

    story_ids = [s.id for s in stories]
    view_counts = dict(
        db.execute(
            select(StoryView.story_id, func.count())
            .where(StoryView.story_id.in_(story_ids))
            .group_by(StoryView.story_id)
        ).all()
    )
    seen_ids = set(
        db.scalars(
            select(StoryView.story_id).where(
                StoryView.story_id.in_(story_ids),
                StoryView.viewer_id == current.id,
            )
        ).all()
    )

    grouped: dict[uuid.UUID, list[StoryOut]] = {}
    authors: dict[uuid.UUID, User] = {}
    for story in stories:
        authors[story.author_id] = story.author
        grouped.setdefault(story.author_id, []).append(
            StoryOut(
                id=story.id,
                author=user_summary(story.author),
                media_url=story.media_url,
                mime_type=story.mime_type,
                caption=story.caption,
                expires_at=story.expires_at,
                created_at=story.created_at,
                views_count=int(view_counts.get(story.id, 0)),
                viewed=story.id in seen_ids,
            )
        )

    groups: list[StoryGroupOut] = []
    for author_id, items in grouped.items():
        has_unseen = any(not item.viewed for item in items)
        latest_at = max(item.created_at for item in items)
        groups.append(
            StoryGroupOut(
                author=user_summary(authors[author_id]),
                stories=items,
                has_unseen=has_unseen,
                latest_at=latest_at,
            )
        )

    groups.sort(
        key=lambda g: (
            0 if g.author.id == current.id else 1,
            0 if g.has_unseen else 1,
            -g.latest_at.timestamp(),
        )
    )
    return groups


@router.post("/{story_id}/view", response_model=Message)
def view_story(
    story_id: uuid.UUID,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    story = db.get(Story, story_id)
    if not story or story.expires_at <= _utcnow():
        raise HTTPException(status_code=404, detail="Story not found or expired")
    if not db.get(StoryView, {"story_id": story_id, "viewer_id": current.id}):
        db.add(StoryView(story_id=story_id, viewer_id=current.id))
        db.commit()
    return Message(message="Viewed")


@router.get("/{story_id}/viewers", response_model=list[StoryViewerOut])
def story_viewers(
    story_id: uuid.UUID,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    story = db.get(Story, story_id)
    if not story:
        raise HTTPException(status_code=404, detail="Story not found")
    if story.author_id != current.id and current.role != UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Not authorized to view story viewers")
    rows = db.scalars(
        select(StoryView)
        .options(selectinload(StoryView.viewer))
        .where(StoryView.story_id == story_id)
        .order_by(StoryView.viewed_at.desc())
    ).all()
    return [StoryViewerOut(viewer=user_summary(row.viewer), viewed_at=row.viewed_at) for row in rows]


@router.delete("/{story_id}", response_model=Message)
def delete_story(
    story_id: uuid.UUID,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    story = db.get(Story, story_id)
    if not story:
        raise HTTPException(status_code=404, detail="Story not found")
    if story.author_id != current.id and current.role != UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Not authorized to delete story")
    db.delete(story)
    db.commit()
    return Message(message="Deleted")
