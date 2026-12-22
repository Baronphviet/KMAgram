import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.deps import get_current_user
from app.email_service import (
    EmailDeliveryError,
    send_change_email_otp,
    send_change_password_otp,
    send_password_reset_otp,
    send_registration_otp,
)
from app.kmai_service import KMAI_USERNAME
from app.models import EmailVerificationCode, PasswordResetToken, RefreshToken, User, UserStatus
from app.schemas import (
    ChangeEmailConfirmRequest,
    ChangeEmailOTPRequest,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    Message,
    RefreshRequest,
    RegisterOTPRequest,
    ResetPasswordRequest,
    TokenPair,
    UserCreate,
    UserMe,
)
from app.security import decode_token, hash_password, hash_reset_token, verify_password
from app.services import token_pair, user_public

router = APIRouter(prefix="/auth", tags=["Auth"])

OTP_COOLDOWN_SECONDS = 60
OTP_MAX_ATTEMPTS = 5


def utc_aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _hash_otp(email: str, purpose: str, code: str) -> str:
    payload = f"{email.lower()}:{purpose}:{code}".encode()
    return hashlib.sha256(payload).hexdigest()


def create_and_send_otp(
    db: Session,
    email: str,
    purpose: str,
    *,
    user: User | None = None,
    new_email: str | None = None,
) -> tuple[str, str]:
    normalized_email = email.lower()
    now = datetime.now(UTC)
    recent = db.scalar(
        select(EmailVerificationCode)
        .where(
            EmailVerificationCode.email == normalized_email,
            EmailVerificationCode.purpose == purpose,
        )
        .order_by(EmailVerificationCode.created_at.desc())
        .limit(1)
    )
    if recent and recent.created_at:
        elapsed = (now - utc_aware(recent.created_at)).total_seconds()
        if elapsed < OTP_COOLDOWN_SECONDS:
            wait_s = int(OTP_COOLDOWN_SECONDS - elapsed) + 1
            raise HTTPException(
                status_code=429,
                detail=f"Vui lòng chờ {wait_s} giây trước khi yêu cầu gửi lại mã xác thực.",
            )

    raw_code = f"{secrets.randbelow(1_000_000):06d}"
    record = EmailVerificationCode(
        email=normalized_email,
        user_id=user.id if user else None,
        purpose=purpose,
        code_hash=_hash_otp(normalized_email, purpose, raw_code),
        expires_at=now + timedelta(minutes=settings.otp_expire_minutes),
    )
    db.add(record)
    db.flush()

    try:
        if purpose == "register":
            delivered_via = send_registration_otp(normalized_email, raw_code, settings.otp_expire_minutes)
        elif purpose == "change_email":
            delivered_via = send_change_email_otp(
                normalized_email,
                new_email or "",
                user.username if user else "",
                raw_code,
                settings.otp_expire_minutes,
            )
        else:
            delivered_via = send_change_password_otp(
                normalized_email,
                user.username if user else "",
                raw_code,
                settings.otp_expire_minutes,
            )
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    db.commit()
    return delivered_via, raw_code


def verify_and_consume_otp(
    db: Session,
    email: str,
    purpose: str,
    code: str,
    *,
    user_id: uuid.UUID | None = None,
) -> None:
    normalized_email = email.lower()
    stmt = (
        select(EmailVerificationCode)
        .where(
            EmailVerificationCode.email == normalized_email,
            EmailVerificationCode.purpose == purpose,
            EmailVerificationCode.used_at.is_(None),
        )
        .order_by(EmailVerificationCode.created_at.desc())
        .limit(1)
    )
    if user_id is not None:
        stmt = stmt.where(EmailVerificationCode.user_id == user_id)

    record = db.scalar(stmt)
    now = datetime.now(UTC)
    if not record:
        raise HTTPException(
            status_code=400,
            detail="Không tìm thấy mã xác thực hợp lệ. Vui lòng yêu cầu gửi mã tới email trước.",
        )
    if utc_aware(record.expires_at) < now:
        raise HTTPException(
            status_code=400,
            detail="Mã xác thực đã hết hạn. Vui lòng yêu cầu mã mới.",
        )
    if record.attempts >= OTP_MAX_ATTEMPTS:
        raise HTTPException(
            status_code=429,
            detail="Bạn đã nhập sai mã quá nhiều lần. Vui lòng yêu cầu mã xác thực mới.",
        )

    expected = _hash_otp(normalized_email, purpose, code.strip())
    if not hmac.compare_digest(record.code_hash, expected):
        record.attempts += 1
        db.commit()
        raise HTTPException(status_code=400, detail="Mã xác thực email không chính xác.")

    record.used_at = now


def auth_response(db: Session, user: User) -> TokenPair:
    access, refresh = token_pair(db, user)
    return TokenPair(
        access_token=access,
        refresh_token=refresh,
        expires_in=settings.access_token_minutes * 60,
        user=user_public(db, user, user, include_email=True),
    )


