from collections.abc import AsyncGenerator

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import settings

_is_sqlite = settings.database_url.startswith("sqlite")

if _is_sqlite and settings.app_env.strip().lower() not in {"local", "development", "dev", "test"}:
    raise RuntimeError(
        "DATABASE_URL is not set to a PostgreSQL URL. Set DATABASE_URL "
        "(postgresql+asyncpg://...) in this environment; SQLite is for local use only."
    )

if _is_sqlite:
    engine = create_async_engine(
        settings.database_url,
        connect_args={"check_same_thread": False},
    )
else:
    engine = create_async_engine(
        settings.database_url,
        pool_pre_ping=True,
        pool_size=10,
        max_overflow=20,
    )

AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)

# Sync engine for Celery workers
if _is_sqlite:
    _sync_url = settings.database_url.replace("+aiosqlite", "")
    _sync_engine = create_engine(_sync_url, connect_args={"check_same_thread": False})
else:
    _sync_url = make_url(settings.database_url)
    _sync_url = _sync_url.set(
        drivername=_sync_url.drivername.replace("+asyncpg", "+psycopg2")
    )
    if "ssl" in _sync_url.query:
        if "sslmode" in _sync_url.query:
            raise ValueError("DATABASE_URL cannot specify both ssl and sslmode")
        _sync_url = _sync_url.update_query_dict(
            {"sslmode": _sync_url.query["ssl"]}
        ).difference_update_query(["ssl"])
    _sync_engine = create_engine(_sync_url, pool_pre_ping=True, pool_size=5)
SyncSession = sessionmaker(_sync_engine, expire_on_commit=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session
