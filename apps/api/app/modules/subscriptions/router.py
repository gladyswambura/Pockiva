from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.models import Payment, Subscription
from app.core.security import get_current_user_id

router = APIRouter(tags=["subscriptions"])


class SubscriptionOut(BaseModel):
    tier: str
    status: str
    trial_ends_at: str | None
    current_period_end: str | None
    billing: str | None


# ---------------------------------------------------------------------------
# GET /subscription
# ---------------------------------------------------------------------------

@router.get("/subscription", response_model=SubscriptionOut)
async def get_subscription(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> SubscriptionOut:
    sub = await _active_sub(db, user_id)
    if not sub:
        return SubscriptionOut(tier="free", status="active", trial_ends_at=None, current_period_end=None, billing=None)
    return SubscriptionOut(
        tier=sub.tier,
        status=sub.status,
        trial_ends_at=sub.trial_ends_at.isoformat() if sub.trial_ends_at else None,
        current_period_end=sub.current_period_end.isoformat() if sub.current_period_end else None,
        billing=sub.billing,
    )


# ---------------------------------------------------------------------------
# POST /subscription/checkout — disabled until provider checkout is implemented
# ---------------------------------------------------------------------------

@router.post("/subscription/checkout")
async def checkout(
    user_id: str = Depends(get_current_user_id),
) -> dict:
    raise HTTPException(
        status_code=503,
        detail={
            "code": "PAYMENTS_UNAVAILABLE",
            "message": "Paid plans are unavailable until secure checkout and payment verification are ready.",
        },
    )


# ---------------------------------------------------------------------------
# GET /payments — receipts
# ---------------------------------------------------------------------------

@router.get("/payments")
async def list_payments(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    payments = (await db.scalars(
        select(Payment).where(Payment.user_id == user_id).order_by(Payment.created_at.desc()).limit(50)
    )).all()
    return {
        "items": [
            {
                "id": p.id,
                "provider": p.provider,
                "amount_cents": p.amount_cents,
                "currency": p.currency,
                "status": p.status,
                "purpose": p.purpose,
                "created_at": p.created_at.isoformat(),
            }
            for p in payments
        ]
    }


# ---------------------------------------------------------------------------
# POST /webhooks/mpesa — disabled until Daraja callback verification is implemented
# ---------------------------------------------------------------------------

@router.post("/webhooks/mpesa", include_in_schema=False)
async def mpesa_webhook() -> dict:
    raise HTTPException(
        status_code=503,
        detail={
            "code": "PAYMENTS_UNAVAILABLE",
            "message": "Payment callbacks are unavailable until Daraja verification is implemented.",
        },
    )


async def _active_sub(db: AsyncSession, user_id: str) -> Subscription | None:
    return await db.scalar(
        select(Subscription)
        .where(
            Subscription.user_id == user_id,
            Subscription.status.in_(["trialing", "active", "grace"]),
        )
        .order_by(Subscription.created_at.desc())
    )
