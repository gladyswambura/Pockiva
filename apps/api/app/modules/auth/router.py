from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from babel.numbers import get_currency_precision
from cryptography.exceptions import InvalidTag
from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.core.models import (
    Account,
    AuditLog,
    Bill,
    Consent,
    Device,
    Goal,
    InAppNotification,
    LedgerEntry,
    Loan,
    LoanCreation,
    NotificationPref,
    OtpToken,
    Payment,
    RecoveryKey,
    RefreshToken,
    RoutineStep,
    Subscription,
    TemplateApplication,
    User,
)
from app.core.recovery import (
    RecoveryEscrowUnavailable,
    decrypt_recovery_code,
    encrypt_recovery_code,
    is_local_recovery_environment,
)
from app.core.security import generate_otp, get_current_user_id, hash_secret, verify_secret
from app.modules.auth import schemas, service
from app.modules.ledger_api.service import get_wallet, post_entry

router = APIRouter(prefix="/auth", tags=["auth"])


class Demo50kIn(BaseModel):
    encrypted_names: list[str]

    @field_validator("encrypted_names")
    @classmethod
    def validate_names(cls, values: list[str]) -> list[str]:
        if len(values) != 5:
            raise ValueError("Exactly five encrypted envelope names are required.")
        try:
            for value in values:
                bytes.fromhex(value)
        except ValueError as exc:
            raise ValueError("Envelope names must be hex-encoded ciphertext.") from exc
        return values


class SetupPlanIn(BaseModel):
    encrypted_names: list[str]
    monthly_budget_cents: int = Field(default=5_000_000, ge=0)
    template: str = "starter_50k"


class RecoveryBackupIn(BaseModel):
    recovery_code: str
    consent: bool

    @field_validator("recovery_code")
    @classmethod
    def strip_recovery_code(cls, value: str) -> str:
        return value.strip()


class RecoveryOtpIn(BaseModel):
    code: str

    @field_validator("code")
    @classmethod
    def valid_code(cls, value: str) -> str:
        value = value.strip()
        if len(value) != 6 or not value.isascii() or not value.isdigit():
            raise ValueError("Verification code must contain six digits.")
        return value


