"""Create purchase requests.

Revision ID: 20261214_0002
Revises: 20261213_0001
Create Date: 2026-12-14
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261214_0002"
down_revision = "20261213_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "purchase_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("buyer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(50), nullable=False),
        sa.Column("category", sa.String(20), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=sa.text("''")),
        sa.Column(
            "specs", postgresql.ARRAY(sa.Text()), nullable=False, server_default=sa.text("'{}'")
        ),
        sa.Column("price_min", sa.BigInteger(), nullable=False),
        sa.Column("price_max", sa.BigInteger(), nullable=False),
        sa.Column("location", sa.String(50), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default=sa.text("'OPEN'")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.CheckConstraint(
            "category IN ('DIGITAL', 'APPLIANCE', 'FURNITURE', 'FASHION', 'BOOK', 'SPORTS', 'ETC')",
            name="ck_purchase_requests_category",
        ),
        sa.CheckConstraint(
            "char_length(description) <= 1000", name="ck_purchase_requests_description_length"
        ),
        sa.CheckConstraint("cardinality(specs) <= 10", name="ck_purchase_requests_specs_count"),
        sa.CheckConstraint("price_min >= 0", name="ck_purchase_requests_price_min"),
        sa.CheckConstraint(
            "price_max <= 1000000000 AND price_max >= price_min",
            name="ck_purchase_requests_price_range",
        ),
        sa.CheckConstraint(
            "status IN ('OPEN', 'MATCHED', 'CLOSED')", name="ck_purchase_requests_status"
        ),
        sa.ForeignKeyConstraint(["buyer_id"], ["users.id"], ondelete="CASCADE"),
    )
    op.create_index("ix_purchase_requests_buyer_id", "purchase_requests", ["buyer_id"])
    op.create_index(
        "ix_purchase_requests_created_at",
        "purchase_requests",
        [sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index(
        "ix_purchase_requests_status_created_at",
        "purchase_requests",
        ["status", sa.text("created_at DESC")],
    )


def downgrade() -> None:
    op.drop_index("ix_purchase_requests_status_created_at", table_name="purchase_requests")
    op.drop_index("ix_purchase_requests_created_at", table_name="purchase_requests")
    op.drop_index("ix_purchase_requests_buyer_id", table_name="purchase_requests")
    op.drop_table("purchase_requests")
