from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.core.models import AdminMember, Account, AuditLog, Device, InAppNotification, LedgerEntry, Payment, Subscription, User
from app.core.security import get_current_admin_user_id, require_admin_roles
from app.modules.auth import schemas as auth_schemas
from app.modules.auth import service as auth_service

router = APIRouter(tags=["admin"])

ADMIN_ROLE_CAPABILITIES = {
    "super_admin": ["overview", "users", "billing", "audit", "team", "notifications"],
    "support_admin": ["overview", "users", "audit", "notifications"],
    "finance_admin": ["overview", "billing"],
    "compliance_admin": ["overview", "audit"],
}


class GrantIn(BaseModel):
    user_id: str
    days: int = 31
    reason: str


class SuspendIn(BaseModel):
    reason: str


class AdminInviteIn(BaseModel):
    email: str
    role: Literal["support_admin", "finance_admin", "compliance_admin"]

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if "@" not in normalized or "." not in normalized.rsplit("@", 1)[-1]:
            raise ValueError("Enter a valid email address.")
        return normalized


class AdminRoleUpdateIn(BaseModel):
    role: Literal["support_admin", "finance_admin", "compliance_admin"]


class AdminNotificationIn(BaseModel):
    audience: Literal["all", "user"]
    user_id: str | None = None
    title: str = Field(min_length=1, max_length=120)
    message: str = Field(min_length=1, max_length=1000)

    @field_validator("title", "message")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field cannot be blank.")
        return value.strip()


def _role_for_email(email: str) -> str | None:
    if email.strip().lower() == settings.super_admin_email.strip().lower():
        return "super_admin"
    return None


async def _ensure_super_admin(db: AsyncSession) -> AdminMember:
    email = settings.super_admin_email.strip().lower()
    member = await db.scalar(select(AdminMember).where(AdminMember.email == email))
    if member:
        member.role = "super_admin"
        member.status = "active"
        return member

    user = await db.scalar(select(User).where(func.lower(User.email) == email))
    member = AdminMember(
        email=email,
        role="super_admin",
        status="active",
        user_id=user.id if user else None,
    )
    db.add(member)
    await db.flush()
    return member


@router.post("/auth/otp/request", status_code=202)
async def request_admin_otp(
    body: auth_schemas.OtpRequestIn,
    db: AsyncSession = Depends(get_db),
) -> dict:
    email = body.identifier
    if "@" not in email:
        raise HTTPException(status_code=422, detail="Admin sign-in requires an email address.")

    member = await db.scalar(select(AdminMember).where(AdminMember.email == email))
    if _role_for_email(email) == "super_admin":
        member = await _ensure_super_admin(db)
    if not member or member.status == "revoked":
        raise HTTPException(status_code=403, detail="This email has no active admin invitation.")

    code = await auth_service.request_otp(db, email)
    result: dict[str, str] = {"detail": "If this email is authorised, a verification code has been sent."}
    if settings.app_env == "local":
        result["_dev_code"] = code
    return result


@router.post("/auth/otp/verify", response_model=auth_schemas.TokenOut)
async def verify_admin_otp(
    body: auth_schemas.OtpVerifyIn,
    db: AsyncSession = Depends(get_db),
) -> auth_schemas.TokenOut:
    email = body.identifier
    member = await db.scalar(select(AdminMember).where(AdminMember.email == email))
    if _role_for_email(email) == "super_admin":
        member = await _ensure_super_admin(db)
    if not member or member.status == "revoked":
        raise HTTPException(status_code=403, detail="This email has no active admin invitation.")

    access_token, refresh_token = await auth_service.verify_otp(db, email, body.code)
    from app.core.security import decode_access_token
    member.user_id = decode_access_token(access_token)
    member.status = "active"
    db.add(AuditLog(
        actor_type="admin",
        actor_id=member.user_id,
        action="admin_sign_in",
        object_type="admin",
        object_id=member.id,
    ))
    await db.commit()
    return auth_schemas.TokenOut(access_token=access_token, refresh_token=refresh_token)


