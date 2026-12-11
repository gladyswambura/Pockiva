from __future__ import annotations

import hashlib
import uuid
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.errors import ledger_error_response, not_found
from app.core.models import Account, LedgerEntry, Loan, LoanCreation, User
from app.core.security import get_current_user_id
from app.ledger.engine import LedgerError
from app.modules.ledger_api.service import NotFound, get_wallet, post_entry
from app.modules.loans.payoff import (
    LoanTerms,
    PayoffPlanError,
    calculate_payoff_plan,
)

router = APIRouter(prefix="/loans", tags=["loans"])


class LoanCreateIn(BaseModel):
    lender_enc: str | None = None   # hex ciphertext
    borrowed_cents: int = Field(gt=0)
    total_repay_cents: int = Field(gt=0)
    owed_cents: int | None = Field(default=None, ge=0)
    monthly_cents: int = Field(default=0, ge=0)
    annual_interest_rate_bps: int | None = Field(default=None, ge=0, le=100_000)
    due_day: int | None = None
    ring_fence: bool = True
    record_received: bool = True
    color: str | None = None
    icon: str | None = None
    name_enc: str | None = None     # envelope name ciphertext

    @model_validator(mode="after")
    def validate_amounts(self) -> LoanCreateIn:
        if self.total_repay_cents < self.borrowed_cents:
            raise ValueError("Total repayment must be at least the amount borrowed.")
        if self.owed_cents is not None and self.owed_cents > self.total_repay_cents:
            raise ValueError("The amount currently owed cannot exceed total repayment.")
        return self


class LoanPayIn(BaseModel):
    amount_cents: int


class LoanCancelPendingIn(BaseModel):
    idempotency_key: str = Field(min_length=1, max_length=120)


class LoanTermsPatchIn(BaseModel):
    monthly_cents: int | None = Field(default=None, ge=0)
    annual_interest_rate_bps: int | None = Field(default=None, ge=0, le=100_000)

    @model_validator(mode="after")
    def require_a_term(self) -> LoanTermsPatchIn:
        if self.monthly_cents is None and self.annual_interest_rate_bps is None:
            raise ValueError("Provide a minimum monthly payment or annual interest rate.")
        return self


class LoanPayoffIn(BaseModel):
    strategy: Literal["snowball", "avalanche"]
    extra_payment_cents: int = Field(default=0, ge=0)


class LoanOut(BaseModel):
    id: str
    account_id: str
    lender_enc: str | None
    borrowed_cents: int
    total_repay_cents: int
    owed_cents: int
    monthly_cents: int
    annual_interest_rate_bps: int | None
    due_day: int | None
    envelope_balance_cents: int
    created_at: str


class LoanPayoffOut(BaseModel):
    strategy: Literal["snowball", "avalanche"]
    months: int
    projected_payoff_date: str
    total_interest_cents: int
    total_payments_cents: int
    payoff_order: list[str]


