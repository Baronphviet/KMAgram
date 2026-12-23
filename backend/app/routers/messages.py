import json
import uuid
from datetime import UTC, datetime

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.database import SessionLocal, get_db
from app.deps import get_current_user, pagination
from app.kmai_service import ensure_kmai_bot_user, process_kmai_dm_background
from app.models import (
    Conversation,
    DirectMessage,
    DirectMessageDeletion,
    DirectMessageReaction,
    Post,
    User,
    UserRole,
    UserStatus,
)
from app.realtime import manager
from app.schemas import (
    ConversationOut,
    DirectMessageCreate,
    DirectMessageOut,
    MediaOut,
    Message,
    MessageDeleteForMeOut,
    MessageReactionIn,
    MessageReactionOut,
    MessageReactionUpdateOut,
    MessageUnsendOut,
    SharedPostPreview,
    SharePostToMessagesOut,
    SharePostToMessagesRequest,
    UnreadCountOut,
)
from app.security import decode_token
from app.services import get_post_for_thread_or_404, get_post_or_404, is_blocked_between, user_summary

router = APIRouter(tags=["Messages"])


def _ordered_pair(u1: uuid.UUID, u2: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return (u1, u2) if u1.int < u2.int else (u2, u1)


def _deleted_message_ids_subquery(user_id: uuid.UUID):
    return select(DirectMessageDeletion.message_id).where(DirectMessageDeletion.user_id == user_id)


def _shared_post_preview(post: Post | None) -> SharedPostPreview | None:
    if (
        not post
        or post.is_blocked
        or post.deleted_at is not None
        or not post.author
        or post.author.status != UserStatus.ACTIVE
    ):
        return None
    excerpt = post.content or ""
    if len(excerpt) > 300:
        excerpt = excerpt[:297].rstrip() + "..."
    return SharedPostPreview(
        id=post.id,
        content=excerpt,
        author=user_summary(post.author),
        media=[MediaOut.model_validate(item) for item in post.media],
        is_short=post.is_short,
        created_at=post.created_at,
    )


def _serialize_reactions(reactions: list[DirectMessageReaction] | None) -> list[MessageReactionOut]:
    if not reactions:
        return []
    ordered = sorted(reactions, key=lambda r: r.created_at or datetime.min.replace(tzinfo=UTC))
    return [
        MessageReactionOut(
            user_id=item.user_id,
            username=item.user.username if item.user else "",
            display_name=item.user.display_name if item.user else "",
            emoji=item.emoji,
        )
        for item in ordered
    ]


def _message_out(msg: DirectMessage) -> DirectMessageOut:
    is_unsent = msg.unsent_at is not None
    if is_unsent:
        return DirectMessageOut(
            id=msg.id,
            conversation_id=msg.conversation_id,
            sender=user_summary(msg.sender),
            content="",
            media_url=None,
            shared_post_id=None,
            shared_post=None,
            reactions=[],
            read_at=msg.read_at,
            unsent_at=msg.unsent_at,
            is_unsent=True,
            created_at=msg.created_at,
        )
    return DirectMessageOut(
        id=msg.id,
        conversation_id=msg.conversation_id,
        sender=user_summary(msg.sender),
        content=msg.content,
        media_url=msg.media_url,
        shared_post_id=msg.shared_post_id,
        shared_post=_shared_post_preview(msg.shared_post),
        reactions=_serialize_reactions(getattr(msg, "reactions", None)),
        read_at=msg.read_at,
        unsent_at=None,
        is_unsent=False,
        created_at=msg.created_at,
    )


def _message_query_options():
    return (
        selectinload(DirectMessage.sender),
        selectinload(DirectMessage.shared_post).selectinload(Post.author),
        selectinload(DirectMessage.shared_post).selectinload(Post.media),
        selectinload(DirectMessage.reactions).selectinload(DirectMessageReaction.user),
    )


def _get_conversation_or_404(db: Session, conversation_id: uuid.UUID, current_id: uuid.UUID) -> Conversation:
    conv = db.scalar(
        select(Conversation)
        .options(selectinload(Conversation.user_a), selectinload(Conversation.user_b))
        .where(Conversation.id == conversation_id)
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if conv.user_a_id != current_id and conv.user_b_id != current_id:
        raise HTTPException(status_code=403, detail="Not a participant in this conversation")
    return conv


def _conversation_out(db: Session, conv: Conversation, current_id: uuid.UUID) -> ConversationOut:
    peer = conv.user_b if conv.user_a_id == current_id else conv.user_a
    deleted_ids = _deleted_message_ids_subquery(current_id)
    last_msg = db.scalar(
        select(DirectMessage)
        .options(*_message_query_options())
        .where(
            DirectMessage.conversation_id == conv.id,
            DirectMessage.id.not_in(deleted_ids),
        )
        .order_by(DirectMessage.created_at.desc())
        .limit(1)
    )
    unread_count = (
        db.scalar(
            select(func.count())
            .select_from(DirectMessage)
            .where(
                DirectMessage.conversation_id == conv.id,
                DirectMessage.sender_id != current_id,
                DirectMessage.read_at.is_(None),
                DirectMessage.unsent_at.is_(None),
                DirectMessage.id.not_in(deleted_ids),
            )
        )
        or 0
    )
    return ConversationOut(
        id=conv.id,
        peer=user_summary(peer),
        last_message=_message_out(last_msg) if last_msg else None,
        unread_count=int(unread_count),
        updated_at=conv.updated_at,
    )


@router.get("/messages/conversations", response_model=list[ConversationOut])
def list_conversations(
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversations = db.scalars(
        select(Conversation)
        .options(selectinload(Conversation.user_a), selectinload(Conversation.user_b))
        .where(or_(Conversation.user_a_id == current.id, Conversation.user_b_id == current.id))
        .order_by(Conversation.updated_at.desc())
    ).all()
    return [_conversation_out(db, conv, current.id) for conv in conversations]


@router.get("/messages/unread-count", response_model=UnreadCountOut)
def get_unread_count(
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv_ids = select(Conversation.id).where(
        or_(Conversation.user_a_id == current.id, Conversation.user_b_id == current.id)
    )
    deleted_ids = _deleted_message_ids_subquery(current.id)
    total = (
        db.scalar(
            select(func.count())
            .select_from(DirectMessage)
            .where(
                DirectMessage.conversation_id.in_(conv_ids),
                DirectMessage.sender_id != current.id,
                DirectMessage.read_at.is_(None),
                DirectMessage.unsent_at.is_(None),
                DirectMessage.id.not_in(deleted_ids),
            )
        )
        or 0
    )
    return UnreadCountOut(unread_count=int(total))


@router.post("/messages/kmai", response_model=ConversationOut)
def get_or_create_kmai_conversation(
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    kmai = ensure_kmai_bot_user(db)
    user_a_id, user_b_id = _ordered_pair(current.id, kmai.id)
    conv = db.scalar(
        select(Conversation)
        .options(selectinload(Conversation.user_a), selectinload(Conversation.user_b))
        .where(Conversation.user_a_id == user_a_id, Conversation.user_b_id == user_b_id)
    )
    if not conv:
        conv = Conversation(user_a_id=user_a_id, user_b_id=user_b_id)
        db.add(conv)
        db.flush()
        db.add(
            DirectMessage(
                conversation_id=conv.id,
                sender_id=kmai.id,
                content=(
                    "Chào bạn! Mình là KMAI — Chatbot AI của KMAgram ✨ "
                    "Bạn có thể trò chuyện, hỏi đáp, gửi ảnh hoặc chia sẻ bài viết công khai vào đây "
                    "để mình tóm tắt, dịch hay phân tích giúp nhé!"
                ),
            )
        )
        db.commit()
        conv = _get_conversation_or_404(db, conv.id, current.id)
    return _conversation_out(db, conv, current.id)


@router.post("/messages/conversations/{user_id}", response_model=ConversationOut)
def get_or_create_conversation(
    user_id: uuid.UUID,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user_id == current.id:
        raise HTTPException(status_code=400, detail="Không thể tự nhắn tin cho chính mình")
    target = db.get(User, user_id)
    if not target or target.status != UserStatus.ACTIVE:
        raise HTTPException(status_code=404, detail="User not found")
    if target.role == UserRole.ADMIN and current.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=403,
            detail="Tài khoản quản trị viên không nhận tin nhắn đến. Vui lòng gửi báo cáo trong mục Cài đặt.",
        )
    if not target.is_bot and is_blocked_between(db, current.id, target.id):
        raise HTTPException(status_code=403, detail="Không thể nhắn tin với người dùng đang bị chặn")
    user_a_id, user_b_id = _ordered_pair(current.id, target.id)
    conv = db.scalar(
        select(Conversation)
        .options(selectinload(Conversation.user_a), selectinload(Conversation.user_b))
        .where(Conversation.user_a_id == user_a_id, Conversation.user_b_id == user_b_id)
    )
    if not conv:
        conv = Conversation(user_a_id=user_a_id, user_b_id=user_b_id)
        db.add(conv)
        db.commit()
        conv = _get_conversation_or_404(db, conv.id, current.id)
    return _conversation_out(db, conv, current.id)


@router.get("/messages/conversations/{conversation_id}/messages", response_model=list[DirectMessageOut])
def list_messages(
    conversation_id: uuid.UUID,
    page: tuple[int, int] = Depends(pagination),
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_conversation_or_404(db, conversation_id, current.id)
    offset, limit = page
    deleted_ids = _deleted_message_ids_subquery(current.id)
    rows = db.scalars(
        select(DirectMessage)
        .options(*_message_query_options())
        .where(
            DirectMessage.conversation_id == conversation_id,
            DirectMessage.id.not_in(deleted_ids),
        )
        .order_by(DirectMessage.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    rows.reverse()
    return [_message_out(row) for row in rows]


@router.post(
    "/messages/conversations/{conversation_id}/messages",
    response_model=DirectMessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def send_message(
    conversation_id: uuid.UUID,
    data: DirectMessageCreate,
    background_tasks: BackgroundTasks,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = _get_conversation_or_404(db, conversation_id, current.id)
    peer = conv.user_b if conv.user_a_id == current.id else conv.user_a
    if peer.role == UserRole.ADMIN and current.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=403,
            detail="Tài khoản quản trị viên chỉ gửi tin nhắn đi và không nhận phản hồi. Vui lòng gửi báo cáo trong mục Cài đặt.",
        )
    if not peer.is_bot and is_blocked_between(db, current.id, peer.id):
        raise HTTPException(status_code=403, detail="Không thể gửi tin nhắn do đang chặn hai chiều")

    shared_post: Post | None = None
    if data.shared_post_id:
        shared_post = get_post_or_404(db, data.shared_post_id, current)

    now = datetime.now(UTC)
    msg = DirectMessage(
        conversation_id=conv.id,
        sender_id=current.id,
        content=data.content,
        media_url=data.media_url,
        shared_post_id=shared_post.id if shared_post else None,
    )
    conv.updated_at = now
    db.add(msg)
    db.commit()
    loaded = db.scalar(
        select(DirectMessage).options(*_message_query_options()).where(DirectMessage.id == msg.id)
    )
    out = _message_out(loaded)
    payload = {
        "type": "message.created",
        "conversation_id": str(conv.id),
        "message": out.model_dump(mode="json"),
    }
    await manager.send_to_user(conv.user_a_id, payload)
    await manager.send_to_user(conv.user_b_id, payload)

    if peer.is_bot and not current.is_bot:
        background_tasks.add_task(process_kmai_dm_background, conv.id, msg.id, current.id)

    return out


@router.post("/messages/share-post", response_model=SharePostToMessagesOut, status_code=status.HTTP_201_CREATED)
async def share_post_to_messages(
    data: SharePostToMessagesRequest,
    background_tasks: BackgroundTasks,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    post = get_post_or_404(db, data.post_id, current)
    recipient_ids: list[uuid.UUID] = []
    for rid in data.recipient_ids:
        if rid != current.id and rid not in recipient_ids:
            recipient_ids.append(rid)
    if not recipient_ids:
        raise HTTPException(status_code=400, detail="Vui lòng chọn ít nhất một người nhận.")

    note = data.note.strip()
    now = datetime.now(UTC)
    created_convs: list[ConversationOut] = []
    ws_events: list[tuple[uuid.UUID, uuid.UUID, dict]] = []
    bot_triggers: list[tuple[uuid.UUID, uuid.UUID]] = []

    for rid in recipient_ids:
        target = db.get(User, rid)
        if not target or target.status != UserStatus.ACTIVE:
            raise HTTPException(status_code=404, detail="Người nhận không khả dụng.")
        if target.role == UserRole.ADMIN and current.role != UserRole.ADMIN:
            raise HTTPException(
                status_code=403,
                detail="Tài khoản quản trị viên không nhận tin nhắn đến.",
            )
        if not target.is_bot and is_blocked_between(db, current.id, target.id):
            raise HTTPException(status_code=403, detail="Không thể gửi tin nhắn tới người dùng đang bị chặn.")

        user_a_id, user_b_id = _ordered_pair(current.id, target.id)
        conv = db.scalar(
            select(Conversation)
            .options(selectinload(Conversation.user_a), selectinload(Conversation.user_b))
            .where(Conversation.user_a_id == user_a_id, Conversation.user_b_id == user_b_id)
        )
        if not conv:
            conv = Conversation(user_a_id=user_a_id, user_b_id=user_b_id)
            db.add(conv)
            db.flush()
            conv = _get_conversation_or_404(db, conv.id, current.id)

        msg = DirectMessage(
            conversation_id=conv.id,
            sender_id=current.id,
            content=note,
            shared_post_id=post.id,
        )
        conv.updated_at = now
        db.add(msg)
        db.flush()
        loaded = db.scalar(
            select(DirectMessage).options(*_message_query_options()).where(DirectMessage.id == msg.id)
        )
        out = _message_out(loaded)
        ws_events.append(
            (
                conv.user_a_id,
                conv.user_b_id,
                {
                    "type": "message.created",
                    "conversation_id": str(conv.id),
                    "message": out.model_dump(mode="json"),
                },
            )
        )
        if target.is_bot and not current.is_bot:
            bot_triggers.append((conv.id, msg.id))
        created_convs.append(_conversation_out(db, conv, current.id))

    db.commit()
    for user_a_id, user_b_id, payload in ws_events:
        await manager.send_to_user(user_a_id, payload)
        await manager.send_to_user(user_b_id, payload)
    for conv_id, msg_id in bot_triggers:
        background_tasks.add_task(process_kmai_dm_background, conv_id, msg_id, current.id)

    return SharePostToMessagesOut(shared_count=len(created_convs), conversations=created_convs)


@router.post(
    "/messages/conversations/{conversation_id}/messages/{message_id}/reactions",
    response_model=MessageReactionUpdateOut,
)
async def toggle_message_reaction(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    data: MessageReactionIn,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = _get_conversation_or_404(db, conversation_id, current.id)
    msg = db.scalar(
        select(DirectMessage).where(
            DirectMessage.id == message_id,
            DirectMessage.conversation_id == conv.id,
        )
    )
    if not msg:
        raise HTTPException(status_code=404, detail="Không tìm thấy tin nhắn.")
    if msg.unsent_at is not None:
        raise HTTPException(status_code=409, detail="Không thể thả cảm xúc cho tin nhắn đã thu hồi.")
    if db.get(DirectMessageDeletion, {"message_id": msg.id, "user_id": current.id}):
        raise HTTPException(status_code=404, detail="Không tìm thấy tin nhắn.")

    existing = db.scalar(
        select(DirectMessageReaction).where(
            DirectMessageReaction.message_id == msg.id,
            DirectMessageReaction.user_id == current.id,
        )
    )
    if existing:
        if existing.emoji == data.emoji:
            db.delete(existing)
        else:
            existing.emoji = data.emoji
    else:
        db.add(
            DirectMessageReaction(
                message_id=msg.id,
                user_id=current.id,
                emoji=data.emoji,
            )
        )
    db.commit()

    refreshed = db.scalars(
        select(DirectMessageReaction)
        .options(selectinload(DirectMessageReaction.user))
        .where(DirectMessageReaction.message_id == msg.id)
    ).all()
    out = MessageReactionUpdateOut(
        conversation_id=conv.id,
        message_id=msg.id,
        reactions=_serialize_reactions(refreshed),
    )
    payload = {
        "type": "message.reaction_updated",
        "conversation_id": str(conv.id),
        "message_id": str(msg.id),
        "reactions": [item.model_dump(mode="json") for item in out.reactions],
    }
    await manager.send_to_user(conv.user_a_id, payload)
    await manager.send_to_user(conv.user_b_id, payload)
    return out


@router.post(
    "/messages/conversations/{conversation_id}/messages/{message_id}/unsend",
    response_model=MessageUnsendOut,
)
async def unsend_message(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = _get_conversation_or_404(db, conversation_id, current.id)
    msg = db.scalar(
        select(DirectMessage).where(
            DirectMessage.id == message_id,
            DirectMessage.conversation_id == conv.id,
        )
    )
    if not msg:
        raise HTTPException(status_code=404, detail="Không tìm thấy tin nhắn.")
    if msg.sender_id != current.id:
        raise HTTPException(status_code=403, detail="Bạn chỉ có thể thu hồi tin nhắn của chính mình.")

    if msg.unsent_at is None:
        now = datetime.now(UTC)
        msg.content = ""
        msg.media_url = None
        msg.shared_post_id = None
        msg.unsent_at = now
        msg.unsent_by_id = current.id
        db.execute(delete(DirectMessageReaction).where(DirectMessageReaction.message_id == msg.id))
        db.commit()

    loaded = db.scalar(
        select(DirectMessage).options(*_message_query_options()).where(DirectMessage.id == msg.id)
    )
    out = _message_out(loaded)
    unsent_at = loaded.unsent_at or datetime.now(UTC)
    payload = {
        "type": "message.unsent",
        "conversation_id": str(conv.id),
        "message_id": str(msg.id),
        "unsent_at": unsent_at.isoformat(),
        "message": out.model_dump(mode="json"),
    }
    await manager.send_to_user(conv.user_a_id, payload)
    await manager.send_to_user(conv.user_b_id, payload)
    return MessageUnsendOut(
        conversation_id=conv.id,
        message_id=msg.id,
        unsent_at=unsent_at,
        message=out,
    )


@router.delete(
    "/messages/conversations/{conversation_id}/messages/{message_id}",
    response_model=MessageDeleteForMeOut,
)
async def delete_message_for_me(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = _get_conversation_or_404(db, conversation_id, current.id)
    msg = db.scalar(
        select(DirectMessage).where(
            DirectMessage.id == message_id,
            DirectMessage.conversation_id == conv.id,
        )
    )
    if not msg:
        raise HTTPException(status_code=404, detail="Không tìm thấy tin nhắn.")

    if not db.get(DirectMessageDeletion, {"message_id": msg.id, "user_id": current.id}):
        db.add(DirectMessageDeletion(message_id=msg.id, user_id=current.id))
        db.commit()

    conv_state = _conversation_out(db, conv, current.id)
    payload = {
        "type": "message.deleted_for_me",
        "conversation_id": str(conv.id),
        "message_id": str(msg.id),
        "last_message": (
            conv_state.last_message.model_dump(mode="json") if conv_state.last_message else None
        ),
        "unread_count": conv_state.unread_count,
    }
    await manager.send_to_user(current.id, payload)
    return MessageDeleteForMeOut(
        conversation_id=conv.id,
        message_id=msg.id,
        last_message=conv_state.last_message,
        unread_count=conv_state.unread_count,
    )


@router.patch("/messages/conversations/{conversation_id}/read", response_model=Message)
async def mark_conversation_read(
    conversation_id: uuid.UUID,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = _get_conversation_or_404(db, conversation_id, current.id)
    now = datetime.now(UTC)
    deleted_ids = _deleted_message_ids_subquery(current.id)
    result = db.execute(
        update(DirectMessage)
        .where(
            DirectMessage.conversation_id == conv.id,
            DirectMessage.sender_id != current.id,
            DirectMessage.read_at.is_(None),
            DirectMessage.unsent_at.is_(None),
            DirectMessage.id.not_in(deleted_ids),
        )
        .values(read_at=now)
    )
    db.commit()
    if result.rowcount:
        peer_id = conv.user_b_id if conv.user_a_id == current.id else conv.user_a_id
        await manager.send_to_user(
            peer_id,
            {
                "type": "conversation.read",
                "conversation_id": str(conv.id),
                "reader_id": str(current.id),
                "read_at": now.isoformat(),
            },
        )
    return Message(message="Marked as read")


@router.websocket("/ws/chat")
async def chat_websocket(websocket: WebSocket, token: str = Query(default="")):
    user_id: uuid.UUID | None = None
    try:
        payload = decode_token(token)
        if payload.get("type") != "access":
            raise ValueError("Invalid token type")
        candidate_id = uuid.UUID(payload["sub"])
        with SessionLocal() as db:
            user = db.get(User, candidate_id)
            if not user or user.status != UserStatus.ACTIVE or user.is_bot:
                await websocket.close(code=1008)
                return
            user_id = user.id
    except Exception:
        await websocket.close(code=1008)
        return

    await manager.connect(user_id, websocket)
    try:
        await websocket.send_json({"type": "connected", "user_id": str(user_id)})
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
                msg_type = data.get("type")
                if msg_type == "ping":
                    await websocket.send_json({"type": "pong"})
                elif msg_type == "post.subscribe":
                    raw_post_id = data.get("post_id")
                    if raw_post_id:
                        try:
                            target_post_id = uuid.UUID(str(raw_post_id))
                            allowed = False
                            with SessionLocal() as db:
                                viewer = db.get(User, user_id)
                                if viewer and viewer.status == UserStatus.ACTIVE:
                                    try:
                                        get_post_for_thread_or_404(db, target_post_id, viewer)
                                        allowed = True
                                    except HTTPException:
                                        allowed = False
                            if allowed:
                                manager.subscribe_post(websocket, target_post_id)
                        except (ValueError, TypeError):
                            pass
                elif msg_type == "post.unsubscribe":
                    raw_post_id = data.get("post_id")
                    if raw_post_id:
                        try:
                            manager.unsubscribe_post(websocket, uuid.UUID(str(raw_post_id)))
                        except (ValueError, TypeError):
                            pass
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        pass
    finally:
        if user_id is not None:
            manager.disconnect(user_id, websocket)
