// Filas de D1 <-> la misma forma JSON que devolvía Prisma en la API Nest.
// Diferencias a propósito: ya no hay `userId` (sin usuarios) y los montos
// (Decimal en Postgres) salen como número, no como texto: el frontend ya los
// tipa como `number` y siempre los pasa por Number().
type Row = Record<string, unknown>

export const nowIso = () => new Date().toISOString()
export const uuid = () => crypto.randomUUID()

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

export const toTransaction = (r: Row) => ({
  id: r.id as string,
  amount: Number(r.amount),
  type: r.type as string,
  category: r.category as string,
  note: r.note as string | null,
  date: r.date as string,
})

/** GET /transactions también trae `objectiveEntry` (con qué se pagó). */
export const toTransactionWithEntry = (r: Row) => ({
  ...toTransaction(r),
  objectiveEntry: r.entry_objective_id ? { objectiveId: r.entry_objective_id as string, type: r.entry_type as string } : null,
})

export const toCategory = (r: Row) => ({ id: r.id as string, name: r.name as string, type: r.type as string })

export interface Objective {
  id: string
  type: 'SAVING_GOAL' | 'DEBT_PAYOFF'
  name: string
  targetAmount: number
  currentAmount: number
  savingAllocation: number | null
  dueDate: string | null
  statementDay: number | null
  nextPayment: number | null
  interestRate: number | null
  balanceDate: string | null
  creditLimit: number | null
  createdAt: string
}

export const toObjective = (r: Row): Objective => ({
  id: r.id as string,
  type: r.type as Objective['type'],
  name: r.name as string,
  targetAmount: Number(r.target_amount),
  currentAmount: Number(r.current_amount),
  savingAllocation: num(r.saving_allocation),
  dueDate: r.due_date as string | null,
  statementDay: num(r.statement_day),
  nextPayment: num(r.next_payment),
  interestRate: num(r.interest_rate),
  balanceDate: r.balance_date as string | null,
  creditLimit: num(r.credit_limit),
  createdAt: r.created_at as string,
})

export const toEntry = (r: Row) => ({
  id: r.id as string,
  objectiveId: r.objective_id as string,
  amount: Number(r.amount),
  type: r.type as string,
  note: r.note as string | null,
  installments: Number(r.installments),
  purchaseDate: r.purchase_date as string,
  createdAt: r.created_at as string,
  transactionId: r.transaction_id as string | null,
})

export const toRecurring = (r: Row) => ({
  id: r.id as string,
  amount: Number(r.amount),
  type: r.type as string,
  category: r.category as string,
  note: r.note as string | null,
  frequency: r.frequency as string,
  startDate: r.start_date as string,
  endDate: r.end_date as string | null,
  lastGeneratedAt: r.last_generated_at as string | null,
  isActive: Boolean(r.is_active),
  createdAt: r.created_at as string,
})

/** Resultado de una sentencia con RETURNING dentro de un db.batch(). */
export const returned = (results: D1Result[], i: number) => (results[i].results as Row[])[0]

/** Sentencia que suma `delta` al saldo (y opcionalmente al objetivo), en centavos exactos. */
export const bumpObjective = (db: D1Database, id: string, delta: number, targetDelta = 0) =>
  db
    .prepare(
      'UPDATE financial_objectives SET current_amount = ROUND(current_amount + ?2, 2), target_amount = ROUND(target_amount + ?3, 2) WHERE id = ?1 RETURNING *',
    )
    .bind(id, delta, targetDelta)
