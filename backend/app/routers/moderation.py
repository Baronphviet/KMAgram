import logging
import uuid
from datetime import UTC, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import get_current_user, pagination, require_admin
from app.email_service import EmailDeliveryError, send_report_response_email
from app.models import (
    AppSetting,
    Conversation,
    DirectMessage,
    Notification,
    NotificationType,
    Post,
    RefreshToken,
    Report,
    ReportStatus,
    User,
    UserRole,
    UserStatus,
)
from app.realtime import broadcast_post_event_sync, manager
from app.schemas import (
    AdminRoleUpdate,
    AdminUserAction,
    AdminUserList,
    AdminVerifyUpdate,
    Message,
    ReportCreate,
    ReportList,
    ReportModerate,
    ReportOut,
    ReportSettingsOut,
    ReportSettingsUpdate,
    UserPublic,
)
from app.services import notify, soft_delete_or_hard_delete_post, user_public, user_summary

logger = logging.getLogger(__name__)

VN_TZ = timezone(timedelta(hours=7))


def _format_vn_datetime(value: datetime | None) -> str:
    if not value:
        return "Không xác định"
    aware = value if value.tzinfo else value.replace(tzinfo=UTC)
    return aware.astimezone(VN_TZ).strftime("%H:%M ngày %d/%m/%Y (GMT+7)")


STATUS_LABELS_VI = {
    "open": "Chưa xử lý",
    "reviewing": "Đang xử lý",
    "resolved": "Đã xử lý",
    "rejected": "Đã xử lý",
}

REPORT_AUTO_DELETE_KEY = "report_auto_delete_days"
DEFAULT_REPORT_AUTO_DELETE_DAYS = 10

reports_router = APIRouter(prefix="/reports", tags=["Report"])
admin_router = APIRouter(prefix="/admin", tags=["Admin"])

MIN_ADMINS_REQUIRED = 2


def admin_counts(db: Session) -> tuple[int, int]:
    total = (
        db.scalar(
            select(func.count()).select_from(User).where(User.role == UserRole.ADMIN, ~User.is_bot)
        )
        or 0
    )
    active = (
        db.scalar(
            select(func.count())
            .select_from(User)
            .where(User.role == UserRole.ADMIN, User.status == UserStatus.ACTIVE, ~User.is_bot)
        )
        or 0
    )
    return int(total), int(active)


def ensure_min_admins_guard(db: Session, target: User, *, check_active: bool = False) -> None:
    if target.role != UserRole.ADMIN:
        return
    total_admins, active_admins = admin_counts(db)
    if total_admins <= MIN_ADMINS_REQUIRED or (check_active and active_admins <= MIN_ADMINS_REQUIRED):
        raise HTTPException(
            status_code=409,
            detail=(
                f"Hệ thống yêu cầu duy trì tối thiểu {MIN_ADMINS_REQUIRED} quản trị viên. "
                f"Không thể xóa, khóa, vô hiệu hóa hoặc gỡ quyền Admin khi số lượng quản trị viên còn <= {MIN_ADMINS_REQUIRED}."
            ),
        )


def _get_report_auto_delete_days(db: Session) -> int:
    setting = db.get(AppSetting, REPORT_AUTO_DELETE_KEY)
    if not setting:
        return DEFAULT_REPORT_AUTO_DELETE_DAYS
    try:
        value = int(setting.value)
        return max(1, min(365, value))
    except (TypeError, ValueError):
        return DEFAULT_REPORT_AUTO_DELETE_DAYS


def _purge_expired_resolved_reports(db: Session, days: int) -> int:
    cutoff = datetime.now(UTC) - timedelta(days=days)
    result = db.execute(
        delete(Report).where(
            Report.status == ReportStatus.RESOLVED,
            func.coalesce(Report.resolved_at, Report.updated_at) <= cutoff,
        )
    )
    return int(result.rowcount or 0)


