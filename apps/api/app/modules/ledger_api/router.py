from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import Enum, Text, and_, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.errors import ledger_error_response, not_found
from app.core.models import Account, Bill, LedgerEntry, Loan, User
from app.core.security import get_current_user_id
from app.ledger.engine import LedgerError
from app.modules.ledger_api import schemas
from app.modules.ledger_api.service import (
    NotFound,
    current_period_month,
    get_envelope,
    get_savings,
    get_wallet,
    post_entry,
    start_account_period,
)

router = APIRouter(tags=["ledger"])

ACCOUNT_KIND = cast(Account.kind, Enum("wallet", "savings", "envelope", name="account_kind"))


# ---------------------------------------------------------------------------
# Shared input/output models
# ---------------------------------------------------------------------------

class EncryptedNoteIn(BaseModel):
    note_enc: str | None = None
    note: str | None = None


class DepositIn(EncryptedNoteIn):
    amount_cents: int


class AllocateIn(EncryptedNoteIn):
    envelope_id: str
    amount_cents: int


class ReleaseIn(EncryptedNoteIn):
    envelope_id: str
    amount_cents: int


class SpendIn(EncryptedNoteIn):
    account_id: str  # envelope or wallet id
    amount_cents: int


class EntryOut(BaseModel):
    entry_id: str
    created_at: str


def _note_bytes(note_enc: str | None, legacy_note: str | None) -> bytes | None:
    if legacy_note:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "ENCRYPTED_NOTE_REQUIRED",
                "message": "Update Pockiva to save transaction notes securely.",
            },
        )
    if not note_enc:
        return None
    try:
        ciphertext = bytes.fromhex(note_enc)
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_ENCRYPTED_NOTE", "message": "Transaction details are invalid."},
        ) from None
    if len(ciphertext) < 29:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_ENCRYPTED_NOTE", "message": "Transaction details are invalid."},
        )
    return b"PKV1" + ciphertext


def _require_key(idempotency_key: str | None) -> str:
    if not idempotency_key:
        raise HTTPException(status_code=400, detail={"code": "VALIDATION_ERROR", "message": "Idempotency-Key header required."})
    return idempotency_key


# ---------------------------------------------------------------------------
# POST /ledger/deposit
# ---------------------------------------------------------------------------

