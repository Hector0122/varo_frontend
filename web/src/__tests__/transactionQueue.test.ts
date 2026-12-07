import type { QueryClient } from '@tanstack/react-query'
import { api } from '../services/api'
import { flushQueue, pendingCount, saveTransaction } from '../services/transactionQueue'

vi.mock('../services/api', () => ({ api: { post: vi.fn(() => Promise.resolve({ data: {} })) } }))

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k),
})

const qc = { invalidateQueries: vi.fn() } as unknown as QueryClient
const tx = { amount: 25, category: 'Telcel', type: 'EXPENSE' as const, date: '2026-11-17' }
const post = vi.mocked(api.post)

beforeEach(() => {
  post.mockClear()
  store.clear()
})

test('pagado con la cuenta: retira de la cuenta (baja su saldo)', async () => {
  await saveTransaction(tx, qc, undefined, 'acc1')
  expect(post).toHaveBeenCalledWith('/objectives/acc1/entries', { ...tx, type: 'WITHDRAW' })
})

test('pagado con tarjeta: cargo a la tarjeta (sube su deuda)', async () => {
  await saveTransaction(tx, qc, 'card1')
  expect(post).toHaveBeenCalledWith('/objectives/card1/entries', { ...tx, type: 'INCREASE' })
})

test('efectivo: movimiento normal', async () => {
  await saveTransaction(tx, qc)
  expect(post).toHaveBeenCalledWith('/transactions', tx)
})

test('sin red se queda en cola y se envía al volver', async () => {
  post.mockRejectedValueOnce(new Error('Network Error'))
  expect(await saveTransaction(tx, qc, 'card1')).toBe('queued')
  expect(await pendingCount()).toBe(1)
  await flushQueue(qc)
  expect(post).toHaveBeenLastCalledWith('/objectives/card1/entries', { ...tx, type: 'INCREASE' })
  expect(await pendingCount()).toBe(0)
})

test('un 400 del servidor no se encola', async () => {
  post.mockRejectedValueOnce({ response: { status: 400 } })
  await expect(saveTransaction(tx, qc)).rejects.toEqual({ response: { status: 400 } })
  expect(await pendingCount()).toBe(0)
})
