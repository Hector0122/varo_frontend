import type { QueryClient } from '@tanstack/react-query'
import { api } from './api'
import type { Transaction } from '../types'

// Igual que la app nativa, con localStorage en vez de AsyncStorage: sin red,
// el movimiento se queda en cola y se envía al volver la conexión.
export type NewTransaction = Omit<Transaction, 'id' | 'userId' | 'objectiveEntry'>
/** Con debtId: compra con esa tarjeta (sube su deuda). Con accountId: pago desde la cuenta (baja su saldo). */
type QueueItem = NewTransaction & { debtId?: string; accountId?: string }

const QUEUE_KEY = 'varo.pendientes'
let flushing = false

function readQueue(): QueueItem[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]')
  } catch {
    return []
  }
}

function writeQueue(queue: QueueItem[]) {
  try {
    if (queue.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(queue))
    else localStorage.removeItem(QUEUE_KEY)
  } catch {
    /* sin almacenamiento: no hay cola */
  }
}

export const clearQueue = () => writeQueue([])

export const pendingCount = async () => readQueue().length

function refresh(qc: QueryClient) {
  for (const key of ['transactions', 'debts', 'accounts', 'categories', 'monthly-spending', 'pending']) {
    qc.invalidateQueries({ queryKey: [key] })
  }
}

function post({ debtId, accountId, ...tx }: QueueItem) {
  if (debtId) return api.post(`/objectives/${debtId}/entries`, { ...tx, type: 'INCREASE' })
  if (accountId) return api.post(`/objectives/${accountId}/entries`, { ...tx, type: 'WITHDRAW' })
  return api.post('/transactions', tx)
}

/** Sin respuesta del servidor = sin red: vale la pena reintentar. */
const isNetworkError = (err: unknown) => !(err as { response?: unknown })?.response

/**
 * Guarda un movimiento. Si no hay red lo deja en cola y devuelve 'queued';
 * los errores del servidor (400, etc.) sí se lanzan.
 */
export async function saveTransaction(tx: NewTransaction, qc: QueryClient, debtId?: string, accountId?: string): Promise<'saved' | 'queued'> {
  const item: QueueItem = { ...tx, ...(debtId && { debtId }), ...(accountId && { accountId }) }
  try {
    await post(item)
    refresh(qc)
    flushQueue(qc)
    return 'saved'
  } catch (err) {
    if (!isNetworkError(err)) throw err
    writeQueue([...readQueue(), item])
    refresh(qc)
    return 'queued'
  }
}

/** Envía lo pendiente, en orden. Se detiene al primer error de red. */
export async function flushQueue(qc: QueryClient): Promise<void> {
  if (flushing) return
  flushing = true
  try {
    const queue = readQueue()
    if (!queue.length) return
    while (queue.length) {
      try {
        await post(queue[0])
      } catch (err) {
        // Un movimiento que el servidor rechaza (400) se descarta para no bloquear la cola.
        if (isNetworkError(err)) break
      }
      queue.shift()
      writeQueue(queue)
    }
    refresh(qc)
  } finally {
    flushing = false
  }
}
