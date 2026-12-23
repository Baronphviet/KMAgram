"""Add story likes, text/shared-post stories, and nullable story media.

Revision ID: 20261224_14
Revises: 20261224_13
Create Date: 2026-12-24 06:40:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261224_14"
down_revision: str | None = "20261224_13"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("stories") as batch_op:
        batch_op.alter_column(
            "media_url",
            existing_type=sa.String(length=500),
            nullable=True,
        )
        batch_op.alter_column(
            "mime_type",
            existing_type=sa.String(length=100),
            nullable=True,
        )
        batch_op.alter_column(
            "caption",
            existing_type=sa.String(length=300),
            type_=sa.Text(),
            existing_nullable=True,
            nullable=True,
        )
        batch_op.add_column(
            sa.Column("story_type", sa.String(length=16), nullable=False, server_default="media")
        )
        batch_op.add_column(sa.Column("bg_gradient", sa.String(length=40), nullable=True))
        batch_op.add_column(sa.Column("shared_post_id", sa.Uuid(), nullable=True))
        batch_op.create_foreign_key(
            "fk_stories_shared_post_id",
            "posts",
            ["shared_post_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index("ix_stories_shared_post_id", ["shared_post_id"], unique=False)

    op.create_table(
        "story_likes",
        sa.Column(
            "story_id",
            sa.Uuid(),
            sa.ForeignKey("stories.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index("ix_story_likes_story", "story_likes", ["story_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_story_likes_story", table_name="story_likes")
    op.drop_table("story_likes")

    with op.batch_alter_table("stories") as batch_op:
        batch_op.drop_index("ix_stories_shared_post_id")
        batch_op.drop_constraint("fk_stories_shared_post_id", type_="foreignkey")
        batch_op.drop_column("shared_post_id")
        batch_op.drop_column("bg_gradient")
        batch_op.drop_column("story_type")
        batch_op.alter_column(
            "caption",
            existing_type=sa.Text(),
            type_=sa.String(length=300),
            existing_nullable=True,
            nullable=True,
        )
        batch_op.alter_column(
            "mime_type",
            existing_type=sa.String(length=100),
            nullable=False,
        )
        batch_op.alter_column(
            "media_url",
            existing_type=sa.String(length=500),
            nullable=False,
        )
