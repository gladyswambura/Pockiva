"""Add canonical base currency and user timezone.

Revision ID: 0010
Revises: 0009
"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("base_currency", sa.String(length=3), nullable=True))
        batch_op.add_column(
            sa.Column(
                "timezone",
                sa.Text(),
                nullable=False,
                server_default="Africa/Nairobi",
            )
        )

    op.execute("UPDATE users SET base_currency = currency WHERE base_currency IS NULL")
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column("base_currency", existing_type=sa.String(length=3), nullable=False)
    if op.get_bind().dialect.name == "sqlite":
        op.create_index("users_email_lower", "users", [sa.text("lower(email)")], unique=True)


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("timezone")
        batch_op.drop_column("base_currency")
