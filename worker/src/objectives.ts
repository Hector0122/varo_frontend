// Metas de ahorro / cuentas (SAVING_GOAL) y deudas / tarjetas (DEBT_PAYOFF):
// portado de FinancialObjectivesController + FinancialObjectivesService.
import { bumpObjective, nowIso, returned, toEntry, toObjective, uuid, type Objective } from './db'
import { forecastFor, safeRecalculate } from './forecast'
import { badRequest, notFound } from './http'
import { addCycles, getBillingCycleCut, getCurrentBillingPeriod } from './lib/billing-cycle.util'
import { parseDateInput } from './lib/date.util'
import { buildDebtSchedule, splitInstallments } from './lib/debt-schedule'

type Row = Record<string, unknown>
export type ObjectiveType = Objective['type']
export type EntryType = 'ADD' | 'WITHDRAW' | 'PAYMENT' | 'INCREASE'

export const SYSTEM_CATEGORIES = { DEBT_PAYMENT: 'Debt Payment', SAVINGS: 'Savings' } as const
export const OBJECTIVE_TYPES: ObjectiveType[] = ['SAVING_GOAL', 'DEBT_PAYOFF']
export const ENTRY_TYPES: EntryType[] = ['ADD', 'WITHDRAW', 'PAYMENT', 'INCREASE']
const ALLOWED_ENTRY_TYPES: Record<ObjectiveType, EntryType[]> = { SAVING_GOAL: ['ADD', 'WITHDRAW'], DEBT_PAYOFF: ['PAYMENT', 'INCREASE'] }
const NOT_FOUND = 'Financial objective not found'

export function objectiveEntrySign(objectiveType: string, entryType: string): 1 | -1 {
  if (objectiveType === 'SAVING_GOAL') return entryType === 'ADD' ? 1 : -1
  return entryType === 'INCREASE' ? 1 : -1
}

export interface ObjectiveInput {
  type: ObjectiveType
  name: string
  targetAmount: number
  savingAllocation?: number
  dueDate?: string | null
  statementDay?: number
  currentAmount?: number
  nextPayment?: number
  interestRate?: number
  balanceDate?: string
  creditLimit?: number
}

export interface EntryInput {
  type: EntryType
  amount: number
  category?: string
  note?: string
  installments?: number
  date?: string
  currentInstallment?: number
}

// Campo JSON -> columna, para crear y editar.
const COLUMNS: Record<string, string> = {
  name: 'name',
  targetAmount: 'target_amount',
  currentAmount: 'current_amount',
  savingAllocation: 'saving_allocation',
  dueDate: 'due_date',
  statementDay: 'statement_day',
  nextPayment: 'next_payment',
  interestRate: 'interest_rate',
  balanceDate: 'balance_date',
  creditLimit: 'credit_limit',
}
// dueDate y balanceDate llegan como fecha y se guardaban con `new Date(...)`.
const asDate = (v: string | null) => (v ? new Date(v).toISOString() : null)

export async function list(db: D1Database, type?: ObjectiveType) {
  const { results } = await (type
    ? db.prepare('SELECT * FROM financial_objectives WHERE type = ? ORDER BY created_at DESC').bind(type)
    : db.prepare('SELECT * FROM financial_objectives ORDER BY created_at DESC')
  ).all<Row>()
  return results.map(toObjective)
}

export async function findOne(db: D1Database, id: string) {
  const row = await db.prepare('SELECT * FROM financial_objectives WHERE id = ?').bind(id).first<Row>()
  if (!row) throw notFound(NOT_FOUND)
  return toObjective(row)
}

export async function create(db: D1Database, dto: ObjectiveInput) {
  // Para una deuda, currentAmount es el saldo pendiente: empieza igual al total
  // (si no, una deuda recién creada se vería pagada y rechazaría cualquier pago).
  const currentAmount = dto.currentAmount ?? (dto.type === 'DEBT_PAYOFF' ? dto.targetAmount : 0)
  const values: Record<string, unknown> = { id: uuid(), type: dto.type, created_at: nowIso(), current_amount: currentAmount }
  for (const [key, col] of Object.entries(COLUMNS)) {
    const v = dto[key as keyof ObjectiveInput]
    if (v !== undefined && key !== 'currentAmount') values[col] = key === 'dueDate' || key === 'balanceDate' ? asDate(v as string | null) : v
  }
  const cols = Object.keys(values)
  const row = await db
    .prepare(`INSERT INTO financial_objectives (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) RETURNING *`)
    .bind(...Object.values(values))
    .first<Row>()
  return toObjective(row!)
}

