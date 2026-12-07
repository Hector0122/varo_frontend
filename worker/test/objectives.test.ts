// Portado de financial-objectives.controller.spec.ts, ahora por HTTP contra
// el Worker con D1 real (node:sqlite) en vez de mocks del servicio.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHarness, ENTRY_KEYS, OBJECTIVE_KEYS } from './fakes'

let h: ReturnType<typeof createHarness>
beforeEach(() => {
  h = createHarness()
})
afterEach(() => vi.useRealTimers())

const at = (iso: string) => vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date(iso))
const debt = (extra: Record<string, unknown> = {}) =>
  h.post('/objectives', { type: 'DEBT_PAYOFF', name: 'Mercado Pago', targetAmount: 1000, statementDay: 20, ...extra })
const goal = (extra: Record<string, unknown> = {}) => h.post('/objectives', { type: 'SAVING_GOAL', name: 'Viaje', targetAmount: 5000, ...extra })

describe('CRUD', () => {
  it('crea con la forma del frontend; una deuda empieza con el saldo completo', async () => {
    const d = await debt({ dueDate: '2026-12-07', creditLimit: 20000 })
    expect(Object.keys(d).sort()).toEqual(OBJECTIVE_KEYS)
    expect(d).toMatchObject({ type: 'DEBT_PAYOFF', targetAmount: 1000, currentAmount: 1000, dueDate: '2026-12-07T00:00:00.000Z', creditLimit: 20000, statementDay: 20 })
    expect(await goal()).toMatchObject({ currentAmount: 0, savingAllocation: null, nextPayment: null })
    expect(await debt({ currentAmount: 250 })).toMatchObject({ currentAmount: 250 })
  })

  it('lista (con filtro), edita, borra y valida', async () => {
    const d = await debt()
    const g = await goal()
    expect((await h.call('GET', '/objectives')).body.map((o: any) => o.id).sort()).toEqual([d.id, g.id].sort())
    expect((await h.call('GET', '/objectives?type=SAVING_GOAL')).body.map((o: any) => o.id)).toEqual([g.id])
    expect((await h.call('GET', '/objectives?type=OTRO')).status).toBe(400)

    const edited = (await h.call('PATCH', `/objectives/${d.id}`, { name: 'BBVA', dueDate: '2026-12-10', nextPayment: 0, type: 'SAVING_GOAL' })).body
    expect(edited).toMatchObject({ name: 'BBVA', dueDate: '2026-12-10T00:00:00.000Z', nextPayment: 0, type: 'DEBT_PAYOFF' })
    expect((await h.call('PATCH', `/objectives/${d.id}`, { dueDate: null })).body.dueDate).toBeNull()
    expect((await h.call('PATCH', `/objectives/${d.id}`, { savingAllocation: 101 })).status).toBe(400)

    await h.post(`/objectives/${d.id}/entries`, { type: 'PAYMENT', amount: 10 })
    expect((await h.call('DELETE', `/objectives/${d.id}`)).body.id).toBe(d.id)
    expect((await h.call('GET', `/objectives/${d.id}`)).body).toEqual({ statusCode: 404, message: 'Financial objective not found', error: 'Not Found' })
    // El movimiento ligado se queda (como en Nest), ya sin entrada.
    expect((await h.call('GET', '/transactions')).body).toMatchObject([{ amount: 10, objectiveEntry: null }])
  })
})