@router.post("/setup-plan", status_code=201)
async def setup_plan(
    body: SetupPlanIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    """Create unallocated starter envelopes from a template.

    The suggested monthly budget is not posted as income or allocated money.
    Idempotent — skips if envelopes already exist.
    """
    existing = await db.scalar(
        select(Account.id).where(Account.user_id == user_id, Account.kind == "envelope")
    )
    if existing:
        return {"created": False, "reason": "plan_exists"}

    if not body.encrypted_names:
        return {"created": False, "reason": "no_names"}

    # Proportional split: one weight per Starter template envelope.
    weights = [16, 20, 10, 6, 4, 6, 5, 3, 8, 5, 4, 3, 2, 3, 2, 2, 1]
    # Pad or trim to match however many names were sent
    n = len(body.encrypted_names)
    w = (weights + [1] * n)[:n]
    total_w = sum(w)
    monthly_budget = body.monthly_budget_cents

    colors = ["#2F6FED", "#2E9E6B", "#E08A1E", "#7C4DDB", "#C79A45",
              "#D6457F", "#5B5BD6", "#0F9FB5", "#E4572E", "#7BA428",
              "#8D6E4F", "#5B6B86", "#2F6FED", "#E08A1E", "#2E9E6B",
              "#C79A45", "#596781", "#16213A"]
    icons = ["home", "shopping-cart", "bus", "heart", "piggy-bank",
             "gift", "book", "activity", "credit-card", "shield",
             "shirt", "wifi", "droplets", "utensils", "plane",
             "smartphone", "more-horizontal", "wallet"]


    accounts: list[Account] = []
    for i, enc_name in enumerate(body.encrypted_names):
        try:
            name_bytes = bytes.fromhex(enc_name)
        except ValueError:
            name_bytes = enc_name.encode()
        plan = round(monthly_budget * w[i] / total_w)
        account = Account(
            id=str(uuid.uuid4()), user_id=user_id, kind="envelope",
            name_enc=name_bytes, color=colors[i % len(colors)],
            icon=icons[i % len(icons)], sort_order=i, plan_cents=plan,
        )
        db.add(account)
        accounts.append(account)
    await db.flush()

    await db.commit()
    return {
        "created": True,
        "planned_monthly_budget_cents": monthly_budget,
        "envelopes_created": len(accounts),
        "income_logged": False,
    }


@router.post("/otp/request", status_code=202)
async def otp_request(
    body: schemas.OtpRequestIn,
    db: AsyncSession = Depends(get_db),
) -> dict:
    code = await service.request_otp(db, body.identifier, body.intent)
    # In production: send via SMS/email. In local/dev: return in response.
    response = {"detail": "Code sent."}
    if is_local_recovery_environment():
        response["_dev_code"] = code
    return response


@router.post("/otp/verify", response_model=schemas.TokenOut)
async def otp_verify(
    body: schemas.OtpVerifyIn,
    db: AsyncSession = Depends(get_db),
) -> schemas.TokenOut:
    access, refresh = await service.verify_otp(db, body.identifier, body.code, body.intent)
    return schemas.TokenOut(access_token=access, refresh_token=refresh)


@router.post("/refresh", response_model=schemas.TokenOut)
async def refresh(
    body: schemas.RefreshIn,
    db: AsyncSession = Depends(get_db),
) -> schemas.TokenOut:
    access, refresh = await service.refresh_tokens(db, body.refresh_token)
    return schemas.TokenOut(access_token=access, refresh_token=refresh)


@router.post("/demo-50k", status_code=201)
async def create_demo_50k(
    body: Demo50kIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    """Create the sample KES 50,000 plan for a new account, in one transaction."""
    existing = await db.scalar(
        select(Account.id).where(Account.user_id == user_id, Account.kind == "envelope")
    )
    if existing:
        return {"created": False, "reason": "plan_exists"}

    definitions = [
        ("Rent", "essentials", 800_000, "#2F6FED", "home"),
        ("Food", "essentials", 1_000_000, "#2E9E6B", "shopping-cart"),
        ("Transport and bills", "essentials", 800_000, "#E08A1E", "bus"),
        ("Family and personal", "personal", 900_000, "#7C4DDB", "heart"),
        ("Savings and goals", "goals", 1_500_000, "#C79A45", "piggy-bank"),
    ]
    total_cents = sum(item[2] for item in definitions)
    wallet = await get_wallet(db, user_id)
    accounts: list[Account] = []
    for sort_order, (definition, encrypted_name) in enumerate(zip(definitions, body.encrypted_names, strict=True)):
        _, group, plan, color, icon = definition
        account = Account(
            id=str(uuid.uuid4()), user_id=user_id, kind="envelope", group_code=group,
            name_enc=bytes.fromhex(encrypted_name), color=color, icon=icon,
            sort_order=sort_order, plan_cents=plan,
        )
        db.add(account)
        accounts.append(account)
    await db.flush()

    await post_entry(db, user_id, "deposit", None, wallet.id, total_cents, f"demo-50k:{user_id}:deposit")
    for index, (account, definition) in enumerate(zip(accounts, definitions, strict=True)):
        await post_entry(
            db, user_id, "allocate", wallet.id, account.id, definition[2],
            f"demo-50k:{user_id}:allocate:{index}",
        )
    await db.commit()
    return {"created": True, "income_cents": total_cents, "envelopes_created": len(accounts)}


@router.post("/logout", status_code=204)
async def logout(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> Response:
    await service.logout_all(db, user_id)
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# /me
# ---------------------------------------------------------------------------

@router.get("/recovery-code/status")
async def recovery_code_status(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict[str, bool]:
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    backup_id = await db.scalar(select(RecoveryKey.id).where(RecoveryKey.user_id == user_id))
    return {"enabled": backup_id is not None, "email_available": bool(user.email)}


@router.post("/recovery-code/email/request")
async def request_email_recovery(
    db: AsyncSession = Depends(get_db),  # noqa: B008
    user_id: str = Depends(get_current_user_id),
) -> dict[str, str]:
    user = await db.get(User, user_id)
    record = await db.scalar(
        select(RecoveryKey).where(RecoveryKey.user_id == user_id).with_for_update()
    )
    if not user or not user.email or not record:
        raise HTTPException(
            status_code=404, detail="Email recovery is not available for this account."
        )
    now = datetime.now(UTC).replace(tzinfo=None)
    identifier = f"recovery:{user_id}"
    recent = await db.scalar(
        select(func.count()).select_from(OtpToken).where(
            OtpToken.identifier == identifier, OtpToken.created_at >= now - timedelta(hours=1)
        )
    )
    if (record.last_sent_at and now - record.last_sent_at < timedelta(seconds=60)) or (
        (recent or 0) >= 5
    ):
        raise HTTPException(
            status_code=429, detail="Please wait before requesting another recovery code."
        )
    previous = (await db.scalars(
        select(OtpToken).where(OtpToken.identifier == identifier, OtpToken.used.is_(False))
    )).all()
    for token in previous:
        token.used = True
    code = generate_otp()
    db.add(OtpToken(
        id=str(uuid.uuid4()), identifier=identifier, code_hash=hash_secret(code),
        expires_at=now + timedelta(minutes=settings.otp_expire_minutes),
    ))
    if not is_local_recovery_environment() and not service.send_otp_email(user.email, code):
        raise HTTPException(
            status_code=503, detail="Could not send the verification code. Try again."
        )
    record.last_sent_at = now
    db.add(AuditLog(
        actor_type="user", actor_id=user_id, action="email_recovery_verification_requested",
        object_type="recovery_key", object_id=user_id,
    ))
    await db.commit()
    result = {"detail": "A verification code has been sent to your email."}
    if is_local_recovery_environment():
        result["_dev_code"] = code
    return result


@router.post("/recovery-code/email/verify")
async def verify_email_recovery(
    body: RecoveryOtpIn,
    response: Response,
    db: AsyncSession = Depends(get_db),  # noqa: B008
    user_id: str = Depends(get_current_user_id),
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    record = await db.scalar(
        select(RecoveryKey).where(RecoveryKey.user_id == user_id).with_for_update()
    )
    now = datetime.now(UTC).replace(tzinfo=None)
    token = await db.scalar(
        select(OtpToken).where(
            OtpToken.identifier == f"recovery:{user_id}",
            OtpToken.used.is_(False),
            OtpToken.expires_at > now,
        ).order_by(OtpToken.created_at.desc()).limit(1).with_for_update()
    )
    if not record or not token:
        raise HTTPException(status_code=400, detail="Verification code expired or not found.")
    token.attempts += 1
    if not verify_secret(body.code, token.code_hash):
        if token.attempts >= settings.otp_max_attempts:
            token.used = True
        await db.commit()
        raise HTTPException(status_code=400, detail="Incorrect or expired verification code.")
    try:
        recovery_code = decrypt_recovery_code(user_id, record.encrypted_key)
    except RecoveryEscrowUnavailable as exc:
        raise HTTPException(status_code=503, detail="Email recovery is not configured.") from exc
    except InvalidTag as exc:
        raise HTTPException(
            status_code=500, detail="Recovery backup could not be decrypted."
        ) from exc
    token.used = True
    db.add(AuditLog(
        actor_type="user", actor_id=user_id, action="email_recovery_verified",
        object_type="recovery_key", object_id=user_id,
    ))
    await db.commit()
    return {"recovery_code": recovery_code}


@router.put("/recovery-code/backup")
async def backup_recovery_code(
    body: RecoveryBackupIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict[str, bool]:
    if not body.consent:
        raise HTTPException(status_code=400, detail="Explicit consent is required to enable email recovery.")

    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if not user.email:
        raise HTTPException(status_code=400, detail="Add and verify an email address before enabling email recovery.")

    try:
        encrypted_key = encrypt_recovery_code(user_id, body.recovery_code)
    except RecoveryEscrowUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail="Email recovery is not configured on this server.",
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="That recovery code is not valid.") from exc

    now = datetime.now(UTC).replace(tzinfo=None)
    record = await db.scalar(
        select(RecoveryKey).where(RecoveryKey.user_id == user_id).with_for_update()
    )
    if record:
        record.encrypted_key = encrypted_key
        record.consented_at = now
        record.consent_version = "recovery-email-v1"
    else:
        record = RecoveryKey(
            user_id=user_id,
            encrypted_key=encrypted_key,
            consented_at=now,
            consent_version="recovery-email-v1",
        )
        db.add(record)

    await db.execute(
        update(OtpToken).where(OtpToken.identifier == f"recovery:{user_id}").values(used=True)
    )
    db.add(AuditLog(
        actor_type="user",
        actor_id=user_id,
        action="recovery_code_backup_enabled",
        object_type="recovery_key",
        object_id=user_id,
    ))
    await db.commit()
    return {"enabled": True}


@router.delete("/recovery-code/backup", status_code=204)
async def delete_recovery_backup(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> Response:
    record = await db.scalar(select(RecoveryKey).where(RecoveryKey.user_id == user_id))
    if record:
        await db.delete(record)
        await db.execute(
            update(OtpToken).where(OtpToken.identifier == f"recovery:{user_id}").values(used=True)
        )
        db.add(AuditLog(
            actor_type="user",
            actor_id=user_id,
            action="recovery_code_backup_revoked",
            object_type="recovery_key",
            object_id=user_id,
        ))
        await db.commit()
    return Response(status_code=204)


@router.post("/recovery-code/send")
async def send_recovery_code(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict[str, Any]:
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if not user.email:
        raise HTTPException(status_code=400, detail="Add and verify an email address before requesting recovery.")

    record = await db.scalar(
        select(RecoveryKey).where(RecoveryKey.user_id == user_id).with_for_update()
    )
    if not record:
        raise HTTPException(
            status_code=404,
            detail="No email recovery backup exists. Enable it from a device where your names are unlocked.",
        )

    now = datetime.now(UTC).replace(tzinfo=None)
    if record.last_sent_at:
        retry_after = 60 - int((now - record.last_sent_at).total_seconds())
        if retry_after > 0:
            raise HTTPException(
                status_code=429,
                detail={
                    "code": "RECOVERY_REQUEST_THROTTLED",
                    "message": "Please wait before requesting another recovery code.",
                    "retry_after_seconds": retry_after,
                },
            )

    try:
        recovery_code = decrypt_recovery_code(user_id, record.encrypted_key)
    except RecoveryEscrowUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail="Email recovery is not configured on this server.",
        ) from exc
    except InvalidTag as exc:
        raise HTTPException(
            status_code=500,
            detail="The recovery backup could not be decrypted. Contact Pockiva support.",
        ) from exc

    if settings.app_env == "local":
        record.last_sent_at = now
        db.add(AuditLog(
            actor_type="user",
            actor_id=user_id,
            action="recovery_code_requested",
            object_type="recovery_key",
            object_id=user_id,
        ))
        await db.commit()
        return {
            "sent": False,
            "detail": "Development recovery code generated.",
            "_dev_recovery_code": recovery_code,
        }

    from app.workers.notifications import send_recovery_code_email

    if not send_recovery_code_email(user.email, recovery_code):
        raise HTTPException(status_code=503, detail="Could not send the recovery email. Try again later.")

    record.last_sent_at = now
    db.add(AuditLog(
        actor_type="user",
        actor_id=user_id,
        action="recovery_code_requested",
        object_type="recovery_key",
        object_id=user_id,
    ))
    await db.commit()
    return {"sent": True, "detail": "Recovery code sent to your email address."}


@router.get("/me", response_model=schemas.UserOut)
async def get_me(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> schemas.UserOut:
    user = await db.get(User, user_id)
    if not user:
        return JSONResponse(status_code=404, content={"error": {"code": "NOT_FOUND", "message": "User not found."}})
    return schemas.UserOut.model_validate(user)


@router.patch("/me", response_model=schemas.UserOut)
async def patch_me(
    body: schemas.UserPatchIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> schemas.UserOut:
    user = await db.get(User, user_id)
    if not user:
        return JSONResponse(status_code=404, content={"error": {"code": "NOT_FOUND", "message": "User not found."}})
    if body.display_name is not None:
        user.display_name = body.display_name.strip() or None
    new_currency = body.base_currency or body.currency
    if new_currency is not None and new_currency != user.base_currency:
        has_ledger_entries = await db.scalar(
            select(LedgerEntry.id).where(LedgerEntry.user_id == user_id).limit(1)
        )
        has_accounted_amounts = await db.scalar(
            select(Account.id).where(
                Account.user_id == user_id,
                or_(
                    Account.plan_cents != 0,
                    Account.goal_cents != 0,
                    Account.balance_cents != 0,
                    Account.funded_cents != 0,
                    Account.spent_cents != 0,
                ),
            ).limit(1)
        )
        has_loans = await db.scalar(select(Loan.id).where(Loan.user_id == user_id).limit(1))
        has_bills = await db.scalar(select(Bill.id).where(Bill.user_id == user_id).limit(1))
        if has_ledger_entries or has_accounted_amounts or has_loans or has_bills:
            raise HTTPException(
                status_code=409,
                detail="Base currency cannot change while financial records exist. "
                "Pockiva does not convert existing amounts.",
            )
        user.base_currency = new_currency
        user.currency = new_currency
    elif body.currency is not None:
        user.currency = body.currency
        user.base_currency = body.currency
    if body.country is not None:
        user.country = body.country
    if body.locale is not None:
        user.locale = body.locale
    if body.timezone is not None:
        user.timezone = body.timezone
    await db.commit()
    return schemas.UserOut.model_validate(user)


@router.get("/me/export")
async def export_me(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> JSONResponse:
    """Export all user data as JSON. Always available on every plan."""
    user = await db.get(User, user_id)
    accounts = (await db.scalars(select(Account).where(Account.user_id == user_id))).all()
    entries = (await db.scalars(select(LedgerEntry).where(LedgerEntry.user_id == user_id))).all()

    data = {
        "exported_at": datetime.now(UTC).isoformat(),
        "schema_version": 2,
        "user": {
            "id": user.id,
            "country": user.country,
            "locale": user.locale,
            "currency": user.currency,
            "base_currency": user.base_currency,
            "currency_minor_unit_digits": get_currency_precision(user.base_currency),
            "timezone": user.timezone,
            "plan_tier": user.plan_tier,
            "created_at": user.created_at.isoformat(),
        },
        "accounts": [
            {
                "id": a.id,
                "kind": a.kind,
                "group_code": a.group_code,
                "name_enc": a.name_enc.hex() if a.name_enc else None,
                "color": a.color,
                "icon": a.icon,
                "sort_order": a.sort_order,
                "plan_cents": a.plan_cents,
                "balance_cents": a.balance_cents,
                "funded_cents": a.funded_cents,
                "spent_cents": a.spent_cents,
                "lock_until": str(a.lock_until) if a.lock_until else None,
            }
            for a in accounts
        ],
        "ledger_entries": [
            {
                "id": e.id,
                "kind": e.kind,
                "from_account_id": e.from_account_id,
                "to_account_id": e.to_account_id,
                "amount_cents": e.amount_cents,
                "note_enc": e.note_enc.hex() if e.note_enc else None,
                "created_at": e.created_at.isoformat(),
            }
            for e in entries
        ],
    }
    return JSONResponse(content=data, headers={"Content-Disposition": "attachment; filename=pockiva-export.json"})


@router.delete("/me", status_code=204)
async def delete_me(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> Response:
    """Immediately remove the user's account and associated personal data."""
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    if user:
        identifiers = [value for value in (user.email, user.phone_e164) if value]
        identifiers.append(f"recovery:{user_id}")
        await db.execute(delete(OtpToken).where(OtpToken.identifier.in_(identifiers)))
        await db.execute(delete(LedgerEntry).where(LedgerEntry.user_id == user_id))
        await db.execute(delete(Loan).where(Loan.user_id == user_id))
        await db.execute(delete(Bill).where(Bill.user_id == user_id))
        await db.execute(delete(Goal).where(Goal.user_id == user_id))
        await db.execute(delete(RoutineStep).where(RoutineStep.user_id == user_id))
        await db.execute(delete(Payment).where(Payment.user_id == user_id))
        await db.execute(delete(Subscription).where(Subscription.user_id == user_id))
        await db.execute(delete(Consent).where(Consent.user_id == user_id))
        await db.execute(delete(RecoveryKey).where(RecoveryKey.user_id == user_id))
        await db.execute(delete(NotificationPref).where(NotificationPref.user_id == user_id))
        await db.execute(delete(InAppNotification).where(InAppNotification.user_id == user_id))
        await db.execute(delete(RefreshToken).where(RefreshToken.user_id == user_id))
        await db.execute(delete(TemplateApplication).where(TemplateApplication.user_id == user_id))
        await db.execute(delete(LoanCreation).where(LoanCreation.user_id == user_id))
        await db.execute(delete(Account).where(Account.user_id == user_id))
        await db.execute(delete(Device).where(Device.user_id == user_id))
        await db.delete(user)
        await db.commit()
    return Response(status_code=204)


@router.delete("/reset-account", status_code=200)
async def reset_account(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    """Clear user-created money data while retaining identity and billing history."""
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    user.loan_creation_epoch += 1
    await db.execute(
        update(LoanCreation).where(LoanCreation.user_id == user_id).values(result=None)
    )
    await db.execute(delete(LedgerEntry).where(LedgerEntry.user_id == user_id))
    await db.execute(delete(Loan).where(Loan.user_id == user_id))
    await db.execute(delete(Bill).where(Bill.user_id == user_id))
    await db.execute(delete(Goal).where(Goal.user_id == user_id))
    await db.execute(delete(RoutineStep).where(RoutineStep.user_id == user_id))
    await db.execute(delete(Account).where(Account.user_id == user_id))
    await db.execute(delete(Consent).where(Consent.user_id == user_id))
    await db.execute(delete(InAppNotification).where(InAppNotification.user_id == user_id))
    await db.execute(delete(TemplateApplication).where(TemplateApplication.user_id == user_id))

    db.add(Account(id=str(uuid.uuid4()), user_id=user_id, kind="wallet"))
    db.add(Account(id=str(uuid.uuid4()), user_id=user_id, kind="savings"))
    db.add(AuditLog(
        actor_type="user",
        actor_id=user_id,
        action="user_clear_data",
        object_type="user",
        object_id=user_id,
    ))
    await db.commit()
    return {"reset": True, "account_retained": True, "subscription_retained": True}


# ---------------------------------------------------------------------------
# Envelope bulk actions
# ---------------------------------------------------------------------------

@router.post("/envelopes/clear-all", status_code=200)
async def clear_all_envelopes(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    """Zero out all envelope balances, releasing funds back to wallet."""
    from app.modules.ledger_api.service import get_wallet, post_entry
    wallet = await get_wallet(db, user_id)
    envelopes = (await db.scalars(
        select(Account).where(
            Account.user_id == user_id,
            Account.kind == "envelope",
            Account.archived_at.is_(None),
        )
    )).all()
    released = 0
    for i, env in enumerate(envelopes):
        if env.balance_cents > 0:
            await post_entry(db, user_id, "release", env.id, wallet.id, env.balance_cents, f"clear-all:{user_id}:{i}")
            released += env.balance_cents
    await db.commit()
    await db.refresh(wallet)
    return {"released_cents": released, "wallet_cents": wallet.balance_cents}


@router.delete("/envelopes/delete-all", status_code=200)
async def delete_all_envelopes(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    """Release all envelope balances to wallet then delete all envelopes."""
    from app.modules.ledger_api.service import get_wallet, post_entry
    wallet = await get_wallet(db, user_id)
    envelopes = (await db.scalars(
        select(Account).where(
            Account.user_id == user_id,
            Account.kind == "envelope",
        )
    )).all()
    released = 0
    for i, env in enumerate(envelopes):
        if env.balance_cents > 0:
            await post_entry(db, user_id, "release", env.id, wallet.id, env.balance_cents, f"delete-all:{user_id}:{i}")
            released += env.balance_cents
    await db.flush()
    await db.execute(delete(Account).where(Account.user_id == user_id, Account.kind == "envelope"))
    await db.commit()
    await db.refresh(wallet)
    return {"deleted": len(envelopes), "released_cents": released, "wallet_cents": wallet.balance_cents}
