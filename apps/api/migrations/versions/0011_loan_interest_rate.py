"""Store loan interest rates for payoff projections.

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("loans") as batch_op:
        batch_op.add_column(
            sa.Column(
                "annual_interest_rate_bps",
                sa.Integer(),
                nullable=False,
                server_default="0",
            )
        )
        batch_op.create_check_constraint(
            "ck_loan_annual_interest_rate_bps",
            "annual_interest_rate_bps BETWEEN 0 AND 100000",
        )


def downgrade() -> None:
    with op.batch_alter_table("loans") as batch_op:
        batch_op.drop_constraint("ck_loan_annual_interest_rate_bps", type_="check")
        batch_op.drop_column("annual_interest_rate_bps")
