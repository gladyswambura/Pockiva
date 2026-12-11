"""pytest configuration and shared fixtures."""

import asyncio
import os
from collections.abc import AsyncGenerator

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.core.db import get_db
from app.core.models import Base
from app.main import app

TEST_DB_URL = os.environ.get(
    "TEST_DATABASE_URL", settings.database_url.replace("/pockiva", "/pockiva_test")
)

if TEST_DB_URL.startswith("postgresql"):
    app_url = make_url(settings.database_url)
    test_url = make_url(TEST_DB_URL)
    if (
        app_url.get_backend_name() == test_url.get_backend_name()
        and app_url.host == test_url.host
        and (app_url.port or 5432) == (test_url.port or 5432)
        and app_url.database == test_url.database
    ):
        raise pytest.UsageError(
            "PostgreSQL tests require a separate disposable TEST_DATABASE_URL; "
            "the fixture creates and drops tables."
        )

_test_engine = create_async_engine(
    TEST_DB_URL,
    pool_pre_ping=True,
    **({"poolclass": NullPool} if TEST_DB_URL.startswith("postgresql") else {}),
)
_TestSession = async_sessionmaker(_test_engine, expire_on_commit=False)


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest_asyncio.fixture(scope="session", autouse=True)
async def create_tables():
    async with _test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    async with _test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)


@pytest_asyncio.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    async with _TestSession() as session:
        yield session
        await session.rollback()


@pytest_asyncio.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    async def override_db():
        yield db_session

    app.dependency_overrides[get_db] = override_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()
