import json
import uuid
from collections import defaultdict
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.database import SessionLocal, get_db
from app.deps import get_current_user, pagination
from app.models import Conversation, DirectMessage, User, UserStatus
from app.schemas import ConversationOut, DirectMessageCreate, DirectMessageOut, Message, UnreadCountOut
from app.security import decode_token
from app.services import is_blocked_between, user_summary

router = APIRouter(tags=["Messages"])


class ConnectionManager:
    def __init__(self):
        self.active: dict[uuid.UUID, set[WebSocket]] = defaultdict(set)

    async def connect(self, user_id: uuid.UUID, websocket: WebSocket):
        await websocket.accept()
        self.active[user_id].add(websocket)

    def disconnect(self, user_id: uuid.UUID, websocket: WebSocket):
        sockets = self.active.get(user_id)
        if not sockets:
            return
        sockets.discard(websocket)
        if not sockets:
            self.active.pop(user_id, None)

    async def send_to_user(self, user_id: uuid.UUID, payload: dict):
        sockets = list(self.active.get(user_id, ()))
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(user_id, ws)


manager = ConnectionManager()


def _ordered_pair(u1: uuid.UUID, u2: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return (u1, u2) if u1.int < u2.int else (u2, u1)


def _message_out(msg: DirectMessage) -> DirectMessageOut:
    return DirectMessageOut(
        id=msg.id,
        conversation_id=msg.conversation_id,
        sender=user_summary(msg.sender),
        content=msg.content,
        media_url=msg.media_url,
        shared_post_id=msg.shared_post_id,
        read_at=msg.read_at,
        created_at=msg.created_at,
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
    last_msg = db.scalar(
        select(DirectMessage)
        .options(selectinload(DirectMessage.sender))
        .where(DirectMessage.conversation_id == conv.id)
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
    total = (
        db.scalar(
            select(func.count())
            .select_from(DirectMessage)
            .where(
                DirectMessage.conversation_id.in_(conv_ids),
                DirectMessage.sender_id != current.id,
                DirectMessage.read_at.is_(None),
            )
        )
        or 0
    )
    return UnreadCountOut(unread_count=int(total))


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
    if is_blocked_between(db, current.id, target.id):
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
    rows = db.scalars(
        select(DirectMessage)
        .options(selectinload(DirectMessage.sender))
        .where(DirectMessage.conversation_id == conversation_id)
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
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = _get_conversation_or_404(db, conversation_id, current.id)
    peer_id = conv.user_b_id if conv.user_a_id == current.id else conv.user_a_id
    if is_blocked_between(db, current.id, peer_id):
        raise HTTPException(status_code=403, detail="Không thể gửi tin nhắn do đang chặn hai chiều")
    now = datetime.now(UTC)
    msg = DirectMessage(
        conversation_id=conv.id,
        sender_id=current.id,
        content=data.content,
        media_url=data.media_url,
        shared_post_id=data.shared_post_id,
    )
    conv.updated_at = now
    db.add(msg)
    db.commit()
    db.refresh(msg)
    msg.sender = current
    out = _message_out(msg)
    payload = {
        "type": "message.created",
        "conversation_id": str(conv.id),
        "message": out.model_dump(mode="json"),
    }
    await manager.send_to_user(conv.user_a_id, payload)
    await manager.send_to_user(conv.user_b_id, payload)
    return out


@router.patch("/messages/conversations/{conversation_id}/read", response_model=Message)
async def mark_conversation_read(
    conversation_id: uuid.UUID,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = _get_conversation_or_404(db, conversation_id, current.id)
    peer_id = conv.user_b_id if conv.user_a_id == current.id else conv.user_a_id
    if is_blocked_between(db, current.id, peer_id):
        raise HTTPException(status_code=403, detail="Không thể gửi tin nhắn do đang chặn hai chiều")
    now = datetime.now(UTC)
    result = db.execute(
        update(DirectMessage)
        .where(
            DirectMessage.conversation_id == conv.id,
            DirectMessage.sender_id != current.id,
            DirectMessage.read_at.is_(None),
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
            if not user or user.status != UserStatus.ACTIVE:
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
                if data.get("type") == "ping":
                    await websocket.send_json({"type": "pong"})
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        pass
    finally:
        if user_id is not None:
            manager.disconnect(user_id, websocket)
