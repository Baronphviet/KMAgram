"""Add nested replies, reply likes, user blocks, and media thumbnails.

Revision ID: 20261212_09
Revises: 20261212_08
"""

import sqlalchemy as sa
from alembic import op

revision = "20261212_09"
down_revision = "20261212_08"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("replies", sa.Column("parent_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_replies_parent_id", "replies", "replies", ["parent_id"], ["id"], ondelete="CASCADE"
    )
    op.create_index("ix_replies_parent_id", "replies", ["parent_id"])

    op.add_column("media", sa.Column("thumbnail_url", sa.String(length=500), nullable=True))

    op.create_table(
        "reply_likes",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("reply_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["reply_id"], ["replies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "reply_id"),
    )

    op.create_table(
        "user_blocks",
        sa.Column("blocker_id", sa.Uuid(), nullable=False),
        sa.Column("blocked_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["blocked_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["blocker_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("blocker_id", "blocked_id"),
    )
    op.create_index("ix_user_blocks_blocked", "user_blocks", ["blocked_id"])


def downgrade() -> None:
    op.drop_index("ix_user_blocks_blocked", table_name="user_blocks")
    op.drop_table("user_blocks")
    op.drop_table("reply_likes")
    op.drop_column("media", "thumbnail_url")
    op.drop_index("ix_replies_parent_id", table_name="replies")
    op.drop_constraint("fk_replies_parent_id", "replies", type_="foreignkey")
    op.drop_column("replies", "parent_id")
