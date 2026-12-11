"""Scheduled monthly envelope rollover processing."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.core.celery_app import celery_app
from app.core.db import AsyncSessionLocal
from app.core.models import User
from app.modules.ledger_api.service import (
    apply_monthly_envelope_rollovers as apply_user_envelope_rollovers,
)


async def _apply_rollovers() -> dict[str, int]:
    async with AsyncSessionLocal() as session:
        users = (await session.execute(select(User.id, User.timezone))).all()
        now = datetime.now(UTC)
        results = []
        for user_id, timezone_name in users:
            local_now = now.astimezone(ZoneInfo(timezone_name))
            if local_now.day != 1 or local_now.hour != 0:
                continue
            results.append(await apply_user_envelope_rollovers(
                session,
                local_now.strftime("%Y-%m"),
                user_id,
            ))
        await session.commit()
        return {
            "users_processed": len(results),
            "envelopes_reset": sum(int(result["envelopes_reset"]) for result in results),
            "sweeps": sum(int(result["sweeps"]) for result in results),
            "swept_cents": sum(int(result["swept_cents"]) for result in results),
        }


@celery_app.task(
    name="app.workers.rollover.apply_monthly_envelope_rollovers",
    bind=True,
    max_retries=3,
)
def apply_monthly_envelope_rollovers(self) -> dict[str, int | str]:  # type: ignore[override]
    try:
        return asyncio.run(_apply_rollovers())
    except Exception as exc:
        raise self.retry(exc=exc, countdown=300)
