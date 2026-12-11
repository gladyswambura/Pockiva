import importlib

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text


def test_loan_retry_migration_preserves_existing_users() -> None:
    engine = create_engine("sqlite://")
    migration = importlib.import_module("migrations.versions.0014_loan_creation_retries")
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE users (id VARCHAR(36) PRIMARY KEY)"))
        connection.execute(text("INSERT INTO users (id) VALUES ('existing')"))
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
        assert connection.execute(
            text("SELECT id, loan_creation_epoch FROM users")
        ).one() == ("existing", 0)
        with Operations.context(MigrationContext.configure(connection)):
            migration.downgrade()
        assert connection.execute(text("SELECT id FROM users")).scalar_one() == "existing"
    engine.dispose()
