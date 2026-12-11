from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.models import Device, InAppNotification, NotificationPref
from app.core.security import get_current_user_id

router = APIRouter(tags=["notifications"])

_DEFAULT_PREFS = [
    ("push",  "payday_routine"),
    ("push",  "low_envelope"),
    ("push",  "bill_due"),
    ("push",  "loan_due"),
    ("push",  "savings_lock_ending"),
    ("push",  "new_month"),
    ("push",  "subscription_renewal"),
    ("push",  "encouragement"),
    ("email", "receipt"),
    ("sms",   "otp"),
]


class PrefOut(BaseModel):
    id: str
    channel: str
    topic: str
    enabled: bool
    quiet_hours_start: int | None
    quiet_hours_end: int | None


class PrefPatchIn(BaseModel):
    prefs: list[dict]  # [{channel, topic, enabled, quiet_hours_start?, quiet_hours_end?}]


class DeviceIn(BaseModel):
    push_token: str
    platform: str  # web | android | ios


@router.get("/notifications")
async def list_notifications(
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    limit = max(1, min(limit, 100))
    rows = (await db.scalars(
        select(InAppNotification)
        .where(InAppNotification.user_id == user_id)
        .order_by(InAppNotification.created_at.desc())
        .limit(limit)
    )).all()
    unread_count = await db.scalar(
        select(func.count(InAppNotification.id)).where(
            InAppNotification.user_id == user_id,
            InAppNotification.read_at.is_(None),
        )
    )
    return {
        "items": [
            {
                "id": row.id,
                "title": row.title,
                "message": row.message,
                "created_at": row.created_at.isoformat(),
                "read_at": row.read_at.isoformat() if row.read_at else None,
            }
            for row in rows
        ],
        "unread_count": unread_count or 0,
    }


@router.post("/notifications/{notification_id}/read", status_code=204)
async def mark_notification_read(
    notification_id: str,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> Response:
    row = await db.scalar(
        select(InAppNotification).where(
            InAppNotification.id == notification_id,
            InAppNotification.user_id == user_id,
        )
    )
    if not row:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if row.read_at is None:
        row.read_at = datetime.now(UTC).replace(tzinfo=None)
        await db.commit()
    return Response(status_code=204)


@router.get("/notification-prefs", response_model=list[PrefOut])
async def get_prefs(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> list[PrefOut]:
    rows = (await db.scalars(select(NotificationPref).where(NotificationPref.user_id == user_id))).all()

    if not rows:
        rows = await _bootstrap_prefs(db, user_id)

    return [PrefOut(id=r.id, channel=r.channel, topic=r.topic, enabled=r.enabled,
                    quiet_hours_start=r.quiet_hours_start, quiet_hours_end=r.quiet_hours_end)
            for r in rows]


@router.put("/notification-prefs")
async def update_prefs(
    body: PrefPatchIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    for item in body.prefs:
        row = await db.scalar(
            select(NotificationPref).where(
                NotificationPref.user_id == user_id,
                NotificationPref.channel == item["channel"],
                NotificationPref.topic == item["topic"],
            )
        )
        if row:
            row.enabled = item.get("enabled", row.enabled)
            row.quiet_hours_start = item.get("quiet_hours_start", row.quiet_hours_start)
            row.quiet_hours_end = item.get("quiet_hours_end", row.quiet_hours_end)
    await db.commit()
    return {"ok": True}


@router.post("/devices", status_code=201)
async def register_device(
    body: DeviceIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    # Upsert by push_token
    existing = await db.scalar(select(Device).where(Device.push_token == body.push_token))
    if existing:
        existing.user_id = user_id
        existing.platform = body.platform
        existing.last_seen = datetime.now(UTC)
        await db.commit()
        return {"device_id": existing.id}

    device = Device(
        id=str(uuid.uuid4()),
        user_id=user_id,
        push_token=body.push_token,
        platform=body.platform,
        last_seen=datetime.now(UTC),
    )
    db.add(device)
    await db.commit()
    return {"device_id": device.id}


async def _bootstrap_prefs(db: AsyncSession, user_id: str) -> list[NotificationPref]:
    prefs = []
    for channel, topic in _DEFAULT_PREFS:
        p = NotificationPref(
            id=str(uuid.uuid4()),
            user_id=user_id,
            channel=channel,
            topic=topic,
            enabled=True,
        )
        db.add(p)
        prefs.append(p)
    await db.commit()
    return prefs