@router.get("/auth/me")
async def admin_me(
    actor_id: str = Depends(get_current_admin_user_id),
    db: AsyncSession = Depends(get_db),
) -> dict:
    member = await db.scalar(
        select(AdminMember).where(AdminMember.user_id == actor_id, AdminMember.status == "active")
    )
    if not member:
        raise HTTPException(status_code=403, detail="Admin access required.")
    user = await db.get(User, actor_id)
    return {
        "id": actor_id,
        "email": member.email,
        "display_name": user.display_name if user else None,
        "role": member.role,
        "role_label": member.role.replace("_", " ").title(),
        "capabilities": ADMIN_ROLE_CAPABILITIES[member.role],
    }

# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------

@router.get("/metrics")
async def admin_metrics(
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(get_current_admin_user_id),
) -> dict:
    now = datetime.now(UTC).replace(tzinfo=None)
    thirty_days_ago = now - timedelta(days=30)
    this_week_start = now - timedelta(days=7)

    active_subs = (await db.scalars(
        select(Subscription).where(Subscription.status.in_(["active", "trialing"]))
    )).all()
    trialing = [s for s in active_subs if s.status == "trialing"]
    paying   = [s for s in active_subs if s.status == "active"]

    paid_payments = (await db.scalars(
        select(Payment).where(
            Payment.status == "paid",
            Payment.created_at >= thirty_days_ago,
        )
    )).all()
    mrr_cents = sum(
        p.amount_cents if "monthly" in p.purpose else p.amount_cents // 12
        for p in paid_payments
    )

    churned = (await db.scalars(
        select(Subscription).where(
            Subscription.status == "canceled",
            Subscription.created_at >= thirty_days_ago,
        )
    )).all()

    total_users = await db.scalar(
        select(func.count(User.id)).where(User.deleted_at.is_(None))
    )
    new_this_week = await db.scalar(
        select(func.count(User.id)).where(
            User.deleted_at.is_(None),
            User.created_at >= this_week_start,
        )
    )

    return {
        "total_users": total_users,
        "new_this_week": new_this_week,
        "active_paying": len(paying),
        "trialing": len(trialing),
        "churned_30d": len(churned),
        "mrr_cents": mrr_cents,
    }


# ---------------------------------------------------------------------------
# Users — specific routes MUST come before /users/{user_id}
# ---------------------------------------------------------------------------

@router.get("/users")
async def list_users(
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("support_admin")),
    limit: int = 100,
    offset: int = 0,
    q: str | None = None,
) -> dict:
    """List all users with counts. Never returns envelope names, notes or balances."""
    statement = select(User).where(User.deleted_at.is_(None))
    count_statement = select(func.count(User.id)).where(User.deleted_at.is_(None))
    if q and q.strip():
        term = f"%{q.strip().lower()}%"
        search_filter = or_(
            func.lower(User.id).like(term),
            func.lower(func.coalesce(User.display_name, "")).like(term),
            func.lower(func.coalesce(User.email, "")).like(term),
            func.lower(func.coalesce(User.phone_e164, "")).like(term),
        )
        statement = statement.where(search_filter)
        count_statement = count_statement.where(search_filter)

    users = (await db.scalars(
        statement
        .order_by(User.created_at.desc())
        .limit(limit).offset(offset)
    )).all()

    total = await db.scalar(count_statement)

    rows = []
    for u in users:
        envelope_count = await db.scalar(
            select(func.count(Account.id))
            .where(Account.user_id == u.id, Account.kind == "envelope")
        )
        device_count = await db.scalar(
            select(func.count(Device.id)).where(Device.user_id == u.id)
        )
        entry_count = await db.scalar(
            select(func.count(LedgerEntry.id)).where(LedgerEntry.user_id == u.id)
        )
        sub = await db.scalar(
            select(Subscription)
            .where(Subscription.user_id == u.id)
            .order_by(Subscription.created_at.desc())
        )
        if u.suspended_at:
            status = "suspended"
        elif sub and sub.status == "trialing":
            status = "trial"
        elif sub and sub.status == "active":
            status = "active"
        else:
            status = "active"

        rows.append({
            "id": u.id,
            "display_name": u.display_name,
            "email": u.email,
            "phone_e164": u.phone_e164,
            "plan_tier": u.plan_tier,
            "status": status,
            "created_at": u.created_at.isoformat(),
            "suspended_at": u.suspended_at.isoformat() if u.suspended_at else None,
            "envelope_count": envelope_count or 0,
            "device_count": device_count or 0,
            "entry_count": entry_count or 0,
        })

    return {"items": rows, "total": total}


