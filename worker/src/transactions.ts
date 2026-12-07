// Movimientos: portado de TransactionsService (backend Nest) con SQL directo.
// Lo que en Prisma era un $transaction aquí es un db.batch() (atómico en D1).
import { bumpObjective, returned, toCategory, toTransaction, toTransactionWithEntry, uuid } from './db'
import { safeRecalculate } from './forecast'
import { categorizeWithAi } from './groq'
import { badRequest, notFound } from './http'
import { parseDateInput } from './lib/date.util'
import { KEYWORD_CATEGORIES, matchUserCategory, parseStatement } from './lib/statement.parser'
import { objectiveEntrySign } from './objectives'

type Row = Record<string, unknown>

export interface NewTransaction {
  amount: number
  type: string
  category: string
  note?: string
  date: string
}

export interface TransactionUpdate extends Partial<NewTransaction> {
  note?: string
  /** Con qué se pagó: id de tarjeta o cuenta; null = efectivo. Sin el campo no cambia. */
  paidWith?: string | null
}

const SORT_COLUMNS: Record<string, string> = { amount: 'amount', date: 'date' }

export async function list(db: D1Database, f: { type?: string; category?: string; sortBy?: string; sortOrder?: string }) {
  const where: string[] = []
  const args: string[] = []
  if (f.type) where.push(`t.type = ?${args.push(f.type)}`)
  if (f.category) where.push(`t.category = ?${args.push(f.category)}`)
  const column = SORT_COLUMNS[f.sortBy ?? ''] ?? 'date'
  const order = f.sortBy && SORT_COLUMNS[f.sortBy] && f.sortOrder === 'asc' ? 'ASC' : 'DESC'
  const { results } = await db
    .prepare(
      `SELECT t.*, e.objective_id AS entry_objective_id, e.type AS entry_type
       FROM transactions t LEFT JOIN objective_entries e ON e.transaction_id = t.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY t.${column} ${order}`,
    )
    .bind(...args)
    .all<Row>()
  return results.map(toTransactionWithEntry)
}

async function findOne(db: D1Database, id: string) {
  const row = await db.prepare('SELECT * FROM transactions WHERE id = ?').bind(id).first<Row>()
  if (!row) throw notFound('Transaction not found')
  return toTransaction(row)
}

