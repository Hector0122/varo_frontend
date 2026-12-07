// Convierte un `pg_dump` (formato plano) del Postgres de Railway en SQL para D1:
//
//   node scripts/pg-to-d1.ts varo-respaldo.sql [--email tu@correo] > varo-d1.sql
//   npx wrangler d1 execute varo --remote --file varo-d1.sql
//
// Si el respaldo está en formato custom (`pg_dump -Fc`, archivo .dump), primero
// pásalo a plano sin conectarte a nada: `pg_restore -f varo-respaldo.sql varo.dump`.
//
// - Conserva los UUID de todo (movimientos, tarjetas, metas, entradas...).
// - Solo pasa los datos de una persona (`--email`, o la única que haya).
// - Decimal -> número; timestamp(3) de Prisma (sin zona, en UTC) -> ISO 8601 UTC.
// No se conecta a ninguna base: solo lee el archivo del dump.
import { readFileSync } from 'node:fs'

type Field = string | null
export interface Table {
  columns: string[]
  rows: Field[][]
}

/** Lee los bloques `COPY public."<Tabla>" (...) FROM stdin;` del dump. */
export function parseDump(dump: string): Map<string, Table> {
  const tables = new Map<string, Table>()
  const lines = dump.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /^COPY (?:"?public"?\.)?"?(\w+)"? \((.+)\) FROM stdin;$/.exec(lines[i])
    if (!m) continue
    const columns = m[2].split(', ').map((c) => c.replace(/"/g, ''))
    const rows: Field[][] = []
    for (i++; lines[i] !== '\\.'; i++) {
      if (i >= lines.length) throw new Error(`COPY de ${m[1]} sin terminar`)
      rows.push(lines[i].split('\t').map(decodeCopyField))
    }
    tables.set(m[1], { columns, rows })
  }
  return tables
}

const ESCAPES: Record<string, string> = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }

/** Formato texto de COPY: `\N` es NULL y el resto usa escapes con barra. */
export function decodeCopyField(field: string): Field {
  if (field === '\\N') return null
  return field.replace(/\\(x[0-9a-fA-F]{1,2}|[0-7]{1,3}|.)/g, (_, e: string) =>
    e[0] === 'x' ? String.fromCharCode(parseInt(e.slice(1), 16))
    : /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8))
    : (ESCAPES[e] ?? e),
  )
}

/**
 * timestamp de pg_dump -> ISO con ms en UTC. Prisma guarda DateTime como
 * `timestamp(3) without time zone` en UTC (`2026-11-17 12:00:00.123`); si
 * trae zona (`+00`, `-06`) se respeta.
 */
export function pgTimestampToIso(ts: Field): string | null {
  if (ts === null) return null
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d+))?(?:([+-]\d\d)(?::?(\d\d))?(?::?\d\d)?)?$/.exec(ts)
  if (!m) throw new Error(`Fecha con formato inesperado: ${ts}`)
  const ms = (m[3] ?? '').padEnd(3, '0').slice(0, 3)
  return new Date(`${m[1]}T${m[2]}.${ms}${m[4] ? `${m[4]}:${m[5] ?? '00'}` : 'Z'}`).toISOString()
}

