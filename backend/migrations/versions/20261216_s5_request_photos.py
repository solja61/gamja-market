"""Create request photos.

Revision ID: 20261216_s5_request_photos
Revises: 20261214_0002
Create Date: 2026-12-16
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261216_s5_request_photos"
down_revision = "20261214_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "request_photos",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("uploader_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("request_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("storage_path", sa.String(100), nullable=False),
        sa.Column("content_type", sa.String(20), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default=sa.text("'PENDING'")),
        sa.Column("position", sa.SmallInteger(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attached_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["uploader_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["request_id"], ["purchase_requests.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("storage_path", name="uq_request_photos_storage_path"),
        sa.UniqueConstraint("request_id", "position", name="uq_request_photos_request_position"),
        sa.CheckConstraint(
            "content_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name="ck_request_photos_content_type",
        ),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 5242880", name="ck_request_photos_size"),
        sa.CheckConstraint("status IN ('PENDING', 'ATTACHED')", name="ck_request_photos_status"),
        sa.CheckConstraint("position BETWEEN 0 AND 4", name="ck_request_photos_position"),
        sa.CheckConstraint(
            "(status = 'PENDING' AND request_id IS NULL AND position IS NULL AND attached_at IS NULL) "
            "OR (status = 'ATTACHED' AND request_id IS NOT NULL AND position IS NOT NULL AND attached_at IS NOT NULL)",
            name="ck_request_photos_state",
        ),
    )
    op.create_index(
        "ix_request_photos_uploader_created_at", "request_photos", ["uploader_id", sa.text("created_at DESC")]
    )
    op.create_index("ix_request_photos_status_expires_at", "request_photos", ["status", "expires_at"])
    op.create_index("ix_request_photos_request_id", "request_photos", ["request_id"])


def downgrade() -> None:
    op.drop_index("ix_request_photos_request_id", table_name="request_photos")
    op.drop_index("ix_request_photos_status_expires_at", table_name="request_photos")
    op.drop_index("ix_request_photos_uploader_created_at", table_name="request_photos")
    op.drop_table("request_photos")
