import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import get_current_user, get_optional_user, pagination
from app.kmai_service import (
    IMAGE_SLOW_NOTICE,
    has_kmai_mention,
    process_kmai_mention_background,
    will_analyze_post_images,
)
from app.models import Follow, Media, NotificationType, Post, Reply, ReplyLike, User
from app.realtime import broadcast_post_event_sync
from app.schemas import Message, PostCreate, PostList, PostOut, PostUpdate, ReplyCreate, ReplyList, ReplyOut
from app.services import (
    blocked_ids_subquery,
    get_post_for_thread_or_404,
    get_post_or_404,
    notify,
    notify_mentions,
    post_out,
    post_query,
    reply_out,
    soft_delete_or_hard_delete_post,
)

router = APIRouter(prefix="/posts", tags=["Post / Thread"])


@router.post("", response_model=PostOut, status_code=status.HTTP_201_CREATED)
def create_post(data: PostCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    media = []
    if data.media_ids:
        if len(data.media_ids) != len(set(data.media_ids)):
            raise HTTPException(status_code=400, detail="Media items cannot be duplicated")
        media = db.scalars(
            select(Media).where(
                Media.id.in_(data.media_ids), Media.owner_id == user.id, Media.post_id.is_(None)
            )
        ).all()
        if len(media) != len(data.media_ids):
            raise HTTPException(status_code=400, detail="One or more media items are invalid")
        media_by_id = {item.id: item for item in media}
        media = [media_by_id[media_id] for media_id in data.media_ids]
    if data.is_short and not media[0].mime_type.startswith("video/"):
        raise HTTPException(status_code=400, detail="A short post must contain a video")
    post = Post(author_id=user.id, content=data.content.strip(), is_short=data.is_short)
    db.add(post)
    db.flush()
    for position, item in enumerate(media):
        item.post_id = post.id
        item.position = position
    mentioned_ids = notify_mentions(db, user, post.content, post.id, context="post")
    follower_ids = db.scalars(select(Follow.follower_id).where(Follow.following_id == user.id)).all()
    for follower_id in follower_ids:
        if follower_id not in mentioned_ids:
            notify(
                db,
                follower_id,
                user,
                NotificationType.POST,
                f"@{user.username} vừa đăng một bài viết",
                post.id,
            )
    db.commit()
    return post_out(db, get_post_or_404(db, post.id, user), user)


@router.get("", response_model=PostList)
def get_posts(
    page: tuple[int, int] = Depends(pagination),
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    offset, limit = page
    stmt = post_query(viewer)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    posts = db.scalars(stmt.order_by(Post.created_at.desc()).offset(offset).limit(limit)).all()
    return PostList(items=[post_out(db, p, viewer) for p in posts], total=total, offset=offset, limit=limit)


@router.get("/{post_id}", response_model=PostOut)
def get_post(
    post_id: uuid.UUID,
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    return post_out(db, get_post_for_thread_or_404(db, post_id, viewer), viewer)


@router.patch("/{post_id}", response_model=PostOut)
def update_post(
    post_id: uuid.UUID,
    data: PostUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    post = get_post_or_404(db, post_id, user)
    if post.author_id != user.id:
        raise HTTPException(status_code=403, detail="You can only update your own posts")
    post.content = data.content.strip()
    db.commit()
    db.refresh(post)
    return post_out(db, post, user)


@router.delete("/{post_id}", response_model=Message)
def delete_post(post_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    post = get_post_or_404(db, post_id, user)
    if post.author_id != user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own posts")
    is_tombstone = soft_delete_or_hard_delete_post(db, post, user.id, "author")
    db.commit()
    broadcast_post_event_sync(
        post_id,
        {
            "type": "post.deleted",
            "post_id": str(post_id),
            "deleted_by": "author",
            "is_tombstone": is_tombstone,
            "message": "Bài viết này đã bị tác giả xóa.",
        },
    )
    return Message(message="Post deleted")


@router.post("/{post_id}/replies", response_model=ReplyOut, status_code=201)
def create_reply(
    post_id: uuid.UUID,
    data: ReplyCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw_post = db.get(Post, post_id)
    if not raw_post:
        raise HTTPException(
            status_code=410,
            detail="Bài viết này đã bị xóa và không còn tồn tại.",
            headers={"X-Error-Code": "POST_DELETED"},
        )
    if raw_post.deleted_at is not None:
        reason_msg = (
            "Bài viết này đã bị quản trị viên gỡ bỏ, không thể gửi bình luận mới."
            if raw_post.deleted_reason == "moderator"
            else "Bài viết này đã bị tác giả xóa, không thể gửi bình luận mới."
        )
        raise HTTPException(
            status_code=410,
            detail=reason_msg,
            headers={"X-Error-Code": "POST_DELETED"},
        )
    if raw_post.is_blocked:
        raise HTTPException(
            status_code=410,
            detail="Bài viết này hiện đang bị tạm ẩn, không thể gửi bình luận mới.",
            headers={"X-Error-Code": "POST_BLOCKED"},
        )
    post = get_post_or_404(db, post_id, user)
    parent_id: uuid.UUID | None = None
    parent_author_id: uuid.UUID | None = None
    if data.parent_id:
        parent = db.scalar(select(Reply).where(Reply.id == data.parent_id, Reply.post_id == post_id))
        if not parent:
            raise HTTPException(
                status_code=409,
                detail="Bình luận bạn đang trả lời vừa bị xóa.",
                headers={"X-Error-Code": "PARENT_REPLY_DELETED"},
            )
        parent_id = parent.parent_id or parent.id
        parent_author_id = parent.author_id
    reply = Reply(post_id=post.id, author_id=user.id, parent_id=parent_id, content=data.content.strip())
    db.add(reply)
    db.flush()

    mentioned_ids = notify_mentions(
        db,
        user,
        reply.content,
        post.id,
        reply_id=reply.id,
        context="reply",
    )
    notified_ids: set[uuid.UUID] = set(mentioned_ids)
    if post.author_id != user.id and post.author_id not in notified_ids:
        notify(
            db,
            post.author_id,
            user,
            NotificationType.REPLY,
            f"@{user.username} đã trả lời bài viết của bạn",
            post.id,
            reply_id=reply.id,
        )
        notified_ids.add(post.author_id)
    if parent_author_id and parent_author_id not in notified_ids and parent_author_id != user.id:
        notify(
            db,
            parent_author_id,
            user,
            NotificationType.REPLY,
            f"@{user.username} đã trả lời bình luận của bạn",
            post.id,
            reply_id=reply.id,
        )
        notified_ids.add(parent_author_id)

    kmai_triggered = not user.is_bot and has_kmai_mention(reply.content)
    kmai_notice = (
        IMAGE_SLOW_NOTICE
        if kmai_triggered and will_analyze_post_images(post, reply.content)
        else None
    )
    db.commit()
    db.refresh(reply)
    reply.author = user
    out = reply_out(db, reply, user, kmai_triggered=kmai_triggered, kmai_notice=kmai_notice)
    broadcast_post_event_sync(
        post.id,
        {
            "type": "post.reply_created",
            "post_id": str(post.id),
            "reply": out.model_dump(mode="json"),
        },
    )

    if kmai_triggered:
        background_tasks.add_task(process_kmai_mention_background, post.id, reply.id, user.id)

    return out


@router.get("/{post_id}/replies", response_model=ReplyList)
def get_replies(
    post_id: uuid.UUID,
    page: tuple[int, int] = Depends(pagination),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_post_for_thread_or_404(db, post_id, user)
    offset, limit = page
    blocked_ids = select(blocked_ids_subquery(user.id).c[0])
    condition = (Reply.post_id == post_id, Reply.author_id.not_in(blocked_ids))
    stmt = select(Reply).options(selectinload(Reply.author)).where(*condition)
    total = db.scalar(select(func.count()).select_from(Reply).where(*condition)) or 0
    items = db.scalars(stmt.order_by(Reply.created_at).offset(offset).limit(limit)).all()
    return ReplyList(
        items=[reply_out(db, r, user) for r in items], total=total, offset=offset, limit=limit
    )


@router.patch("/{post_id}/replies/{reply_id}", response_model=ReplyOut)
def update_reply(
    post_id: uuid.UUID,
    reply_id: uuid.UUID,
    data: ReplyCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw_post = db.get(Post, post_id)
    if not raw_post or raw_post.deleted_at is not None:
        raise HTTPException(
            status_code=410,
            detail="Bài viết gốc đã bị xóa, không thể chỉnh sửa bình luận.",
            headers={"X-Error-Code": "POST_DELETED"},
        )
    reply = db.scalar(
        select(Reply)
        .options(selectinload(Reply.author))
        .where(Reply.id == reply_id, Reply.post_id == post_id)
    )
    if not reply:
        raise HTTPException(status_code=404, detail="Reply not found")
    if reply.author_id != user.id:
        raise HTTPException(status_code=403, detail="You can only update your own replies")
    reply.content = data.content.strip()
    db.commit()
    db.refresh(reply)
    return reply_out(db, reply, user)


@router.delete("/{post_id}/replies/{reply_id}", response_model=Message)
def delete_reply(
    post_id: uuid.UUID,
    reply_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reply = db.scalar(select(Reply).where(Reply.id == reply_id, Reply.post_id == post_id))
    if not reply:
        raise HTTPException(status_code=404, detail="Reply not found")
    if reply.author_id != user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own replies")
    child_ids = db.scalars(select(Reply.id).where(Reply.parent_id == reply.id)).all()
    removed_ids = [str(reply.id), *(str(cid) for cid in child_ids)]
    db.delete(reply)
    db.commit()
    broadcast_post_event_sync(
        post_id,
        {
            "type": "post.reply_deleted",
            "post_id": str(post_id),
            "reply_id": str(reply_id),
            "removed_ids": removed_ids,
        },
    )
    return Message(message="Reply deleted")


@router.post("/{post_id}/replies/{reply_id}/likes", response_model=Message, status_code=201)
def like_reply(
    post_id: uuid.UUID,
    reply_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw_post = db.get(Post, post_id)
    if not raw_post or raw_post.deleted_at is not None:
        raise HTTPException(
            status_code=410,
            detail="Bài viết gốc đã bị xóa.",
            headers={"X-Error-Code": "POST_DELETED"},
        )
    get_post_or_404(db, post_id, user)
    reply = db.scalar(select(Reply).where(Reply.id == reply_id, Reply.post_id == post_id))
    if not reply:
        raise HTTPException(status_code=404, detail="Reply not found")
    if not db.get(ReplyLike, {"user_id": user.id, "reply_id": reply_id}):
        db.add(ReplyLike(user_id=user.id, reply_id=reply_id))
        if reply.author_id != user.id:
            notify(
                db,
                reply.author_id,
                user,
                NotificationType.LIKE,
                f"@{user.username} đã thích bình luận của bạn",
                post_id=post_id,
            )
        db.commit()
    return Message(message="Liked")


@router.delete("/{post_id}/replies/{reply_id}/likes", response_model=Message)
def unlike_reply(
    post_id: uuid.UUID,
    reply_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing = db.get(ReplyLike, {"user_id": user.id, "reply_id": reply_id})
    if existing:
        db.delete(existing)
        db.commit()
    return Message(message="Unliked")
