from __future__ import annotations

import hashlib
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import Enum, cast, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.entitlements import get_entitlements
from app.core.errors import not_found, plan_limit_reached
from app.core.models import Account, TemplateApplication, User
from app.core.security import get_current_user_id
from app.modules.envelopes import schemas
from app.modules.ledger_api.service import (
    NotFound,
    current_period_month,
    get_wallet,
    is_savings_goal_envelope,
    post_entry,
)

router = APIRouter(prefix="/envelopes", tags=["envelopes"])

ENVELOPE_KIND = cast(Account.kind, Enum("wallet", "savings", "envelope", name="account_kind"))

STARTER_GROUPS = {
    "rent": "essentials",
    "groceries": "essentials",
    "transport": "essentials",
    "utilities": "essentials",
    "lifestyle": "personal",
    "debt": "debt",
    "emergency": "goals",
}


@router.post("/apply-starter-template")
async def apply_starter_template(
    body: schemas.StarterTemplateApplyIn,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=120),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    user_id: str = Depends(get_current_user_id),
) -> dict:
    """Apply a reviewed template atomically; existing targets are not changed."""
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    if not user:
        raise not_found("User not found.")
    request_hash = hashlib.sha256(body.model_dump_json().encode()).hexdigest()
    previous = await db.scalar(select(TemplateApplication).where(
        TemplateApplication.user_id == user_id,
        TemplateApplication.idempotency_key == idempotency_key,
    ))
    if previous:
        if previous.request_hash != request_hash:
            raise HTTPException(
                status_code=409,
                detail="This request key was already used for a different template.",
            )
        result = {k: v for k, v in previous.result.items() if k != "created_presets"}
        return {**result, "replayed": True}

    prior_results = (await db.scalars(
        select(TemplateApplication.result).where(TemplateApplication.user_id == user_id)
    )).all()
    used_presets = {
        preset for result in prior_results for preset in result.get("created_presets", [])
    }
    custom_spending_count = sum(
        1 for item in body.items
        if item.existing_id is None
        and (item.preset is None or item.preset in used_presets)
        and (STARTER_GROUPS[item.preset] if item.preset else item.group_code) != "goals"
    )
    limit = get_entitlements(user.plan_tier).max_envelopes
    if custom_spending_count and limit is not None:
        current_count = await db.scalar(select(func.count()).select_from(Account).where(
            Account.user_id == user_id,
            ENVELOPE_KIND == "envelope",
            Account.archived_at.is_(None),
            or_(Account.group_code.is_(None), Account.group_code != "goals"),
        ))
        if (current_count or 0) + custom_spending_count > limit:
            raise plan_limit_reached(
                f"Your current access allows {limit} spending envelopes. "
                "Each Starter preset can be created once outside this limit; "
                "additional and custom envelopes count toward it."
            )

    wallet = await get_wallet(db, user_id)
    target_ids = [item.existing_id for item in body.items if item.existing_id]
    account_ids = sorted([wallet.id, *target_ids])
    locked_accounts = (await db.scalars(
        select(Account).where(Account.user_id == user_id, Account.id.in_(account_ids))
        .order_by(Account.id).with_for_update()
    )).all()
    accounts = {account.id: account for account in locked_accounts}
    for item in body.items:
        if item.existing_id:
            account = accounts.get(item.existing_id)
            if (
                not account or account.kind != "envelope" or account.archived_at is not None
                or account.name_enc != bytes.fromhex(item.expected_name_enc or "")
            ):
                raise HTTPException(
                    status_code=409,
                    detail="An envelope changed. Refresh the preview and try again.",
                )

    total = sum(item.amount_cents for item in body.items)
    if body.assign_funds and total > accounts[wallet.id].balance_cents:
        raise HTTPException(
            status_code=409,
            detail="Ready to Assign changed or is too low. Refresh and review the amounts.",
        )

    batch_id = str(uuid.uuid4())
    result = {
        "created_count": sum(1 for item in body.items if not item.existing_id),
        "matched_count": len(target_ids),
        "assigned_cents": total if body.assign_funds else 0,
    }
    db.add(TemplateApplication(
        id=batch_id, user_id=user_id, idempotency_key=idempotency_key,
        request_hash=request_hash,
        result={**result, "created_presets": [
            item.preset for item in body.items if item.preset and not item.existing_id
        ]},
    ))
    try:
        await db.flush()
        for index, item in enumerate(body.items):
            if item.existing_id:
                target = accounts[item.existing_id]
            else:
                target = Account(
                    id=str(uuid.uuid4()), user_id=user_id, kind="envelope",
                    name_enc=bytes.fromhex(item.name_enc or ""),
                    group_code=STARTER_GROUPS[item.preset] if item.preset else item.group_code,
                    color=item.color, icon=item.icon, sort_order=index,
                    plan_cents=item.amount_cents,
                )
                db.add(target)
                await db.flush()
            if body.assign_funds and item.amount_cents:
                await post_entry(
                    db, user_id, "allocate", wallet.id, target.id, item.amount_cents,
                    f"starter-template:{batch_id}:{index}",
                )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="The template could not be applied. Refresh and try again."
        ) from exc
    return {**result, "replayed": False}