const insertTransaction = (db: D1Database, t: NewTransaction & { id?: string; date: string }) =>
  db
    .prepare('INSERT INTO transactions (id, amount, type, category, note, date) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
    .bind(t.id ?? uuid(), t.amount, t.type, t.category, t.note ?? null, t.date)

export async function create(db: D1Database, dto: NewTransaction) {
  const row = await insertTransaction(db, { ...dto, date: parseDateInput(dto.date).toISOString() }).first<Row>()
  await safeRecalculate(db)
  return toTransaction(row!)
}

/** Varios movimientos de una vez (importar estado de cuenta o fijos atrasados): un solo recálculo. */
export async function createMany(db: D1Database, dtos: NewTransaction[]) {
  const rows = dtos.map((d) => ({ id: uuid(), amount: d.amount, type: d.type, category: d.category, note: d.note ?? null, date: parseDateInput(d.date).toISOString() }))
  // Categorías nuevas que haya sugerido la IA, para que aparezcan en la app.
  const categories = [...new Map(dtos.map((d) => [d.category, d.type])).entries()].map(([name, type]) => ({ id: uuid(), name, type }))
  await db.batch([
    db
      .prepare(
        `INSERT INTO transactions (id, amount, type, category, note, date)
         SELECT j.value ->> 'id', j.value ->> 'amount', j.value ->> 'type', j.value ->> 'category', j.value ->> 'note', j.value ->> 'date'
         FROM json_each(?1) AS j`,
      )
      .bind(JSON.stringify(rows)),
    db
      .prepare(
        `INSERT INTO categories (id, name, type)
         SELECT j.value ->> 'id', j.value ->> 'name', j.value ->> 'type' FROM json_each(?1) AS j WHERE true
         ON CONFLICT (name) DO NOTHING`,
      )
      .bind(JSON.stringify(categories)),
  ])
  await safeRecalculate(db)
  return { count: rows.length }
}

async function linkedEntry(db: D1Database, transactionId: string) {
  return db
    .prepare(
      `SELECT e.*, o.type AS objective_type FROM objective_entries e
       JOIN financial_objectives o ON o.id = e.objective_id WHERE e.transaction_id = ?`,
    )
    .bind(transactionId)
    .first<Row>()
}

export async function update(db: D1Database, id: string, dto: TransactionUpdate) {
  const existing = await findOne(db, id)
  const entry = await linkedEntry(db, id)

  const amountChanged = dto.amount !== undefined && dto.amount !== existing.amount
  const delta = amountChanged ? dto.amount! - existing.amount : 0

  // Cambiar "Pagado con": se quita la entrada de la tarjeta/cuenta anterior y se crea en la nueva.
  const relink = dto.paidWith !== undefined && dto.paidWith !== ((entry?.objective_id as string | undefined) ?? null)
  let target: { id: string; type: string } | null = null
  if (relink) {
    if (entry && !['INCREASE', 'WITHDRAW'].includes(entry.type as string)) {
      throw badRequest('Este movimiento viene de una deuda o meta: cámbialo desde ahí')
    }
    if ((dto.type ?? existing.type) !== 'EXPENSE') throw badRequest('Solo los gastos tienen "Pagado con"')
    if (dto.paidWith) {
      target = await db.prepare('SELECT id, type FROM financial_objectives WHERE id = ?').bind(dto.paidWith).first<{ id: string; type: string }>()
      if (!target) throw notFound('Tarjeta o cuenta no encontrada')
    }
  }

  const stmts: D1PreparedStatement[] = []
  if (relink) {
    const amount = dto.amount ?? existing.amount
    if (entry) {
      stmts.push(db.prepare('DELETE FROM objective_entries WHERE id = ?').bind(entry.id))
      const sign = objectiveEntrySign(entry.objective_type as string, entry.type as string)
      // applyEntry sube targetAmount en cada compra (INCREASE): se revierte igual.
      stmts.push(bumpObjective(db, entry.objective_id as string, -sign * Number(entry.amount), entry.type === 'INCREASE' ? -Number(entry.amount) : 0))
    }
    if (target) {
      const type = target.type === 'DEBT_PAYOFF' ? 'INCREASE' : 'WITHDRAW'
      const purchaseDate = dto.date ? parseDateInput(dto.date).toISOString() : existing.date
      stmts.push(
        db
          .prepare(
            'INSERT INTO objective_entries (id, objective_id, amount, type, installments, purchase_date, created_at, transaction_id) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
          )
          .bind(uuid(), target.id, amount, type, purchaseDate, new Date().toISOString(), id),
      )
      const sign = objectiveEntrySign(target.type, type)
      stmts.push(bumpObjective(db, target.id, sign * amount, type === 'INCREASE' ? amount : 0))
    }
  } else if (amountChanged && entry) {
    stmts.push(db.prepare('UPDATE objective_entries SET amount = ? WHERE id = ?').bind(dto.amount, entry.id))
    const sign = objectiveEntrySign(entry.objective_type as string, entry.type as string)
    stmts.push(bumpObjective(db, entry.objective_id as string, sign * delta))
  }

  const set: Record<string, unknown> = {}
  if (dto.amount !== undefined) set.amount = dto.amount
  if (dto.type) set.type = dto.type
  if (dto.category) set.category = dto.category
  if (dto.note !== undefined) set.note = dto.note
  if (dto.date) set.date = parseDateInput(dto.date).toISOString()
  const cols = Object.keys(set)
  stmts.push(
    cols.length
      ? db.prepare(`UPDATE transactions SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ? RETURNING *`).bind(...Object.values(set), id)
      : db.prepare('SELECT * FROM transactions WHERE id = ?').bind(id),
  )

  const results = await db.batch(stmts)
  await safeRecalculate(db)
  return toTransaction(returned(results, results.length - 1))
}

export async function remove(db: D1Database, id: string) {
  await findOne(db, id)
  const entry = await linkedEntry(db, id)
  const stmts: D1PreparedStatement[] = []
  if (entry) {
    stmts.push(db.prepare('DELETE FROM objective_entries WHERE id = ?').bind(entry.id))
    const sign = objectiveEntrySign(entry.objective_type as string, entry.type as string)
    stmts.push(bumpObjective(db, entry.objective_id as string, -sign * Number(entry.amount)))
  }
  stmts.push(db.prepare('DELETE FROM transactions WHERE id = ? RETURNING *').bind(id))
  const results = await db.batch(stmts)
  await safeRecalculate(db)
  return toTransaction(returned(results, results.length - 1))
}

/**
 * Movimientos de un estado de cuenta con una categoría sugerida, para revisar
 * antes de guardar. Antes recibía el PDF; ahora recibe su texto, que la PWA
 * saca en el navegador con la misma librería (pdf-parse): leer un PDF no cabe
 * en los 10 ms de CPU de un Worker gratis. A la IA solo van las descripciones.
 */
export async function importStatement(db: D1Database, apiKey: string | undefined, text: string) {
  const rows = parseStatement(text)
  if (!rows.length) {
    throw badRequest('No encontré movimientos en este PDF. ¿Es un estado de cuenta con texto (no escaneado)?')
  }
  const { results } = await db.prepare(`SELECT * FROM categories WHERE type IN ('EXPENSE', 'BOTH')`).all<Row>()
  const userCategories = results.map(toCategory).map((c) => c.name)
  const expenses = [...new Set(rows.filter((r) => r.type === 'EXPENSE').map((r) => r.description))]

  // Primero palabras clave de comercios comunes (no falla nunca); el resto, a Groq.
  const map: Record<string, string> = {}
  for (const d of expenses) {
    const hit = KEYWORD_CATEGORIES.find(([re]) => re.test(d))
    if (hit) map[d] = matchUserCategory(hit[1], userCategories)
  }
  Object.assign(map, await categorizeWithAi(apiKey, expenses.filter((d) => !map[d]), userCategories))

  return rows.map((r) => ({ ...r, category: r.type === 'INCOME' ? 'Abono' : (map[r.description] ?? 'Otro') }))
}

export async function exportCsv(db: D1Database) {
  const { results } = await db.prepare('SELECT * FROM transactions ORDER BY date DESC').all<Row>()
  const headers = ['Fecha', 'Tipo', 'Categoria', 'Monto', 'Nota']
  const rows = results.map(toTransaction).map((t) => [t.date.split('T')[0], t.type, t.category, String(t.amount), t.note ?? ''])
  return [
    headers.join(','),
    ...rows.map((row) =>
      row
        .map((cell) => {
          const escaped = String(cell).replace(/"/g, '""')
          return escaped.includes(',') || escaped.includes('\n') || escaped.includes('"') ? `"${escaped}"` : escaped
        })
        .join(','),
    ),
  ].join('\n')
}
