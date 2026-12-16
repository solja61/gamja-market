"""Create seller applications and their dedicated chat rooms.

Revision ID: 20261216_s4_applications
Revises: 20261214_0002
Create Date: 2026-12-16
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261216_s4_applications"
down_revision = "20261214_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "seller_applications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "request_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("purchase_requests.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "seller_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("offered_price", sa.BigInteger(), nullable=False),
        sa.Column("item_condition", sa.String(100), nullable=False),
        sa.Column("message", sa.Text(), nullable=False, server_default=sa.text("''")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.CheckConstraint(
            "offered_price BETWEEN 0 AND 1000000000",
            name="ck_seller_applications_offered_price",
        ),
        sa.CheckConstraint(
            "char_length(message) <= 500", name="ck_seller_applications_message_length"
        ),
        sa.UniqueConstraint("request_id", "seller_id", name="uq_seller_applications_request_seller"),
    )
    op.create_index("ix_seller_applications_seller_id", "seller_applications", ["seller_id"])
    op.create_index(
        "ix_seller_applications_request_created",
        "seller_applications",
        ["request_id", "created_at", "id"],
    )

    op.create_table(
        "chat_rooms",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "application_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("seller_applications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "request_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("purchase_requests.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "buyer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "seller_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.CheckConstraint("buyer_id <> seller_id", name="ck_chat_rooms_distinct_participants"),
        sa.UniqueConstraint("application_id", name="uq_chat_rooms_application_id"),
    )
    op.create_index("ix_chat_rooms_buyer_id", "chat_rooms", ["buyer_id"])
    op.create_index("ix_chat_rooms_seller_id", "chat_rooms", ["seller_id"])


def downgrade() -> None:
    op.drop_index("ix_chat_rooms_seller_id", table_name="chat_rooms")
    op.drop_index("ix_chat_rooms_buyer_id", table_name="chat_rooms")
    op.drop_table("chat_rooms")
    op.drop_index("ix_seller_applications_request_created", table_name="seller_applications")
    op.drop_index("ix_seller_applications_seller_id", table_name="seller_applications")
    op.drop_table("seller_applications")
