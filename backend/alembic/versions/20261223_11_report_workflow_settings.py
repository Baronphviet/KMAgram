"""add report resolved_at and app_settings table

Revision ID: 20261223_11
Revises: 20261222_10
Create Date: 2026-12-23 03:30:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261223_11"
down_revision: str | None = "20261222_10"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "reports",
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_reports_resolved_at", "reports", ["resolved_at"], unique=False)
    op.execute(
        """
        UPDATE reports
        SET moderator_id = NULL
        WHERE status = 'OPEN' AND moderator_id IS NOT NULL
        """
    )
    op.execute(
        """
        UPDATE reports
        SET resolved_at = COALESCE(updated_at, created_at)
        WHERE status = 'RESOLVED' AND resolved_at IS NULL
        """
    )

    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=64), primary_key=True),
        sa.Column("value", sa.String(length=255), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.execute(
        """
        INSERT INTO app_settings (key, value)
        VALUES ('report_auto_delete_days', '10')
        ON CONFLICT (key) DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_table("app_settings")
    op.drop_index("ix_reports_resolved_at", table_name="reports")
    op.drop_column("reports", "resolved_at")