@router.post("/register/request-code")
def request_register_code(data: RegisterOTPRequest, db: Session = Depends(get_db)):
    username, email = data.username.strip().lower(), data.email.strip().lower()
    if username == KMAI_USERNAME:
        raise HTTPException(status_code=409, detail="Username này đã được hệ thống sử dụng.")
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=409, detail="Email này đã được đăng ký cho tài khoản khác.")
    if db.scalar(select(User.id).where(func.lower(User.username) == username)):
        raise HTTPException(status_code=409, detail="Tên đăng nhập (username) này đã tồn tại.")

    delivered_via, raw_code = create_and_send_otp(db, email, "register")
    payload = {
        "message": "Đã gửi mã xác thực 6 chữ số tới email của bạn.",
        "expires_in_seconds": settings.otp_expire_minutes * 60,
        "cooldown_seconds": OTP_COOLDOWN_SECONDS,
        "delivered_via": delivered_via,
    }
    if settings.debug and delivered_via == "console":
        payload["dev_code"] = raw_code
    return payload


@router.post("/register", response_model=TokenPair, status_code=status.HTTP_201_CREATED)
def register(data: UserCreate, db: Session = Depends(get_db)):
    username, email = data.username.strip().lower(), data.email.strip().lower()
    if username == KMAI_USERNAME:
        raise HTTPException(status_code=409, detail="Username này đã được hệ thống sử dụng.")
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=409, detail="Email này đã được đăng ký cho tài khoản khác.")
    if db.scalar(select(User.id).where(func.lower(User.username) == username)):
        raise HTTPException(status_code=409, detail="Tên đăng nhập (username) này đã tồn tại.")

    verify_and_consume_otp(db, email, "register", data.verification_code)

    user = User(
        email=email,
        username=username,
        display_name=data.display_name.strip(),
        password_hash=hash_password(data.password),
        email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return auth_response(db, user)


@router.post("/login", response_model=TokenPair)
def login(data: LoginRequest, db: Session = Depends(get_db)):
    login_value = data.login.strip().lower()
    user = db.scalar(
        select(User).where(
            or_(func.lower(User.email) == login_value, func.lower(User.username) == login_value)
        )
    )
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Thông tin đăng nhập không chính xác.")
    if user.is_bot:
        raise HTTPException(status_code=403, detail="Không thể đăng nhập vào tài khoản hệ thống.")
    if user.status == UserStatus.BANNED:
        raise HTTPException(status_code=403, detail="Tài khoản của bạn đã bị khóa.")
    if user.status == UserStatus.DEACTIVATED:
        user.status = UserStatus.ACTIVE
        db.commit()
    return auth_response(db, user)


@router.post("/refresh", response_model=TokenPair)
def refresh(data: RefreshRequest, db: Session = Depends(get_db)):
    try:
        payload = decode_token(data.refresh_token)
        if payload.get("type") != "refresh":
            raise ValueError
        user_id = uuid.UUID(payload["sub"])
        stored = db.scalar(select(RefreshToken).where(RefreshToken.jti == payload["jti"]))
    except (ValueError, KeyError):
        raise HTTPException(status_code=401, detail="Invalid refresh token") from None
    now = datetime.now(UTC)
    if not stored or stored.revoked_at or utc_aware(stored.expires_at) < now:
        raise HTTPException(status_code=401, detail="Refresh token is revoked or expired")
    user = db.get(User, user_id)
    if not user or user.status != UserStatus.ACTIVE or user.is_bot:
        raise HTTPException(status_code=401, detail="Account is unavailable")
    stored.revoked_at = now
    db.commit()
    return auth_response(db, user)


@router.post("/logout", response_model=Message)
def logout(data: RefreshRequest, db: Session = Depends(get_db)):
    try:
        payload = decode_token(data.refresh_token)
        token = db.scalar(select(RefreshToken).where(RefreshToken.jti == payload.get("jti")))
        if token and not token.revoked_at:
            token.revoked_at = datetime.now(UTC)
            db.commit()
    except ValueError:
        pass
    return Message(message="Logged out")


@router.post("/forgot-password")
def forgot_password(data: ForgotPasswordRequest, db: Session = Depends(get_db)):
    email = data.email.strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == email))
    if not user or user.is_bot:
        raise HTTPException(
            status_code=404,
            detail="Không tìm thấy tài khoản nào được đăng ký với email này.",
        )
    if user.status == UserStatus.BANNED:
        raise HTTPException(
            status_code=403,
            detail="Tài khoản này đang bị khóa, không thể đặt lại mật khẩu.",
        )

    now = datetime.now(UTC)
    cooldown = timedelta(hours=settings.forgot_password_cooldown_hours)
    if user.last_password_email_sent_at:
        elapsed = now - utc_aware(user.last_password_email_sent_at)
        if elapsed < cooldown:
            remaining = int((cooldown - elapsed).total_seconds())
            hours, rem = divmod(remaining, 3600)
            minutes = max(1, (rem + 59) // 60) if hours == 0 else rem // 60
            raise HTTPException(
                status_code=429,
                detail=(
                    f"Bạn chỉ có thể yêu cầu đặt lại mật khẩu mỗi {settings.forgot_password_cooldown_hours} giờ một lần. "
                    f"Vui lòng thử lại sau {hours} giờ {minutes} phút."
                ),
            )

    raw_code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(
        EmailVerificationCode(
            email=email,
            user_id=user.id,
            purpose="forgot_password",
            code_hash=_hash_otp(email, "forgot_password", raw_code),
            expires_at=now + timedelta(minutes=settings.otp_expire_minutes),
        )
    )
    user.last_password_email_sent_at = now
    db.flush()

    try:
        delivered_via = send_password_reset_otp(user.email, user.username, raw_code, settings.otp_expire_minutes)
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    db.commit()
    response = {
        "message": f"Đã gửi mã xác thực 6 chữ số tới {user.email}.",
        "expires_in_seconds": settings.otp_expire_minutes * 60,
        "delivered_via": delivered_via,
    }
    if settings.debug and delivered_via == "console":
        response["dev_code"] = raw_code
    return response


@router.post("/reset-password", response_model=Message)
def reset_password(data: ResetPasswordRequest, db: Session = Depends(get_db)):
    now = datetime.now(UTC)
    if data.email and data.verification_code:
        email = data.email.strip().lower()
        user = db.scalar(select(User).where(func.lower(User.email) == email))
        if not user or user.is_bot:
            raise HTTPException(status_code=400, detail="Không tìm thấy tài khoản hợp lệ với email này.")
        if user.status == UserStatus.BANNED:
            raise HTTPException(status_code=403, detail="Tài khoản này đang bị khóa, không thể đặt lại mật khẩu.")
        verify_and_consume_otp(
            db,
            user.email,
            "forgot_password",
            data.verification_code,
            user_id=user.id,
        )
        user.password_hash = hash_password(data.new_password)
        db.query(RefreshToken).filter(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None)).update(
            {"revoked_at": now}
        )
        db.commit()
        return Message(message="Đã đặt lại mật khẩu thành công.")

    record = db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_reset_token(data.token or ""))
    )
    if not record or record.used_at or utc_aware(record.expires_at) < now:
        raise HTTPException(status_code=400, detail="Mã xác nhận đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.")
    user = db.get(User, record.user_id)
    user.password_hash = hash_password(data.new_password)
    record.used_at = now
    db.query(RefreshToken).filter(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None)).update(
        {"revoked_at": now}
    )
    db.commit()
    return Message(message="Đã đặt lại mật khẩu thành công.")


