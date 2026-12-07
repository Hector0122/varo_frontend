// Gastos e ingresos fijos: portado de RecurringTransactionsService. El cron
// de Nest (cada medianoche) ahora es un Cron Trigger del Worker.
import { nowIso, toRecurring, uuid } from './db'
import { safeRecalculate } from './forecast'
import { notFound } from './http'
import { nthOccurrence, utcDay, type Frequency } from './lib/occurrence.util'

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

// Inserta las ocurrencias (JSON en un solo parámetro, sin tope de 100 binds de D1) salvo las que ya
// estén: por cada tipo + categoría + día UTC solo entran las que pasen de los movimientos que ya hay
// ese día (capturados a mano o generados antes). Así un Sueldo anotado a mano no se duplica y dos
// fijos con la misma categoría el mismo día (las dos Escuela) entran los dos.
const INSERT_OCCURRENCES = `
  INSERT INTO transactions (id, amount, type, category, note, date)
  SELECT id, amount, type, category, note, date FROM (
    SELECT value->>'id' AS id, value->>'amount' AS amount, value->>'type' AS type, value->>'category' AS category,
           value->>'note' AS note, value->>'date' AS date,
           ROW_NUMBER() OVER (PARTITION BY value->>'type', value->>'category', substr(value->>'date', 1, 10)) AS nth
    FROM json_each(?)
  ) o
  WHERE nth > (SELECT count(*) FROM transactions t
               WHERE t.type = o.type AND t.category = o.category AND substr(t.date, 1, 10) = substr(o.date, 1, 10))
  RETURNING id`
const UPDATE_GENERATED = `
  UPDATE recurring_transactions SET last_generated_at = g.value->>'at'
  FROM json_each(?) g WHERE recurring_transactions.id = g.value->>'id'`

/**
 * Registra cada fecha que tocó (según frecuencia y día de inicio) desde la
 * última generada, o desde start_date si no hay, hasta hoy y sin pasar de
 * end_date, cada una con su fecha real. `fromStart` (el backfill) ignora
 * last_generated_at y recorre todo desde start_date; correrlo dos veces no
 * duplica. Un db.batch de 2 sentencias y un solo recálculo. Devuelve cuántos
 * movimientos creó.
 */
export async function processRecurring(db: D1Database, now = new Date(), fromStart = false) {
  const today = utcDay(now).getTime()
  const recurring = (await db.prepare('SELECT * FROM recurring_transactions WHERE is_active = 1').all<Row>()).results.map(toRecurring)
  const occurrences: Row[] = []
  const generated: { id: string; at: string }[] = []
  for (const rt of recurring) {
    const after = !fromStart && rt.lastGeneratedAt ? utcDay(new Date(rt.lastGeneratedAt)).getTime() : -Infinity
    const end = rt.endDate ? new Date(rt.endDate).getTime() : Infinity
    let last: Date | null = null
    for (let n = 0; ; n++) {
      const due = nthOccurrence(new Date(rt.startDate), rt.frequency as Frequency, n)
      if (due.getTime() > today || due.getTime() > end) break
      if (due.getTime() <= after) continue
      last = due
      const note = rt.note ? `${rt.note} (recurrente)` : 'Recurrente'
      occurrences.push({ id: uuid(), amount: rt.amount, type: rt.type, category: rt.category, note, date: due.toISOString() })
    }
    if (last) generated.push({ id: rt.id, at: last.toISOString() })
  }
  if (!occurrences.length) return 0
  const [inserted] = await db.batch([
    db.prepare(INSERT_OCCURRENCES).bind(JSON.stringify(occurrences)),
    db.prepare(UPDATE_GENERATED).bind(JSON.stringify(generated)),
  ])
  if (inserted.results.length) await safeRecalculate(db)
  return inserted.results.length
}
