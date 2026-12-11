"""Deterministic monthly payoff projections for recorded loans."""

from __future__ import annotations

import calendar
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Literal

Strategy = Literal["snowball", "avalanche"]
MONTHS_PER_YEAR_BPS = 120_000
MAX_SIMULATION_MONTHS = 1_200


class PayoffPlanError(ValueError):
    """Raised when loan terms cannot produce a reliable payoff projection."""


@dataclass(frozen=True)
class LoanTerms:
    id: str
    balance_cents: int
    annual_interest_rate_bps: int
    minimum_payment_cents: int


@dataclass(frozen=True)
class PayoffPlan:
    strategy: Strategy
    months: int
    projected_payoff_date: date
    total_interest_cents: int
    total_payments_cents: int
    payoff_order: tuple[str, ...]


def calculate_payoff_plan(
    loans: Sequence[LoanTerms],
    strategy: Strategy,
    extra_monthly_cents: int,
    start_date: date,
) -> PayoffPlan:
    for loan in loans:
        if loan.balance_cents < 0 or loan.minimum_payment_cents < 0:
            raise PayoffPlanError("Loan balances and payments must be non-negative.")
        if not 0 <= loan.annual_interest_rate_bps <= 100_000:
            raise PayoffPlanError("Annual interest rate must be between 0 and 1000%.")

    active = {loan.id: loan for loan in loans if loan.balance_cents > 0}
    if not active:
        raise PayoffPlanError("There are no outstanding loans to plan.")
    if len(active) != len([loan for loan in loans if loan.balance_cents > 0]):
        raise PayoffPlanError("Loan IDs must be unique.")
    if strategy not in ("snowball", "avalanche"):
        raise PayoffPlanError("Choose snowball or avalanche.")
    if extra_monthly_cents < 0:
        raise PayoffPlanError("Extra monthly payment cannot be negative.")
    for loan in active.values():
        if loan.minimum_payment_cents <= 0:
            raise PayoffPlanError("Enter a minimum monthly payment for every outstanding loan.")

    balances = {loan_id: loan.balance_cents for loan_id, loan in active.items()}
    payoff_order: list[str] = []
    total_interest_cents = 0
    total_payments_cents = 0

    for month in range(1, MAX_SIMULATION_MONTHS + 1):
        opening_balance = sum(balances.values())
        interest_by_loan = {
            loan_id: (
                balances[loan_id] * loan.annual_interest_rate_bps
                + MONTHS_PER_YEAR_BPS - 1
            ) // MONTHS_PER_YEAR_BPS
            for loan_id, loan in active.items()
            if balances[loan_id] > 0
        }
        for loan_id, interest_cents in interest_by_loan.items():
            balances[loan_id] += interest_cents
            total_interest_cents += interest_cents

        priority = _priority_order(active, balances, strategy)
        extra_left = extra_monthly_cents
        for loan_id in priority:
            minimum = active[loan_id].minimum_payment_cents
            payment = min(minimum, balances[loan_id])
            balances[loan_id] -= payment
            extra_left += minimum - payment
            total_payments_cents += payment
            if balances[loan_id] == 0:
                payoff_order.append(loan_id)
        for loan_id, loan in active.items():
            if balances[loan_id] == 0 and loan_id not in priority:
                extra_left += loan.minimum_payment_cents

        for loan_id in priority:
            if extra_left <= 0:
                break
            if balances[loan_id] <= 0:
                continue
            payment = min(extra_left, balances[loan_id])
            balances[loan_id] -= payment
            extra_left -= payment
            total_payments_cents += payment
            if balances[loan_id] == 0:
                payoff_order.append(loan_id)

        closing_balance = sum(balances.values())
        if closing_balance == 0:
            return PayoffPlan(
                strategy=strategy,
                months=month,
                projected_payoff_date=_add_months(start_date, month),
                total_interest_cents=total_interest_cents,
                total_payments_cents=total_payments_cents,
                payoff_order=tuple(payoff_order),
            )
        if closing_balance >= opening_balance:
            raise PayoffPlanError(
                "The minimum payments and extra amount do not reduce the total balance. "
                "Review the payment amounts and interest rates."
            )

    raise PayoffPlanError("This plan exceeds the 100-year projection limit.")


def _priority_order(
    loans: dict[str, LoanTerms],
    balances: dict[str, int],
    strategy: Strategy,
) -> list[str]:
    if strategy == "snowball":
        return sorted(
            (loan_id for loan_id, balance in balances.items() if balance > 0),
            key=lambda loan_id: (balances[loan_id], loan_id),
        )
    return sorted(
        (loan_id for loan_id, balance in balances.items() if balance > 0),
        key=lambda loan_id: (
            -loans[loan_id].annual_interest_rate_bps,
            balances[loan_id],
            loan_id,
        ),
    )


def _add_months(value: date, months: int) -> date:
    month_index = value.year * 12 + value.month - 1 + months
    year, month_zero_based = divmod(month_index, 12)
    month = month_zero_based + 1
    day = min(value.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)