describe('addEntry', () => {
  it('rechaza un tipo de entrada que no va con el objetivo y montos mayores al saldo', async () => {
    const g = await goal({ currentAmount: 50 })
    expect((await h.call('POST', `/objectives/${g.id}/entries`, { type: 'PAYMENT', amount: 1 })).body.message).toBe('Entry type PAYMENT is not valid for a SAVING_GOAL objective')
    expect((await h.call('POST', `/objectives/${g.id}/entries`, { type: 'WITHDRAW', amount: 60 })).body.message).toBe('No hay suficiente ahorro para retirar')
    const d = await debt({ currentAmount: 50 })
    expect((await h.call('POST', `/objectives/${d.id}/entries`, { type: 'PAYMENT', amount: 60 })).body.message).toBe('El pago no puede ser mayor al saldo pendiente')
  })

  it('ADD a una meta crea un gasto "Savings" ligado', async () => {
    const g = await goal()
    const updated = await h.post(`/objectives/${g.id}/entries`, { type: 'ADD', amount: 20, date: '2026-11-17' })
    expect(updated.currentAmount).toBe(20)
    const [entry] = (await h.call('GET', `/objectives/${g.id}/entries`)).body
    expect(Object.keys(entry).sort()).toEqual(ENTRY_KEYS)
    expect(entry).toMatchObject({ type: 'ADD', amount: 20, installments: 1, note: null, purchaseDate: '2026-11-17T12:00:00.000Z' })
    expect((await h.call('GET', '/transactions')).body).toMatchObject([{ id: entry.transactionId, type: 'EXPENSE', category: 'Savings', note: 'Ahorro: Viaje' }])
  })

  it('WITHDRAW con categoría (pagado con la cuenta) es un gasto en esa categoría', async () => {
    const g = await goal({ currentAmount: 100 })
    await h.post(`/objectives/${g.id}/entries`, { type: 'WITHDRAW', amount: 30, category: 'Comida' })
    expect((await h.getObjective(g.id)).currentAmount).toBe(70)
    expect((await h.call('GET', '/transactions')).body).toMatchObject([{ type: 'EXPENSE', category: 'Comida', note: 'Cuenta: Viaje' }])
  })

  it('INCREASE sin categoría (ajuste) no crea movimiento y sube el objetivo; con categoría es compra', async () => {
    const d = await debt({ currentAmount: 0 })
    const updated = await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 100 })
    expect(updated).toMatchObject({ currentAmount: 100, targetAmount: 1100 })
    expect((await h.call('GET', '/transactions')).body).toEqual([])
    await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 0.1, category: 'Comida', installments: 3 })
    await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 0.2, category: 'Comida' })
    expect(await h.getObjective(d.id)).toMatchObject({ currentAmount: 100.3, targetAmount: 1100.3 }) // centavos exactos
    expect((await h.call('GET', '/transactions')).body).toHaveLength(2)
  })

  describe('INCREASE a meses ya empezada', () => {
    // 4 dic 2026, corte 27 y paga el 7: el próximo pago es el del corte 27 nov.
    beforeEach(() => at('2026-12-04T19:00:00Z'))

    it('fecha la compra para que la mensualidad actual caiga en el próximo pago y solo suma lo que falta', async () => {
      const d = await debt({ statementDay: 27, dueDate: '2026-12-07', currentAmount: 1000 })
      const updated = await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 289, installments: 4, currentInstallment: 2, category: 'Ropa' })
      expect(updated.currentAmount).toBe(1216.75)
      expect(updated.targetAmount).toBe(1289)
      const [entry] = (await h.call('GET', `/objectives/${d.id}/entries`)).body
      expect(entry).toMatchObject({ amount: 289, installments: 4, purchaseDate: '2026-10-27T12:00:00.000Z' })
      expect((await h.call('GET', '/transactions')).body).toMatchObject([{ amount: 289, date: '2026-10-27T12:00:00.000Z' }])
    })

    it('rechaza una mensualidad actual mayor al número de meses', async () => {
      const d = await debt({ statementDay: 27 })
      const res = await h.call('POST', `/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 289, installments: 4, currentInstallment: 5 })
      expect(res.body.message).toBe('La mensualidad actual no puede ser mayor al número de meses')
    })
  })

  it('no falla si el recálculo de la proyección truena', async () => {
    const g = await goal()
    h.sqlite.exec('DROP TABLE objective_forecast_snapshots')
    expect((await h.call('POST', `/objectives/${g.id}/entries`, { type: 'ADD', amount: 20 })).status).toBe(201)
  })
})

describe('spending/monthly', () => {
  // 30 nov 2026 a mediodía en Tijuana; corte el 20 → periodo 21 nov – 20 dic.
  beforeEach(() => at('2026-11-30T20:00:00Z'))

  it('suma lo cargado en el periodo actual, reparte los meses y respeta el día de corte', async () => {
    const d = await debt({ currentAmount: 0 })
    const other = await debt({ currentAmount: 0, statementDay: 5 })
    await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 100 })
    await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 300, installments: 3 })
    await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 500, date: '2026-11-21T02:00:00Z' }) // 20 nov 6pm en Tijuana
    await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 80, date: '2026-11-21T17:00:00Z' }) // 21 nov 9am
    await h.post(`/objectives/${d.id}/entries`, { type: 'PAYMENT', amount: 50 })
    const res = (await h.call('GET', '/objectives/spending/monthly')).body
    expect(res).toContainEqual({ debtId: d.id, monthlySpending: 280, periodStart: '2026-11-21', periodEnd: '2026-12-20' })
    expect(res).toContainEqual({ debtId: other.id, monthlySpending: 0, periodStart: '2026-11-06', periodEnd: '2026-12-05' })
  })
})

describe('schedule y forecast', () => {
  it('solo las deudas tienen calendario', async () => {
    const g = await goal()
    expect((await h.call('GET', `/objectives/${g.id}/schedule`)).body.message).toBe('Solo las deudas tienen calendario de pagos')
  })

  it('calendario de una tarjeta', async () => {
    at('2026-12-04T19:00:00Z')
    const d = await debt({ statementDay: 27, dueDate: '2026-12-07', currentAmount: 0 })
    await h.post(`/objectives/${d.id}/entries`, { type: 'INCREASE', amount: 300, installments: 3, date: '2026-11-15' })
    expect((await h.call('GET', `/objectives/${d.id}/schedule`)).body).toEqual({
      payableCut: '2026-11-27',
      payableDue: '2026-12-07',
      cycles: [
        { cut: '2026-11-27', due: '2026-12-07', total: 100, items: [expect.objectContaining({ number: 1, of: 3, amount: 100 })] },
        { cut: '2026-12-27', due: '2027-01-07', total: 100, items: [expect.objectContaining({ number: 2 })] },
        { cut: '2027-01-27', due: '2027-02-07', total: 100, items: [expect.objectContaining({ number: 3 })] },
      ],
      plans: [expect.objectContaining({ total: 300, installments: 3, monthly: 100, paid: 0, remaining: 300, lastCut: '2027-01-27' })],
      scheduledTotal: 300,
      unitemized: 0,
    })
  })

  it('forecast de meta y de deuda, y /forecast/:goalId solo para metas', async () => {
    const g = await goal()
    await h.post('/transactions', { amount: 1000, type: 'INCOME', category: 'Sueldo', date: new Date().toISOString().slice(0, 10) })
    const f = (await h.call('GET', `/objectives/${g.id}/forecast`)).body
    expect(f).toMatchObject({ goalId: g.id, goalName: 'Viaje', remainingAmount: 5000, avgMonthlySaving: 1000, monthlyNeeded: 1000, estimatedDays: 150 })
    expect((await h.call('GET', `/forecast/${g.id}`)).body).toMatchObject({ goalId: g.id })
    const d = await debt()
    expect((await h.call('GET', `/objectives/${d.id}/forecast`)).body).toMatchObject({ debtId: d.id, remainingAmount: 1000, confidenceScore: 0 })
    expect((await h.call('GET', `/forecast/${d.id}`)).body).toMatchObject({ statusCode: 404, message: 'Goal not found' })
  })
})