export async function update(db: D1Database, id: string, dto: Partial<Omit<ObjectiveInput, 'type'>>) {
  await findOne(db, id)
  const set: Record<string, unknown> = {}
  for (const [key, col] of Object.entries(COLUMNS)) {
    const v = dto[key as keyof typeof dto]
    if (v !== undefined) set[col] = key === 'dueDate' || key === 'balanceDate' ? asDate(v as string | null) : v
  }
  const cols = Object.keys(set)
  const row = await (cols.length
    ? db.prepare(`UPDATE financial_objectives SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ? RETURNING *`).bind(...Object.values(set), id)
    : db.prepare('SELECT * FROM financial_objectives WHERE id = ?').bind(id)
  ).first<Row>()
  return toObjective(row!)
}

export async function remove(db: D1Database, id: string) {
  await findOne(db, id)
  const results = await db.batch([
    db.prepare('DELETE FROM objective_forecast_snapshots WHERE objective_id = ?').bind(id),
    db.prepare('DELETE FROM objective_entries WHERE objective_id = ?').bind(id),
    db.prepare('DELETE FROM financial_objectives WHERE id = ? RETURNING *').bind(id),
  ])
  return toObjective(returned(results, 2))
}

export async function getEntries(db: D1Database, objectiveId: string, types: EntryType[] = ENTRY_TYPES) {
  const { results } = await db
    .prepare(`SELECT * FROM objective_entries WHERE objective_id = ? AND type IN (${types.map(() => '?').join(', ')}) ORDER BY created_at DESC`)
    .bind(objectiveId, ...types)
    .all<Row>()
  return results.map(toEntry)
}

async function scheduleFor(db: D1Database, debt: Objective) {
  const entries = await getEntries(db, debt.id, ['INCREASE', 'PAYMENT'])
  return buildDebtSchedule({
    statementDay: debt.statementDay ?? 1,
    dueDate: debt.dueDate ? new Date(debt.dueDate) : null,
    currentAmount: debt.currentAmount,
    entries: entries.map((e) => ({
      id: e.id,
      type: e.type,
      amount: e.amount,
      installments: e.installments ?? 1,
      purchaseDate: new Date(e.purchaseDate ?? e.createdAt),
      note: e.note,
    })),
    now: new Date(),
  })
}

export async function schedule(db: D1Database, id: string) {
  const objective = await findOne(db, id)
  if (objective.type !== 'DEBT_PAYOFF') throw badRequest('Solo las deudas tienen calendario de pagos')
  return scheduleFor(db, objective)
}

export async function forecast(db: D1Database, id: string) {
  return forecastFor(db, await findOne(db, id))
}

function linkedTransaction(objective: Objective, entryType: EntryType, note?: string, category?: string) {
  if (entryType === 'ADD') return { type: 'EXPENSE', category: SYSTEM_CATEGORIES.SAVINGS, note: note ?? `Ahorro: ${objective.name}` }
  // Pago directo desde la cuenta (p. ej. Mercado Pago): gasto en su categoría y baja el saldo.
  if (entryType === 'WITHDRAW' && category) return { type: 'EXPENSE', category, note: note ?? `Cuenta: ${objective.name}` }
  if (entryType === 'WITHDRAW') return { type: 'INCOME', category: SYSTEM_CATEGORIES.SAVINGS, note: note ?? `Retiro: ${objective.name}` }
  if (entryType === 'PAYMENT') return { type: 'EXPENSE', category: SYSTEM_CATEGORIES.DEBT_PAYMENT, note: note ?? `Pago: ${objective.name}` }
  // Compra con tarjeta: es un gasto (cuenta en la categoría) y sube la deuda.
  if (entryType === 'INCREASE' && category) return { type: 'EXPENSE', category, note: note ?? `Tarjeta: ${objective.name}` }
  return undefined // INCREASE sin categoría (ajuste de saldo) no crea movimiento
}

