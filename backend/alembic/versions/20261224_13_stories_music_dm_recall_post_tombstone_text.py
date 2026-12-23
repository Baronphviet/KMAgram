"""Add story music/styling, DM unsend/delete-for-me, post tombstone and Text content.

Revision ID: 20261224_13
Revises: 20261223_12
Create Date: 2026-12-24 06:15:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261224_13"
down_revision: str | None = "20261223_12"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Stories: music metadata + styling fields
    with op.batch_alter_table("stories") as batch_op:
        batch_op.add_column(sa.Column("music_track_id", sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column("music_title", sa.String(length=160), nullable=True))
        batch_op.add_column(sa.Column("music_artist", sa.String(length=160), nullable=True))
        batch_op.add_column(sa.Column("music_artwork_url", sa.String(length=500), nullable=True))
        batch_op.add_column(sa.Column("music_preview_url", sa.String(length=500), nullable=True))
        batch_op.add_column(
            sa.Column("music_start_sec", sa.Integer(), nullable=False, server_default="0")
        )
        batch_op.add_column(
            sa.Column("music_duration_sec", sa.Integer(), nullable=False, server_default="15")
        )
        batch_op.add_column(sa.Column("caption_color", sa.String(length=24), nullable=True))
        batch_op.add_column(sa.Column("caption_bg", sa.String(length=24), nullable=True))
        batch_op.add_column(sa.Column("caption_y", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("filter_css", sa.String(length=40), nullable=True))

    # 2. DirectMessages: unsend support
    with op.batch_alter_table("direct_messages") as batch_op:
        batch_op.add_column(sa.Column("unsent_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("unsent_by_id", sa.Uuid(), nullable=True))
        batch_op.create_foreign_key(
            "fk_direct_messages_unsent_by_id",
            "users",
            ["unsent_by_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index("ix_direct_messages_unsent_at", ["unsent_at"], unique=False)

    # 3. DirectMessageDeletions: delete-for-me table
    op.create_table(
        "direct_message_deletions",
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
        sa.Column(
            "deleted_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_dm_deletions_user", "direct_message_deletions", ["user_id"], unique=False
    )

    # 4. Posts: Text content (up to 9,999 words) + tombstone soft-delete fields
    with op.batch_alter_table("posts") as batch_op:
        batch_op.alter_column(
            "content",
            existing_type=sa.String(length=500),
            type_=sa.Text(),
            existing_nullable=False,
            nullable=False,
            existing_server_default=None,
            server_default="",
        )
        batch_op.add_column(sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("deleted_by_id", sa.Uuid(), nullable=True))
        batch_op.add_column(sa.Column("deleted_reason", sa.String(length=32), nullable=True))
        batch_op.create_foreign_key(
            "fk_posts_deleted_by_id",
            "users",
            ["deleted_by_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index("ix_posts_deleted_at", ["deleted_at"], unique=False)


def downgrade() -> None:
    with op.batch_alter_table("posts") as batch_op:
        batch_op.drop_index("ix_posts_deleted_at")
        batch_op.drop_constraint("fk_posts_deleted_by_id", type_="foreignkey")
        batch_op.drop_column("deleted_reason")
        batch_op.drop_column("deleted_by_id")
        batch_op.drop_column("deleted_at")
        batch_op.alter_column(
            "content",
            existing_type=sa.Text(),
            type_=sa.String(length=500),
            existing_nullable=False,
            nullable=False,
            server_default=None,
        )

    op.drop_index("ix_dm_deletions_user", table_name="direct_message_deletions")
    op.drop_table("direct_message_deletions")

    with op.batch_alter_table("direct_messages") as batch_op:
        batch_op.drop_index("ix_direct_messages_unsent_at")
        batch_op.drop_constraint("fk_direct_messages_unsent_by_id", type_="foreignkey")
        batch_op.drop_column("unsent_by_id")
        batch_op.drop_column("unsent_at")

    with op.batch_alter_table("stories") as batch_op:
        batch_op.drop_column("filter_css")
        batch_op.drop_column("caption_y")
        batch_op.drop_column("caption_bg")
        batch_op.drop_column("caption_color")
        batch_op.drop_column("music_duration_sec")
        batch_op.drop_column("music_start_sec")
        batch_op.drop_column("music_preview_url")
        batch_op.drop_column("music_artwork_url")
        batch_op.drop_column("music_artist")
        batch_op.drop_column("music_title")
        batch_op.drop_column("music_track_id")