/** numeric(65,30) -> número (pesos con centavos). */
const toNum = (v: Field) => (v === null ? null : Number(v))
const toBool = (v: Field) => (v === 't' ? 1 : 0)
const sqlLiteral = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`)

function rowsOf(tables: Map<string, Table>, name: string): Record<string, Field>[] {
  const t = tables.get(name)
  if (!t) throw new Error(`El dump no trae datos de la tabla ${name} (¿es un pg_dump en formato plano? Si es .dump, usa pg_restore -f primero)`)
  return t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])))
}

function insert(table: string, row: Record<string, string | number | null>): string {
  const cols = Object.keys(row)
  return `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => sqlLiteral(row[c])).join(', ')});`
}

export function convert(dump: string, email?: string): { sql: string; counts: Record<string, number>; user: string } {
  const tables = parseDump(dump)
  const users = rowsOf(tables, 'User')
  const user = email ? users.find((u) => u.email === email) : users.length === 1 ? users[0] : undefined
  if (!user) {
    throw new Error(
      email ? `No hay ningún usuario con el correo ${email}` : `Hay ${users.length} usuarios: elige uno con --email (${users.map((u) => u.email).join(', ')})`,
    )
  }
  const mine = (r: Record<string, Field>) => r.userId === user.id
  const objectives = rowsOf(tables, 'FinancialObjective').filter(mine)
  const myObjective = new Set(objectives.map((o) => o.id))
  const ofMyObjective = (r: Record<string, Field>) => myObjective.has(r.objectiveId)

  // Orden de las llaves foráneas: movimientos y objetivos antes que sus entradas.
  const out: Record<string, string[]> = {
    transactions: rowsOf(tables, 'Transaction').filter(mine).map((r) =>
      insert('transactions', { id: r.id, amount: toNum(r.amount), type: r.type, category: r.category, note: r.note, date: pgTimestampToIso(r.date) }),
    ),
    categories: rowsOf(tables, 'Category').filter(mine).map((r) => insert('categories', { id: r.id, name: r.name, type: r.type })),
    financial_objectives: objectives.map((r) =>
      insert('financial_objectives', {
        id: r.id,
        type: r.type,
        name: r.name,
        target_amount: toNum(r.targetAmount),
        current_amount: toNum(r.currentAmount),
        saving_allocation: toNum(r.savingAllocation),
        due_date: pgTimestampToIso(r.dueDate),
        statement_day: toNum(r.statementDay),
        next_payment: toNum(r.nextPayment),
        interest_rate: toNum(r.interestRate),
        balance_date: pgTimestampToIso(r.balanceDate),
        credit_limit: toNum(r.creditLimit),
        created_at: pgTimestampToIso(r.createdAt),
      }),
    ),
    objective_entries: rowsOf(tables, 'ObjectiveEntry').filter(ofMyObjective).map((r) =>
      insert('objective_entries', {
        id: r.id,
        objective_id: r.objectiveId,
        amount: toNum(r.amount),
        type: r.type,
        note: r.note,
        installments: toNum(r.installments),
        purchase_date: pgTimestampToIso(r.purchaseDate),
        created_at: pgTimestampToIso(r.createdAt),
        transaction_id: r.transactionId,
      }),
    ),
    objective_forecast_snapshots: rowsOf(tables, 'ObjectiveForecastSnapshot').filter(ofMyObjective).map((r) =>
      insert('objective_forecast_snapshots', {
        id: r.id,
        objective_id: r.objectiveId,
        projected_date: pgTimestampToIso(r.projectedDate),
        monthly_rate: toNum(r.monthlyRate),
        confidence_score: toNum(r.confidenceScore),
        created_at: pgTimestampToIso(r.createdAt),
      }),
    ),
    recurring_transactions: rowsOf(tables, 'RecurringTransaction').filter(mine).map((r) =>
      insert('recurring_transactions', {
        id: r.id,
        amount: toNum(r.amount),
        type: r.type,
        category: r.category,
        note: r.note,
        frequency: r.frequency,
        start_date: pgTimestampToIso(r.startDate),
        end_date: pgTimestampToIso(r.endDate),
        last_generated_at: pgTimestampToIso(r.lastGeneratedAt),
        is_active: toBool(r.isActive),
        created_at: pgTimestampToIso(r.createdAt),
      }),
    ),
  }

  const sql = [`-- Generado por scripts/pg-to-d1.ts para ${user.email}. Correr sobre una D1 recién migrada.`, ...Object.values(out).flat(), ''].join('\n')
  return { sql, user: user.email!, counts: Object.fromEntries(Object.entries(out).map(([t, rows]) => [t, rows.length])) }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, ...rest] = process.argv.slice(2)
  if (!file) {
    console.error('Uso: node scripts/pg-to-d1.ts <dump.sql> [--email tu@correo] > varo-d1.sql')
    process.exit(1)
  }
  const emailIndex = rest.indexOf('--email')
  const { sql, counts, user } = convert(readFileSync(file, 'utf-8'), emailIndex >= 0 ? rest[emailIndex + 1] : undefined)
  process.stdout.write(sql)
  // stderr, para no mezclarlo con el SQL
  console.error(`Datos de ${user}:`, counts)
}
