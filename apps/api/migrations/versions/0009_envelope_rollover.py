"""Add envelope rollover preferences and monthly funding periods.

Revision ID: 0009
Revises: 0008
"""

from alembic import op
import sqlalchemy as sa

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("accounts") as batch_op:
        batch_op.add_column(
            sa.Column("rollover_mode", sa.String(length=20), nullable=False, server_default="carry"),
        )
        batch_op.add_column(
            sa.Column(
                "rollover_target_id",
                sa.String(length=36),
                sa.ForeignKey(
                    "accounts.id",
                    name="fk_accounts_rollover_target",
                    ondelete="SET NULL",
                ),
                nullable=True,
            ),
        )
        batch_op.add_column(sa.Column("period_month", sa.String(length=7), nullable=True))
        batch_op.add_column(sa.Column("rollover_applied_month", sa.String(length=7), nullable=True))
        batch_op.create_check_constraint(
            "ck_account_rollover_mode",
            "rollover_mode IN ('carry', 'savings_goal')",
        )


def downgrade() -> None:
    with op.batch_alter_table("accounts") as batch_op:
        batch_op.drop_constraint("ck_account_rollover_mode", type_="check")
        batch_op.drop_column("rollover_applied_month")
        batch_op.drop_column("period_month")
        batch_op.drop_column("rollover_target_id")
        batch_op.drop_column("rollover_mode")
