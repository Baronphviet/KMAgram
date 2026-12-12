import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.config import settings
from app.models import (
    Bookmark,
    Follow,
    FollowRequest,
    Like,
    Notification,
    Post,
    RefreshToken,
    Reply,
    Repost,
    User,
    UserStatus,
)
from app.schemas import MediaOut, PostOut, UserMe, UserPublic, UserSummary
from app.security import create_token


def user_summary(user: User) -> UserSummary:
    return UserSummary.model_validate(user)


def user_public(db: Session, user: User, viewer: User | None = None, include_email: bool = False):
    followers = db.scalar(select(func.count()).select_from(Follow).where(Follow.following_id == user.id)) or 0
    following = db.scalar(select(func.count()).select_from(Follow).where(Follow.follower_id == user.id)) or 0
    posts = (
        db.scalar(select(func.count()).select_from(Post).where(Post.author_id == user.id, ~Post.is_blocked))
        or 0
    )
    replies = db.scalar(
        select(func.count())
        .select_from(Reply)
        .join(Post)
        .where(Reply.author_id == user.id, ~Post.is_blocked)
    ) or 0
    reposts = db.scalar(
        select(func.count())
        .select_from(Repost)
        .join(Post)
        .where(Repost.user_id == user.id, ~Post.is_blocked)
    ) or 0
    follows = bool(viewer and db.get(Follow, {"follower_id": viewer.id, "following_id": user.id}))
    pending_request = bool(
        viewer
        and viewer.id != user.id
        and not follows
        and db.get(FollowRequest, {"requester_id": viewer.id, "target_id": user.id})
    )
    values = {
        **UserPublic.model_validate(user).model_dump(),
        "followers_count": followers,
        "following_count": following,
        "posts_count": posts,
        "replies_count": replies,
        "reposts_count": reposts,
        "is_following": follows,
        "has_pending_follow_request": pending_request,
    }
    if include_email:
        values["email"] = user.email
        values["ai_assistant_enabled"] = user.ai_assistant_enabled
        values["has_google_api_key"] = bool(user.google_api_key_encrypted)
        return UserMe(**values)
    return UserPublic(**values)


def post_query(viewer: User | None = None):
    query = select(Post).join(User, User.id == Post.author_id).options(selectinload(Post.author), selectinload(Post.media)).where(~Post.is_blocked, User.status == UserStatus.ACTIVE)
    if viewer is not None:
        followed = select(Follow.following_id).where(Follow.follower_id == viewer.id)
        query = query.where((~User.is_private) | (Post.author_id == viewer.id) | Post.author_id.in_(followed))
    else:
        query = query.where(~User.is_private)
    return query


def post_out(db: Session, post: Post, viewer: User | None = None) -> PostOut:
    likes = db.scalar(select(func.count()).select_from(Like).where(Like.post_id == post.id)) or 0
    replies = db.scalar(select(func.count()).select_from(Reply).where(Reply.post_id == post.id)) or 0
    reposts = db.scalar(select(func.count()).select_from(Repost).where(Repost.post_id == post.id)) or 0
    return PostOut(
        id=post.id,
        content=post.content,
        author=user_summary(post.author),
        media=[MediaOut.model_validate(item) for item in post.media],
        is_short=post.is_short,
        created_at=post.created_at,
        updated_at=post.updated_at,
        likes_count=likes,
        replies_count=replies,
        reposts_count=reposts,
        liked=bool(viewer and db.get(Like, {"user_id": viewer.id, "post_id": post.id})),
        reposted=bool(viewer and db.get(Repost, {"user_id": viewer.id, "post_id": post.id})),
        bookmarked=bool(viewer and db.get(Bookmark, {"user_id": viewer.id, "post_id": post.id})),
    )


def token_pair(db: Session, user: User):
    access = create_token(str(user.id), "access", timedelta(minutes=settings.access_token_minutes))
    jti = uuid.uuid4().hex
    expires = datetime.now(UTC) + timedelta(days=settings.refresh_token_days)
    refresh = create_token(str(user.id), "refresh", timedelta(days=settings.refresh_token_days), jti)
    db.add(RefreshToken(user_id=user.id, jti=jti, expires_at=expires))
    db.commit()
    return access, refresh


def notify(
    db: Session,
    recipient_id: uuid.UUID,
    actor: User,
    notification_type,
    message: str,
    post_id: uuid.UUID | None = None,
    target_user_id: uuid.UUID | None = None,
):
    if recipient_id == actor.id:
        return
    db.add(
        Notification(
            user_id=recipient_id,
            actor_id=actor.id,
            type=notification_type,
            message=message,
            post_id=post_id,
            target_user_id=target_user_id,
        )
    )


def get_post_or_404(db: Session, post_id: uuid.UUID, viewer: User | None = None) -> Post:
    from fastapi import HTTPException

    post = db.scalar(post_query(viewer).where(Post.id == post_id))
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    return post
