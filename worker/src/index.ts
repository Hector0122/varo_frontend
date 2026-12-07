// API de varo: el mismo contrato que el backend Nest (/transactions,
// /objectives, /categories, /recurring-transactions, /forecast, /users/me/data)
// bajo /api, con D1 en vez de Postgres. El resto de rutas es la PWA (web/).
// Sin cuentas: todo /api/* exige la llave personal (secreto SYNC_TOKEN).
import { isAuthorized } from './auth'
import * as categories from './categories'
import type { Env } from './env'
import { forecastFor } from './forecast'
import { scanReceipt } from './groq'
import { badRequest, HttpError } from './http'
import * as objectives from './objectives'
import * as recurring from './recurring'
import * as transactions from './transactions'
import { validate } from './validate'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

const MOVE_TYPES = ['INCOME', 'EXPENSE'] as const
const moveRules = { amount: { num: [0.01] }, type: { oneOf: MOVE_TYPES }, category: 'string', note: 'string' } as const
const transactionRules = { ...moveRules, date: 'date' } as const
const objectiveRules = {
  name: 'string',
  targetAmount: { num: [0.01] },
  savingAllocation: { num: [0, 100] },
  dueDate: 'date',
  statementDay: { int: [1] },
  currentAmount: { num: [0] },
  nextPayment: { num: [0] },
  interestRate: { num: [0, 100] },
  balanceDate: 'date',
  creditLimit: { num: [0] },
} as const
const recurringRules = { ...moveRules, frequency: { oneOf: recurring.FREQUENCIES }, startDate: 'date', endDate: 'date' } as const

async function readBody(req: Request): Promise<unknown> {
  const text = await req.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw badRequest('JSON inválido')
  }
}

