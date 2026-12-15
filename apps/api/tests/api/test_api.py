"""API integration tests — auth, envelopes, ledger, savings, loans."""

from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.db import get_db
from app.core.models import Account, LedgerEntry, LoanCreation, OtpToken
from app.main import app
from app.modules.auth import service as auth_service

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _key() -> str:
    return str(uuid.uuid4())


@pytest.mark.asyncio
async def test_ledger_cursor_keeps_entries_with_identical_timestamps(
    client: AsyncClient, db_session: AsyncSession,
) -> None:
    token = await _register_and_login(client, f"ledger-pages-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    user_id = (await client.get("/api/v1/auth/me", headers=auth)).json()["id"]
    wallet = await db_session.scalar(select(Account).where(
        Account.user_id == user_id, Account.kind == "wallet",
    ))
    assert wallet is not None
    timestamp = datetime(2026, 1, 1)
    entries = [
        LedgerEntry(
            id=_key(), user_id=user_id, kind="deposit", to_account_id=wallet.id,
            amount_cents=100, idempotency_key=_key(),
            created_at=timestamp if index < 2 else timestamp - timedelta(seconds=1),
        )
        for index in range(3)
    ]
    db_session.add_all(entries)
    await db_session.commit()
    await db_session.execute(
        text("UPDATE ledger_entries SET created_at = :created WHERE id = :id"),
        {"created": "2026-01-01 00:00:00", "id": entries[0].id},
    )
    await db_session.commit()
    seen = []
    cursor = None
    for _ in range(4):
        params: dict[str, int | str] = {"limit": 1}
        if cursor:
            params["cursor"] = cursor
        response = await client.get("/api/v1/ledger", headers=auth, params=params)
        assert response.status_code == 200
        result = response.json()
        seen.extend(item["id"] for item in result["items"])
        cursor = result["next_cursor"]
        if not cursor:
            break
    assert len(seen) == 3
    assert set(seen) == {entry.id for entry in entries}
    assert (await client.get("/api/v1/ledger", headers=auth, params={"limit": 0})).status_code == 422
    assert (await client.get(
        "/api/v1/ledger", headers=auth, params={"cursor": "not-a-date"},
    )).status_code == 422
    legacy = await client.get(
        "/api/v1/ledger", headers=auth, params={"cursor": timestamp.isoformat()},
    )
    assert legacy.status_code == 200
    assert [item["id"] for item in legacy.json()["items"]] == [entries[2].id]


@pytest.mark.asyncio
async def test_starter_template_merges_and_assigns_atomically(client: AsyncClient) -> None:
    token = await _register_and_login(client, f"template-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    existing_name = "ab" * 28
    existing = await client.post(
        "/api/v1/envelopes", headers=auth,
        json={"name_enc": existing_name, "group_code": "essentials", "plan_cents": 4000},
    )
    assert existing.status_code == 201
    existing_id = existing.json()["id"]
    deposited = await client.post(
        "/api/v1/ledger/deposit", headers={**auth, "Idempotency-Key": _key()},
        json={"amount_cents": 8000},
    )
    assert deposited.status_code == 200
    key = _key()
    body = {"assign_funds": True, "items": [
        {"preset": "groceries", "existing_id": existing_id,
         "expected_name_enc": existing_name, "amount_cents": 3000},
        {"preset": "rent", "name_enc": "cd" * 28, "amount_cents": 5000},
    ]}
    headers = {**auth, "Idempotency-Key": key}
    applied = await client.post(
        "/api/v1/envelopes/apply-starter-template", headers=headers, json=body
    )
    assert applied.status_code == 200, applied.text
    assert applied.json() == {
        "created_count": 1, "matched_count": 1, "assigned_cents": 8000, "replayed": False,
    }
    replay = await client.post(
        "/api/v1/envelopes/apply-starter-template", headers=headers, json=body
    )
    assert replay.status_code == 200 and replay.json()["replayed"] is True
    listing = (await client.get("/api/v1/envelopes", headers=auth)).json()
    assert len(listing) == 2
    matched = next(item for item in listing if item["id"] == existing_id)
    assert matched["balance_cents"] == 3000
    assert matched["plan_cents"] == 4000
    assert (await client.get("/api/v1/summary", headers=auth)).json()["wallet_cents"] == 0

    conflict = await client.post(
        "/api/v1/envelopes/apply-starter-template", headers=headers,
        json={"assign_funds": False, "items": body["items"]},
    )
    assert conflict.status_code == 409


@pytest.mark.asyncio
async def test_starter_template_draft_and_insufficient_funds(client: AsyncClient) -> None:
    token = await _register_and_login(client, f"template-draft-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}", "Idempotency-Key": _key()}
    item = {"preset": "rent", "name_enc": "ab" * 28, "amount_cents": 12345}
    rejected = await client.post(
        "/api/v1/envelopes/apply-starter-template", headers=auth,
        json={"assign_funds": True, "items": [item]},
    )
    assert rejected.status_code == 409
    assert (await client.get("/api/v1/envelopes", headers=auth)).json() == []
    draft = await client.post(
        "/api/v1/envelopes/apply-starter-template", headers=auth,
        json={"assign_funds": False, "items": [item]},
    )
    assert draft.status_code == 200 and draft.json()["assigned_cents"] == 0
    created = (await client.get("/api/v1/envelopes", headers=auth)).json()[0]
    assert created["plan_cents"] == 12345 and created["balance_cents"] == 0


@pytest.mark.asyncio
async def test_starter_template_rejects_stale_and_over_limit(client: AsyncClient) -> None:
    token = await _register_and_login(client, f"template-limit-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    preset_items = [
        {"preset": preset, "name_enc": "ab" * 28, "amount_cents": 0}
        for preset in ("rent", "groceries", "transport", "utilities", "lifestyle", "debt")
    ]
    applied = await client.post(
        "/api/v1/envelopes/apply-starter-template", headers={**auth, "Idempotency-Key": _key()},
        json={"assign_funds": False, "items": preset_items},
    )
    assert applied.status_code == 200
    listing = (await client.get("/api/v1/envelopes", headers=auth)).json()
    assert len(listing) == 6
    custom = await client.post(
        "/api/v1/envelopes/apply-starter-template", headers={**auth, "Idempotency-Key": _key()},
        json={"assign_funds": False, "items": [
            {"name_enc": "ef" * 28, "group_code": "personal", "amount_cents": 0},
        ]},
    )
    assert custom.status_code == 403
    repeated_preset = await client.post(
        "/api/v1/envelopes/apply-starter-template",
        headers={**auth, "Idempotency-Key": _key()},
        json={"assign_funds": False, "items": [
            {"preset": "rent", "name_enc": "ef" * 28, "amount_cents": 0},
        ]},
    )
    assert repeated_preset.status_code == 403
    stale = await client.post(
        "/api/v1/envelopes/apply-starter-template", headers={**auth, "Idempotency-Key": _key()},
        json={"assign_funds": False, "items": [
            {"preset": "rent", "existing_id": listing[0]["id"],
             "expected_name_enc": "cd" * 28, "amount_cents": 0},
        ]},
    )
    assert stale.status_code == 409
    assert len((await client.get("/api/v1/envelopes", headers=auth)).json()) == 6


@pytest.mark.asyncio
async def test_starter_template_rejects_another_users_envelope(client: AsyncClient) -> None:
    owner = await _register_and_login(client, f"template-owner-{_key()}@example.com")
    other = await _register_and_login(client, f"template-other-{_key()}@example.com")
    name = "ab" * 28
    created = await client.post(
        "/api/v1/envelopes",
        headers={"Authorization": f"Bearer {owner}"},
        json={"name_enc": name, "plan_cents": 100},
    )
    result = await client.post(
        "/api/v1/envelopes/apply-starter-template",
        headers={"Authorization": f"Bearer {other}", "Idempotency-Key": _key()},
        json={"assign_funds": False, "items": [
            {"preset": "rent", "existing_id": created.json()["id"],
             "expected_name_enc": name, "amount_cents": 100},
        ]},
    )
    assert result.status_code == 409
    assert (await client.get(
        "/api/v1/envelopes", headers={"Authorization": f"Bearer {other}"},
    )).json() == []


async def _register_and_login(client: AsyncClient, identifier: str = "+254700000001") -> str:
    """Returns a valid access token."""
    r = await client.post("/api/v1/auth/otp/request", json={"identifier": identifier})
    assert r.status_code == 202
    code = r.json()["_dev_code"]

    r = await client.post("/api/v1/auth/otp/verify", json={"identifier": identifier, "code": code})
    assert r.status_code == 200
    return r.json()["access_token"]


async def _admin_login(client: AsyncClient, email: str) -> str:
    requested = await client.post("/admin/v1/auth/otp/request", json={"identifier": email})
    assert requested.status_code == 202
    verified = await client.post(
        "/admin/v1/auth/otp/verify",
        json={"identifier": email, "code": requested.json()["_dev_code"]},
    )
    assert verified.status_code == 200
    return verified.json()["access_token"]


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_otp_flow(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000002")
    assert token

    r = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    assert r.json()["phone_e164"] == "+254700000002"
    assert r.json()["base_currency"] == "KES"
    assert r.json()["currency"] == "KES"
    assert r.json()["timezone"] == "Africa/Nairobi"


@pytest.mark.asyncio
async def test_profile_localization_and_currency_change_guard(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000003")
    auth = {"Authorization": f"Bearer {token}"}

    updated = await client.patch(
        "/api/v1/auth/me",
        headers=auth,
        json={
            "country": "US",
            "locale": "en-US",
            "currency": "USD",
            "timezone": "America/New_York",
        },
    )
    assert updated.status_code == 200, updated.json()
    assert updated.json()["country"] == "US"
    assert updated.json()["locale"] == "en-US"
    assert updated.json()["base_currency"] == "USD"
    assert updated.json()["currency"] == "USD"
    assert updated.json()["currency_minor_unit_digits"] == 2
    assert updated.json()["timezone"] == "America/New_York"
    summary = await client.get("/api/v1/summary", headers=auth)
    assert summary.json()["currency"] == "USD"

    invalid_currency = await client.patch(
        "/api/v1/auth/me",
        headers=auth,
        json={"base_currency": "ZZZ"},
    )
    assert invalid_currency.status_code == 422

    created = await client.post(
        "/api/v1/auth/setup-plan",
        headers=auth,
        json={"encrypted_names": ["00"], "monthly_budget_cents": 100},
    )
    assert created.status_code == 201

    rejected = await client.patch(
        "/api/v1/auth/me",
        headers=auth,
        json={"base_currency": "KES"},
    )
    assert rejected.status_code == 409
    assert "does not convert existing amounts" in rejected.json()["detail"]

    exported = await client.get("/api/v1/auth/me/export", headers=auth)
    assert exported.status_code == 200
    assert exported.json()["schema_version"] == 2
    assert exported.json()["user"]["base_currency"] == "USD"
    assert exported.json()["user"]["currency_minor_unit_digits"] == 2
    assert exported.json()["user"]["timezone"] == "America/New_York"


@pytest.mark.asyncio
async def test_email_otp_flow(client: AsyncClient) -> None:
    identifier = "amina@example.com"
    initial = await client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": " Amina@Example.com "},
    )
    assert initial.status_code == 202
    resend = await client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": " AMINA@example.com "},
    )
    assert resend.status_code == 202

    verification = await client.post(
        "/api/v1/auth/otp/verify",
        json={"identifier": " AMINA@EXAMPLE.COM ", "code": f" {resend.json()['_dev_code']} "},
    )
    assert verification.status_code == 200

    response = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {verification.json()['access_token']}"},
    )
    assert response.status_code == 200
    assert response.json()["email"] == "amina@example.com"


@pytest.mark.asyncio
@pytest.mark.parametrize("identifier", ["auth-intent@example.test", "+263771234567"])
async def test_otp_sign_in_does_not_create_an_account(client: AsyncClient, identifier: str) -> None:
    async def verify(intent: str):
        requested = await client.post("/api/v1/auth/otp/request", json={"identifier": identifier})
        assert requested.status_code == 202
        return await client.post(
            "/api/v1/auth/otp/verify",
            json={"identifier": identifier, "code": requested.json()["_dev_code"], "intent": intent},
        )

    requested = await client.post("/api/v1/auth/otp/request", json={"identifier": identifier})
    code = requested.json()["_dev_code"]
    wrong_code = "000001" if code == "000000" else "000000"
    wrong = await client.post(
        "/api/v1/auth/otp/verify",
        json={"identifier": identifier, "code": wrong_code, "intent": "sign_in"},
    )
    assert wrong.status_code == 400
    assert wrong.json()["detail"]["code"] == "VALIDATION_ERROR"
    missing_after_verification = await client.post(
        "/api/v1/auth/otp/verify",
        json={"identifier": identifier, "code": code, "intent": "sign_in"},
    )
    assert missing_after_verification.status_code == 404
    reused = await client.post(
        "/api/v1/auth/otp/verify",
        json={"identifier": identifier, "code": code, "intent": "sign_in"},
    )
    assert reused.status_code == 400

    missing = await verify("sign_in")
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "ACCOUNT_NOT_FOUND"

    created = await verify("sign_up")
    assert created.status_code == 200
    existing = await verify("sign_up")
    assert existing.status_code == 409
    assert existing.json()["detail"]["code"] == "ACCOUNT_EXISTS"
    signed_in = await verify("sign_in")
    assert signed_in.status_code == 200

    deleted = await client.delete(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {signed_in.json()['access_token']}"},
    )
    assert deleted.status_code == 204
    after_deletion = await verify("sign_in")
    assert after_deletion.status_code == 404
    assert after_deletion.json()["detail"]["code"] == "ACCOUNT_NOT_FOUND"


@pytest.mark.asyncio
@pytest.mark.parametrize("identifier", ["early-signin@example.test", "+263771234568"])
async def test_sign_in_request_requires_existing_account(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, identifier: str,
) -> None:
    deliveries: list[str] = []
    with monkeypatch.context() as patch:
        patch.setattr(auth_service.settings, "app_env", "production")
        patch.setattr(auth_service, "send_otp_email", lambda identifier, code: deliveries.append(identifier))
        patch.setattr(auth_service, "send_otp_sms", lambda identifier, code: deliveries.append(identifier))
        missing = await client.post(
            "/api/v1/auth/otp/request", json={"identifier": identifier, "intent": "sign_in"},
        )
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "ACCOUNT_NOT_FOUND"
    assert deliveries == []
    assert await db_session.scalar(
        select(func.count()).select_from(OtpToken).where(OtpToken.identifier == identifier)
    ) == 0

    signup = await client.post(
        "/api/v1/auth/otp/request", json={"identifier": identifier, "intent": "sign_up"},
    )
    created = await client.post("/api/v1/auth/otp/verify", json={
        "identifier": identifier, "code": signup.json()["_dev_code"], "intent": "sign_up",
    })
    assert created.status_code == 200
    signin = await client.post(
        "/api/v1/auth/otp/request", json={"identifier": identifier, "intent": "sign_in"},
    )
    assert signin.status_code == 202
    deleted = await client.delete(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {created.json()['access_token']}"},
    )
    assert deleted.status_code == 204
    stale_code = await client.post("/api/v1/auth/otp/verify", json={
        "identifier": identifier, "code": signin.json()["_dev_code"], "intent": "sign_in",
    })
    assert stale_code.status_code == 400
    deleted_signin = await client.post(
        "/api/v1/auth/otp/request", json={"identifier": identifier, "intent": "sign_in"},
    )
    assert deleted_signin.status_code == 404
    assert deleted_signin.json()["detail"]["code"] == "ACCOUNT_NOT_FOUND"


@pytest.mark.asyncio
@pytest.mark.parametrize("ring_fence", [False, True])
async def test_tracking_existing_loan_does_not_create_money(
    client: AsyncClient, ring_fence: bool,
) -> None:
    token = await _register_and_login(client, f"loan-tracking-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    deposit = await client.post(
        "/api/v1/ledger/deposit",
        headers={**auth, "Idempotency-Key": _key()},
        json={"amount_cents": 300_000},
    )
    assert deposit.status_code == 200
    before = (await client.get("/api/v1/summary", headers=auth)).json()
    before_entries = (await client.get("/api/v1/ledger", headers=auth)).json()
    created = await client.post(
        "/api/v1/loans",
        headers={**auth, "Idempotency-Key": _key()},
        json={
            "borrowed_cents": 100_000,
            "total_repay_cents": 110_000,
            "owed_cents": 80_000,
            "record_received": False,
            "ring_fence": ring_fence,
            "monthly_cents": 10_000,
            "annual_interest_rate_bps": 0,
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["owed_cents"] == 80_000
    after = (await client.get("/api/v1/summary", headers=auth)).json()
    assert after["bank_balance_cents"] == before["bank_balance_cents"] == 300_000
    assert after["wallet_cents"] == before["wallet_cents"] == 300_000
    assert after["total_owed_cents"] == 80_000
    assert after["net_position_cents"] == 220_000
    assert after["monthly_income_cents"] == before["monthly_income_cents"]
    assert (await client.get("/api/v1/ledger", headers=auth)).json() == before_entries
    loans = (await client.get("/api/v1/loans", headers=auth)).json()
    assert [(loan["borrowed_cents"], loan["total_repay_cents"], loan["owed_cents"])
            for loan in loans] == [(100_000, 110_000, 80_000)]
    plan = await client.post(
        "/api/v1/loans/payoff-plan", headers=auth,
        json={"strategy": "snowball", "extra_payment_cents": 0},
    )
    assert plan.status_code == 200
    assert plan.json()["total_payments_cents"] == 80_000


@pytest.mark.asyncio
@pytest.mark.parametrize("record_received", [False, True])
async def test_loan_creation_retry_is_idempotent(client: AsyncClient, record_received: bool) -> None:
    token = await _register_and_login(client, f"loan-retry-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}", "Idempotency-Key": _key()}
    body = {
        "borrowed_cents": 10_000, "total_repay_cents": 12_000,
        "record_received": record_received, "ring_fence": False,
    }

    first = await client.post("/api/v1/loans", headers=auth, json=body)
    replay = await client.post("/api/v1/loans", headers=auth, json=body)
    assert first.status_code == replay.status_code == 201
    assert replay.json() == first.json()
    assert len((await client.get("/api/v1/loans", headers=auth)).json()) == 1
    assert (await client.get("/api/v1/summary", headers=auth)).json()["wallet_cents"] == (
        10_000 if record_received else 0
    )
    conflict = await client.post(
        "/api/v1/loans", headers=auth, json={**body, "borrowed_cents": 9_000},
    )
    assert conflict.status_code == 409


@pytest.mark.asyncio
async def test_concurrent_loan_creation_retries_create_one_loan(
    client: AsyncClient, db_session: AsyncSession,
) -> None:
    token = await _register_and_login(client, f"loan-concurrent-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}", "Idempotency-Key": _key()}
    body = {"borrowed_cents": 10_000, "total_repay_cents": 12_000, "record_received": True}
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    original = app.dependency_overrides[get_db]

    async def separate_session():
        async with factory() as session:
            yield session

    app.dependency_overrides[get_db] = separate_session
    try:
        responses = await asyncio.gather(*[
            client.post("/api/v1/loans", headers=auth, json=body) for _ in range(2)
        ])
    finally:
        app.dependency_overrides[get_db] = original
    assert [response.status_code for response in responses] == [201, 201]
    assert responses[0].json() == responses[1].json()
    assert len((await client.get("/api/v1/loans", headers=auth)).json()) == 1


@pytest.mark.asyncio
async def test_cancel_pending_loan_prevents_late_creation_and_preserves_saved_loan(
    client: AsyncClient,
) -> None:
    token = await _register_and_login(client, f"loan-cancel-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    body = {"borrowed_cents": 10_000, "total_repay_cents": 12_000, "record_received": False}
    cancelled_key = _key()
    cancelled = await client.post(
        "/api/v1/loans/cancel-pending", headers=auth,
        json={"idempotency_key": cancelled_key},
    )
    assert cancelled.json() == {"saved": False}
    late = await client.post(
        "/api/v1/loans", headers={**auth, "Idempotency-Key": cancelled_key}, json=body,
    )
    assert late.status_code == 409
    assert late.json()["detail"]["code"] == "loan_request_invalidated"
    saved_key = _key()
    assert (await client.post(
        "/api/v1/loans", headers={**auth, "Idempotency-Key": saved_key}, json=body,
    )).status_code == 201
    confirmed = await client.post(
        "/api/v1/loans/cancel-pending", headers=auth,
        json={"idempotency_key": saved_key},
    )
    assert confirmed.json() == {"saved": True}
    assert len((await client.get("/api/v1/loans", headers=auth)).json()) == 1


@pytest.mark.asyncio
async def test_loan_retry_is_scoped_and_invalidated_by_reset(
    client: AsyncClient, db_session: AsyncSession,
) -> None:
    first_token = await _register_and_login(client, f"loan-owner-{_key()}@example.com")
    second_token = await _register_and_login(client, f"loan-other-{_key()}@example.com")
    key = _key()
    first_auth = {"Authorization": f"Bearer {first_token}"}
    second_auth = {"Authorization": f"Bearer {second_token}"}
    epoch = (await client.get("/api/v1/loans/creation-epoch", headers=first_auth)).json()["epoch"]
    first_headers = {**first_auth, "Idempotency-Key": key, "Loan-Creation-Epoch": str(epoch)}
    body = {"borrowed_cents": 10_000, "total_repay_cents": 12_000, "record_received": False}
    first = await client.post("/api/v1/loans", headers=first_headers, json=body)
    other = await client.post(
        "/api/v1/loans", headers={**second_auth, "Idempotency-Key": key}, json=body,
    )
    assert first.status_code == other.status_code == 201
    assert first.json()["loan_id"] != other.json()["loan_id"]

    assert (await client.delete("/api/v1/auth/reset-account", headers=first_auth)).status_code == 200
    replay = await client.post("/api/v1/loans", headers=first_headers, json=body)
    assert replay.status_code == 409
    assert replay.json()["detail"]["code"] == "loan_request_invalidated"
    unsent = await client.post(
        "/api/v1/loans", headers={**first_headers, "Idempotency-Key": _key()}, json=body,
    )
    assert unsent.status_code == 409
    assert (await client.get("/api/v1/loans", headers=first_auth)).json() == []
    assert len((await client.get("/api/v1/loans", headers=second_auth)).json()) == 1
    tombstones = (await db_session.scalars(
        select(LoanCreation).where(LoanCreation.idempotency_key == key)
    )).all()
    assert sorted(item.result is None for item in tombstones) == [False, True]


@pytest.mark.asyncio
async def test_loan_receipt_compatibility_and_outstanding_validation(client: AsyncClient) -> None:
    token = await _register_and_login(client, f"loan-received-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    body = {"borrowed_cents": 10_000, "total_repay_cents": 12_000, "ring_fence": False}
    invalid = await client.post(
        "/api/v1/loans", headers=auth, json={**body, "owed_cents": 12_001},
    )
    assert invalid.status_code == 422
    assert (await client.get("/api/v1/loans", headers=auth)).json() == []
    created = await client.post("/api/v1/loans", headers=auth, json=body)
    assert created.status_code == 201
    assert created.json()["owed_cents"] == 12_000
    summary = (await client.get("/api/v1/summary", headers=auth)).json()
    assert summary["wallet_cents"] == 10_000
    assert summary["bank_balance_cents"] == 10_000
    fenced = await client.post(
        "/api/v1/loans", headers=auth, json={**body, "ring_fence": True},
    )
    assert fenced.status_code == 201
    assert fenced.json()["wallet_cents"] == 10_000
    assert fenced.json()["envelope_balance_cents"] == 10_000
    assert (await client.get("/api/v1/summary", headers=auth)).json()["bank_balance_cents"] == 20_000


@pytest.mark.asyncio
async def test_loan_terms_and_payoff_plan(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000008")
    headers = {"Authorization": f"Bearer {token}"}

    created = await client.post(
        "/api/v1/loans",
        headers=headers,
        json={
            "borrowed_cents": 10_000,
            "total_repay_cents": 10_000,
            "monthly_cents": 1_000,
            "ring_fence": False,
        },
    )
    assert created.status_code == 201, created.json()

    listed = await client.get("/api/v1/loans", headers=headers)
    assert listed.status_code == 200
    loan = listed.json()[0]
    assert loan["monthly_cents"] == 1_000
    assert loan["annual_interest_rate_bps"] is None

    missing_rate = await client.post(
        "/api/v1/loans/payoff-plan",
        headers=headers,
        json={"strategy": "avalanche", "extra_payment_cents": 1_000},
    )
    assert missing_rate.status_code == 422
    assert "Enter an APR" in missing_rate.json()["detail"]

    updated = await client.patch(
        f"/api/v1/loans/{loan['id']}/terms",
        headers=headers,
        json={"monthly_cents": 1_500, "annual_interest_rate_bps": 600},
    )
    assert updated.status_code == 200
    assert updated.json()["monthly_cents"] == 1_500
    assert updated.json()["annual_interest_rate_bps"] == 600

    plan = await client.post(
        "/api/v1/loans/payoff-plan",
        headers=headers,
        json={"strategy": "avalanche", "extra_payment_cents": 1_000},
    )
    assert plan.status_code == 200, plan.json()
    assert plan.json()["months"] > 0
    assert plan.json()["total_interest_cents"] > 0
    assert plan.json()["total_payments_cents"] == (
        10_000 + plan.json()["total_interest_cents"]
    )
    assert plan.json()["payoff_order"] == [loan["id"]]
    assert len(plan.json()["projected_payoff_date"]) == 10


@pytest.mark.asyncio
async def test_email_recovery_requires_single_use_code(client: AsyncClient) -> None:
    import base64
    import os

    email = f"email-recovery-{_key()}@example.com"
    token = await _register_and_login(client, email)
    auth = {"Authorization": f"Bearer {token}"}
    key = base64.b64encode(os.urandom(32)).decode("ascii")
    saved = await client.put(
        "/api/v1/auth/recovery-code/backup",
        headers=auth,
        json={"recovery_code": key, "consent": True},
    )
    assert saved.status_code == 200
    requested = await client.post("/api/v1/auth/recovery-code/email/request", headers=auth)
    assert requested.status_code == 200
    code = requested.json()["_dev_code"]
    wrong_code = "000000" if code != "000000" else "000001"
    wrong = await client.post(
        "/api/v1/auth/recovery-code/email/verify", headers=auth, json={"code": wrong_code},
    )
    assert wrong.status_code == 400
    other_token = await _register_and_login(client, f"other-recovery-{_key()}@example.com")
    other = await client.post(
        "/api/v1/auth/recovery-code/email/verify",
        headers={"Authorization": f"Bearer {other_token}"},
        json={"code": code},
    )
    assert other.status_code == 400
    verified = await client.post(
        "/api/v1/auth/recovery-code/email/verify", headers=auth, json={"code": code},
    )
    assert verified.status_code == 200
    assert verified.json() == {"recovery_code": key}
    assert verified.headers["cache-control"] == "no-store"
    replay = await client.post(
        "/api/v1/auth/recovery-code/email/verify", headers=auth, json={"code": code},
    )
    assert replay.status_code == 400
    assert (await client.post(
        "/api/v1/auth/recovery-code/email/request", headers=auth,
    )).status_code == 429


@pytest.mark.asyncio
async def test_email_recovery_invalid_attempt_limit(client: AsyncClient) -> None:
    import base64
    import os

    token = await _register_and_login(client, f"recovery-attempts-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    saved = await client.put(
        "/api/v1/auth/recovery-code/backup", headers=auth,
        json={"recovery_code": base64.b64encode(os.urandom(32)).decode(), "consent": True},
    )
    assert saved.status_code == 200
    code = (await client.post(
        "/api/v1/auth/recovery-code/email/request", headers=auth,
    )).json()["_dev_code"]
    wrong = "000000" if code != "000000" else "000001"
    for _ in range(5):
        assert (await client.post(
            "/api/v1/auth/recovery-code/email/verify", headers=auth, json={"code": wrong},
        )).status_code == 400
    assert (await client.post(
        "/api/v1/auth/recovery-code/email/verify", headers=auth, json={"code": code},
    )).status_code == 400


@pytest.mark.asyncio
async def test_email_recovery_delivery_and_backup_change(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    import base64
    import os

    from app.core.config import settings
    from app.modules.auth import service

    email = f"recovery-delivery-{_key()}@example.com"
    monkeypatch.setattr(settings, "recovery_escrow_key", "recovery-test-key-" * 3)
    token = await _register_and_login(client, email)
    auth = {"Authorization": f"Bearer {token}"}
    key = base64.b64encode(os.urandom(32)).decode()
    assert (await client.put(
        "/api/v1/auth/recovery-code/backup",
        headers=auth, json={"recovery_code": key, "consent": True},
    )).status_code == 200
    delivered: list[tuple[str, str]] = []
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(service, "send_otp_email", lambda address, code: (
        delivered.append((address, code)) or True
    ))
    requested = await client.post("/api/v1/auth/recovery-code/email/request", headers=auth)
    assert requested.status_code == 200
    assert "_dev_code" not in requested.json()
    assert delivered[0][0] == email
    assert (await client.put(
        "/api/v1/auth/recovery-code/backup",
        headers=auth, json={"recovery_code": key, "consent": True},
    )).status_code == 200
    assert (await client.post(
        "/api/v1/auth/recovery-code/email/verify", headers=auth,
        json={"code": delivered[0][1]},
    )).status_code == 400


@pytest.mark.asyncio
async def test_recovery_code_backup_and_local_retrieval_are_rate_limited(
    client: AsyncClient,
    db_session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import base64
    import os

    from sqlalchemy import select

    from app.core.config import settings
    from app.core.models import RecoveryKey

    monkeypatch.setattr(settings, "app_env", "local")
    monkeypatch.setattr(settings, "recovery_escrow_key", "test-recovery-escrow-key-" * 2)
    token = await _register_and_login(client, f"recovery-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    profile = await client.get("/api/v1/auth/me", headers=auth)
    recovery_code = base64.b64encode(os.urandom(32)).decode("ascii")

    denied = await client.put(
        "/api/v1/auth/recovery-code/backup",
        json={"recovery_code": recovery_code, "consent": False},
        headers=auth,
    )
    assert denied.status_code == 400

    saved = await client.put(
        "/api/v1/auth/recovery-code/backup",
        json={"recovery_code": recovery_code, "consent": True},
        headers=auth,
    )
    assert saved.status_code == 200
    assert saved.json() == {"enabled": True}

    status = await client.get("/api/v1/auth/recovery-code/status", headers=auth)
    assert status.json() == {"enabled": True, "email_available": True}
    record = await db_session.scalar(
        select(RecoveryKey).where(RecoveryKey.user_id == profile.json()["id"])
    )
    assert record is not None
    assert recovery_code.encode("ascii") not in record.encrypted_key

    requested = await client.post("/api/v1/auth/recovery-code/send", headers=auth)
    assert requested.status_code == 200
    assert requested.json()["_dev_recovery_code"] == recovery_code
    throttled = await client.post("/api/v1/auth/recovery-code/send", headers=auth)
    assert throttled.status_code == 429

    removed = await client.delete("/api/v1/auth/recovery-code/backup", headers=auth)
    assert removed.status_code == 204
    status = await client.get("/api/v1/auth/recovery-code/status", headers=auth)
    assert status.json()["enabled"] is False


@pytest.mark.asyncio
async def test_production_recovery_request_sends_email_without_returning_code(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import base64
    import os

    import app.workers.notifications as notifications
    from app.core.config import settings

    monkeypatch.setattr(settings, "app_env", "local")
    identifier = f"recovery-prod-{_key()}@example.com"
    token = await _register_and_login(client, identifier)
    auth = {"Authorization": f"Bearer {token}"}
    recovery_code = base64.b64encode(os.urandom(32)).decode("ascii")
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "recovery_escrow_key", "production-recovery-secret-" * 2)
    saved = await client.put(
        "/api/v1/auth/recovery-code/backup",
        json={"recovery_code": recovery_code, "consent": True},
        headers=auth,
    )
    assert saved.status_code == 200

    delivered: list[tuple[str, str]] = []

    def fake_send(to_email: str, sent_code: str) -> bool:
        delivered.append((to_email, sent_code))
        return True

    monkeypatch.setattr(notifications, "send_recovery_code_email", fake_send)
    requested = await client.post("/api/v1/auth/recovery-code/send", headers=auth)

    assert requested.status_code == 200
    assert requested.json() == {"sent": True, "detail": "Recovery code sent to your email address."}
    assert "_dev_recovery_code" not in requested.json()
    assert delivered == [(identifier, recovery_code)]


@pytest.mark.asyncio
async def test_delete_account_removes_data_and_invalidates_access_token(
    client: AsyncClient,
    db_session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import base64
    import os
    from datetime import date

    from sqlalchemy import select

    from app.core.config import settings
    from app.core.models import Account, Bill, LedgerEntry, Payment, RecoveryKey, User

    monkeypatch.setattr(settings, "app_env", "local")
    monkeypatch.setattr(settings, "recovery_escrow_key", "test-delete-recovery-key-" * 2)
    identifier = f"delete-{_key()}@example.com"
    token = await _register_and_login(client, identifier)
    auth = {"Authorization": f"Bearer {token}"}
    profile = await client.get("/api/v1/auth/me", headers=auth)
    user_id = profile.json()["id"]
    backup = await client.put(
        "/api/v1/auth/recovery-code/backup",
        json={
            "recovery_code": base64.b64encode(os.urandom(32)).decode("ascii"),
            "consent": True,
        },
        headers=auth,
    )
    assert backup.status_code == 200
    db_session.add(Payment(
        user_id=user_id,
        provider="test",
        amount_cents=1_000,
        currency="KES",
        status="paid",
        purpose="subscription",
    ))
    db_session.add(Bill(
        user_id=user_id,
        name_enc=b"bill",
        amount_cents=1_000,
        due_date=date.today(),
        idempotency_key=_key(),
    ))
    await db_session.commit()
    deposited = await client.post(
        "/api/v1/ledger/deposit",
        json={"amount_cents": 10_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert deposited.status_code == 200

    deleted = await client.delete("/api/v1/auth/me", headers=auth)
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert (await client.get("/api/v1/auth/me", headers=auth)).status_code == 401

    assert await db_session.scalar(select(User.id).where(User.id == user_id)) is None
    assert await db_session.scalar(select(RecoveryKey.id).where(RecoveryKey.user_id == user_id)) is None
    assert await db_session.scalar(select(Payment.id).where(Payment.user_id == user_id)) is None
    assert await db_session.scalar(select(Bill.id).where(Bill.user_id == user_id)) is None
    accounts = await db_session.scalars(select(Account).where(Account.user_id == user_id))
    assert accounts.all() == []
    entries = await db_session.scalars(select(LedgerEntry).where(LedgerEntry.user_id == user_id))
    assert entries.all() == []


@pytest.mark.asyncio
async def test_clear_data_keeps_account_and_restores_empty_wallets(client: AsyncClient, db_session) -> None:
    from datetime import UTC, date, datetime

    from sqlalchemy import select

    from app.core.models import (
        Account,
        Bill,
        LedgerEntry,
        NotificationPref,
        RecoveryKey,
        Subscription,
        User,
    )

    token = await _register_and_login(client, f"clear-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    profile = await client.get("/api/v1/auth/me", headers=auth)
    user_id = profile.json()["id"]
    user = await db_session.get(User, user_id)
    assert user is not None
    user.display_name = "Amina"
    user.country = "GB"
    user.currency = "GBP"
    user.locale = "en-GB"
    user.plan_tier = "plus"
    db_session.add(Subscription(
        user_id=user_id,
        tier="plus",
        billing="monthly",
        status="active",
    ))
    db_session.add(RecoveryKey(
        user_id=user_id,
        encrypted_key=b"encrypted-recovery-key",
        consented_at=datetime.now(UTC),
        consent_version="v1",
    ))
    db_session.add(NotificationPref(
        user_id=user_id,
        channel="push",
        topic="budget_alerts",
        enabled=False,
    ))
    db_session.add(Bill(
        user_id=user_id,
        name_enc=b"bill",
        amount_cents=1_000,
        due_date=date.today(),
        idempotency_key=_key(),
    ))
    await db_session.commit()
    deposited = await client.post(
        "/api/v1/ledger/deposit",
        json={"amount_cents": 10_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert deposited.status_code == 200

    cleared = await client.delete("/api/v1/auth/reset-account", headers=auth)

    assert cleared.status_code == 200
    assert cleared.json()["account_retained"] is True
    assert (await client.get("/api/v1/auth/me", headers=auth)).status_code == 200
    retained_user = await db_session.get(User, user_id)
    assert retained_user is not None
    assert (
        retained_user.display_name,
        retained_user.country,
        retained_user.currency,
        retained_user.locale,
        retained_user.plan_tier,
    ) == ("Amina", "GB", "GBP", "en-GB", "plus")
    assert (await db_session.scalars(select(LedgerEntry).where(LedgerEntry.user_id == user_id))).all() == []
    kinds = await db_session.scalars(select(Account.kind).where(Account.user_id == user_id))
    assert sorted(kinds.all()) == ["savings", "wallet"]
    assert await db_session.scalar(
        select(Subscription.id).where(Subscription.user_id == user_id, Subscription.status == "active")
    ) is not None
    assert await db_session.scalar(select(Bill.id).where(Bill.user_id == user_id)) is None
    assert await db_session.scalar(select(RecoveryKey.id).where(RecoveryKey.user_id == user_id)) is not None
    retained_pref = await db_session.scalar(
        select(NotificationPref).where(NotificationPref.user_id == user_id)
    )
    assert retained_pref is not None and retained_pref.enabled is False


@pytest.mark.asyncio
async def test_setup_plan_creates_envelopes_without_posting_income(
    client: AsyncClient,
    db_session,
) -> None:
    from sqlalchemy import select

    from app.core.models import Account, LedgerEntry

    token = await _register_and_login(client, f"setup-plan-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    profile = await client.get("/api/v1/auth/me", headers=auth)
    user_id = profile.json()["id"]
    names = [f"Envelope {index}".encode().hex() for index in range(17)]

    response = await client.post(
        "/api/v1/auth/setup-plan",
        headers=auth,
        json={"encrypted_names": names, "monthly_budget_cents": 5_000_000, "template": "starter_50k"},
    )

    assert response.status_code == 201
    assert response.json() == {
        "created": True,
        "planned_monthly_budget_cents": 5_000_000,
        "envelopes_created": 17,
        "income_logged": False,
    }
    accounts = await db_session.scalars(
        select(Account).where(Account.user_id == user_id, Account.kind == "envelope")
    )
    envelopes = accounts.all()
    assert len(envelopes) == 17
    assert sum(account.plan_cents for account in envelopes) == 5_000_000
    entries = await db_session.scalars(select(LedgerEntry).where(LedgerEntry.user_id == user_id))
    assert entries.all() == []


@pytest.mark.asyncio
async def test_safe_to_spend_subtracts_only_uncovered_recorded_bills(client: AsyncClient) -> None:
    from datetime import date, timedelta

    token = await _register_and_login(client, f"safe-spend-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    empty_summary = await client.get("/api/v1/summary", headers=auth)
    assert empty_summary.status_code == 200
    assert empty_summary.json()["safe_to_spend_cents"] is None
    assert empty_summary.json()["upcoming_bills_count"] == 0

    names = [f"Envelope {index}".encode().hex() for index in range(17)]
    setup = await client.post(
        "/api/v1/auth/setup-plan",
        headers=auth,
        json={"encrypted_names": names, "monthly_budget_cents": 5_000_000, "template": "starter_50k"},
    )
    assert setup.status_code == 201
    envelopes_response = await client.get("/api/v1/envelopes", headers=auth)
    assert envelopes_response.status_code == 200
    envelope_id = envelopes_response.json()[0]["id"]

    deposited = await client.post(
        "/api/v1/ledger/deposit",
        json={"amount_cents": 10_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert deposited.status_code == 200
    allocated = await client.post(
        "/api/v1/ledger/allocate",
        json={"envelope_id": envelope_id, "amount_cents": 5_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert allocated.status_code == 200

    due_date = (date.today() + timedelta(days=5)).isoformat()
    bill_payload = {
        "name_enc": "Rent".encode().hex(),
        "amount_cents": 4_000,
        "due_date": due_date,
        "envelope_id": envelope_id,
    }
    idempotency_key = _key()
    first_bill = await client.post(
        "/api/v1/bills",
        json=bill_payload,
        headers={**auth, "Idempotency-Key": idempotency_key},
    )
    replayed_bill = await client.post(
        "/api/v1/bills",
        json=bill_payload,
        headers={**auth, "Idempotency-Key": idempotency_key},
    )
    second_bill = await client.post(
        "/api/v1/bills",
        json={**bill_payload, "due_date": (date.today() + timedelta(days=10)).isoformat()},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert first_bill.status_code == replayed_bill.status_code == second_bill.status_code == 201
    assert first_bill.json()["id"] == replayed_bill.json()["id"]

    summary = await client.get("/api/v1/summary", headers=auth)
    assert summary.status_code == 200
    assert summary.json()["wallet_cents"] == 5_000
    assert summary.json()["upcoming_bills_cents"] == 8_000
    assert summary.json()["bill_envelope_covered_cents"] == 5_000
    assert summary.json()["safe_to_spend_cents"] == 2_000
    assert summary.json()["upcoming_bills_count"] == 2

    paid = await client.patch(f"/api/v1/bills/{first_bill.json()['id']}/paid", headers=auth)
    assert paid.status_code == 200
    after_paid = await client.get("/api/v1/summary", headers=auth)
    assert after_paid.json()["safe_to_spend_cents"] == 5_000
    assert after_paid.json()["upcoming_bills_count"] == 1


@pytest.mark.asyncio
async def test_safe_to_spend_does_not_use_locked_envelope_funds_for_bill_coverage(
    client: AsyncClient,
    db_session,
) -> None:
    from datetime import date, timedelta

    from app.core.models import Account

    token = await _register_and_login(client, f"locked-bill-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    names = [f"Envelope {index}".encode().hex() for index in range(17)]
    setup = await client.post(
        "/api/v1/auth/setup-plan",
        headers=auth,
        json={"encrypted_names": names, "monthly_budget_cents": 5_000_000, "template": "starter_50k"},
    )
    assert setup.status_code == 201
    envelopes_response = await client.get("/api/v1/envelopes", headers=auth)
    envelope_id = envelopes_response.json()[0]["id"]
    deposited = await client.post(
        "/api/v1/ledger/deposit",
        json={"amount_cents": 10_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert deposited.status_code == 200
    allocated = await client.post(
        "/api/v1/ledger/allocate",
        json={"envelope_id": envelope_id, "amount_cents": 5_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert allocated.status_code == 200

    envelope = await db_session.get(Account, envelope_id)
    assert envelope is not None
    envelope.lock_until = date.today() + timedelta(days=60)
    await db_session.commit()
    bill = await client.post(
        "/api/v1/bills",
        json={
            "name_enc": "Locked goal bill".encode().hex(),
            "amount_cents": 4_000,
            "due_date": (date.today() + timedelta(days=5)).isoformat(),
            "envelope_id": envelope_id,
        },
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert bill.status_code == 201

    summary = await client.get("/api/v1/summary", headers=auth)
    assert summary.json()["bill_envelope_covered_cents"] == 0
    assert summary.json()["safe_to_spend_cents"] == 1_000


@pytest.mark.asyncio
async def test_admin_invites_are_role_gated_and_otp_only(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.config import settings

    root_email = f"owner-{_key()}@example.com"
    support_email = f"support-{_key()}@example.com"
    finance_email = f"finance-{_key()}@example.com"
    monkeypatch.setattr(settings, "super_admin_email", root_email)

    denied = await client.post(
        "/admin/v1/auth/otp/request",
        json={"identifier": f"uninvited-{_key()}@example.com"},
    )
    assert denied.status_code == 403

    root_token = await _admin_login(client, root_email)
    root_auth = {"Authorization": f"Bearer {root_token}"}
    root_profile = await client.get("/admin/v1/auth/me", headers=root_auth)
    assert root_profile.status_code == 200
    assert root_profile.json()["role"] == "super_admin"

    invited = await client.post(
        "/admin/v1/admins",
        json={"email": support_email, "role": "support_admin"},
        headers=root_auth,
    )
    assert invited.status_code == 201
    assert invited.json()["status"] == "invited"

    support_token = await _admin_login(client, support_email)
    support_auth = {"Authorization": f"Bearer {support_token}"}
    support_profile = await client.get("/admin/v1/auth/me", headers=support_auth)
    assert support_profile.status_code == 200
    assert support_profile.json()["role"] == "support_admin"
    assert (await client.get("/admin/v1/users", headers=support_auth)).status_code == 200
    assert (await client.get("/admin/v1/admins", headers=support_auth)).status_code == 403
    assert (
        await client.post(
            "/admin/v1/admins",
            json={"email": f"other-{_key()}@example.com", "role": "finance_admin"},
            headers=support_auth,
        )
    ).status_code == 403

    finance_invite = await client.post(
        "/admin/v1/admins",
        json={"email": finance_email, "role": "finance_admin"},
        headers=root_auth,
    )
    assert finance_invite.status_code == 201
    finance_token = await _admin_login(client, finance_email)
    finance_auth = {"Authorization": f"Bearer {finance_token}"}
    assert (await client.get("/admin/v1/metrics", headers=finance_auth)).status_code == 200
    assert (await client.get("/admin/v1/users", headers=finance_auth)).status_code == 403
    assert (await client.get("/admin/v1/audit-log", headers=finance_auth)).status_code == 403

    customer_token = await _register_and_login(client, f"+254700{uuid.uuid4().int % 10_000_000:07d}")
    customer_profile = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {customer_token}"},
    )
    grant = await client.post(
        "/admin/v1/grant-free-month",
        json={"user_id": customer_profile.json()["id"], "days": 14, "reason": "Support case compensation"},
        headers=finance_auth,
    )
    assert grant.status_code == 200

    audit = await client.get("/admin/v1/audit-log?limit=50", headers=root_auth)
    assert audit.status_code == 200
    grant_audit = next(item for item in audit.json()["items"] if item["action"] == "admin_grant_free_month")
    assert grant_audit["note"] == "Support case compensation"

    revoked = await client.delete(f"/admin/v1/admins/{invited.json()['id']}", headers=root_auth)
    assert revoked.status_code == 200
    assert (await client.get("/admin/v1/auth/me", headers=support_auth)).status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("identifier", "delivery_helper"),
    [
        ("amina@example.com", "send_otp_email"),
        ("+254700000006", "send_otp_sms"),
    ],
)
async def test_otp_request_reports_provider_delivery_failure(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    identifier: str,
    delivery_helper: str,
) -> None:
    from app.modules.auth import service

    monkeypatch.setattr(service.settings, "app_env", "production")
    monkeypatch.setattr(service, delivery_helper, lambda *_: False)

    response = await client.post("/api/v1/auth/otp/request", json={"identifier": identifier})
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "OTP_DELIVERY_UNAVAILABLE"


@pytest.mark.parametrize(("status_code", "expected"), [(101, True), (403, False)])
def test_sms_otp_checks_provider_recipient_status(
    monkeypatch: pytest.MonkeyPatch,
    status_code: int,
    expected: bool,
) -> None:
    from app.workers import notifications

    class FakeSms:
        def send(self, *_: object, **__: object) -> dict:
            return {"SMSMessageData": {"Recipients": [{"statusCode": status_code}]}}

    monkeypatch.setattr(notifications.settings, "at_api_key", "test-key")
    monkeypatch.setattr(notifications, "_get_at_sms", lambda: FakeSms())

    assert notifications.send_otp_sms("+254700000007", "123456") is expected


def test_email_otp_reports_missing_smtp_configuration(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.workers import notifications

    monkeypatch.setattr(notifications.settings, "smtp_host", "")
    monkeypatch.setattr(notifications.settings, "smtp_username", "")
    monkeypatch.setattr(notifications.settings, "smtp_password", "")

    assert not notifications.send_otp_email("amina@example.com", "123456")


@pytest.mark.asyncio
async def test_kes_50k_demo_creates_five_funded_envelopes(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000004")
    auth = {"Authorization": f"Bearer {token}"}
    names = [name.encode().hex() for name in ("Rent", "Food", "Transport and bills", "Family and personal", "Savings and goals")]

    response = await client.post("/api/v1/auth/demo-50k", json={"encrypted_names": names}, headers=auth)
    assert response.status_code == 201
    assert response.json() == {"created": True, "income_cents": 5_000_000, "envelopes_created": 5}

    summary = await client.get("/api/v1/summary", headers=auth)
    assert summary.status_code == 200
    assert summary.json()["bank_balance_cents"] == 5_000_000
    assert summary.json()["wallet_cents"] == 0

    envelopes = await client.get("/api/v1/envelopes", headers=auth)
    assert len(envelopes.json()) == 5
    assert sum(item["balance_cents"] for item in envelopes.json()) == 5_000_000


@pytest.mark.asyncio
async def test_refresh_token(client: AsyncClient) -> None:
    r = await client.post("/api/v1/auth/otp/request", json={"identifier": "+254700000003"})
    code = r.json()["_dev_code"]
    r = await client.post("/api/v1/auth/otp/verify", json={"identifier": "+254700000003", "code": code})
    refresh = r.json()["refresh_token"]

    r = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert r.status_code == 200
    assert "access_token" in r.json()


@pytest.mark.asyncio
async def test_subscription_payments_are_disabled_until_provider_verification(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000005")
    auth = {"Authorization": f"Bearer {token}"}

    checkout = await client.post(
        "/api/v1/subscription/checkout",
        json={"tier": "plus", "billing": "monthly", "phone": "+254700000005"},
        headers=auth,
    )
    assert checkout.status_code == 503
    assert checkout.json()["detail"]["code"] == "PAYMENTS_UNAVAILABLE"

    payments = await client.get("/api/v1/payments", headers=auth)
    assert payments.status_code == 200
    assert payments.json()["items"] == []

    webhook = await client.post(
        "/api/v1/webhooks/mpesa",
        json={"Body": {"stkCallback": {"ResultCode": 0, "CheckoutRequestID": "unverified"}}},
    )
    assert webhook.status_code == 503


# ---------------------------------------------------------------------------
# Summary (empty state)
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_summary_empty(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000010")
    r = await client.get("/api/v1/summary", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    data = r.json()
    assert data["bank_balance_cents"] == 0
    assert data["wallet_cents"] == 0


# ---------------------------------------------------------------------------
# Deposit → allocate → spend
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_transaction_details_are_encrypted_and_legacy_plaintext_is_rejected(
    client: AsyncClient, db_session: AsyncSession,
) -> None:
    token = await _register_and_login(client, f"encrypted-ledger-{_key()}@example.com")
    auth = {"Authorization": f"Bearer {token}"}
    user_id = (await client.get("/api/v1/auth/me", headers=auth)).json()["id"]
    ciphertext = bytes(range(30)).hex()

    deposit = await client.post(
        "/api/v1/ledger/deposit",
        headers={**auth, "Idempotency-Key": _key()},
        json={"amount_cents": 10_000, "note_enc": ciphertext},
    )
    assert deposit.status_code == 200
    deposit_entry = await db_session.scalar(select(LedgerEntry).where(
        LedgerEntry.user_id == user_id, LedgerEntry.kind == "deposit",
    ))
    assert deposit_entry is not None
    assert deposit_entry.note_enc == b"PKV1" + bytes.fromhex(ciphertext)

    envelope = await client.post(
        "/api/v1/envelopes",
        headers=auth,
        json={"name_enc": "ab" * 28},
    )
    assert envelope.status_code == 201
    allocation = await client.post(
        "/api/v1/ledger/allocate",
        headers={**auth, "Idempotency-Key": _key()},
        json={"envelope_id": envelope.json()["id"], "amount_cents": 5_000},
    )
    assert allocation.status_code == 200
    spend = await client.post(
        "/api/v1/ledger/spend",
        headers={**auth, "Idempotency-Key": _key()},
        json={"account_id": envelope.json()["id"], "amount_cents": 1_000, "note_enc": ciphertext},
    )
    assert spend.status_code == 200

    ledger = await client.get("/api/v1/ledger", headers=auth)
    encrypted_notes = [item["note_enc"] for item in ledger.json()["items"] if item["note_enc"]]
    assert encrypted_notes == [(b"PKV1" + bytes.fromhex(ciphertext)).hex()] * 2

    plain_note = await client.post(
        "/api/v1/ledger/deposit",
        headers={**auth, "Idempotency-Key": _key()},
        json={"amount_cents": 1_000, "note": "Salary"},
    )
    assert plain_note.status_code == 422
    assert plain_note.json()["detail"]["code"] == "ENCRYPTED_NOTE_REQUIRED"
    assert (await client.get("/api/v1/summary", headers=auth)).json()["wallet_cents"] == 5_000


@pytest.mark.asyncio
async def test_deposit_allocate_spend(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000020")
    auth = {"Authorization": f"Bearer {token}"}

    # Deposit KES 10,000
    r = await client.post(
        "/api/v1/ledger/deposit",
        json={"amount_cents": 1_000_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert r.status_code == 200
    assert r.json()["wallet"]["balance_cents"] == 1_000_000

    # Create envelope
    name_hex = "Rent".encode().hex()
    r = await client.post(
        "/api/v1/envelopes",
        json={"name_enc": name_hex, "plan_cents": 500_000, "group_code": "essentials"},
        headers=auth,
    )
    assert r.status_code == 201
    env_id = r.json()["id"]

    # Allocate KES 5,000
    r = await client.post(
        "/api/v1/ledger/allocate",
        json={"envelope_id": env_id, "amount_cents": 500_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert r.status_code == 200
    assert r.json()["envelope"]["balance_cents"] == 500_000
    assert r.json()["wallet"]["balance_cents"] == 500_000

    # Spend KES 2,000 from envelope
    r = await client.post(
        "/api/v1/ledger/spend",
        json={"account_id": env_id, "amount_cents": 200_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert r.status_code == 200
    assert r.json()["account"]["balance_cents"] == 300_000

    # Summary invariant
    r = await client.get("/api/v1/summary", headers=auth)
    data = r.json()
    assert data["bank_balance_cents"] == data["wallet_cents"] + data["envelopes_total_cents"] + data["savings_cents"]
    assert data["monthly_income_cents"] == 1_000_000
    assert data["monthly_expenses_cents"] == 200_000


# ---------------------------------------------------------------------------
# Idempotency: same key posted twice
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_idempotency(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000030")
    auth = {"Authorization": f"Bearer {token}"}
    key = _key()

    await client.post("/api/v1/ledger/deposit", json={"amount_cents": 500_000}, headers={**auth, "Idempotency-Key": key})
    r2 = await client.post("/api/v1/ledger/deposit", json={"amount_cents": 500_000}, headers={**auth, "Idempotency-Key": key})

    assert r2.status_code == 200
    # Balance should only reflect one deposit
    r = await client.get("/api/v1/summary", headers=auth)
    assert r.json()["wallet_cents"] == 500_000


# ---------------------------------------------------------------------------
# Over-allocation refused
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_over_allocate_refused(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000040")
    auth = {"Authorization": f"Bearer {token}"}

    await client.post("/api/v1/ledger/deposit", json={"amount_cents": 100_000}, headers={**auth, "Idempotency-Key": _key()})

    name_hex = "Food".encode().hex()
    r = await client.post("/api/v1/envelopes", json={"name_enc": name_hex}, headers=auth)
    env_id = r.json()["id"]

    r = await client.post(
        "/api/v1/ledger/allocate",
        json={"envelope_id": env_id, "amount_cents": 200_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert r.json()["error"]["code"] == "INSUFFICIENT_UNALLOCATED_FUNDS"


# ---------------------------------------------------------------------------
# Savings lock
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_savings_lock(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000050")
    auth = {"Authorization": f"Bearer {token}"}

    await client.post("/api/v1/ledger/deposit", json={"amount_cents": 500_000}, headers={**auth, "Idempotency-Key": _key()})
    await client.post("/api/v1/savings/move-in", json={"amount_cents": 200_000}, headers={**auth, "Idempotency-Key": _key()})
    await client.put("/api/v1/savings/lock", json={"lock_until": "2099-12-31"}, headers=auth)

    r = await client.post("/api/v1/savings/move-out", json={"amount_cents": 100_000}, headers={**auth, "Idempotency-Key": _key()})
    assert r.json()["error"]["code"] == "SAVINGS_LOCKED"


# ---------------------------------------------------------------------------
# Plan limit: free tier max 5 envelopes
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_free_plan_envelope_limit(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000060")
    auth = {"Authorization": f"Bearer {token}"}

    for i in range(5):
        r = await client.post("/api/v1/envelopes", json={"name_enc": f"env{i}".encode().hex()}, headers=auth)
        assert r.status_code == 201

    r = await client.post("/api/v1/envelopes", json={"name_enc": "env6".encode().hex()}, headers=auth)
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "PLAN_LIMIT_REACHED"


@pytest.mark.asyncio
async def test_personal_savings_goals_are_separate_from_envelope_limit(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000061")
    auth = {"Authorization": f"Bearer {token}"}

    for i in range(5):
        response = await client.post(
            "/api/v1/envelopes",
            json={"name_enc": f"envelope{i}".encode().hex()},
            headers=auth,
        )
        assert response.status_code == 201

    limited = await client.post(
        "/api/v1/envelopes",
        json={"name_enc": "extra".encode().hex()},
        headers=auth,
    )
    assert limited.status_code == 403

    goal_ids = []
    for i in range(6):
        response = await client.post(
            "/api/v1/envelopes",
            json={
                "name_enc": f"goal{i}".encode().hex(),
                "group_code": "goals",
                "goal_cents": 10_000,
                "kind": "goal",
            },
            headers=auth,
        )
        assert response.status_code == 201
        goal_ids.append(response.json()["id"])

    await client.post(
        "/api/v1/ledger/deposit",
        json={"amount_cents": 5_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    contribution = await client.post(
        "/api/v1/ledger/allocate",
        json={"envelope_id": goal_ids[0], "amount_cents": 2_500},
        headers={**auth, "Idempotency-Key": _key()},
    )
    assert contribution.status_code == 200
    assert contribution.json()["envelope"]["balance_cents"] == 2_500


@pytest.mark.asyncio
async def test_monthly_rollover_sweeps_once_and_resets_monthly_counters(
    client: AsyncClient,
    db_session,
) -> None:
    from sqlalchemy import select

    from app.core.models import Account, User
    from app.modules.ledger_api.service import apply_monthly_envelope_rollovers

    token = await _register_and_login(client, "+254700000062")
    auth = {"Authorization": f"Bearer {token}"}

    await client.post(
        "/api/v1/ledger/deposit",
        json={"amount_cents": 50_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    source_response = await client.post(
        "/api/v1/envelopes",
        json={"name_enc": "food".encode().hex(), "group_code": "essentials", "plan_cents": 20_000},
        headers=auth,
    )
    goal_response = await client.post(
        "/api/v1/envelopes",
        json={"name_enc": "holiday".encode().hex(), "group_code": "goals", "kind": "goal"},
        headers=auth,
    )
    source_id = source_response.json()["id"]
    goal_id = goal_response.json()["id"]

    await client.post(
        "/api/v1/ledger/allocate",
        json={"envelope_id": source_id, "amount_cents": 20_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    await client.post(
        "/api/v1/ledger/spend",
        json={"account_id": source_id, "amount_cents": 5_000},
        headers={**auth, "Idempotency-Key": _key()},
    )
    configured = await client.patch(
        f"/api/v1/envelopes/{source_id}",
        json={"rollover_mode": "savings_goal", "rollover_target_id": goal_id},
        headers=auth,
    )
    assert configured.status_code == 200
    assert configured.json()["rollover_target_id"] == goal_id
    delete_target = await client.delete(f"/api/v1/envelopes/{goal_id}", headers=auth)
    assert delete_target.status_code == 409
    change_target_group = await client.patch(
        f"/api/v1/envelopes/{goal_id}",
        json={"group_code": "essentials"},
        headers=auth,
    )
    assert change_target_group.status_code == 409
    replace_template = await client.post(
        "/api/v1/envelopes/apply-template",
        json={"envelopes": [], "replace_existing": True},
        headers=auth,
    )
    assert replace_template.status_code == 409

    user_id = await db_session.scalar(select(User.id).where(User.phone_e164 == "+254700000062"))
    assert user_id
    source = await db_session.get(Account, source_id)
    assert source is not None
    source.period_month = "2026-11"
    await db_session.commit()

    first = await apply_monthly_envelope_rollovers(db_session, "2026-12", user_id)
    await db_session.commit()
    assert first == {
        "period_month": "2026-12",
        "envelopes_reset": 2,
        "sweeps": 1,
        "swept_cents": 15_000,
    }

    source = await db_session.get(Account, source_id)
    goal = await db_session.get(Account, goal_id)
    assert source is not None and source.balance_cents == 0
    assert source.funded_cents == 0 and source.spent_cents == 0
    assert source.rollover_applied_month == "2026-12"
    assert goal is not None and goal.balance_cents == 15_000
    assert goal.funded_cents == 15_000
    summary = await client.get("/api/v1/summary", headers=auth)
    assert summary.json()["wallet_cents"] == 30_000
    assert summary.json()["bank_balance_cents"] == 45_000

    repeated = await apply_monthly_envelope_rollovers(db_session, "2026-12", user_id)
    await db_session.commit()
    assert repeated["sweeps"] == 0
    assert goal.balance_cents == 15_000


@pytest.mark.asyncio
async def test_rollover_target_must_be_owned_active_savings_goal(client: AsyncClient) -> None:
    first_token = await _register_and_login(client, "+254700000063")
    second_token = await _register_and_login(client, "+254700000064")
    first_auth = {"Authorization": f"Bearer {first_token}"}
    second_auth = {"Authorization": f"Bearer {second_token}"}

    source = await client.post(
        "/api/v1/envelopes",
        json={"name_enc": "food".encode().hex(), "group_code": "essentials"},
        headers=second_auth,
    )
    foreign_goal = await client.post(
        "/api/v1/envelopes",
        json={"name_enc": "goal".encode().hex(), "group_code": "goals"},
        headers=first_auth,
    )

    response = await client.patch(
        f"/api/v1/envelopes/{source.json()['id']}",
        json={"rollover_mode": "savings_goal", "rollover_target_id": foreign_goal.json()["id"]},
        headers=second_auth,
    )
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "VALIDATION_ERROR"


# ---------------------------------------------------------------------------
# Delete envelope returns balance to wallet
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_delete_envelope_returns_balance(client: AsyncClient) -> None:
    token = await _register_and_login(client, "+254700000070")
    auth = {"Authorization": f"Bearer {token}"}

    await client.post("/api/v1/ledger/deposit", json={"amount_cents": 1_000_000}, headers={**auth, "Idempotency-Key": _key()})
    r = await client.post("/api/v1/envelopes", json={"name_enc": "test".encode().hex()}, headers=auth)
    env_id = r.json()["id"]

    await client.post("/api/v1/ledger/allocate", json={"envelope_id": env_id, "amount_cents": 100_000}, headers={**auth, "Idempotency-Key": _key()})

    r = await client.delete(f"/api/v1/envelopes/{env_id}", headers={**auth, "Idempotency-Key": _key()})
    assert r.status_code == 200
    assert r.json()["returned_cents"] == 100_000

    r = await client.get("/api/v1/summary", headers=auth)
    assert r.json()["wallet_cents"] == 1_000_000  # back to full
