import re
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, or_, select, union
from sqlalchemy.orm import Session, selectinload

from app.config import settings
from app.models import (
    Bookmark,
    Follow,
    FollowRequest,
    Like,
    Media,
    Notification,
    NotificationType,
    Post,
    RefreshToken,
    Reply,
    ReplyLike,
    Repost,
    User,
    UserBlock,
    UserStatus,
)
from app.realtime import push_to_user_sync
from app.schemas import MediaOut, PostOut, ReplyOut, UserMe, UserPublic, UserSummary
from app.security import create_token

MENTION_RE = re.compile(r"(?<![a-zA-Z0-9_.])@([a-zA-Z0-9_.]{3,30})")


def blocked_ids_subquery(viewer_id: uuid.UUID):
    a = select(UserBlock.blocked_id).where(UserBlock.blocker_id == viewer_id)
    b = select(UserBlock.blocker_id).where(UserBlock.blocked_id == viewer_id)
    return union(a, b)


def is_blocked_between(db: Session, user_a: uuid.UUID, user_b: uuid.UUID) -> bool:
    return bool(
        db.scalar(
            select(UserBlock).where(
                or_(
                    (UserBlock.blocker_id == user_a) & (UserBlock.blocked_id == user_b),
                    (UserBlock.blocker_id == user_b) & (UserBlock.blocked_id == user_a),
                )
            )
        )
    )


def user_summary(user: User) -> UserSummary:
    return UserSummary.model_validate(user)


def user_public(db: Session, user: User, viewer: User | None = None, include_email: bool = False):
    followers = db.scalar(select(func.count()).select_from(Follow).where(Follow.following_id == user.id)) or 0
    following = db.scalar(select(func.count()).select_from(Follow).where(Follow.follower_id == user.id)) or 0
    posts = (
        db.scalar(
            select(func.count())
            .select_from(Post)
            .where(Post.author_id == user.id, ~Post.is_blocked, Post.deleted_at.is_(None))
        )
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
        .where(Repost.user_id == user.id, ~Post.is_blocked, Post.deleted_at.is_(None))
    ) or 0
    follows = bool(viewer and db.get(Follow, {"follower_id": viewer.id, "following_id": user.id}))
    pending_request = bool(
        viewer
        and viewer.id != user.id
        and not follows
        and db.get(FollowRequest, {"requester_id": viewer.id, "target_id": user.id})
    )
    blocked_by_me = bool(
        viewer
        and viewer.id != user.id
        and db.get(UserBlock, {"blocker_id": viewer.id, "blocked_id": user.id})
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
        "is_blocked_by_me": blocked_by_me,
    }
    if include_email:
        values["email"] = user.email
        values["email_verified"] = bool(user.email_verified)
        values["preferred_language"] = user.preferred_language or "vi"
        return UserMe(**values)
    return UserPublic(**values)


def post_query(viewer: User | None = None, *, include_deleted: bool = False):
    filters = [~Post.is_blocked, User.status == UserStatus.ACTIVE]
    if not include_deleted:
        filters.append(Post.deleted_at.is_(None))
    query = (
        select(Post)
        .join(User, User.id == Post.author_id)
        .options(selectinload(Post.author), selectinload(Post.media))
        .where(*filters)
    )
    if viewer is not None:
        followed = select(Follow.following_id).where(Follow.follower_id == viewer.id)
        blocked_ids = select(blocked_ids_subquery(viewer.id).c[0])
        query = query.where(
            Post.author_id.not_in(blocked_ids),
            (~User.is_private) | (Post.author_id == viewer.id) | Post.author_id.in_(followed),
        )
    else:
        query = query.where(~User.is_private)
    return query


def reply_out(
    db: Session,
    reply: Reply,
    viewer: User | None = None,
    *,
    kmai_triggered: bool = False,
    kmai_notice: str | None = None,
) -> ReplyOut:
    likes = db.scalar(select(func.count()).select_from(ReplyLike).where(ReplyLike.reply_id == reply.id)) or 0
    liked = bool(viewer and db.get(ReplyLike, {"user_id": viewer.id, "reply_id": reply.id}))
    return ReplyOut(
        id=reply.id,
        post_id=reply.post_id,
        parent_id=reply.parent_id,
        content=reply.content,
        author=user_summary(reply.author),
        likes_count=likes,
        liked=liked,
        kmai_triggered=kmai_triggered,
        kmai_notice=kmai_notice,
        created_at=reply.created_at,
        updated_at=reply.updated_at,
    )


