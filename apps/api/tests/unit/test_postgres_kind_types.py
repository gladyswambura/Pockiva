import os
import subprocess
import sys

import pytest
from sqlalchemy import select
from sqlalchemy.dialects.postgresql.asyncpg import dialect

from app.core.models import Account, LedgerEntry


def test_postgres_kind_filters_use_text_parameters() -> None:
    statement = select(Account.id).where(Account.kind == "envelope")
    account_sql = str(statement.compile(dialect=dialect()))
    statement = select(LedgerEntry.id).where(LedgerEntry.kind.in_(("deposit", "spend")))
    entry_sql = str(
        statement.compile(dialect=dialect(), compile_kwargs={"render_postcompile": True})
    )

    assert "::account_kind" not in account_sql
    assert "::entry_kind" not in entry_sql


@pytest.mark.parametrize("tls_enabled", [False, True])
def test_worker_database_url_translates_asyncpg_ssl_option(tls_enabled: bool) -> None:
    env = os.environ.copy()
    env["DATABASE_URL"] = "postgresql+asyncpg://user:pass@localhost/pockiva"
    if tls_enabled:
        env["DATABASE_URL"] += "?ssl=verify-full"
    assertion = (
        "assert _sync_engine.url.query['sslmode'] == 'verify-full'; "
        "assert 'ssl' not in _sync_engine.url.query"
        if tls_enabled
        else "assert not _sync_engine.url.query"
    )
    result = subprocess.run(  # noqa: S603
        [
            sys.executable,
            "-c",
            f"from app.core.db import _sync_engine; {assertion}",
        ],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize(
    ("test_url", "allowed"),
    [
        (None, False),
        ("postgresql+asyncpg://other:pass@localhost/neondb?ssl=verify-full", False),
        ("postgresql+asyncpg://user:pass@localhost/disposable", True),
    ],
)
def test_postgres_fixture_rejects_the_application_database(
    test_url: str | None, allowed: bool
) -> None:
    env = os.environ.copy()
    env["DATABASE_URL"] = "postgresql+asyncpg://user:pass@localhost/neondb"
    if test_url is None:
        env.pop("TEST_DATABASE_URL", None)
    else:
        env["TEST_DATABASE_URL"] = test_url
    result = subprocess.run(  # noqa: S603
        [sys.executable, "-m", "pytest", "--collect-only", "-q", __file__],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert (result.returncode == 0) == allowed
    if not allowed:
        assert "separate disposable TEST_DATABASE_URL" in result.stderr
