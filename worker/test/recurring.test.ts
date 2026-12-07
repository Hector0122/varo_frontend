// Gastos fijos (CRUD de RecurringTransactionsController) y el cron diario.
import { beforeEach, describe, expect, it } from 'vitest'
import worker from '../src/index'
import { createHarness } from './fakes'

let h: ReturnType<typeof createHarness>
beforeEach(() => {
  h = createHarness()
})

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
  const dates = async () => (await h.call('GET', '/transactions')).body.map((t: any) => [t.date.slice(0, 10), t.note])

  it('genera la última fecha que toca una sola vez y respeta pausas y fin', async () => {
    await renta({ note: 'Depa' })
    await renta({ category: 'Gym', isActive: true, startDate: '2026-11-17', frequency: 'WEEKLY', endDate: '2026-11-20' })
    const paused = await renta({ category: 'Netflix' })
    await h.call('PATCH', `/recurring-transactions/${paused.id}`, { isActive: false })

    const { processRecurring } = await import('../src/recurring')
    expect(await processRecurring(h.env.DB, new Date('2026-11-17T08:00:00Z'))).toBe(2)
    expect(await processRecurring(h.env.DB, new Date('2026-11-18T08:00:00Z'))).toBe(0)
    expect(await dates()).toEqual([['2026-11-17', 'Recurrente'], ['2026-11-05', 'Depa (recurrente)']])
    // Una semana después el gym ya terminó (endDate) y la renta aún no toca.
    expect(await processRecurring(h.env.DB, new Date('2026-11-24T08:00:00Z'))).toBe(0)
    await run(new Date().toISOString()) // el handler scheduled del Worker corre sin tronar
  })
})
