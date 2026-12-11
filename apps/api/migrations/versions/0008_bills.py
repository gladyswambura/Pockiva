"""Add user-recorded upcoming bills.

Revision ID: 0008
Revises: 0007
"""

from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "bills",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name_enc", sa.LargeBinary(), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column(
            "envelope_id",
            sa.String(36),
            sa.ForeignKey("accounts.id", ondelete="SET NULL"),
        ),
        sa.Column("paid_at", sa.DateTime()),
        sa.Column("idempotency_key", sa.String(120), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("amount_cents > 0", name="ck_bill_amount_positive"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_bills_user_idempotency"),
    )
    op.create_index("ix_bills_user_due_date", "bills", ["user_id", "due_date"])


def downgrade() -> None:
    op.drop_index("ix_bills_user_due_date", table_name="bills")
    op.drop_table("bills")