def notify_mentions(
    db: Session,
    actor: User,
    content: str,
    post_id: uuid.UUID,
    *,
    reply_id: uuid.UUID | None = None,
    context: str = "post",
    exclude_ids: set[uuid.UUID] | None = None,
) -> set[uuid.UUID]:
    usernames = {match.lower() for match in MENTION_RE.findall(content or "")}
    usernames.discard("kmai")
    if not usernames:
        return set()
    users = db.scalars(
        select(User).where(
            User.username.in_(usernames),
            User.status == UserStatus.ACTIVE,
            ~User.is_bot,
        )
    ).all()
    skip = exclude_ids or set()
    message = (
        f"@{actor.username} đã nhắc đến bạn trong một bình luận"
        if context == "reply"
        else f"@{actor.username} đã nhắc đến bạn trong một bài viết"
    )
    notified: set[uuid.UUID] = set()
    for target in users:
        if target.id == actor.id or target.id in skip or is_blocked_between(db, actor.id, target.id):
            continue
        notify(
            db,
            target.id,
            actor,
            NotificationType.MENTION,
            message,
            post_id=post_id,
            reply_id=reply_id,
        )
        notified.add(target.id)
    return notified


def post_out(db: Session, post: Post, viewer: User | None = None) -> PostOut:
    replies = db.scalar(select(func.count()).select_from(Reply).where(Reply.post_id == post.id)) or 0
    if post.deleted_at is not None:
        return PostOut(
            id=post.id,
            content="",
            author=user_summary(post.author),
            media=[],
            is_short=False,
            is_deleted=True,
            deleted_at=post.deleted_at,
            deleted_reason=post.deleted_reason,
            created_at=post.created_at,
            updated_at=post.updated_at,
            likes_count=0,
            replies_count=replies,
            reposts_count=0,
            liked=False,
            reposted=False,
            bookmarked=False,
        )
    likes = db.scalar(select(func.count()).select_from(Like).where(Like.post_id == post.id)) or 0
    reposts = db.scalar(select(func.count()).select_from(Repost).where(Repost.post_id == post.id)) or 0
    return PostOut(
        id=post.id,
        content=post.content,
        author=user_summary(post.author),
        media=[MediaOut.model_validate(item) for item in post.media],
        is_short=post.is_short,
        is_deleted=False,
        deleted_at=None,
        deleted_reason=None,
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
    reply_id: uuid.UUID | None = None,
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
            reply_id=reply_id,
            target_user_id=target_user_id,
        )
    )
    push_to_user_sync(
        recipient_id,
        {
            "type": "notification.created",
            "notification_type": notification_type.value,
            "message": message,
            "post_id": str(post_id) if post_id else None,
            "reply_id": str(reply_id) if reply_id else None,
            "target_user_id": str(target_user_id) if target_user_id else None,
            "actor": user_summary(actor).model_dump(mode="json"),
        },
    )


def get_post_or_404(db: Session, post_id: uuid.UUID, viewer: User | None = None) -> Post:
    from fastapi import HTTPException

    post = db.scalar(post_query(viewer).where(Post.id == post_id))
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    return post


def get_post_for_thread_or_404(db: Session, post_id: uuid.UUID, viewer: User | None = None) -> Post:
    from fastapi import HTTPException

    post = db.scalar(post_query(viewer, include_deleted=True).where(Post.id == post_id))
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    return post


def soft_delete_or_hard_delete_post(
    db: Session, post: Post, actor_id: uuid.UUID, reason: str
) -> bool:
    """Hard-delete posts without replies; tombstone-delete posts that have replies.

    Returns True if the post was soft-deleted (tombstone), False if hard-deleted.
    """
    from pathlib import Path

    replies_count = (
        db.scalar(select(func.count()).select_from(Reply).where(Reply.post_id == post.id)) or 0
    )
    if replies_count == 0:
        db.delete(post)
        return False

    media_rows = db.scalars(select(Media).where(Media.post_id == post.id)).all()
    upload_root = Path(settings.upload_dir).resolve()
    for item in media_rows:
        try:
            path = Path(item.storage_path).resolve()
            if upload_root in path.parents and path.exists():
                path.unlink(missing_ok=True)
        except Exception:
            pass
    db.execute(delete(Media).where(Media.post_id == post.id))
    db.execute(delete(Like).where(Like.post_id == post.id))
    db.execute(delete(Repost).where(Repost.post_id == post.id))
    db.execute(delete(Bookmark).where(Bookmark.post_id == post.id))
    post.content = ""
    post.is_short = False
    post.deleted_at = datetime.now(UTC)
    post.deleted_by_id = actor_id
    post.deleted_reason = reason
    return True
