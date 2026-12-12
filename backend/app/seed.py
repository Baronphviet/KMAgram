from pathlib import Path

from sqlalchemy import delete, select

from app.config import settings
from app.database import SessionLocal
from app.models import (
    Bookmark,
    Follow,
    Like,
    Media,
    Notification,
    PasswordResetToken,
    Post,
    RefreshToken,
    Reply,
    Report,
    Repost,
    User,
    UserRole,
    UserStatus,
)
from app.security import hash_password


def _cleanup_seed_files() -> int:
    upload_dir = Path(settings.upload_dir)
    if not upload_dir.exists():
        return 0
    removed = 0
    for item in upload_dir.iterdir():
        if item.is_file() and item.name != ".gitkeep":
            item.unlink(missing_ok=True)
            removed += 1
    return removed


def run() -> None:
    with SessionLocal() as db:
        for model in (
            Report,
            Notification,
            Bookmark,
            Repost,
            Like,
            Reply,
            Media,
            Post,
            Follow,
            RefreshToken,
            PasswordResetToken,
        ):
            db.execute(delete(model))

        db.execute(delete(User).where(User.username != "admin"))
        db.flush()

        admin = db.scalar(select(User).where(User.username == "admin"))
        if admin is None:
            admin = User(
                username="admin",
                email="admin@kma.edu.vn",
                display_name="Administrator",
                password_hash=hash_password("admin"),
                role=UserRole.ADMIN,
                status=UserStatus.ACTIVE,
                is_verified=True,
                avatar_url=None,
            )
            db.add(admin)
        else:
            admin.email = "admin@kma.edu.vn"
            admin.display_name = "Administrator"
            admin.password_hash = hash_password("admin")
            admin.role = UserRole.ADMIN
            admin.status = UserStatus.ACTIVE
            admin.is_verified = True
            admin.avatar_url = None
            admin.bio = None
            admin.website = None

        db.commit()

    removed_files = _cleanup_seed_files()
    print(f"Seed complete: database cleaned ({removed_files} uploaded files removed); admin account ready.")


if __name__ == "__main__":
    run()
