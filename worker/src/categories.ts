// Categorías (antes por usuario; ahora únicas por nombre) y "Borrar mis datos".
import { toCategory, uuid } from './db'
import { conflict, notFound } from './http'

type Row = Record<string, unknown>

export async function list(db: D1Database, type?: string) {
  const { results } = await (type
    ? db.prepare('SELECT * FROM categories WHERE type = ? ORDER BY name').bind(type)
    : db.prepare('SELECT * FROM categories ORDER BY name')
  ).all<Row>()
  return results.map(toCategory)
}

export async function create(db: D1Database, dto: { name: string; type: string }) {
  if (await db.prepare('SELECT id FROM categories WHERE name = ?').bind(dto.name).first()) {
    throw conflict('Ya existe una categoría con ese nombre')
  }
  const row = await db.prepare('INSERT INTO categories (id, name, type) VALUES (?, ?, ?) RETURNING *').bind(uuid(), dto.name, dto.type).first<Row>()
  return toCategory(row!)
}

export async function remove(db: D1Database, id: string) {
  const row = await db.prepare('DELETE FROM categories WHERE id = ? RETURNING *').bind(id).first<Row>()
  if (!row) throw notFound('Category not found')
  return toCategory(row)
}

/** DELETE /users/me/data: deja todo en ceros (antes conservaba el usuario y su login; ya no hay). */
export async function deleteAllData(db: D1Database) {
  await db.batch(
    ['objective_entries', 'objective_forecast_snapshots', 'financial_objectives', 'transactions', 'recurring_transactions', 'categories'].map((t) =>
      db.prepare(`DELETE FROM ${t}`),
    ),
  )
  return { ok: true }
}