@router.get("", response_model=list[schemas.EnvelopeOut])
async def list_envelopes(
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> list[schemas.EnvelopeOut]:
    rows = (await db.scalars(
        select(Account)
        .where(Account.user_id == user_id, ENVELOPE_KIND == "envelope", Account.archived_at.is_(None))
        .order_by(Account.sort_order)
    )).all()
    period_month = await _period_for_user(db, user_id)
    return [_to_out(r, period_month) for r in rows]


@router.post("/apply-template", response_model=list[schemas.EnvelopeOut], status_code=201)
async def apply_template(
    body: schemas.TemplateApplyIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> list[schemas.EnvelopeOut]:
    """Create multiple envelopes from a template in one request."""
    # Archive any existing envelopes first if replace=True
    if body.replace_existing:
        existing_ids = (await db.scalars(
            select(Account.id).where(
                Account.user_id == user_id,
                ENVELOPE_KIND == "envelope",
                Account.archived_at.is_(None),
            )
        )).all()
        referenced_goal = None
        if existing_ids:
            referenced_goal = await db.scalar(
                select(Account.id).where(
                    Account.rollover_target_id.in_(existing_ids),
                    Account.archived_at.is_(None),
                ).limit(1)
            )
        if referenced_goal:
            raise HTTPException(
                status_code=409,
                detail={"code": "ROLLOVER_TARGET_IN_USE", "message": "Update or remove monthly rollover choices before replacing these envelopes."},
            )
        from datetime import UTC, datetime
        existing = (await db.scalars(
            select(Account).where(Account.user_id == user_id, ENVELOPE_KIND == "envelope", Account.archived_at.is_(None))
        )).all()
        for acc in existing:
            acc.archived_at = datetime.now(UTC)

    created = []
    for i, item in enumerate(body.envelopes):
        name_bytes = bytes.fromhex(item.name_enc) if item.name_enc else None
        acc = Account(
            id=str(uuid.uuid4()),
            user_id=user_id,
            kind="envelope",
            group_code=item.group_code,
            name_enc=name_bytes,
            color=item.color,
            icon=item.icon,
            sort_order=item.sort_order if item.sort_order is not None else i,
            plan_cents=item.plan_cents,
            goal_cents=0,
        )
        db.add(acc)
        created.append(acc)

    await db.commit()
    for acc in created:
        await db.refresh(acc)
    period_month = await _period_for_user(db, user_id)
    return [_to_out(a, period_month) for a in created]


@router.post("", response_model=schemas.EnvelopeOut, status_code=201)
async def create_envelope(
    body: schemas.EnvelopeCreateIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> schemas.EnvelopeOut:
    user = await db.get(User, user_id)
    ent = get_entitlements(user.plan_tier if user else "free")

    if ent.max_envelopes is not None and body.group_code != "goals":
        count = len((await db.scalars(
            select(Account).where(
                Account.user_id == user_id,
                ENVELOPE_KIND == "envelope",
                Account.archived_at.is_(None),
                or_(Account.group_code.is_(None), Account.group_code != "goals"),
            )
        )).all())
        if count >= ent.max_envelopes:
            raise plan_limit_reached(
                f"Your current access allows {ent.max_envelopes} spending envelopes. "
                "Choose a package to increase this limit."
            )

    name_bytes = bytes.fromhex(body.name_enc) if body.name_enc else None
    acc = Account(
        id=str(uuid.uuid4()),
        user_id=user_id,
        kind="envelope",
        group_code=body.group_code,
        name_enc=name_bytes,
        color="#D64545" if body.group_code == "debt" else body.color,
        icon=body.icon,
        sort_order=body.sort_order,
        plan_cents=body.plan_cents,
        goal_cents=body.goal_cents,
    )
    db.add(acc)
    await db.commit()
    await db.refresh(acc)
    return _to_out(acc, current_period_month(user.timezone if user else "Africa/Nairobi"))


@router.patch("/{envelope_id}", response_model=schemas.EnvelopeOut)
async def patch_envelope(
    envelope_id: str,
    body: schemas.EnvelopePatchIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> schemas.EnvelopeOut:
    acc = await db.scalar(
        select(Account).where(Account.id == envelope_id, Account.user_id == user_id, ENVELOPE_KIND == "envelope")
    )
    if not acc:
        raise not_found("Envelope not found.")

    next_group_code = body.group_code if body.group_code is not None else acc.group_code
    next_goal_cents = body.goal_cents if body.goal_cents is not None else acc.goal_cents
    next_rollover_mode = body.rollover_mode or acc.rollover_mode
    next_target_id = (
        body.rollover_target_id
        if "rollover_target_id" in body.model_fields_set
        else acc.rollover_target_id
    )

    if next_rollover_mode == "savings_goal":
        if next_group_code in {"goals", "emergency"} or next_goal_cents > 0:
            raise HTTPException(
                status_code=400,
                detail={"code": "VALIDATION_ERROR", "message": "Savings-goal envelopes cannot sweep their balances."},
            )
        if not next_target_id:
            raise HTTPException(
                status_code=400,
                detail={"code": "VALIDATION_ERROR", "message": "Choose a savings-goal envelope for the monthly sweep."},
            )
        target = await db.scalar(
            select(Account).where(
                Account.id == next_target_id,
                Account.user_id == user_id,
                ENVELOPE_KIND == "envelope",
                Account.archived_at.is_(None),
            )
        )
        if not target or target.id == acc.id or not is_savings_goal_envelope(target):
            raise HTTPException(
                status_code=400,
                detail={"code": "VALIDATION_ERROR", "message": "The rollover target must be an active savings-goal envelope you own."},
            )
    else:
        next_target_id = None

    if body.group_code is not None and not (
        next_group_code in {"goals", "emergency"} or next_goal_cents > 0
    ):
        referenced = await db.scalar(
            select(Account.id).where(
                Account.rollover_target_id == acc.id,
                Account.archived_at.is_(None),
            ).limit(1)
        )
        if referenced:
            raise HTTPException(
                status_code=409,
                detail={"code": "ROLLOVER_TARGET_IN_USE", "message": "Choose a new rollover target before changing this savings goal's group."},
            )

    if body.name_enc is not None:
        acc.name_enc = bytes.fromhex(body.name_enc)
    if body.group_code is not None:
        acc.group_code = body.group_code
        if body.group_code == "debt":
            acc.color = "#D64545"
    if body.color is not None:
        acc.color = body.color
    if body.icon is not None:
        acc.icon = body.icon
    if body.plan_cents is not None:
        acc.plan_cents = body.plan_cents
    if body.goal_cents is not None:
        acc.goal_cents = body.goal_cents
    if body.sort_order is not None:
        acc.sort_order = body.sort_order
    acc.rollover_mode = next_rollover_mode
    acc.rollover_target_id = next_target_id
    if acc.group_code == "debt":
        acc.color = "#D64545"

    await db.commit()
    await db.refresh(acc)
    period_month = await _period_for_user(db, user_id)
    return _to_out(acc, period_month)


@router.delete("/{envelope_id}", status_code=200)
async def delete_envelope(
    envelope_id: str,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    """Archive the envelope and return its balance to the wallet."""
    from datetime import UTC, datetime
    acc = await db.scalar(
        select(Account).where(Account.id == envelope_id, Account.user_id == user_id, ENVELOPE_KIND == "envelope", Account.archived_at.is_(None))
    )
    if not acc:
        raise not_found("Envelope not found.")

    rollover_source = await db.scalar(
        select(Account.id).where(
            Account.rollover_target_id == acc.id,
            Account.archived_at.is_(None),
        ).limit(1)
    )
    if rollover_source:
        raise HTTPException(
            status_code=409,
            detail={"code": "ROLLOVER_TARGET_IN_USE", "message": "Choose a new rollover target before deleting this savings goal."},
        )

    wallet = await get_wallet(db, user_id)
    returned = 0

    if acc.balance_cents > 0:
        returned = acc.balance_cents
        key = idempotency_key or str(uuid.uuid4())
        await post_entry(db, user_id, "release", acc.id, wallet.id, acc.balance_cents, key)

    acc.archived_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(wallet)
    return {"returned_cents": returned, "wallet": {"balance_cents": wallet.balance_cents}}


@router.post("/reorder", status_code=200)
async def reorder_envelopes(
    body: schemas.ReorderIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    rows = (await db.scalars(
        select(Account).where(Account.id.in_(body.ordered_ids), Account.user_id == user_id)
    )).all()
    acc_map = {a.id: a for a in rows}
    for i, eid in enumerate(body.ordered_ids):
        if eid in acc_map:
            acc_map[eid].sort_order = i
    await db.commit()
    return {"ok": True}


async def _period_for_user(db: AsyncSession, user_id: str) -> str:
    user = await db.get(User, user_id)
    return current_period_month(user.timezone if user else "Africa/Nairobi")


def _to_out(a: Account, period_month: str) -> schemas.EnvelopeOut:
    current_period = a.period_month == period_month
    return schemas.EnvelopeOut(
        id=a.id,
        kind=a.kind,
        group_code=a.group_code,
        name_enc=a.name_enc.hex() if a.name_enc else None,
        color=a.color,
        icon=a.icon,
        sort_order=a.sort_order,
        plan_cents=a.plan_cents,
        goal_cents=a.goal_cents,
        balance_cents=a.balance_cents,
        funded_cents=a.funded_cents if current_period else 0,
        spent_cents=a.spent_cents if current_period else 0,
        rollover_mode=a.rollover_mode,
        rollover_target_id=a.rollover_target_id,
        lock_until=str(a.lock_until) if a.lock_until else None,
        archived_at=a.archived_at.isoformat() if a.archived_at else None,
    )
