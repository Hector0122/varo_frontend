// Gastos e ingresos fijos: portado de RecurringTransactionsService. El cron
// de Nest (cada medianoche) ahora es un Cron Trigger del Worker.
import { nowIso, toRecurring, uuid } from './db'
import { safeRecalculate } from './forecast'
import { notFound } from './http'
import { latestOccurrence, utcDay, type Frequency } from './lib/occurrence.util'

type Row = Record<string, unknown>

export const FREQUENCIES: Frequency[] = ['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'YEARLY']

export interface RecurringInput {
  amount: number
  type: string
  category: string
  note?: string
  frequency: string
  startDate: string
  endDate?: string | null
  isActive?: boolean
}

const COLUMNS: Record<string, string> = {
  amount: 'amount',
  type: 'type',
  category: 'category',
  note: 'note',
  frequency: 'frequency',
  startDate: 'start_date',
  endDate: 'end_date',
  isActive: 'is_active',
}
const toColumn = (key: string, v: unknown) =>
  key === 'startDate' || key === 'endDate' ? (v ? new Date(v as string).toISOString() : null) : key === 'isActive' ? (v ? 1 : 0) : v

export async function list(db: D1Database) {
  const { results } = await db.prepare('SELECT * FROM recurring_transactions ORDER BY created_at DESC').all<Row>()
  return results.map(toRecurring)
}

export async function findOne(db: D1Database, id: string) {
  const row = await db.prepare('SELECT * FROM recurring_transactions WHERE id = ?').bind(id).first<Row>()
  if (!row) throw notFound('Recurring transaction not found')
  return toRecurring(row)
}

export async function create(db: D1Database, dto: RecurringInput) {
  const row = await db
    .prepare(
      `INSERT INTO recurring_transactions (id, amount, type, category, note, frequency, start_date, end_date, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?) RETURNING *`,
    )
    .bind(uuid(), dto.amount, dto.type, dto.category, dto.note ?? null, dto.frequency, toColumn('startDate', dto.startDate), toColumn('endDate', dto.endDate), nowIso())
    .first<Row>()
  return toRecurring(row!)
}

export async function update(db: D1Database, id: string, dto: Partial<RecurringInput>) {
  await findOne(db, id)
  const set: Record<string, unknown> = {}
  for (const [key, col] of Object.entries(COLUMNS)) {
    const v = dto[key as keyof RecurringInput]
    // Como en Nest: type, category, frequency y startDate vacíos no cambian nada.
    if (v === undefined || (['type', 'category', 'frequency', 'startDate'].includes(key) && !v)) continue
    set[col] = toColumn(key, v)
  }
  const cols = Object.keys(set)
  const row = await (cols.length
    ? db.prepare(`UPDATE recurring_transactions SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ? RETURNING *`).bind(...Object.values(set), id)
    : db.prepare('SELECT * FROM recurring_transactions WHERE id = ?').bind(id)
  ).first<Row>()
  return toRecurring(row!)
}

export async function remove(db: D1Database, id: string) {
  await findOne(db, id)
  const row = await db.prepare('DELETE FROM recurring_transactions WHERE id = ? RETURNING *').bind(id).first<Row>()
  return toRecurring(row!)
}

/**
 * Cada día registra los fijos cuya fecha más reciente (según su frecuencia y
 * su día de inicio) aún no se generó. Todo en un db.batch y un solo recálculo.
 * shortcut: si el cron no corrió varios periodos solo genera el último (igual que Nest); cambiar si se nota.
 */
export async function processRecurring(db: D1Database, now = new Date()) {
  const today = utcDay(now)
  const recurring = (await db.prepare('SELECT * FROM recurring_transactions WHERE is_active = 1').all<Row>()).results.map(toRecurring)
  const stmts: D1PreparedStatement[] = []
  for (const rt of recurring) {
    const due = latestOccurrence(new Date(rt.startDate), rt.frequency as Frequency, today)
    if (!due) continue
    if (rt.endDate && due > new Date(rt.endDate)) continue
    if (rt.lastGeneratedAt && utcDay(new Date(rt.lastGeneratedAt)) >= due) continue
    stmts.push(
      db
        .prepare('INSERT INTO transactions (id, amount, type, category, note, date) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(uuid(), rt.amount, rt.type, rt.category, rt.note ? `${rt.note} (recurrente)` : 'Recurrente', due.toISOString()),
      db.prepare('UPDATE recurring_transactions SET last_generated_at = ? WHERE id = ?').bind(due.toISOString(), rt.id),
    )
  }
  if (!stmts.length) return 0
  await db.batch(stmts)
  await safeRecalculate(db)
  return stmts.length / 2
}
