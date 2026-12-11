"""Nightly ledger integrity check.

Recorded inflows minus external outflows must equal the sum of active account
balances. Internal transfers between wallet, savings, and envelopes net to zero.
"""
from __future__ import annotations

import logging
from datetime import UTC, datetime

from sqlalchemy import func, select

from app.core.celery_app import celery_app
from app.core.config import settings
from app.core.db import SyncSession
from app.core.models import Account, AuditLog, LedgerEntry, User

log = logging.getLogger(__name__)


@celery_app.task(name="app.workers.integrity.check_ledger_invariant", bind=True, max_retries=1)
def check_ledger_invariant(self) -> dict:  # type: ignore[override]
    violations: list[dict] = []

    with SyncSession() as db:
        users = db.scalars(select(User).where(User.deleted_at.is_(None))).all()

        for user in users:
            # Sum of all account balances (wallet + savings + envelopes)
            total_balance = db.scalar(
                select(func.coalesce(func.sum(Account.balance_cents), 0)).where(
                    Account.user_id == user.id,
                    Account.archived_at.is_(None),
                )
            ) or 0

            # External inflows and outflows; internal transfers do not affect this total.
            inflows = db.scalar(
                select(func.coalesce(func.sum(LedgerEntry.amount_cents), 0)).where(
                    LedgerEntry.user_id == user.id,
                    LedgerEntry.kind.in_(("deposit", "loan_received")),
                )
            ) or 0

            outflows = db.scalar(
                select(func.coalesce(func.sum(LedgerEntry.amount_cents), 0)).where(
                    LedgerEntry.user_id == user.id,
                    LedgerEntry.kind.in_(("spend", "loan_payment")),
                )
            ) or 0

            ledger_balance = inflows - outflows

            if ledger_balance != total_balance:
                delta = ledger_balance - total_balance
                violations.append({
                    "user_id": user.id,
                    "ledger_balance": ledger_balance,
                    "account_balance": total_balance,
                    "delta": delta,
                })
                db.add(AuditLog(
                    actor_type="system",
                    action="integrity_violation",
                    object_type="user",
                    object_id=user.id,
                ))
                log.error(
                    "integrity_violation user_id=%s ledger_balance=%s account_balance=%s delta=%s",
                    user.id,
                    ledger_balance,
                    total_balance,
                    delta,
                )

        db.commit()

    if violations:
        _alert_admin(violations)

    log.info(
        "integrity_check_complete users_checked=%s violations=%s ran_at=%s",
        len(users),
        len(violations),
        datetime.now(UTC).isoformat(),
    )
    return {"users_checked": len(users), "violations": len(violations)}


def _alert_admin(violations: list[dict]) -> None:
    """Send SMS alert to admin phone if configured."""
    admin_phone = getattr(settings, "admin_alert_phone", None)
    if not admin_phone or not settings.at_api_key:
        return
    try:
        import africastalking
        africastalking.initialize(settings.at_username, settings.at_api_key)
        sms = africastalking.SMS
        count = len(violations)
        sms.send(
            f"Pockiva ALERT: {count} ledger integrity violation(s) detected. Check audit_log.",
            [admin_phone],
            sender_id=settings.at_sender_id,
        )
    except Exception:
        log.exception("admin_alert_failed")
