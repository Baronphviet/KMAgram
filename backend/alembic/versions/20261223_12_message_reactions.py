"""add direct_message_reactions table

Revision ID: 20261223_12
Revises: 20261223_11
Create Date: 2026-12-23 04:10:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261223_12"
down_revision: str | None = "20261223_11"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "direct_message_reactions",
        sa.Column(
            "message_id",
            sa.Uuid(),
            sa.ForeignKey("direct_messages.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("emoji", sa.String(length=16), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index("ix_dm_reactions_message", "direct_message_reactions", ["message_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_dm_reactions_message", table_name="direct_message_reactions")
    op.drop_table("direct_message_reactions")