@router.post("/change-password/request-code")
def request_change_password_code(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    delivered_via, raw_code = create_and_send_otp(db, user.email, "change_password", user=user)
    payload = {
        "message": f"Đã gửi mã xác thực 6 chữ số tới {user.email}.",
        "expires_in_seconds": settings.otp_expire_minutes * 60,
        "cooldown_seconds": OTP_COOLDOWN_SECONDS,
        "delivered_via": delivered_via,
    }
    if settings.debug and delivered_via == "console":
        payload["dev_code"] = raw_code
    return payload


@router.post("/change-password", response_model=Message)
def change_password(
    data: ChangePasswordRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Mật khẩu hiện tại không đúng.")
    if data.current_password == data.new_password:
        raise HTTPException(status_code=400, detail="Mật khẩu mới phải khác mật khẩu hiện tại.")

    verify_and_consume_otp(
        db,
        user.email,
        "change_password",
        data.verification_code,
        user_id=user.id,
    )

    user.password_hash = hash_password(data.new_password)
    db.commit()
    return Message(message="Đã đổi mật khẩu thành công.")


@router.post("/change-email/request-code")
def request_change_email_code(
    data: ChangeEmailOTPRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    new_email = data.new_email.strip().lower()
    if new_email == user.email.lower():
        raise HTTPException(status_code=400, detail="Email mới phải khác email hiện tại.")
    if db.scalar(select(User.id).where(func.lower(User.email) == new_email, User.id != user.id)):
        raise HTTPException(status_code=409, detail="Email này đã được sử dụng bởi tài khoản khác.")

    delivered_via, raw_code = create_and_send_otp(
        db,
        user.email,
        "change_email",
        user=user,
        new_email=new_email,
    )
    payload = {
        "message": f"Đã gửi mã xác thực 6 chữ số tới email hiện tại ({user.email}).",
        "expires_in_seconds": settings.otp_expire_minutes * 60,
        "cooldown_seconds": OTP_COOLDOWN_SECONDS,
        "delivered_via": delivered_via,
    }
    if settings.debug and delivered_via == "console":
        payload["dev_code"] = raw_code
    return payload


@router.post("/change-email", response_model=UserMe)
def change_email(
    data: ChangeEmailConfirmRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    new_email = data.new_email.strip().lower()
    if new_email == user.email.lower():
        raise HTTPException(status_code=400, detail="Email mới phải khác email hiện tại.")
    if db.scalar(select(User.id).where(func.lower(User.email) == new_email, User.id != user.id)):
        raise HTTPException(status_code=409, detail="Email này đã được sử dụng bởi tài khoản khác.")

    verify_and_consume_otp(
        db,
        user.email,
        "change_email",
        data.verification_code,
        user_id=user.id,
    )

    user.email = new_email
    user.email_verified = True
    db.commit()
    db.refresh(user)
    return user_public(db, user, user, include_email=True)