def _report_out(report: Report, *, message_sent: bool = False, email_sent: bool = False) -> ReportOut:
    return ReportOut(
        id=report.id,
        reporter_id=report.reporter_id,
        reporter=user_summary(report.reporter) if report.reporter else None,
        category=report.category or ("post" if report.post_id else "user" if report.user_id else "system"),
        post_id=report.post_id,
        user_id=report.user_id,
        reason=report.reason,
        details=report.details,
        status=report.status,
        moderator_id=report.moderator_id,
        moderator=user_summary(report.moderator) if report.moderator else None,
        resolution_note=report.resolution_note,
        resolved_at=report.resolved_at,
        message_sent=message_sent,
        email_sent=email_sent,
        created_at=report.created_at,
        updated_at=report.updated_at,
    )


@reports_router.post("", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
def create_report(
    data: ReportCreate,
    reporter: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if data.category != "system":
        if data.post_id and not db.get(Post, data.post_id):
            raise HTTPException(status_code=404, detail="Post not found")
        if data.user_id and not db.get(User, data.user_id):
            raise HTTPException(status_code=404, detail="User not found")
        existing = db.scalar(
            select(Report).where(
                Report.reporter_id == reporter.id,
                Report.post_id == data.post_id if data.post_id else Report.user_id == data.user_id,
            )
        )
        if existing:
            raise HTTPException(status_code=409, detail="You already reported this target")

    report = Report(
        reporter_id=reporter.id,
        category=data.category or ("post" if data.post_id else "user" if data.user_id else "system"),
        post_id=data.post_id,
        user_id=data.user_id,
        reason=data.reason.strip(),
        details=data.details.strip() if data.details else None,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    report.reporter = reporter
    return _report_out(report)


@admin_router.get("/reports/settings", response_model=ReportSettingsOut)
def get_report_settings(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return ReportSettingsOut(auto_delete_days=_get_report_auto_delete_days(db), purged_count=0)


@admin_router.patch("/reports/settings", response_model=ReportSettingsOut)
def update_report_settings(
    data: ReportSettingsUpdate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    setting = db.get(AppSetting, REPORT_AUTO_DELETE_KEY)
    if setting:
        setting.value = str(data.auto_delete_days)
        setting.updated_at = datetime.now(UTC)
    else:
        db.add(AppSetting(key=REPORT_AUTO_DELETE_KEY, value=str(data.auto_delete_days)))
    db.flush()
    purged = _purge_expired_resolved_reports(db, data.auto_delete_days)
    db.commit()
    return ReportSettingsOut(auto_delete_days=data.auto_delete_days, purged_count=purged)


@admin_router.get("/reports", response_model=ReportList)
def get_reports(
    tab: Literal["open", "processing", "resolved"] | None = None,
    report_status: ReportStatus | None = None,
    category: str | None = Query(default=None, pattern=r"^(post|user|system)$"),
    page: tuple[int, int] = Depends(pagination),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    offset, limit = page
    auto_delete_days = _get_report_auto_delete_days(db)
    purged = _purge_expired_resolved_reports(db, auto_delete_days)
    if purged > 0:
        db.commit()

    effective_tab = tab
    if effective_tab is None:
        if report_status == ReportStatus.REVIEWING:
            effective_tab = "processing"
        elif report_status == ReportStatus.RESOLVED:
            effective_tab = "resolved"
        else:
            effective_tab = "open"

    category_filters = [Report.category == category] if category else []

    open_count = int(
        db.scalar(
            select(func.count())
            .select_from(Report)
            .where(Report.status == ReportStatus.OPEN, Report.moderator_id.is_(None), *category_filters)
        )
        or 0
    )
    processing_count = int(
        db.scalar(
            select(func.count())
            .select_from(Report)
            .where(
                Report.status == ReportStatus.REVIEWING,
                Report.moderator_id == admin.id,
                *category_filters,
            )
        )
        or 0
    )
    resolved_count = int(
        db.scalar(
            select(func.count())
            .select_from(Report)
            .where(Report.status == ReportStatus.RESOLVED, *category_filters)
        )
        or 0
    )

    if effective_tab == "processing":
        filters = [
            Report.status == ReportStatus.REVIEWING,
            Report.moderator_id == admin.id,
            *category_filters,
        ]
        order_by = Report.updated_at.asc()
        total = processing_count
    elif effective_tab == "resolved":
        filters = [Report.status == ReportStatus.RESOLVED, *category_filters]
        order_by = func.coalesce(Report.resolved_at, Report.updated_at).desc()
        total = resolved_count
    else:
        filters = [Report.status == ReportStatus.OPEN, Report.moderator_id.is_(None), *category_filters]
        order_by = Report.created_at.asc()
        total = open_count

    items = db.scalars(
        select(Report)
        .options(selectinload(Report.reporter), selectinload(Report.moderator))
        .where(*filters)
        .order_by(order_by)
        .offset(offset)
        .limit(limit)
    ).all()
    return ReportList(
        items=[_report_out(item) for item in items],
        total=total,
        offset=offset,
        limit=limit,
        open_count=open_count,
        processing_count=processing_count,
        resolved_count=resolved_count,
        auto_delete_days=auto_delete_days,
    )


@admin_router.post("/reports/{report_id}/claim", response_model=ReportOut)
def claim_report(
    report_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    report = db.scalar(
        select(Report)
        .options(selectinload(Report.reporter), selectinload(Report.moderator))
        .where(Report.id == report_id)
    )
    if not report:
        raise HTTPException(status_code=404, detail="Không tìm thấy báo cáo.")
    if report.status == ReportStatus.RESOLVED:
        raise HTTPException(status_code=409, detail="Báo cáo này đã được xử lý xong.")
    if report.status == ReportStatus.REVIEWING and report.moderator_id == admin.id:
        return _report_out(report)
    if report.status != ReportStatus.OPEN or report.moderator_id is not None:
        raise HTTPException(status_code=409, detail="Báo cáo này đã được quản trị viên khác nhận xử lý.")

    report.status = ReportStatus.REVIEWING
    report.moderator_id = admin.id
    report.updated_at = datetime.now(UTC)
    db.commit()
    db.refresh(report)
    report.moderator = admin
    return _report_out(report)


@admin_router.delete("/reports/{report_id}", response_model=Message)
def delete_resolved_report(
    report_id: uuid.UUID,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    report = db.get(Report, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Không tìm thấy báo cáo.")
    if report.status != ReportStatus.RESOLVED:
        raise HTTPException(
            status_code=400,
            detail="Chỉ được xóa thủ công các báo cáo đã xử lý hoàn tất.",
        )
    db.delete(report)
    db.commit()
    return Message(message="Đã xóa báo cáo đã hoàn thành.")


@admin_router.patch("/reports/{report_id}", response_model=ReportOut)
async def moderate_report(
    report_id: uuid.UUID,
    data: ReportModerate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    from app.routers.messages import _message_out, _message_query_options, _ordered_pair

    if data.status != ReportStatus.RESOLVED:
        raise HTTPException(
            status_code=400,
            detail="Chỉ hỗ trợ hoàn thành xử lý báo cáo (resolved).",
        )

    report = db.scalar(
        select(Report)
        .options(selectinload(Report.reporter), selectinload(Report.moderator))
        .where(Report.id == report_id)
    )
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if report.status == ReportStatus.REVIEWING and report.moderator_id not in (None, admin.id):
        raise HTTPException(
            status_code=403,
            detail="Báo cáo này đang do quản trị viên khác đảm nhận xử lý.",
        )

    now = datetime.now(UTC)
    report.status = ReportStatus.RESOLVED
    report.resolution_note = data.resolution_note
    report.moderator_id = admin.id
    report.resolved_at = now
    report.updated_at = now

    status_label = STATUS_LABELS_VI.get(ReportStatus.RESOLVED.value, "Đã xử lý")
    target_user_id = report.user_id
    if target_user_id is None and report.post_id:
        reported_post = db.get(Post, report.post_id)
        target_user_id = reported_post.author_id if reported_post else None
    note_text = (data.resolution_note or "").strip()
    note_suffix = f" — Phản hồi: {note_text}" if note_text else ""

    notify(
        db,
        report.reporter_id,
        admin,
        NotificationType.MODERATION,
        f"Quản trị viên đã cập nhật báo cáo ({status_label}){note_suffix}"[:255],
        post_id=report.post_id,
        target_user_id=target_user_id,
    )

    submitted_at_str = _format_vn_datetime(report.created_at)
    resolved_at_str = _format_vn_datetime(now)

    # Channel 1: Direct Message (1-way Admin -> Reporter)
    message_sent = False
    ws_dm_payload: dict | None = None
    reporter = report.reporter
    conv_ids: tuple[uuid.UUID, uuid.UUID] | None = None
    if reporter and reporter.status == UserStatus.ACTIVE and not reporter.is_bot and reporter.id != admin.id:
        user_a_id, user_b_id = _ordered_pair(admin.id, reporter.id)
        conv = db.scalar(
            select(Conversation).where(
                Conversation.user_a_id == user_a_id,
                Conversation.user_b_id == user_b_id,
            )
        )
        if not conv:
            conv = Conversation(user_a_id=user_a_id, user_b_id=user_b_id)
            db.add(conv)
            db.flush()
        dm_body = (
            f"[Phản hồi báo cáo từ Quản trị viên]\n"
            f"• Chủ đề: {report.reason}\n"
            f"• Trạng thái: {status_label}\n"
            f"• Thời gian gửi báo cáo: {submitted_at_str}\n"
            f"• Thời gian phản hồi: {resolved_at_str}\n"
            f"• Người xử lý: @{admin.username}\n"
            f"• Nội dung: {note_text or 'Báo cáo của bạn đã được quản trị viên xem xét và hoàn tất xử lý.'}"
        )
        dm = DirectMessage(
            conversation_id=conv.id,
            sender_id=admin.id,
            content=dm_body,
        )
        conv.updated_at = datetime.now(UTC)
        db.add(dm)
        db.flush()
        loaded_dm = db.scalar(
            select(DirectMessage).options(*_message_query_options()).where(DirectMessage.id == dm.id)
        )
        if loaded_dm:
            ws_dm_payload = {
                "type": "message.created",
                "conversation_id": str(conv.id),
                "message": _message_out(loaded_dm).model_dump(mode="json"),
            }
            conv_ids = (conv.user_a_id, conv.user_b_id)
            message_sent = True

    db.commit()
    db.refresh(report)
    report.moderator = admin

    if ws_dm_payload and conv_ids:
        await manager.send_to_user(conv_ids[0], ws_dm_payload)
        await manager.send_to_user(conv_ids[1], ws_dm_payload)

    # Channel 2: Email (SMTP)
    email_sent = False
    if reporter and reporter.email and not reporter.is_bot:
        try:
            await run_in_threadpool(
                send_report_response_email,
                reporter.email,
                reporter.username,
                report.reason,
                status_label,
                note_text or None,
                admin.username,
                submitted_at_str,
                resolved_at_str,
            )
            email_sent = True
        except EmailDeliveryError as exc:
            logger.warning("Failed to email report response for report %s: %s", report.id, exc)

    return _report_out(report, message_sent=message_sent, email_sent=email_sent)


@admin_router.delete("/posts/{post_id}", response_model=Message)
def admin_delete_post(post_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    post = db.get(Post, post_id)
    if not post or post.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Post not found")
    db.add(
        Notification(
            user_id=post.author_id,
            actor_id=admin.id,
            target_user_id=post.author_id,
            type=NotificationType.MODERATION,
            message="Bài viết của bạn đã bị quản trị viên xóa",
        )
    )
    is_tombstone = soft_delete_or_hard_delete_post(db, post, admin.id, "moderator")
    db.commit()
    broadcast_post_event_sync(
        post_id,
        {
            "type": "post.deleted",
            "post_id": str(post_id),
            "deleted_by": "moderator",
            "is_tombstone": is_tombstone,
            "message": "Bài viết này đã bị quản trị viên gỡ bỏ.",
        },
    )
    return Message(message="Post deleted by moderator")


@admin_router.patch("/posts/{post_id}/block", response_model=Message)
def block_post(post_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    post = db.get(Post, post_id)
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    post.is_blocked = True
    db.add(
        Notification(
            user_id=post.author_id,
            actor_id=admin.id,
            type=NotificationType.MODERATION,
            post_id=post.id,
            message="Bài viết của bạn đã bị quản trị viên tạm ẩn",
        )
    )
    db.commit()
    broadcast_post_event_sync(
        post_id,
        {
            "type": "post.blocked",
            "post_id": str(post_id),
            "message": "Bài viết này vừa bị quản trị viên tạm ẩn.",
        },
    )
    return Message(message="Post blocked")


@admin_router.patch("/posts/{post_id}/unblock", response_model=Message)
def unblock_post(post_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    post = db.get(Post, post_id)
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    post.is_blocked = False
    db.add(
        Notification(
            user_id=post.author_id,
            actor_id=admin.id,
            type=NotificationType.MODERATION,
            post_id=post.id,
            message="Đội ngũ quản trị đã khôi phục bài viết của bạn",
        )
    )
    db.commit()
    broadcast_post_event_sync(
        post_id,
        {
            "type": "post.unblocked",
            "post_id": str(post_id),
        },
    )
    return Message(message="Post unblocked")


@admin_router.get("/users", response_model=AdminUserList)
def list_users_for_admin(
    q: str = Query(default="", max_length=80),
    user_status: UserStatus | None = None,
    role: UserRole | None = None,
    verified: bool | None = None,
    page: tuple[int, int] = Depends(pagination),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    offset, limit = page
    filters = [~User.is_bot]
    if user_status:
        filters.append(User.status == user_status)
    if role:
        filters.append(User.role == role)
    if verified is not None:
        filters.append(User.is_verified == verified)
    query_text = q.strip()
    if query_text:
        pattern = f"%{query_text}%"
        filters.append(
            or_(User.username.ilike(pattern), User.display_name.ilike(pattern), User.email.ilike(pattern))
        )
    total = db.scalar(select(func.count()).select_from(User).where(*filters)) or 0
    users = db.scalars(
        select(User)
        .where(*filters)
        .order_by(User.role.asc(), User.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    total_admins, active_admins = admin_counts(db)
    return AdminUserList(
        items=[user_public(db, item, admin) for item in users],
        total=total,
        offset=offset,
        limit=limit,
        admin_count=total_admins,
        active_admin_count=active_admins,
    )


@admin_router.patch("/users/{user_id}/role", response_model=UserPublic)
def update_user_role(
    user_id: uuid.UUID,
    data: AdminRoleUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_bot:
        raise HTTPException(status_code=400, detail="Không thể thay đổi vai trò tài khoản hệ thống.")
    if data.role == UserRole.ADMIN:
        user.role = UserRole.ADMIN
        user.is_verified = True
        db.add(
            Notification(
                user_id=user.id,
                actor_id=admin.id,
                target_user_id=user.id,
                type=NotificationType.MODERATION,
                message="Tài khoản của bạn đã được cấp quyền Quản trị viên (Admin) kèm tích xanh xác minh.",
            )
        )
    else:
        if user.id == admin.id:
            raise HTTPException(status_code=400, detail="Không thể tự gỡ quyền quản trị viên của chính mình.")
        ensure_min_admins_guard(db, user, check_active=True)
        user.role = UserRole.USER
        db.add(
            Notification(
                user_id=user.id,
                actor_id=admin.id,
                target_user_id=user.id,
                type=NotificationType.MODERATION,
                message="Quyền Quản trị viên của tài khoản bạn đã được gỡ bỏ.",
            )
        )
    db.commit()
    db.refresh(user)
    return user_public(db, user, admin)


@admin_router.patch("/users/{user_id}/verify", response_model=UserPublic)
def update_user_verification(
    user_id: uuid.UUID,
    data: AdminVerifyUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_bot:
        raise HTTPException(status_code=400, detail="Không thể thay đổi tích xanh tài khoản hệ thống.")
    if user.role == UserRole.ADMIN and not data.is_verified:
        raise HTTPException(status_code=400, detail="Tài khoản quản trị viên luôn có tích xanh mặc định.")
    user.is_verified = data.is_verified
    db.add(
        Notification(
            user_id=user.id,
            actor_id=admin.id,
            target_user_id=user.id,
            type=NotificationType.MODERATION,
            message=(
                "Tài khoản của bạn đã được quản trị viên gắn tích xanh xác minh."
                if data.is_verified
                else "Tích xanh xác minh trên tài khoản của bạn đã được gỡ bỏ."
            ),
        )
    )
    db.commit()
    db.refresh(user)
    return user_public(db, user, admin)


@admin_router.patch("/users/{user_id}/ban", response_model=UserPublic)
def ban_user(
    user_id: uuid.UUID,
    data: AdminUserAction,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_bot:
        raise HTTPException(status_code=400, detail="Không thể khóa tài khoản hệ thống.")
    if user.id == admin.id:
        raise HTTPException(status_code=403, detail="Không thể tự khóa tài khoản của chính mình.")
    ensure_min_admins_guard(db, user, check_active=True)
    user.status = UserStatus.BANNED
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    db.add(
        Notification(
            user_id=user.id,
            actor_id=admin.id,
            target_user_id=user.id,
            type=NotificationType.MODERATION,
            message=f"Tài khoản của bạn đã bị tạm khóa. {data.reason or ''}".strip(),
        )
    )
    db.commit()
    return user_public(db, user, admin)


@admin_router.patch("/users/{user_id}/deactivate", response_model=UserPublic)
def deactivate_user_by_admin(
    user_id: uuid.UUID,
    data: AdminUserAction,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_bot:
        raise HTTPException(status_code=400, detail="Không thể vô hiệu hóa tài khoản hệ thống.")
    if user.id == admin.id:
        raise HTTPException(status_code=403, detail="Không thể tự vô hiệu hóa tài khoản của chính mình.")
    ensure_min_admins_guard(db, user, check_active=True)
    user.status = UserStatus.DEACTIVATED
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    db.add(
        Notification(
            user_id=user.id,
            actor_id=admin.id,
            target_user_id=user.id,
            type=NotificationType.MODERATION,
            message=f"Tài khoản của bạn đã bị quản trị viên vô hiệu hóa. {data.reason or ''}".strip(),
        )
    )
    db.commit()
    return user_public(db, user, admin)


@admin_router.delete("/users/{user_id}", response_model=Message)
def delete_user_by_admin(
    user_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_bot:
        raise HTTPException(status_code=400, detail="Không thể xóa tài khoản hệ thống.")
    if user.id == admin.id:
        raise HTTPException(status_code=403, detail="Không thể tự xóa tài khoản của chính mình.")
    ensure_min_admins_guard(db, user, check_active=False)
    db.execute(
        delete(Notification).where(
            or_(
                Notification.user_id == user.id,
                Notification.actor_id == user.id,
                Notification.target_user_id == user.id,
            )
        )
    )
    db.delete(user)
    db.commit()
    return Message(message="Đã xóa vĩnh viễn tài khoản")


@admin_router.patch("/users/{user_id}/unban", response_model=UserPublic)
def unban_user(
    user_id: uuid.UUID,
    data: AdminUserAction,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.status = UserStatus.ACTIVE
    db.add(
        Notification(
            user_id=user.id,
            actor_id=admin.id,
            target_user_id=user.id,
            type=NotificationType.MODERATION,
            message=f"Tài khoản của bạn đã được mở khóa. {data.reason or ''}".strip(),
        )
    )
    db.commit()
    return user_public(db, user, admin)
