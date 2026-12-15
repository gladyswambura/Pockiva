export interface LedgerEntry {
  id: string
  kind: string
  from_account_id: string | null
  to_account_id: string | null
  amount_cents: number
  note_enc: string | null
  created_at: string
}

export const KIND_LABELS: Record<string, string> = {
  deposit: 'Income',
  allocate: 'Allocated',
  release: 'Released',
  spend: 'Spend',
  save: 'Moved to savings',
  unsave: 'From savings',
  transfer: 'Transfer',
  loan_received: 'Loan received',
  loan_payment: 'Loan payment',
}

export const KIND_ICONS: Record<string, 'in' | 'out' | 'transfer'> = {
  deposit: 'in', allocate: 'transfer', release: 'in', spend: 'out',
  save: 'transfer', unsave: 'transfer', transfer: 'transfer',
  loan_received: 'in', loan_payment: 'out',
}