async function route(req: Request, env: Env, url: URL, path: string): Promise<Response> {
  const db = env.DB
  const method = req.method
  const q = (name: string) => url.searchParams.get(name) ?? undefined
  const body = () => readBody(req)
  const id = path.split('/')[2]
  let m: RegExpMatchArray | null

  // --- /transactions (rutas fijas antes que /:id)
  if (path === '/transactions') {
    if (method === 'GET') return json(await transactions.list(db, { type: q('type'), category: q('category'), sortBy: q('sortBy'), sortOrder: q('sortOrder') }))
    if (method === 'POST') {
      const dto = validate<transactions.NewTransaction>(await body(), transactionRules, { required: ['amount', 'type', 'category', 'date'] })
      return json(await transactions.create(db, dto), 201)
    }
  }
  if (method === 'POST' && path === '/transactions/bulk') {
    const { transactions: list } = (await body()) as { transactions?: unknown }
    if (!Array.isArray(list) || list.length < 1 || list.length > 500) throw badRequest('transactions debe traer de 1 a 500 movimientos')
    const dtos = list.map((t, i) => {
      try {
        return validate<transactions.NewTransaction>(t, transactionRules, { required: ['amount', 'type', 'category', 'date'] })
      } catch (e) {
        throw badRequest((e as HttpError).message.split('; ').map((msg) => `transactions.${i}.${msg}`))
      }
    })
    return json(await transactions.createMany(db, dtos), 201)
  }
  if (method === 'POST' && path === '/transactions/import-statement') {
    // Cambio de contrato: antes multipart con el PDF; ahora { text } (ver transactions.importStatement).
    const { text } = validate<{ text?: string }>(await body(), { text: 'string' })
    if (!text?.trim()) throw badRequest('Sube el PDF del estado de cuenta')
    return json(await transactions.importStatement(db, env.GROQ_API_KEY, text), 201)
  }
  if (method === 'POST' && path === '/transactions/scan-receipt') {
    const { image } = validate<{ image: string }>(await body(), { image: 'string' }, { required: ['image'] })
    return json(await scanReceipt(env.GROQ_API_KEY, image), 201)
  }
  if (method === 'GET' && path === '/transactions/export/csv') {
    const date = new Date().toISOString().split('T')[0]
    return new Response(await transactions.exportCsv(db), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="varo-transacciones-${date}.csv"`,
        'cache-control': 'no-store',
      },
    })
  }
  if ((m = path.match(/^\/transactions\/([^/]+)$/))) {
    if (method === 'PATCH') {
      const dto = validate<transactions.TransactionUpdate>(await body(), { ...transactionRules, paidWith: 'string' }, { nullable: ['note', 'paidWith'] })
      return json(await transactions.update(db, m[1], dto))
    }
    if (method === 'DELETE') return json(await transactions.remove(db, m[1]))
  }

  // --- /objectives
  if (path === '/objectives') {
    if (method === 'GET') {
      const { type } = validate<{ type?: objectives.ObjectiveType }>({ type: q('type') }, { type: { oneOf: objectives.OBJECTIVE_TYPES } })
      return json(await objectives.list(db, type))
    }
    if (method === 'POST') {
      const dto = validate<objectives.ObjectiveInput>(await body(), { type: { oneOf: objectives.OBJECTIVE_TYPES }, ...objectiveRules }, { required: ['type', 'name', 'targetAmount'] })
      return json(await objectives.create(db, dto), 201)
    }
  }
  if (method === 'GET' && path === '/objectives/spending/monthly') return json(await objectives.monthlySpending(db))
  if ((m = path.match(/^\/objectives\/([^/]+)$/))) {
    if (method === 'GET') return json(await objectives.findOne(db, m[1]))
    if (method === 'PATCH') return json(await objectives.update(db, m[1], validate(await body(), objectiveRules, { nullable: ['dueDate'] })))
    if (method === 'DELETE') return json(await objectives.remove(db, m[1]))
  }
  if ((m = path.match(/^\/objectives\/([^/]+)\/(entries|schedule|forecast)$/))) {
    if (m[2] === 'entries' && method === 'POST') {
      const dto = validate<objectives.EntryInput>(
        await body(),
        {
          type: { oneOf: objectives.ENTRY_TYPES },
          amount: { num: [0.01] },
          category: 'string',
          note: 'string',
          installments: { int: [1] },
          date: 'date',
          currentInstallment: { int: [1] },
        },
        { required: ['type', 'amount'] },
      )
      return json(await objectives.addEntry(db, m[1], dto), 201)
    }
    if (method === 'GET') {
      if (m[2] === 'entries') return json(await objectives.getEntries(db, (await objectives.findOne(db, m[1])).id))
      if (m[2] === 'schedule') return json(await objectives.schedule(db, m[1]))
      return json(await objectives.forecast(db, m[1]))
    }
  }
  // GET /forecast/:goalId: solo metas de ahorro (como ForecastService.computeForecast).
  if (method === 'GET' && (m = path.match(/^\/forecast\/([^/]+)$/))) {
    const goal = await objectives.findOne(db, m[1]).catch(() => null)
    if (goal?.type !== 'SAVING_GOAL') throw new HttpError(404, 'Goal not found', 'Not Found')
    return json(await forecastFor(db, goal))
  }

  // --- /categories
  if (path === '/categories') {
    if (method === 'GET') return json(await categories.list(db, q('type')))
    if (method === 'POST') {
      const dto = validate<{ name: string; type: string }>(await body(), { name: 'string', type: { oneOf: ['INCOME', 'EXPENSE', 'BOTH'] } }, { required: ['name', 'type'] })
      return json(await categories.create(db, dto), 201)
    }
  }
  if (method === 'DELETE' && /^\/categories\/[^/]+$/.test(path)) return json(await categories.remove(db, id))

  // --- /recurring-transactions
  if (path === '/recurring-transactions') {
    if (method === 'GET') return json(await recurring.list(db))
    if (method === 'POST') {
      const dto = validate<recurring.RecurringInput>(await body(), recurringRules, { required: ['amount', 'type', 'category', 'frequency', 'startDate'] })
      return json(await recurring.create(db, dto), 201)
    }
  }
  // Una vez tras un hueco del cron: recorre cada fijo desde start_date aunque last_generated_at ya esté puesto; no duplica.
  if (method === 'POST' && path === '/recurring-transactions/backfill') return json({ created: await recurring.processRecurring(db, new Date(), true) }, 201)
  if (/^\/recurring-transactions\/[^/]+$/.test(path)) {
    if (method === 'GET') return json(await recurring.findOne(db, id))
    if (method === 'PATCH') {
      const dto = validate<Partial<recurring.RecurringInput>>(await body(), { ...recurringRules, isActive: 'boolean' }, { nullable: ['endDate'] })
      return json(await recurring.update(db, id, dto))
    }
    if (method === 'DELETE') return json(await recurring.remove(db, id))
  }

  if (method === 'DELETE' && path === '/users/me/data') return json(await categories.deleteAllData(db))

  throw new HttpError(404, `Cannot ${method} ${path}`, 'Not Found')
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    // Lo que no es /api/* es la PWA (assets de ../web/dist; con run_worker_first ni siquiera llega aquí).
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    const path = url.pathname.slice(4)
    try {
      if (!(await isAuthorized(req, env.SYNC_TOKEN))) throw new HttpError(401, 'Llave incorrecta', 'Unauthorized')
      return await route(req, env, url, path)
    } catch (e) {
      // Misma forma de error que Nest por default.
      if (e instanceof HttpError) return json({ statusCode: e.status, message: e.messages, error: e.error }, e.status)
      console.error(e)
      return json({ statusCode: 500, message: 'Internal server error' }, 500)
    }
  },

  // Cron diario (wrangler.jsonc → triggers.crons): gastos e ingresos fijos.
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await recurring.processRecurring(env.DB)
  },
} satisfies ExportedHandler<Env>
