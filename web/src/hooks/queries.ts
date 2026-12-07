import { useQuery } from '@tanstack/react-query'
import { api } from '../services/api'
import { objectivesApi } from '../services/objectives'
import { pendingCount } from '../services/transactionQueue'
import type { Category, Transaction } from '../types'
import type { Frequency } from '../utils/occurrences'

// Las mismas llaves de React Query que la app nativa: las pantallas comparten caché.
export const useTransactions = () =>
  useQuery<Transaction[]>({ queryKey: ['transactions'], queryFn: async () => (await api.get('/transactions')).data })

export const useCategories = () =>
  useQuery<Category[]>({ queryKey: ['categories', 'all'], queryFn: async () => (await api.get('/categories')).data })

export const useDebts = () => useQuery({ queryKey: ['debts'], queryFn: () => objectivesApi.list('DEBT_PAYOFF') })

/** La cuenta principal (p. ej. Mercado Pago) es el primer SAVING_GOAL. */
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: () => objectivesApi.list('SAVING_GOAL') })

export const useMonthlySpending = () => useQuery({ queryKey: ['monthly-spending'], queryFn: () => objectivesApi.getMonthlySpending() })

export const usePending = () => useQuery({ queryKey: ['pending'], queryFn: pendingCount })

export interface Recurring {
  id: string
  amount: number
  type: 'INCOME' | 'EXPENSE'
  category: string
  note?: string | null
  frequency: Frequency | 'DAILY'
  startDate: string
  endDate?: string | null
  isActive: boolean
}

export const useRecurring = () =>
  useQuery<Recurring[]>({ queryKey: ['recurring'], queryFn: async () => (await api.get('/recurring-transactions')).data })

/** Mensaje de error del Worker (misma forma que Nest: message puede ser lista). */
export function errorMsg(err: unknown, fallback: string): string {
  const m = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message
  return Array.isArray(m) ? m.join('. ') : m || fallback
}
