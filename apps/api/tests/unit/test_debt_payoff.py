from datetime import date

import pytest

from app.modules.loans.payoff import (
    LoanTerms,
    PayoffPlanError,
    calculate_payoff_plan,
)


def test_avalanche_pays_highest_rate_first_and_reduces_interest() -> None:
    loans = [
        LoanTerms("small", 10_000, 0, 1_000),
        LoanTerms("high-rate", 20_000, 1_200, 1_000),
    ]

    snowball = calculate_payoff_plan(loans, "snowball", 2_000, date(2026, 1, 31))
    avalanche = calculate_payoff_plan(loans, "avalanche", 2_000, date(2026, 1, 31))

    assert snowball.payoff_order[0] == "small"
    assert avalanche.payoff_order[0] == "high-rate"
    assert avalanche.total_interest_cents < snowball.total_interest_cents
    assert avalanche.months > 0


def test_projection_rounds_monthly_interest_up_and_clamps_payoff_date() -> None:
    plan = calculate_payoff_plan(
        [LoanTerms("loan", 1_000, 1, 1_000)],
        "avalanche",
        0,
        date(2026, 1, 31),
    )

    assert plan.months == 2
    assert plan.total_interest_cents == 2
    assert plan.projected_payoff_date == date(2026, 3, 31)


def test_freed_minimum_payment_rolls_into_remaining_debt() -> None:
    plan = calculate_payoff_plan(
        [
            LoanTerms("small", 1_000, 0, 1_000),
            LoanTerms("large", 5_000, 0, 1_000),
        ],
        "snowball",
        0,
        date(2026, 1, 1),
    )

    assert plan.months == 3
    assert plan.total_payments_cents == 6_000
    assert plan.payoff_order == ("small", "large")


def test_rejects_missing_minimum_payment() -> None:
    with pytest.raises(PayoffPlanError, match="minimum monthly payment"):
        calculate_payoff_plan(
            [LoanTerms("loan", 10_000, 1_200, 0)],
            "snowball",
            1_000,
            date(2026, 1, 1),
        )


def test_rejects_payments_that_do_not_reduce_total_balance() -> None:
    with pytest.raises(PayoffPlanError, match="do not reduce the total balance"):
        calculate_payoff_plan(
            [LoanTerms("loan", 10_000, 12_000, 10)],
            "avalanche",
            0,
            date(2026, 1, 1),
        )
