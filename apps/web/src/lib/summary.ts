import type { SummaryState } from '@/store'

export interface SummaryApi {
  bank_balance_cents: number
  wallet_cents: number
  envelopes_total_cents: number
  savings_cents: number
  total_owed_cents: number
  net_position_cents: number
  monthly_plan_cents: number
  still_to_fund_cents: number
  monthly_income_cents: number
  monthly_expenses_cents: number
  safe_to_spend_cents: number | null
  upcoming_bills_cents: number
  bill_envelope_covered_cents: number
  upcoming_bills_count: number
  currency: string
}

export function mapSummary(raw: SummaryApi): SummaryState {
  return {
    bankBalanceCents: raw.bank_balance_cents,
    walletCents: raw.wallet_cents,
    envelopesTotalCents: raw.envelopes_total_cents,
    savingsCents: raw.savings_cents,
    totalOwedCents: raw.total_owed_cents,
    netPositionCents: raw.net_position_cents,
    monthlyPlanCents: raw.monthly_plan_cents,
    stillToFundCents: raw.still_to_fund_cents,
    monthlyIncomeCents: raw.monthly_income_cents,
    monthlyExpensesCents: raw.monthly_expenses_cents,
    safeToSpendCents: raw.safe_to_spend_cents,
    upcomingBillsCents: raw.upcoming_bills_cents,
    billEnvelopeCoveredCents: raw.bill_envelope_covered_cents,
    upcomingBillsCount: raw.upcoming_bills_count,
    currency: raw.currency,
  }
}