@router.get("/users/by-email/{email}")
async def find_user_by_email(
    email: str,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("support_admin")),
) -> dict:
    user = await db.scalar(select(User).where(User.email == email.lower().strip()))
    if not user:
        raise HTTPException(status_code=404, detail="No user found with that email.")
    _audit(db, actor_id, "admin_lookup_by_email", "user", user.id)
    await db.commit()
    return {
        "id": user.id,
        "email": user.email,
        "display_name": user.display_name,
        "plan_tier": user.plan_tier,
        "created_at": user.created_at.isoformat(),
    }


@router.post("/users/{user_id}/suspend")
async def suspend_user(
    user_id: str,
    body: SuspendIn,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("support_admin")),
) -> dict:
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.suspended_at = datetime.now(UTC).replace(tzinfo=None)
    _audit(db, actor_id, "admin_suspend_user", "user", user_id, note=body.reason)
    await db.commit()
    return {"ok": True}


@router.post("/users/{user_id}/reactivate")
async def reactivate_user(
    user_id: str,
    body: SuspendIn,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("support_admin")),
) -> dict:
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.suspended_at = None
    _audit(db, actor_id, "admin_reactivate_user", "user", user_id, note=body.reason)
    await db.commit()
    return {"ok": True}


@router.get("/users/{user_id}")
async def admin_get_user(
    user_id: str,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("support_admin")),
) -> dict:
    """Look up a user by id. Never returns envelope names or notes."""
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    sub = await db.scalar(
        select(Subscription)
        .where(Subscription.user_id == user_id)
        .order_by(Subscription.created_at.desc())
    )
    _audit(db, actor_id, "admin_view_user", "user", user_id)
    await db.commit()
    return {
        "id": user.id,
        "phone_e164": user.phone_e164,
        "email": user.email,
        "display_name": user.display_name,
        "plan_tier": user.plan_tier,
        "locale": user.locale,
        "created_at": user.created_at.isoformat(),
        "deleted_at": user.deleted_at.isoformat() if user.deleted_at else None,
        "subscription": {
            "tier": sub.tier,
            "status": sub.status,
            "current_period_end": sub.current_period_end.isoformat() if sub and sub.current_period_end else None,
        } if sub else None,
    }


# ---------------------------------------------------------------------------
# Billing / grants
# ---------------------------------------------------------------------------

@router.post("/notifications", status_code=201)
async def publish_notification(
    body: AdminNotificationIn,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("support_admin")),
) -> dict:
    if body.audience == "user":
        if not body.user_id:
            raise HTTPException(status_code=422, detail="Choose a user for an individual notification.")
        recipient_ids = await db.scalars(
            select(User.id).where(User.id == body.user_id, User.deleted_at.is_(None))
        )
        recipient_ids = recipient_ids.all()
        if not recipient_ids:
            raise HTTPException(status_code=404, detail="User not found.")
    else:
        recipient_ids = (await db.scalars(
            select(User.id).where(User.deleted_at.is_(None))
        )).all()

    notifications = [
        InAppNotification(
            user_id=recipient_id,
            title=body.title,
            message=body.message,
            created_by=actor_id,
        )
        for recipient_id in recipient_ids
    ]
    db.add_all(notifications)
    _audit(
        db,
        actor_id,
        "admin_notification_published",
        "notification",
        body.user_id or "broadcast",
        note=f"audience={body.audience}; recipients={len(notifications)}",
    )
    await db.commit()
    return {"sent_count": len(notifications), "audience": body.audience}


@router.post("/grant-free-month")
async def grant_free_month(
    body: GrantIn,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("finance_admin")),
) -> dict:
    sub = await db.scalar(
        select(Subscription)
        .where(Subscription.user_id == body.user_id)
        .order_by(Subscription.created_at.desc())
    )
    now = datetime.now(UTC).replace(tzinfo=None)
    if sub:
        base = max(sub.current_period_end or now, now)
        sub.current_period_end = base + timedelta(days=body.days)
        sub.status = "active"
    else:
        db.add(Subscription(
            id=str(uuid.uuid4()),
            user_id=body.user_id,
            tier="plus",
            billing="monthly",
            status="active",
            current_period_end=now + timedelta(days=body.days),
        ))
        user = await db.get(User, body.user_id)
        if user:
            user.plan_tier = "plus"

    _audit(db, actor_id, "admin_grant_free_month", "user", body.user_id, note=body.reason)
    await db.commit()
    return {"ok": True, "days_granted": body.days}


