import importlib

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text


def test_legacy_loan_interest_becomes_unknown() -> None:
    engine = create_engine("sqlite://")
    migration = importlib.import_module("migrations.versions.0012_nullable_loan_interest")
    with engine.begin() as connection:
        connection.execute(text(
            "CREATE TABLE loans (id INTEGER PRIMARY KEY, "
            "annual_interest_rate_bps INTEGER NOT NULL DEFAULT 0)"
        ))
        connection.execute(text("INSERT INTO loans VALUES (1, 0), (2, 1200)"))
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
        rows = connection.execute(
            text("SELECT annual_interest_rate_bps FROM loans ORDER BY id")
        ).scalars().all()
        assert rows == [None, 1200]
    engine.dispose()
