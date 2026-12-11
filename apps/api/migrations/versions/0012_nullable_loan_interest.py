"""Leave unknown legacy loan rates unset instead of assuming 0%.

Revision ID: 0012
Revises: 0011
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("loans") as batch_op:
        batch_op.alter_column(
            "annual_interest_rate_bps",
            existing_type=sa.Integer(),
            existing_nullable=False,
            existing_server_default="0",
            nullable=True,
            server_default=None,
        )
    op.execute(
        "UPDATE loans SET annual_interest_rate_bps = NULL "
        "WHERE annual_interest_rate_bps = 0"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE loans SET annual_interest_rate_bps = 0 "
        "WHERE annual_interest_rate_bps IS NULL"
    )
    with op.batch_alter_table("loans") as batch_op:
        batch_op.alter_column(
            "annual_interest_rate_bps",
            existing_type=sa.Integer(),
            existing_nullable=True,
            nullable=False,
            server_default="0",
        )
