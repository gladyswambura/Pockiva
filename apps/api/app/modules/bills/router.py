from __future__ import annotations

import uuid
from datetime import UTC, date, datetime

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.errors import not_found
from app.core.models import Account, Bill
from app.core.security import get_current_user_id

router = APIRouter(prefix="/bills", tags=["bills"])


class BillCreateIn(BaseModel):
    name_enc: str
    amount_cents: int = Field(gt=0)
    due_date: date
    envelope_id: str | None = None

    @field_validator("name_enc")
    @classmethod
    def validate_name_enc(cls, value: str) -> str:
        try:
            name_bytes = bytes.fromhex(value)
        except ValueError as exc:
            raise ValueError("Bill names must be non-empty hex-encoded ciphertext.") from exc
        if not name_bytes:
            raise ValueError("Bill names must be non-empty hex-encoded ciphertext.")
        return value


class BillOut(BaseModel):
    id: str
    name_enc: str
    amount_cents: int
    due_date: date
    envelope_id: str | None
    paid_at: datetime | None


def _bill_out(bill: Bill) -> BillOut:
    return BillOut(
        id=bill.id,
        name_enc=bill.name_enc.hex(),
        amount_cents=bill.amount_cents,
        due_date=bill.due_date,
        envelope_id=bill.envelope_id,
        paid_at=bill.paid_at,
    )


@router.get("", response_model=list[BillOut])
async def list_bills(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> list[BillOut]:
    bills = (await db.scalars(
        select(Bill).where(Bill.user_id == user_id).order_by(Bill.due_date, Bill.created_at)
    )).all()
    return [_bill_out(bill) for bill in bills]


@router.post("", status_code=201, response_model=BillOut)
async def create_bill(
    body: BillCreateIn,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> BillOut:
    key = idempotency_key or str(uuid.uuid4())
    existing = await db.scalar(
        select(Bill).where(Bill.user_id == user_id, Bill.idempotency_key == key)
    )
    if existing:
        return _bill_out(existing)

    if body.envelope_id:
        envelope = await db.scalar(
            select(Account).where(
                Account.id == body.envelope_id,
                Account.user_id == user_id,
                Account.kind == "envelope",
                Account.archived_at.is_(None),
            )
        )
        if not envelope:
            raise not_found("Envelope not found.")

    bill = Bill(
        id=str(uuid.uuid4()),
        user_id=user_id,
        name_enc=bytes.fromhex(body.name_enc),
        amount_cents=body.amount_cents,
        due_date=body.due_date,
        envelope_id=body.envelope_id,
        idempotency_key=key,
    )
    db.add(bill)
    await db.commit()
    await db.refresh(bill)
    return _bill_out(bill)


@router.patch("/{bill_id}/paid", response_model=BillOut)
async def mark_bill_paid(
    bill_id: str,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> BillOut:
    bill = await db.scalar(select(Bill).where(Bill.id == bill_id, Bill.user_id == user_id))
    if not bill:
        raise not_found("Bill not found.")
    if bill.paid_at is None:
        bill.paid_at = datetime.now(UTC).replace(tzinfo=None)
        await db.commit()
        await db.refresh(bill)
    return _bill_out(bill)


@router.delete("/{bill_id}", status_code=204)
async def delete_bill(
    bill_id: str,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> Response:
    bill = await db.scalar(select(Bill).where(Bill.id == bill_id, Bill.user_id == user_id))
    if not bill:
        raise not_found("Bill not found.")
    await db.delete(bill)
    await db.commit()
    return Response(status_code=204)