export async function addEntry(db: D1Database, id: string, dto: EntryInput) {
  const objective = await findOne(db, id)
  if (!ALLOWED_ENTRY_TYPES[objective.type].includes(dto.type)) {
    throw badRequest(`Entry type ${dto.type} is not valid for a ${objective.type} objective`)
  }
  if ((dto.type === 'WITHDRAW' || dto.type === 'PAYMENT') && objective.currentAmount < dto.amount) {
    throw badRequest(dto.type === 'WITHDRAW' ? 'No hay suficiente ahorro para retirar' : 'El pago no puede ser mayor al saldo pendiente')
  }

  let date = dto.date ? parseDateInput(dto.date) : new Date()
  let balanceAmount = dto.amount
  const installments = dto.installments ?? 1
  const current = dto.type === 'INCREASE' ? (dto.currentInstallment ?? 1) : 1
  if (current > installments) throw badRequest('La mensualidad actual no puede ser mayor al número de meses')
  if (current > 1) {
    // Compra ya empezada: la mensualidad `current` cae en el próximo pago, así que
    // la primera fue `current - 1` cortes antes; las ya pagadas no suben el saldo.
    const statementDay = objective.statementDay ?? 1
    const { payableCut } = await scheduleFor(db, objective)
    const firstCut = addCycles(new Date(payableCut), -(current - 1), statementDay)
    date = new Date(firstCut.getTime() + 12 * 60 * 60 * 1000)
    const paid = splitInstallments(dto.amount, installments)
      .slice(0, current - 1)
      .reduce((sum, part) => sum + part, 0)
    balanceAmount = Math.round((dto.amount - paid) * 100) / 100
  }

  const dateIso = date.toISOString()
  const linked = linkedTransaction(objective, dto.type, dto.note, dto.category)
  const transactionId = linked ? uuid() : null
  const stmts: D1PreparedStatement[] = []
  if (linked) {
    stmts.push(
      db
        .prepare('INSERT INTO transactions (id, amount, type, category, note, date) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(transactionId, dto.amount, linked.type, linked.category, linked.note, dateIso),
    )
  }
  stmts.push(
    db
      .prepare(
        'INSERT INTO objective_entries (id, objective_id, amount, type, note, installments, purchase_date, created_at, transaction_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(uuid(), id, dto.amount, dto.type, dto.note || null, dto.type === 'INCREASE' ? installments : 1, dateIso, nowIso(), transactionId),
  )
  stmts.push(bumpObjective(db, id, objectiveEntrySign(objective.type, dto.type) * balanceAmount, dto.type === 'INCREASE' ? dto.amount : 0))
  const results = await db.batch(stmts)
  await safeRecalculate(db)
  return toObjective(returned(results, results.length - 1))
}

/** Lo cargado a cada tarjeta en su periodo de corte actual (compras a meses repartidas). */
export async function monthlySpending(db: D1Database) {
  const debts = await list(db, 'DEBT_PAYOFF')
  const { results } = await db
    .prepare(`SELECT e.* FROM objective_entries e JOIN financial_objectives o ON o.id = e.objective_id WHERE o.type = 'DEBT_PAYOFF' AND e.type = 'INCREASE'`)
    .all<Row>()
  const entries = results.map(toEntry)
  const now = new Date()

  return debts.map((debt) => {
    const statementDay = debt.statementDay ?? 1
    const { cycleCut, periodStart, periodEnd } = getCurrentBillingPeriod(statementDay, now)
    let monthlySpending = 0
    for (const entry of entries.filter((e) => e.objectiveId === debt.id)) {
      const firstCycleCut = getBillingCycleCut(new Date(entry.purchaseDate ?? entry.createdAt), statementDay)
      splitInstallments(entry.amount, entry.installments ?? 1).forEach((portion, m) => {
        if (addCycles(firstCycleCut, m, statementDay).getTime() === cycleCut.getTime()) monthlySpending += portion
      })
    }
    return { debtId: debt.id, monthlySpending: Math.round(monthlySpending * 100) / 100, periodStart, periodEnd }
  })
}