# ---------------------------------------------------------------------------
# Audit log
# ---------------------------------------------------------------------------

@router.get("/audit-log")
async def get_audit_log(
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("support_admin", "compliance_admin")),
) -> dict:
    rows = (await db.scalars(
        select(AuditLog).order_by(AuditLog.at.desc()).limit(limit)
    )).all()
    return {
        "items": [
            {
                "id": r.id,
                "actor_type": r.actor_type,
                "actor_id": r.actor_id,
                "action": r.action,
                "object_type": r.object_type,
                "object_id": r.object_id,
                "note": r.note,
                "at": r.at.isoformat(),
            }
            for r in rows
        ]
    }


# ---------------------------------------------------------------------------
# Admin team
# ---------------------------------------------------------------------------

@router.get("/admins")
async def list_admins(
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("super_admin")),
) -> dict:
    members = (await db.scalars(
        select(AdminMember).order_by(AdminMember.created_at.desc())
    )).all()
    return {
        "items": [
            {
                "id": member.id,
                "email": member.email,
                "role": member.role,
                "status": member.status,
                "created_at": member.created_at.isoformat(),
            }
            for member in members
        ]
    }


@router.post("/admins", status_code=201)
async def invite_admin(
    body: AdminInviteIn,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("super_admin")),
) -> dict:
    if _role_for_email(body.email) == "super_admin":
        raise HTTPException(status_code=409, detail="The super-admin account cannot be invited or reassigned.")

    member = await db.scalar(select(AdminMember).where(AdminMember.email == body.email))
    if member and member.status != "revoked":
        raise HTTPException(status_code=409, detail="This email already has an admin invitation.")
    if member:
        member.status = "invited"
        member.role = body.role
        member.invited_by = actor_id
    else:
        member = AdminMember(
            email=body.email,
            role=body.role,
            status="invited",
            invited_by=actor_id,
        )
        db.add(member)
        await db.flush()

    _audit(db, actor_id, "admin_invited", "admin", member.id, note=body.role)
    await db.commit()
    return {
        "id": member.id,
        "email": member.email,
        "role": member.role,
        "status": member.status,
    }


@router.patch("/admins/{admin_id}")
async def update_admin_role(
    admin_id: str,
    body: AdminRoleUpdateIn,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("super_admin")),
) -> dict:
    member = await db.get(AdminMember, admin_id)
    if not member:
        raise HTTPException(status_code=404, detail="Admin invitation not found.")
    if member.role == "super_admin":
        raise HTTPException(status_code=403, detail="The super-admin role cannot be changed.")

    old_role = member.role
    member.role = body.role
    _audit(db, actor_id, "admin_role_changed", "admin", member.id, note=f"{old_role} -> {body.role}")
    await db.commit()
    return {"id": member.id, "email": member.email, "role": member.role, "status": member.status}


@router.delete("/admins/{admin_id}", status_code=200)
async def revoke_admin(
    admin_id: str,
    db: AsyncSession = Depends(get_db),
    actor_id: str = Depends(require_admin_roles("super_admin")),
) -> dict:
    member = await db.get(AdminMember, admin_id)
    if not member:
        raise HTTPException(status_code=404, detail="Admin invitation not found.")
    if member.role == "super_admin":
        raise HTTPException(status_code=403, detail="The super-admin account cannot be revoked.")
    if member.user_id == actor_id:
        raise HTTPException(status_code=409, detail="You cannot revoke your own admin access.")
    member.status = "revoked"
    _audit(db, actor_id, "admin_revoked", "admin", member.id)
    await db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _audit(
    db: AsyncSession,
    actor_id: str,
    action: str,
    object_type: str,
    object_id: str,
    note: str | None = None,
) -> None:
    db.add(AuditLog(
        actor_type="admin",
        actor_id=actor_id,
        action=action,
        object_type=object_type,
        object_id=object_id,
        note=note,
    ))