@router.get("", response_model=list[LoanOut])
async def list_loans(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> list[LoanOut]:
    loans = (await db.scalars(select(Loan).where(Loan.user_id == user_id))).all()
    result = []
    for loan in loans:
        env = await db.get(Account, loan.account_id)
        result.append(LoanOut(
            id=loan.id,
            account_id=loan.account_id,
            lender_enc=loan.lender_enc.hex() if loan.lender_enc else None,
            borrowed_cents=loan.borrowed_cents,
            total_repay_cents=loan.total_repay_cents,
            owed_cents=loan.owed_cents,
            monthly_cents=loan.monthly_cents,
            annual_interest_rate_bps=loan.annual_interest_rate_bps,
            due_day=loan.due_day,
            envelope_balance_cents=env.balance_cents if env else 0,
            created_at=loan.created_at.isoformat(),
        ))
    return result


@router.get("/creation-epoch")
async def loan_creation_epoch(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict[str, int]:
    user = await db.get(User, user_id)
    if not user:
        raise not_found("User not found.")
    return {"epoch": user.loan_creation_epoch}


def replay_creation(creation: LoanCreation, request_hash: str) -> dict:
    if creation.result is None:
        raise HTTPException(status_code=409, detail={
            "code": "loan_request_invalidated",
            "message": "This loan request was cancelled or financial data was cleared.",
        })
    if creation.request_hash != request_hash:
        raise HTTPException(status_code=409, detail="This idempotency key was already used for a different loan.")
    return creation.result


@router.post("/cancel-pending")
async def cancel_pending_loan(
    body: LoanCancelPendingIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict[str, bool]:
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    if not user:
        raise not_found("User not found.")
    existing = await db.scalar(select(LoanCreation).where(
        LoanCreation.user_id == user_id, LoanCreation.idempotency_key == body.idempotency_key,
    ))
    if existing:
        return {"saved": existing.result is not None}
    legacy_entry = await db.scalar(select(LedgerEntry.id).where(
        LedgerEntry.user_id == user_id,
        LedgerEntry.idempotency_key.in_([
            f"{body.idempotency_key}:deposit", f"{body.idempotency_key}:fence",
        ]),
    ))
    if legacy_entry:
        raise HTTPException(status_code=409, detail="This key was used before retry protection. Check your loans.")
    db.add(LoanCreation(
        id=str(uuid.uuid4()), user_id=user_id, idempotency_key=body.idempotency_key,
        request_hash="", result=None,
    ))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing = await db.scalar(select(LoanCreation).where(
            LoanCreation.user_id == user_id, LoanCreation.idempotency_key == body.idempotency_key,
        ))
        if existing is None:
            raise
        return {"saved": existing.result is not None}
    return {"saved": False}


@router.post("", status_code=201)
async def create_loan(
    body: LoanCreateIn,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key", min_length=1, max_length=120),
    creation_epoch: int | None = Header(default=None, alias="Loan-Creation-Epoch", ge=0),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    if not user:
        raise not_found("User not found.")
    if creation_epoch is not None and creation_epoch != user.loan_creation_epoch:
        raise HTTPException(status_code=409, detail={
            "code": "loan_request_invalidated",
            "message": "This request was invalidated when financial data was cleared.",
        })

    creation = None
    if idempotency_key is not None:
        request_hash = hashlib.sha256(body.model_dump_json().encode()).hexdigest()
        existing = await db.scalar(select(LoanCreation).where(
            LoanCreation.user_id == user_id, LoanCreation.idempotency_key == idempotency_key,
        ))
        if existing:
            return replay_creation(existing, request_hash)

        # Older releases recorded only receipt ledger keys, not the loan itself.
        legacy_entry = await db.scalar(select(LedgerEntry.id).where(
            LedgerEntry.user_id == user_id,
            LedgerEntry.idempotency_key.in_([f"{idempotency_key}:deposit", f"{idempotency_key}:fence"]),
        ))
        if legacy_entry:
            raise HTTPException(status_code=409, detail="This key was used before retry protection. Check your loans.")

        creation = LoanCreation(
            id=str(uuid.uuid4()), user_id=user_id, idempotency_key=idempotency_key,
            request_hash=request_hash, result={},
        )
        db.add(creation)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            existing = await db.scalar(select(LoanCreation).where(
                LoanCreation.user_id == user_id, LoanCreation.idempotency_key == idempotency_key,
            ))
            if existing is None:
                raise
            return replay_creation(existing, request_hash)

    key_base = f"loan-create:{uuid.uuid4()}"

    # Create the loan envelope
    name_bytes = bytes.fromhex(body.name_enc) if body.name_enc else None
    loan_env = Account(
        id=str(uuid.uuid4()),
        user_id=user_id,
        kind="envelope",
        group_code="debt",
        name_enc=name_bytes,
        color=body.color or "#D64545",
        icon=body.icon or "credit-card",
    )
    db.add(loan_env)
    await db.flush()

    # Create the loan record
    loan = Loan(
        id=str(uuid.uuid4()),
        user_id=user_id,
        account_id=loan_env.id,
        lender_enc=bytes.fromhex(body.lender_enc) if body.lender_enc else None,
        borrowed_cents=body.borrowed_cents,
        total_repay_cents=body.total_repay_cents,
        owed_cents=body.owed_cents if body.owed_cents is not None else body.total_repay_cents,
        monthly_cents=body.monthly_cents,
        annual_interest_rate_bps=body.annual_interest_rate_bps,
        due_day=body.due_day,
    )
    db.add(loan)
    await db.flush()

    wallet = await get_wallet(db, user_id)
    try:
        if body.record_received:
            await post_entry(db, user_id, "loan_received", None, wallet.id, body.borrowed_cents, f"{key_base}:deposit")
            if body.ring_fence:
                await post_entry(db, user_id, "allocate", wallet.id, loan_env.id, body.borrowed_cents, f"{key_base}:fence")

        await db.flush()
        result = {
            "loan_id": loan.id,
            "envelope_id": loan_env.id,
            "owed_cents": loan.owed_cents,
            "wallet_cents": wallet.balance_cents,
            "envelope_balance_cents": loan_env.balance_cents,
        }
        if creation is not None:
            creation.result = result
        await db.commit()
        return result
    except LedgerError as e:
        await db.rollback()
        return ledger_error_response(e)


@router.patch("/{loan_id}/terms")
async def update_loan_terms(
    loan_id: str,
    body: LoanTermsPatchIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    loan = await db.scalar(select(Loan).where(Loan.id == loan_id, Loan.user_id == user_id))
    if not loan:
        raise not_found("Loan not found.")

    if body.monthly_cents is not None:
        loan.monthly_cents = body.monthly_cents
    if body.annual_interest_rate_bps is not None:
        loan.annual_interest_rate_bps = body.annual_interest_rate_bps
    await db.commit()
    return {
        "loan_id": loan.id,
        "monthly_cents": loan.monthly_cents,
        "annual_interest_rate_bps": loan.annual_interest_rate_bps,
    }


@router.post("/payoff-plan", response_model=LoanPayoffOut)
async def create_payoff_plan(
    body: LoanPayoffIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> LoanPayoffOut:
    loans = (
        await db.scalars(
            select(Loan).where(Loan.user_id == user_id, Loan.owed_cents > 0)
        )
    ).all()
    user = await db.get(User, user_id)
    if not user:
        raise not_found("User not found.")

    terms = []
    for loan in loans:
        if loan.annual_interest_rate_bps is None:
            raise HTTPException(
                status_code=422,
                detail="Enter an APR for every outstanding loan; use 0% for interest-free loans.",
            )
        terms.append(
            LoanTerms(
                id=loan.id,
                balance_cents=loan.owed_cents,
                annual_interest_rate_bps=loan.annual_interest_rate_bps,
                minimum_payment_cents=loan.monthly_cents,
            )
        )

    try:
        plan = calculate_payoff_plan(
            terms,
            body.strategy,
            body.extra_payment_cents,
            datetime.now(ZoneInfo(user.timezone)).date(),
        )
    except PayoffPlanError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return LoanPayoffOut(
        strategy=plan.strategy,
        months=plan.months,
        projected_payoff_date=plan.projected_payoff_date.isoformat(),
        total_interest_cents=plan.total_interest_cents,
        total_payments_cents=plan.total_payments_cents,
        payoff_order=list(plan.payoff_order),
    )


@router.post("/{loan_id}/pay")
async def pay_loan(
    loan_id: str,
    body: LoanPayIn,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    loan = await db.scalar(select(Loan).where(Loan.id == loan_id, Loan.user_id == user_id))
    if not loan:
        raise not_found("Loan not found.")

    key = idempotency_key or str(uuid.uuid4())
    try:
        entry = await post_entry(
            db, user_id, "loan_payment",
            loan.account_id, None,
            body.amount_cents, key,
            loan_id=loan.id,
        )
        await db.commit()
        await db.refresh(loan)
        env = await db.get(Account, loan.account_id)
        return {
            "entry_id": entry.id,
            "owed_cents": loan.owed_cents,
            "envelope_balance_cents": env.balance_cents if env else 0,
        }
    except LedgerError as e:
        return ledger_error_response(e)
    except NotFound:
        raise not_found("Loan envelope not found.")
