// Gastos fijos (CRUD de RecurringTransactionsController) y el cron diario.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import { createHarness } from './fakes'

let h: ReturnType<typeof createHarness>
beforeEach(() => {
  h = createHarness()
})
afterEach(() => vi.useRealTimers())

const renta = (extra: Record<string, unknown> = {}) =>
  h.post('/recurring-transactions', { amount: 8000, type: 'EXPENSE', category: 'Renta', frequency: 'MONTHLY', startDate: '2026-09-05', ...extra })

describe('CRUD', () => {
  it('crea, lee, edita, pausa y borra', async () => {
    const r = await renta({ note: 'Depa' })
    expect(r).toMatchObject({ amount: 8000, note: 'Depa', startDate: '2026-09-05T00:00:00.000Z', endDate: null, lastGeneratedAt: null, isActive: true })
    expect((await h.call('GET', `/recurring-transactions/${r.id}`)).body).toEqual(r)
    const edited = (await h.call('PATCH', `/recurring-transactions/${r.id}`, { isActive: false, endDate: '2027-01-01', category: '' })).body
    expect(edited).toMatchObject({ isActive: false, endDate: '2027-01-01T00:00:00.000Z', category: 'Renta' })
    expect((await h.call('PATCH', `/recurring-transactions/${r.id}`, { endDate: null })).body.endDate).toBeNull()
    expect((await h.call('GET', '/recurring-transactions')).body).toHaveLength(1)
    expect((await h.call('DELETE', `/recurring-transactions/${r.id}`)).body.id).toBe(r.id)
    expect((await h.call('GET', `/recurring-transactions/${r.id}`)).status).toBe(404)
    expect((await h.call('POST', '/recurring-transactions', { amount: 1, type: 'EXPENSE', category: 'x', frequency: 'HOURLY', startDate: '2026-01-01' })).status).toBe(400)
  })
})

describe('cron', () => {
  const run = (iso: string) => worker.scheduled({ scheduledTime: Date.parse(iso), cron: '0 0 * * *' } as ScheduledController, h.env)
  const moves = async () =>
    ((await h.call('GET', '/transactions')).body as any[]).map((t) => `${t.date.slice(0, 10)} ${t.category} ${t.amount} ${t.note}`).sort()
  const process = async (iso: string, fromStart = false) => (await import('../src/recurring')).processRecurring(h.env.DB, new Date(iso), fromStart)
  const lastGenerated = async () => ((await h.call('GET', '/recurring-transactions')).body as any[]).map((r) => [r.category, r.lastGeneratedAt?.slice(0, 10) ?? null]).sort()

  it('pone al día todos los periodos atrasados con su fecha, respeta pausas y fin, y no repite', async () => {
    await renta({ note: 'Depa' })
    await renta({ category: 'Gym', amount: 300, startDate: '2026-11-03', frequency: 'WEEKLY', endDate: '2026-11-12' })
    const paused = await renta({ category: 'Netflix' })
    await h.call('PATCH', `/recurring-transactions/${paused.id}`, { isActive: false })

    expect(await process('2026-11-17T08:00:00Z')).toBe(5)
    expect(await moves()).toEqual([
      '2026-09-05 Renta 8000 Depa (recurrente)',
      '2026-10-05 Renta 8000 Depa (recurrente)',
      '2026-11-03 Gym 300 Recurrente',
      '2026-11-05 Renta 8000 Depa (recurrente)',
      '2026-11-10 Gym 300 Recurrente', // el 17 ya pasó de endDate
    ])
    expect(await lastGenerated()).toEqual([['Gym', '2026-11-10'], ['Netflix', null], ['Renta', '2026-11-05']])
    expect(await process('2026-11-18T08:00:00Z')).toBe(0)
    // Tres semanas sin cron: solo falta la renta de diciembre.
    expect(await process('2026-12-08T00:00:00Z')).toBe(1)
    expect((await moves()).at(-1)).toBe('2026-12-05 Renta 8000 Depa (recurrente)')
    await run(new Date().toISOString()) // el handler scheduled del Worker corre sin tronar
  })

  // Los fijos de Héctor (17 nov): el cron nunca corrió y el Sueldo del 20 nov ya estaba capturado a mano.
  const fijosDeHector = async () => {
    await renta({ type: 'INCOME', category: 'Sueldo', amount: 5000, frequency: 'WEEKLY', startDate: '2026-11-20' })
    await renta({ startDate: '2026-11-24' })
    await renta({ category: 'Escuela', amount: 2000, startDate: '2026-12-01' })
    await renta({ category: 'Escuela', amount: 1500, startDate: '2026-12-01' })
    await renta({ category: 'Luz', amount: 900, frequency: 'BIMONTHLY', startDate: '2026-12-24' })
    await h.post('/transactions', { type: 'INCOME', category: 'Sueldo', amount: 5000, date: '2026-11-20' })
  }
  const esperado = [
    '2026-11-20 Sueldo 5000 null', // el capturado a mano; el fijo no lo duplica
    '2026-11-24 Renta 8000 Recurrente',
    '2026-11-27 Sueldo 5000 Recurrente',
    '2026-12-01 Escuela 1500 Recurrente', // misma categoría y día: entran los dos fijos
    '2026-12-01 Escuela 2000 Recurrente',
    '2026-12-04 Sueldo 5000 Recurrente',
  ]

  it('no duplica un movimiento capturado a mano el mismo día', async () => {
    await fijosDeHector()
    expect(await process('2026-12-08T00:00:00Z')).toBe(5)
    expect(await moves()).toEqual(esperado)
    expect(await process('2026-12-08T00:00:00Z')).toBe(0)
    expect(await process('2026-12-08T00:00:00Z', true)).toBe(0)
  })

  it('backfill: recupera lo atrasado aunque el cron viejo ya dejó solo la más reciente, y dos veces no duplica', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-12-08T00:00:00Z')) // el endpoint usa la fecha de hoy
    await fijosDeHector()
    // Lo que deja el cron viejo (shortcut) el 8 dic: solo la última fecha de cada fijo y last_generated_at en ella.
    for (const [category, date] of [['Sueldo', '2026-12-04'], ['Renta', '2026-11-24'], ['Escuela', '2026-12-01'], ['Escuela', '2026-12-01']]) {
      h.sqlite.prepare(`INSERT INTO transactions (id, amount, type, category, note, date) SELECT ?, amount, type, category, 'Recurrente', ? FROM recurring_transactions WHERE category = ? AND (last_generated_at IS NULL) LIMIT 1`).run(crypto.randomUUID(), `${date}T00:00:00.000Z`, category)
      h.sqlite.prepare(`UPDATE recurring_transactions SET last_generated_at = ? WHERE id = (SELECT id FROM recurring_transactions WHERE category = ? AND last_generated_at IS NULL LIMIT 1)`).run(`${date}T00:00:00.000Z`, category)
    }
    expect(await process('2026-12-08T00:00:00Z')).toBe(0) // el cron ya no ve nada atrás
    expect((await h.call('POST', '/recurring-transactions/backfill', undefined, null)).status).toBe(401)
    expect((await h.call('POST', '/recurring-transactions/backfill')).body).toEqual({ created: 1 }) // Sueldo del 27 nov
    expect(await moves()).toEqual(esperado)
    expect((await h.call('POST', '/recurring-transactions/backfill')).body).toEqual({ created: 0 })
    expect(await moves()).toHaveLength(esperado.length)
    expect(await lastGenerated()).toContainEqual(['Sueldo', '2026-12-04'])
  })
})
