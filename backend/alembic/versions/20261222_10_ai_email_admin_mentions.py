"""Add email OTP, forgot-password cooldown, AI language/bot, mentions, and report category.

Revision ID: 20261222_10
Revises: 20261212_09
"""

import sqlalchemy as sa
from alembic import op

revision = "20261222_10"
down_revision = "20261212_09"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    is_pg = bind.dialect.name == "postgresql"
    is_sqlite = bind.dialect.name == "sqlite"

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "email_verified" not in user_cols:
        op.add_column(
            "users",
            sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.true()),
        )
    if "last_password_email_sent_at" not in user_cols:
        op.add_column(
            "users",
            sa.Column("last_password_email_sent_at", sa.DateTime(timezone=True), nullable=True),
        )
    if "preferred_language" not in user_cols:
        op.add_column(
            "users",
            sa.Column("preferred_language", sa.String(length=10), nullable=False, server_default="vi"),
        )
    if "is_bot" not in user_cols:
        op.add_column(
            "users",
            sa.Column("is_bot", sa.Boolean(), nullable=False, server_default=sa.false()),
        )

    notif_cols = {c["name"] for c in inspector.get_columns("notifications")}
    if "reply_id" not in notif_cols:
        op.add_column("notifications", sa.Column("reply_id", sa.Uuid(), nullable=True))
        if is_sqlite:
            with op.batch_alter_table("notifications") as batch:
                batch.create_foreign_key(
                    "fk_notifications_reply_id_replies",
                    "replies",
                    ["reply_id"],
                    ["id"],
                    ondelete="CASCADE",
                )
        else:
            op.create_foreign_key(
                "fk_notifications_reply_id_replies",
                "notifications",
                "replies",
                ["reply_id"],
                ["id"],
                ondelete="CASCADE",
            )
        op.create_index("ix_notifications_reply_id", "notifications", ["reply_id"])

    report_cols = {c["name"] for c in inspector.get_columns("reports")}
    if "category" not in report_cols:
        op.add_column(
            "reports",
            sa.Column("category", sa.String(length=32), nullable=False, server_default="post"),
        )
        op.create_index("ix_reports_category", "reports", ["category"])
        op.execute(sa.text("UPDATE reports SET category = 'user' WHERE user_id IS NOT NULL AND post_id IS NULL"))

    if is_pg:
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'MENTION'")
        op.alter_column(
            "replies",
            "content",
            existing_type=sa.String(length=500),
            type_=sa.Text(),
            existing_nullable=False,
        )
        op.execute(sa.text("UPDATE users SET is_verified = true WHERE role::text = 'ADMIN'"))
    else:
        op.execute(sa.text("UPDATE users SET is_verified = 1 WHERE lower(CAST(role AS TEXT)) = 'admin'"))

    if "email_verification_codes" not in inspector.get_table_names():
        op.create_table(
            "email_verification_codes",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("email", sa.String(length=320), nullable=False),
            sa.Column(
                "user_id",
                sa.Uuid(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column("purpose", sa.String(length=32), nullable=False),
            sa.Column("code_hash", sa.String(length=64), nullable=False),
            sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )
        op.create_index("ix_email_verification_codes_email", "email_verification_codes", ["email"])
        op.create_index("ix_email_verification_codes_user_id", "email_verification_codes", ["user_id"])
        op.create_index("ix_email_verification_codes_purpose", "email_verification_codes", ["purpose"])
        op.create_index(
            "ix_email_verification_lookup",
            "email_verification_codes",
            ["email", "purpose", "created_at"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    is_sqlite = bind.dialect.name == "sqlite"

    if "email_verification_codes" in inspector.get_table_names():
        op.drop_table("email_verification_codes")

    report_cols = {c["name"] for c in inspector.get_columns("reports")}
    if "category" in report_cols:
        op.drop_index("ix_reports_category", table_name="reports")
        op.drop_column("reports", "category")

    notif_cols = {c["name"] for c in inspector.get_columns("notifications")}
    if "reply_id" in notif_cols:
        op.drop_index("ix_notifications_reply_id", table_name="notifications")
        if is_sqlite:
            with op.batch_alter_table("notifications") as batch:
                batch.drop_constraint("fk_notifications_reply_id_replies", type_="foreignkey")
        else:
            op.drop_constraint("fk_notifications_reply_id_replies", "notifications", type_="foreignkey")
        op.drop_column("notifications", "reply_id")

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    for col in ("is_bot", "preferred_language", "last_password_email_sent_at", "email_verified"):
        if col in user_cols:
            op.drop_column("users", col)
