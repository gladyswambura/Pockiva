import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { WrappedDek } from '@/lib/crypto'

export interface EnvelopeState {
  id: string
  nameEnc: string
  namePlain: string
  groupCode: string
  color: string
  icon: string
  sortOrder: number
  planCents: number
  goalCents: number
  balanceCents: number
  fundedCents: number
  spentCents: number
  rolloverMode?: 'carry' | 'savings_goal'
  rolloverTargetId?: string | null
  lockUntil: string | null
  kind: string
  archivedAt: string | null
}

export interface SummaryState {
  bankBalanceCents: number
  walletCents: number
  envelopesTotalCents: number
  savingsCents: number
  totalOwedCents: number
  netPositionCents: number
  monthlyPlanCents: number
  stillToFundCents: number
  monthlyIncomeCents: number
  monthlyExpensesCents: number
  safeToSpendCents?: number | null
  upcomingBillsCents?: number
  billEnvelopeCoveredCents?: number
  upcomingBillsCount?: number
  currency: string
}

export interface LoanState {
  id: string
  accountId: string
  lenderEnc: string | null
  lenderPlain: string
  borrowedCents: number
  totalRepayCents: number
  owedCents: number
  monthlyCents: number
  dueDay: number | null
  envelopeBalanceCents: number
}

interface AppStore {
  // Auth
  accessToken: string | null
  userId: string | null
  planTier: string
  setAuth: (token: string, userId: string, tier: string) => void
  setPlanTier: (tier: string) => void
  clearAuth: () => void

  // Encryption
  dek: CryptoKey | null
  wrappedDek: WrappedDek | null
  deviceKey: CryptoKey | null
  setDek: (dek: CryptoKey | null) => void
  setWrappedDek: (w: WrappedDek) => void
  setDeviceKey: (k: CryptoKey | null) => void

  // Data
  summary: SummaryState | null
  envelopes: EnvelopeState[]
  loans: LoanState[]
  setSummary: (s: SummaryState) => void
  setEnvelopes: (e: EnvelopeState[]) => void
  setLoans: (l: LoanState[]) => void

  // UI / session
  isOnline: boolean
  setOnline: (v: boolean) => void
  locale: string
  currency: string
  currencyMinorUnitDigits: number
  country: string
  timezone: string
  theme: 'system' | 'light' | 'dark'
  faithContent: boolean
  autoLockMinutes: number
  lastActive: number        // epoch ms, updated on user interaction
  lastVerifiedAt: number    // epoch ms of last successful email/OTP verification
  isNewUser: boolean        // true after plan setup, cleared once welcome banner dismissed
  setLastActive: (t: number) => void
  setLastVerifiedAt: (t: number) => void
  setIsNewUser: (v: boolean) => void
  setPrefs: (p: Partial<{ locale: string; currency: string; currencyMinorUnitDigits: number; country: string; timezone: string; theme: 'system' | 'light' | 'dark'; faithContent: boolean; autoLockMinutes: number }>) => void

  // Hydration
  _hasHydrated: boolean
  setHasHydrated: (v: boolean) => void
}

export const useStore = create<AppStore>()(
  persist(
    (set) => ({
      accessToken: null,
      userId: null,
      planTier: 'free',
      setAuth: (token, userId, tier) => set({ accessToken: token, userId, planTier: tier }),
      setPlanTier: (tier) => set({ planTier: tier }),
      clearAuth: () => set({ accessToken: null, userId: null, planTier: 'free', dek: null, deviceKey: null }),

      dek: null,
      wrappedDek: null,
      deviceKey: null,
      setDek: (dek) => set({ dek }),
      setWrappedDek: (w) => set({ wrappedDek: w }),
      setDeviceKey: (k) => set({ deviceKey: k }),

      summary: null,
      envelopes: [],
      loans: [],
      setSummary: (s) => set({ summary: s }),
      setEnvelopes: (e) => set({ envelopes: e }),
      setLoans: (l) => set({ loans: l }),

      isOnline: navigator.onLine,
      setOnline: (v) => set({ isOnline: v }),

      locale: 'en',
      currency: 'KES',
      currencyMinorUnitDigits: 2,
      country: 'KE',
      timezone: 'Africa/Nairobi',
      theme: 'system',
      faithContent: false,
      autoLockMinutes: 5,
      lastActive: Date.now(),
      lastVerifiedAt: Date.now(),
      isNewUser: false,
      setLastActive: (t) => set({ lastActive: t }),
      setLastVerifiedAt: (t) => set({ lastVerifiedAt: t }),
      setIsNewUser: (v) => set({ isNewUser: v }),
      setPrefs: (p) => set((s) => ({ ...s, ...p })),

      _hasHydrated: false,
      setHasHydrated: (v) => set({ _hasHydrated: v }),
    }),
    {
      name: 'pockiva-store',
      partialize: (s) => ({
        accessToken: s.accessToken,
        userId: s.userId,
        planTier: s.planTier,
        wrappedDek: s.wrappedDek,
        locale: s.locale,
        currency: s.currency,
        currencyMinorUnitDigits: s.currencyMinorUnitDigits,
        country: s.country,
        timezone: s.timezone,
        theme: s.theme,
        faithContent: s.faithContent,
        autoLockMinutes: s.autoLockMinutes,
        lastActive: s.lastActive,
        lastVerifiedAt: s.lastVerifiedAt,
        isNewUser: s.isNewUser,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) state.setHasHydrated(true)
      },
    }
  )
)
