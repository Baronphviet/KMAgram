import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.api_key_crypto import encrypt_api_key
from app.database import get_db
from app.deps import get_current_user, get_optional_user, pagination
from app.kmai_service import KMAI_USERNAME
from app.models import Follow, FollowRequest, NotificationType, User, UserBlock, UserRole, UserStatus
from app.routers.auth import verify_and_consume_otp
from app.routers.moderation import ensure_min_admins_guard
from app.schemas import (
    FollowRequestList,
    FollowRequestOut,
    Message,
    UserCreate,
    UserList,
    UserMe,
    UserPublic,
    UserUpdate,
)
from app.security import hash_password
from app.services import blocked_ids_subquery, is_blocked_between, notify, user_public, user_summary

router = APIRouter(prefix="/users", tags=["User"])


@router.post("", response_model=UserMe, status_code=status.HTTP_201_CREATED)
def create_account(data: UserCreate, db: Session = Depends(get_db)):
    username, email = data.username.lower(), data.email.lower()
    if username == KMAI_USERNAME:
        raise HTTPException(status_code=409, detail="Username này đã được hệ thống sử dụng.")
    if db.scalar(select(User).where(or_(User.username == username, User.email == email))):
        raise HTTPException(status_code=409, detail="Email or username already exists")
    verify_and_consume_otp(db, email, "register", data.verification_code)
    user = User(
        username=username,
        email=email,
        display_name=data.display_name.strip(),
        password_hash=hash_password(data.password),
        email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user_public(db, user, user, include_email=True)


@router.get("/me", response_model=UserMe)
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return user_public(db, user, user, include_email=True)


@router.get("/suggestions", response_model=UserList)
def suggest_users(
    page: tuple[int, int] = Depends(pagination),
    viewer: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    offset, limit = page
    following_ids = select(Follow.following_id).where(Follow.follower_id == viewer.id)
    blocked_ids = select(blocked_ids_subquery(viewer.id).c[0])
    condition = (
        User.status == UserStatus.ACTIVE,
        ~User.is_bot,
        User.id != viewer.id,
        User.id.not_in(following_ids),
        User.id.not_in(blocked_ids),
    )
    total = db.scalar(select(func.count()).select_from(User).where(*condition)) or 0
    users = db.scalars(
        select(User).where(*condition).order_by(User.created_at.desc()).offset(offset).limit(limit)
    ).all()
    return UserList(
        items=[user_public(db, item, viewer) for item in users], total=total, offset=offset, limit=limit
    )


@router.patch("/me", response_model=UserMe)
def update_me(data: UserUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    values = data.model_dump(exclude_unset=True)
    if "google_api_key" in values:
        secret = values.pop("google_api_key")
        api_key = secret.get_secret_value().strip() if secret else ""
        user.google_api_key_encrypted = encrypt_api_key(api_key) if api_key else None
    if "username" in values and values["username"] is not None:
        values["username"] = values["username"].strip().lower()
        if values["username"] == KMAI_USERNAME:
            raise HTTPException(status_code=409, detail="Username này đã được hệ thống sử dụng.")
        exists = db.scalar(
            select(User).where(func.lower(User.username) == values["username"], User.id != user.id)
        )
        if exists:
            raise HTTPException(status_code=409, detail="Tên đăng nhập (username) này đã tồn tại.")
    if "website" in values:
        raw_site = (values["website"] or "").strip()
        if not raw_site:
            values["website"] = None
        elif not raw_site.lower().startswith(("http://", "https://")):
            values["website"] = f"https://{raw_site}"
        else:
            values["website"] = raw_site
    for key, value in values.items():
        setattr(user, key, value)
    db.commit()
    db.refresh(user)
    return user_public(db, user, user, include_email=True)


@router.delete("/me", response_model=Message)
def deactivate_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role == UserRole.ADMIN:
        ensure_min_admins_guard(db, user, check_active=True)
    user.status = UserStatus.DEACTIVATED
    db.commit()
    return Message(message="Account deactivated; logging in will reactivate it")


@router.get("/me/follow-requests", response_model=FollowRequestList)
def list_follow_requests(current: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(FollowRequest)
        .join(User, User.id == FollowRequest.requester_id)
        .where(FollowRequest.target_id == current.id, User.status == UserStatus.ACTIVE)
        .order_by(FollowRequest.created_at.desc())
    ).all()
    items = [
        FollowRequestOut(requester=user_summary(row.requester), created_at=row.created_at) for row in rows
    ]
    return FollowRequestList(items=items, total=len(items))


@router.post("/me/follow-requests/{requester_id}/accept", response_model=Message)
def accept_follow_request(
    requester_id: uuid.UUID, current: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    req = db.get(FollowRequest, {"requester_id": requester_id, "target_id": current.id})
    if not req:
        raise HTTPException(status_code=404, detail="Follow request not found")
    db.delete(req)
    if not db.get(Follow, {"follower_id": requester_id, "following_id": current.id}):
        db.add(Follow(follower_id=requester_id, following_id=current.id))
        notify(
            db,
            requester_id,
            current,
            NotificationType.FOLLOW,
            f"@{current.username} đã chấp nhận yêu cầu theo dõi của bạn",
        )
    db.commit()
    return Message(message="Accepted")


@router.post("/me/follow-requests/{requester_id}/reject", response_model=Message)
def reject_follow_request(
    requester_id: uuid.UUID, current: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    req = db.get(FollowRequest, {"requester_id": requester_id, "target_id": current.id})
    if not req:
        raise HTTPException(status_code=404, detail="Follow request not found")
    db.delete(req)
    db.commit()
    return Message(message="Rejected")


@router.get("/me/blocked", response_model=UserList)
def list_blocked_users(
    page: tuple[int, int] = Depends(pagination),
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    offset, limit = page
    stmt = (
        select(User)
        .join(UserBlock, UserBlock.blocked_id == User.id)
        .where(UserBlock.blocker_id == current.id, User.status == UserStatus.ACTIVE)
    )
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    users = db.scalars(stmt.order_by(UserBlock.created_at.desc()).offset(offset).limit(limit)).all()
    return UserList(
        items=[user_public(db, item, current) for item in users],
        total=total,
        offset=offset,
        limit=limit,
    )


@router.get("/{username}", response_model=UserPublic)
def get_profile(
    username: str,
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    user = db.scalar(
        select(User).where(
            func.lower(User.username) == username.strip().lower(),
            User.status == UserStatus.ACTIVE,
            ~User.is_bot,
        )
    )
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if viewer and viewer.id != user.id and db.get(UserBlock, {"blocker_id": user.id, "blocked_id": viewer.id}):
        raise HTTPException(status_code=404, detail="User not found")
    return user_public(db, user, viewer)


@router.post("/{user_id}/block", response_model=Message, status_code=201)
def block_user(user_id: uuid.UUID, current: User = Depends(get_current_user), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target or target.status != UserStatus.ACTIVE:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == current.id:
        raise HTTPException(status_code=400, detail="Không thể tự chặn chính mình")
    if not db.get(UserBlock, {"blocker_id": current.id, "blocked_id": target.id}):
        db.add(UserBlock(blocker_id=current.id, blocked_id=target.id))
    db.execute(
        delete(Follow).where(
            or_(
                (Follow.follower_id == current.id) & (Follow.following_id == target.id),
                (Follow.follower_id == target.id) & (Follow.following_id == current.id),
            )
        )
    )
    db.execute(
        delete(FollowRequest).where(
            or_(
                (FollowRequest.requester_id == current.id) & (FollowRequest.target_id == target.id),
                (FollowRequest.requester_id == target.id) & (FollowRequest.target_id == current.id),
            )
        )
    )
    db.commit()
    return Message(message="Blocked")


@router.delete("/{user_id}/block", response_model=Message)
def unblock_user(user_id: uuid.UUID, current: User = Depends(get_current_user), db: Session = Depends(get_db)):
    block = db.get(UserBlock, {"blocker_id": current.id, "blocked_id": user_id})
    if block:
        db.delete(block)
        db.commit()
    return Message(message="Unblocked")


@router.post("/{user_id}/follow", response_model=Message, status_code=201)
def follow_user(user_id: uuid.UUID, current: User = Depends(get_current_user), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target or target.status != UserStatus.ACTIVE:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == current.id:
        raise HTTPException(status_code=400, detail="You cannot follow yourself")
    if is_blocked_between(db, current.id, target.id):
        raise HTTPException(status_code=403, detail="Không thể thực hiện do đang chặn hai chiều")
    if db.get(Follow, {"follower_id": current.id, "following_id": target.id}):
        return Message(message="Already following")
    if target.is_private:
        if db.get(FollowRequest, {"requester_id": current.id, "target_id": target.id}):
            return Message(message="Requested")
        db.add(FollowRequest(requester_id=current.id, target_id=target.id))
        notify(
            db,
            target.id,
            current,
            NotificationType.FOLLOW,
            f"@{current.username} đã gửi yêu cầu theo dõi bạn",
        )
        db.commit()
        return Message(message="Requested")
    db.add(Follow(follower_id=current.id, following_id=target.id))
    notify(db, target.id, current, NotificationType.FOLLOW, f"@{current.username} followed you")
    db.commit()
    return Message(message="Followed")


@router.delete("/{user_id}/follow", response_model=Message)
def unfollow_user(
    user_id: uuid.UUID, current: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    follow = db.get(Follow, {"follower_id": current.id, "following_id": user_id})
    req = db.get(FollowRequest, {"requester_id": current.id, "target_id": user_id})
    changed = False
    if follow:
        db.delete(follow)
        changed = True
    if req:
        db.delete(req)
        changed = True
    if changed:
        db.commit()
    return Message(message="Unfollowed")


def relation_list(db: Session, target_id: uuid.UUID, followers: bool, offset: int, limit: int, viewer: User):
    relation_id = Follow.follower_id if followers else Follow.following_id
    condition = Follow.following_id == target_id if followers else Follow.follower_id == target_id
    stmt = (
        select(User).join(Follow, User.id == relation_id).where(condition, User.status == UserStatus.ACTIVE)
    )
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    items = db.scalars(stmt.order_by(Follow.created_at.desc()).offset(offset).limit(limit)).all()
    return UserList(
        items=[user_public(db, item, viewer) for item in items],
        total=total,
        offset=offset,
        limit=limit,
    )


@router.get("/{user_id}/followers", response_model=UserList)
def get_followers(
    user_id: uuid.UUID,
    page: tuple[int, int] = Depends(pagination),
    viewer: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return relation_list(db, user_id, True, *page, viewer)


@router.get("/{user_id}/following", response_model=UserList)
def get_following(
    user_id: uuid.UUID,
    page: tuple[int, int] = Depends(pagination),
    viewer: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return relation_list(db, user_id, False, *page, viewer)
