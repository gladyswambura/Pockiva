"""Ledger service — the single posting function.

All money movement goes through post_entry().
Nothing else may change a balance.
"""

from __future__ import annotations

import logging
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import Enum, cast, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.models import Account, LedgerEntry, Loan, User
from app.ledger.engine import (
    InsufficientFunds,
    InsufficientWalletFunds,
    SavingsLocked,
)


class NotFound(Exception):
    pass


log = logging.getLogger(__name__)

def current_period_month(timezone_name: str = "Africa/Nairobi") -> str:
    return datetime.now(ZoneInfo(timezone_name)).strftime("%Y-%m")


def is_savings_goal_envelope(account: Account) -> bool:
    return account.group_code in {"goals", "emergency"} or account.goal_cents > 0


def start_account_period(account: Account, period_month: str) -> None:
    if account.period_month != period_month:
        account.period_month = period_month
        account.funded_cents = 0
        account.spent_cents = 0


async def post_entry(
    session: AsyncSession,
    user_id: str,
    kind: str,
    from_id: str | None,
    to_id: str | None,
    amount_cents: int,
    key: str,
    note_enc: bytes | None = None,
    loan_id: str | None = None,
) -> LedgerEntry:
    """
    Atomically move money. Raises on any rule break.
    Retrying with the same key is safe (idempotent).
    """
    # Idempotency check
    existing = await session.scalar(
        select(LedgerEntry).where(
            LedgerEntry.user_id == user_id,
            LedgerEntry.idempotency_key == key,
        )
    )
    if existing:
        return existing

    user = await session.get(User, user_id)
    timezone_name = user.timezone if user else "Africa/Nairobi"
    local_today = datetime.now(ZoneInfo(timezone_name)).date()

    # Lock accounts in a fixed order to prevent deadlocks
    ids = sorted({i for i in (from_id, to_id) if i})
    rows = (
        await session.scalars(
            select(Account)
            .where(Account.id.in_(ids), Account.user_id == user_id)
            .order_by(Account.id)
            .with_for_update()
        )
    ).all()

    acc: dict[str, Account] = {a.id: a for a in rows}
    if len(acc) != len(ids):
        raise NotFound()

    src = acc[from_id] if from_id else None
    dst = acc[to_id] if to_id else None

    # Validate before changing counters or balances.
    if src is not None:
        if src.kind == "savings" and src.lock_until and src.lock_until > local_today:
            raise SavingsLocked(src.lock_until)
        if src.balance_cents < amount_cents:
            if src.kind == "wallet":
                raise InsufficientWalletFunds(available=src.balance_cents, requested=amount_cents)
            raise InsufficientFunds(available=src.balance_cents, requested=amount_cents)

    period_month = current_period_month(timezone_name)
    for account in acc.values():
        if account.kind == "envelope":
            start_account_period(account, period_month)

    # Apply the validated movement.
    if src is not None:
        src.balance_cents -= amount_cents
        src.version += 1

    if dst is not None:
        dst.balance_cents += amount_cents
        dst.version += 1

    # Envelope bookkeeping
    if kind == "allocate" and to_id:
        acc[to_id].funded_cents += amount_cents
    if kind == "spend" and from_id:
        acc[from_id].spent_cents += amount_cents

    # Loan bookkeeping
    if kind == "loan_payment" and loan_id:
        loan = await session.get(Loan, loan_id)
        if loan and loan.user_id == user_id:
            loan.owed_cents = max(0, loan.owed_cents - amount_cents)

    entry = LedgerEntry(
        user_id=user_id,
        kind=kind,
        from_account_id=from_id,
        to_account_id=to_id,
        amount_cents=amount_cents,
        note_enc=note_enc,
        idempotency_key=key,
    )
    session.add(entry)
    return entry  # caller commits


async def apply_monthly_envelope_rollovers(
    session: AsyncSession,
    period_month: str,
    user_id: str | None = None,
) -> dict[str, int | str]:
    """Reset monthly envelope counters and apply each configured sweep once."""
    query = select(Account).where(
        Account.kind == "envelope",
        Account.archived_at.is_(None),
    )
    if user_id is not None:
        query = query.where(Account.user_id == user_id)
    envelopes = (await session.scalars(
        query.order_by(Account.id).with_for_update()
    )).all()
    envelopes_by_id = {account.id: account for account in envelopes}

    reset_count = 0
    for envelope in envelopes:
        if envelope.period_month != period_month:
            start_account_period(envelope, period_month)
            reset_count += 1
    await session.flush()

    sweep_count = 0
    swept_cents = 0
    for envelope in envelopes:
        if envelope.rollover_applied_month == period_month:
            continue

        if envelope.rollover_mode == "savings_goal":
            target = envelopes_by_id.get(envelope.rollover_target_id or "")
            if (
                not target
                or target.user_id != envelope.user_id
                or target.id == envelope.id
                or not is_savings_goal_envelope(target)
            ):
                log.error(
                    "invalid_envelope_rollover user_id=%s envelope_id=%s target_id=%s month=%s",
                    envelope.user_id,
                    envelope.id,
                    envelope.rollover_target_id,
                    period_month,
                )
                raise ValueError(f"Invalid savings-goal rollover target for envelope {envelope.id}.")

            amount = envelope.balance_cents
            if amount > 0:
                await post_entry(
                    session,
                    envelope.user_id,
                    "allocate",
                    envelope.id,
                    target.id,
                    amount,
                    f"monthly-rollover:{period_month}:{envelope.id}",
                )
                sweep_count += 1
                swept_cents += amount
        envelope.rollover_applied_month = period_month

    return {
        "period_month": period_month,
        "envelopes_reset": reset_count,
        "sweeps": sweep_count,
        "swept_cents": swept_cents,
    }


async def get_wallet(session: AsyncSession, user_id: str) -> Account:
    acc = await session.scalar(
        select(Account).where(
            Account.user_id == user_id,
            cast(Account.kind, Enum("wallet", "savings", "envelope", name="account_kind")) == "wallet"
        )
    )
    if not acc:
        raise NotFound()
    return acc


async def get_savings(session: AsyncSession, user_id: str) -> Account:
    acc = await session.scalar(
        select(Account).where(
            Account.user_id == user_id,
            cast(Account.kind, Enum("wallet", "savings", "envelope", name="account_kind")) == "savings"
        )
    )
    if not acc:
        raise NotFound()
    return acc


async def get_envelope(session: AsyncSession, user_id: str, envelope_id: str) -> Account:
    acc = await session.scalar(
        select(Account).where(
            Account.id == envelope_id,
            Account.user_id == user_id,
            cast(Account.kind, Enum("wallet", "savings", "envelope", name="account_kind")) == "envelope",
            Account.archived_at.is_(None),
        )
    )
    if not acc:
        raise NotFound()
    return acc