@router.post("/ledger/deposit")
async def deposit(
    body: DepositIn,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    key = _require_key(idempotency_key)
    try:
        wallet = await get_wallet(db, user_id)
        entry = await post_entry(db, user_id, "deposit", None, wallet.id, body.amount_cents, key, _note_bytes(body.note_enc, body.note))
        await db.commit()
        await db.refresh(wallet)
        return {"entry_id": entry.id, "wallet": {"balance_cents": wallet.balance_cents}, "created_at": entry.created_at.isoformat()}
    except LedgerError as e:
        return ledger_error_response(e)
    except NotFound:
        raise not_found("Wallet not found.")


# ---------------------------------------------------------------------------
# POST /ledger/allocate
# ---------------------------------------------------------------------------

@router.post("/ledger/allocate")
async def allocate(
    body: AllocateIn,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    key = _require_key(idempotency_key)
    try:
        wallet = await get_wallet(db, user_id)
        envelope = await get_envelope(db, user_id, body.envelope_id)
        entry = await post_entry(db, user_id, "allocate", wallet.id, envelope.id, body.amount_cents, key, _note_bytes(body.note_enc, body.note))
        await db.commit()
        await db.refresh(wallet)
        await db.refresh(envelope)
        return {
            "entry_id": entry.id,
            "envelope": {"id": envelope.id, "balance_cents": envelope.balance_cents, "funded_cents": envelope.funded_cents},
            "wallet": {"balance_cents": wallet.balance_cents},
            "created_at": entry.created_at.isoformat(),
        }
    except LedgerError as e:
        return ledger_error_response(e)
    except NotFound:
        raise not_found("Account not found.")


# ---------------------------------------------------------------------------
# POST /ledger/release
# ---------------------------------------------------------------------------

@router.post("/ledger/release")
async def release(
    body: ReleaseIn,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    key = _require_key(idempotency_key)
    try:
        wallet = await get_wallet(db, user_id)
        envelope = await get_envelope(db, user_id, body.envelope_id)
        entry = await post_entry(db, user_id, "release", envelope.id, wallet.id, body.amount_cents, key, _note_bytes(body.note_enc, body.note))
        await db.commit()
        await db.refresh(wallet)
        await db.refresh(envelope)
        return {
            "entry_id": entry.id,
            "envelope": {"id": envelope.id, "balance_cents": envelope.balance_cents},
            "wallet": {"balance_cents": wallet.balance_cents},
            "created_at": entry.created_at.isoformat(),
        }
    except LedgerError as e:
        return ledger_error_response(e)
    except NotFound:
        raise not_found("Account not found.")


# ---------------------------------------------------------------------------
# POST /ledger/spend
# ---------------------------------------------------------------------------

@router.post("/ledger/spend")
async def spend(
    body: SpendIn,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    key = _require_key(idempotency_key)
    try:
        acc = await db.scalar(
            select(Account).where(Account.id == body.account_id, Account.user_id == user_id)
        )
        if not acc:
            raise not_found("Account not found.")
        entry = await post_entry(db, user_id, "spend", acc.id, None, body.amount_cents, key, _note_bytes(body.note_enc, body.note))
        await db.commit()
        await db.refresh(acc)
        return {
            "entry_id": entry.id,
            "account": {"id": acc.id, "balance_cents": acc.balance_cents, "spent_cents": acc.spent_cents},
            "created_at": entry.created_at.isoformat(),
        }
    except LedgerError as e:
        return ledger_error_response(e)


# ---------------------------------------------------------------------------
# POST /ledger/fund-all
# ---------------------------------------------------------------------------

@router.post("/ledger/fund-all")
async def fund_all(
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    key_prefix = _require_key(idempotency_key)
    try:
        wallet = await get_wallet(db, user_id)
        envelopes = (await db.scalars(
            select(Account)
            .where(Account.user_id == user_id, ACCOUNT_KIND == "envelope", Account.archived_at.is_(None))
            .order_by(Account.sort_order)
        )).all()

        funded: list[dict] = []
        short: list[dict] = []
        user = await db.get(User, user_id)
        period_month = current_period_month(user.timezone if user else "Africa/Nairobi")

        for i, env in enumerate(envelopes):
            start_account_period(env, period_month)
            needed = max(0, env.plan_cents - env.funded_cents)
            if needed == 0:
                continue
            can_give = min(needed, wallet.balance_cents)
            if can_give > 0:
                sub_key = f"{key_prefix}:{i}"
                await post_entry(db, user_id, "allocate", wallet.id, env.id, can_give, sub_key)
                funded.append({"envelope_id": env.id, "amount_cents": can_give})
            shortfall = needed - can_give
            if shortfall > 0:
                short.append({"envelope_id": env.id, "short_cents": shortfall})
            if wallet.balance_cents == 0:
                # Mark remaining as short
                for rem in envelopes[i + 1:]:
                    rem_needed = max(0, rem.plan_cents - rem.funded_cents)
                    if rem_needed > 0:
                        short.append({"envelope_id": rem.id, "short_cents": rem_needed})
                break

        await db.commit()
        await db.refresh(wallet)
        return {"wallet_cents": wallet.balance_cents, "funded": funded, "short": short}
    except LedgerError as e:
        return ledger_error_response(e)


# ---------------------------------------------------------------------------
# GET /ledger — history with cursor pagination
# ---------------------------------------------------------------------------

@router.get("/ledger")
async def get_ledger(
    limit: int = Query(default=50, ge=1, le=200),
    cursor: str | None = Query(default=None),
    envelope_id: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    q = select(LedgerEntry).where(LedgerEntry.user_id == user_id)
    if envelope_id:
        q = q.where(
            (LedgerEntry.from_account_id == envelope_id) | (LedgerEntry.to_account_id == envelope_id)
        )
    cursor_time = None
    entry_id = ""
    separator = ""
    if cursor:
        timestamp, separator, entry_id = cursor.partition("|")
        try:
            cursor_time = datetime.fromisoformat(timestamp)
            if cursor_time.tzinfo is not None:
                cursor_time = cursor_time.astimezone(UTC).replace(tzinfo=None)
            if separator:
                entry_id = str(uuid.UUID(entry_id))
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid ledger cursor.")
    if db.get_bind().dialect.name == "sqlite":
        # SQLite defaults omit fractional seconds; normalize both stored formats for cursor comparisons.
        raw_time = cast(LedgerEntry.created_at, Text)
        sort_time = case(
            (func.instr(raw_time, ".") == 0, raw_time + ".000000"),
            else_=func.substr(raw_time + "000000", 1, 26),
        )
        if cursor_time is not None:
            time_value = cursor_time.strftime("%Y-%m-%d %H:%M:%S.%f")
            if separator:
                q = q.where(or_(
                    sort_time < time_value,
                    and_(sort_time == time_value, LedgerEntry.id < entry_id),
                ))
            else:
                q = q.where(sort_time < time_value)
        q = q.order_by(sort_time.desc(), LedgerEntry.id.desc())
    else:
        if cursor_time is not None and separator:
            q = q.where(or_(
                LedgerEntry.created_at < cursor_time,
                and_(LedgerEntry.created_at == cursor_time, LedgerEntry.id < entry_id),
            ))
        elif cursor_time is not None:
            q = q.where(LedgerEntry.created_at < cursor_time)
        q = q.order_by(LedgerEntry.created_at.desc(), LedgerEntry.id.desc())
    q = q.limit(limit + 1)

    entries = (await db.scalars(q)).all()
    has_more = len(entries) > limit
    items = entries[:limit]

    return {
        "items": [
            {
                "id": e.id,
                "kind": e.kind,
                "from_account_id": e.from_account_id,
                "to_account_id": e.to_account_id,
                "amount_cents": e.amount_cents,
                "note_enc": e.note_enc.hex() if e.note_enc else None,
                "created_at": e.created_at.isoformat(),
            }
            for e in items
        ],
        "next_cursor": f"{items[-1].created_at.isoformat()}|{items[-1].id}" if has_more and items else None,
    }


# ---------------------------------------------------------------------------
# GET /summary
# ---------------------------------------------------------------------------

@router.get("/summary", response_model=schemas.SummaryOut)
async def summary(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> schemas.SummaryOut:
    user = await db.get(User, user_id)
    accounts = (await db.scalars(
        select(Account).where(Account.user_id == user_id, Account.archived_at.is_(None))
    )).all()

    wallet_cents = next((a.balance_cents for a in accounts if a.kind == "wallet"), 0)
    savings_cents = next((a.balance_cents for a in accounts if a.kind == "savings"), 0)
    envelopes = [a for a in accounts if a.kind == "envelope"]
    envelopes_total = sum(e.balance_cents for e in envelopes)

    bank_balance = wallet_cents + envelopes_total + savings_cents

    # Owed = sum of all loan owed_cents
    loans = (await db.scalars(select(Loan).where(Loan.user_id == user_id))).all()
    total_owed = sum(l.owed_cents for l in loans)

    monthly_plan = sum(e.plan_cents for e in envelopes)
    timezone_name = user.timezone if user else "Africa/Nairobi"
    period_month = current_period_month(timezone_name)
    still_to_fund = sum(
        max(0, e.plan_cents - (e.funded_cents if e.period_month == period_month else 0))
        for e in envelopes
    )

    local_now = datetime.now(ZoneInfo(timezone_name))
    month_start = local_now.replace(
        day=1, hour=0, minute=0, second=0, microsecond=0
    ).astimezone(UTC).replace(tzinfo=None)
    month_entries = (await db.scalars(
        select(LedgerEntry).where(
            LedgerEntry.user_id == user_id,
            LedgerEntry.created_at >= month_start,
            LedgerEntry.kind.in_(("deposit", "spend")),
        )
    )).all()
    monthly_income = sum(entry.amount_cents for entry in month_entries if entry.kind == "deposit")
    monthly_expenses = sum(entry.amount_cents for entry in month_entries if entry.kind == "spend")

    today = local_now.date()
    bill_cutoff = today + timedelta(days=30)
    upcoming_bills = (await db.scalars(
        select(Bill).where(
            Bill.user_id == user_id,
            Bill.paid_at.is_(None),
            Bill.due_date <= bill_cutoff,
        ).order_by(Bill.due_date, Bill.created_at)
    )).all()
    upcoming_bills_cents = sum(bill.amount_cents for bill in upcoming_bills)
    envelope_funds = {
        envelope.id: envelope.balance_cents
        if envelope.lock_until is None or envelope.lock_until <= today
        else 0
        for envelope in envelopes
    }
    envelope_covered_cents = 0
    for bill in upcoming_bills:
        if bill.envelope_id and bill.envelope_id in envelope_funds:
            covered = min(bill.amount_cents, envelope_funds[bill.envelope_id])
            envelope_funds[bill.envelope_id] -= covered
            envelope_covered_cents += covered
    bill_shortfall = upcoming_bills_cents - envelope_covered_cents

    return schemas.SummaryOut(
        bank_balance_cents=bank_balance,
        wallet_cents=wallet_cents,
        envelopes_total_cents=envelopes_total,
        savings_cents=savings_cents,
        total_owed_cents=total_owed,
        net_position_cents=bank_balance - total_owed,
        monthly_plan_cents=monthly_plan,
        still_to_fund_cents=still_to_fund,
        monthly_income_cents=monthly_income,
        monthly_expenses_cents=monthly_expenses,
        currency=user.currency if user else "KES",
        safe_to_spend_cents=wallet_cents - bill_shortfall if upcoming_bills else None,
        upcoming_bills_cents=upcoming_bills_cents,
        bill_envelope_covered_cents=envelope_covered_cents,
        upcoming_bills_count=len(upcoming_bills),
    )
