// Dobles de prueba (como en veya): un D1 sobre node:sqlite que corre las
// migraciones reales y un fetch falso para Groq. Solo implementa lo que usa el Worker.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'
import worker from '../src/index'
import type { Env } from '../src/env'

class FakeStatement {
  args: SQLInputValue[] = []
  constructor(private db: DatabaseSync, private sql: string) {}
  bind(...args: unknown[]) {
    this.args = args as SQLInputValue[]
    return this
  }
  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.args) as T | undefined) ?? null
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.args) as T[] }
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args)
    return { meta: { changes: Number(r.changes) } }
  }
}

export function createFakeD1() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON') // D1 siempre las revisa
  const dir = fileURLToPath(new URL('../migrations/', import.meta.url).href)
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.exec(readFileSync(dir + f, 'utf-8'))
  const d1 = {
    prepare: (sql: string) => new FakeStatement(db, sql),
    async batch(stmts: FakeStatement[]) {
      db.exec('BEGIN')
      try {
        const out = []
        for (const s of stmts) out.push(await s.all())
        db.exec('COMMIT')
        return out
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
  return { d1: d1 as unknown as D1Database, sqlite: db }
}

/** Responde a cada fetch con lo que devuelva `handler` (JSON), o 500 si devuelve undefined. */
export function mockFetch(handler: (url: URL, body: any) => unknown) {
  const spy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const out = handler(new URL(String(input)), typeof init?.body === 'string' ? JSON.parse(init.body) : undefined)
    return out === undefined ? new Response('caído', { status: 500 }) : Response.json(out)
  })
  vi.stubGlobal('fetch', spy)
  return spy
}

/** Respuesta de Groq con `content` como texto del modelo. */
export const groqReply = (content: string) => ({ choices: [{ message: { content } }] })

export const TOKEN = 'test-token-0123456789'

export function createHarness(env: Partial<Env> = {}) {
  const { d1, sqlite } = createFakeD1()
  // ASSETS falso: responde con la ruta pedida (en producción, la PWA de ../web/dist).
  const ASSETS = { fetch: async (req: Request) => new Response(`pwa ${new URL(req.url).pathname}`) } as unknown as Fetcher
  const fullEnv: Env = { DB: d1, ASSETS, SYNC_TOKEN: TOKEN, GROQ_API_KEY: 'groq-key', ...env }
  const raw = (method: string, path: string, body?: unknown, token: string | null = TOKEN) => {
    const headers: Record<string, string> = {}
    if (token !== null) headers.authorization = `Bearer ${token}`
    if (body !== undefined) headers['content-type'] = 'application/json'
    return worker.fetch(new Request(`https://varo.test/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), fullEnv)
  }
  const call = async (method: string, path: string, body?: unknown, token: string | null = TOKEN) => {
    const res = await raw(method, path, body, token)
    return { status: res.status, body: (await res.json()) as any }
  }
  /** POST que debe salir bien; devuelve el cuerpo. */
  const post = async (path: string, body: unknown) => {
    const res = await call('POST', path, body)
    if (res.status !== 201) throw new Error(`${path}: ${res.status} ${JSON.stringify(res.body)}`)
    return res.body
  }
  const objective = (path = '') => async (id: string) => (await call('GET', `/objectives/${id}${path}`)).body
  return { env: fullEnv, raw, call, post, sqlite, getObjective: objective() }
}

/** Llaves de los tipos del frontend (src/types/index.ts), sin `userId`. */
export const TRANSACTION_KEYS = ['id', 'amount', 'type', 'category', 'note', 'date'].sort()
export const OBJECTIVE_KEYS = [
  'id', 'type', 'name', 'targetAmount', 'currentAmount', 'savingAllocation', 'dueDate', 'statementDay',
  'nextPayment', 'interestRate', 'balanceDate', 'creditLimit', 'createdAt',
].sort()
export const ENTRY_KEYS = ['id', 'objectiveId', 'amount', 'type', 'note', 'installments', 'purchaseDate', 'createdAt', 'transactionId'].sort()
