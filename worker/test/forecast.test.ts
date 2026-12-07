// Portado de backend/src/forecast/forecast.service.spec.ts. La cuenta quedó
// en funciones puras (goalForecast/debtForecast); el resto va por HTTP.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Objective } from '../src/db'
import { debtForecast, goalForecast } from '../src/forecast'
import { createHarness } from './fakes'

const now = new Date('2026-12-01T12:00:00Z')
const daysAgo = (n: number) => new Date(now.getTime() - n * 86400000).toISOString()
const objective = (o: Partial<Objective>): Objective => ({
  id: '1', type: 'SAVING_GOAL', name: 'Casa', targetAmount: 0, currentAmount: 0, savingAllocation: 100, dueDate: null, statementDay: null,
  nextPayment: null, interestRate: null, balanceDate: null, creditLimit: null, createdAt: daysAgo(30), ...o,
})

describe('goalForecast', () => {
  const casa = objective({ targetAmount: 100000, currentAmount: 20000 })

  it('remaining, confianza por número de movimientos y foto', () => {
    const { result, snapshot } = goalForecast(casa, { income: 50000, expense: 20000, oldest: daysAgo(30), count: 10 }, null, now)
    expect(result).toMatchObject({ goalId: '1', goalName: 'Casa', remainingAmount: 80000, trend: 'stable', confidenceScore: 0.5, monthlyNeeded: 30000 })
    expect(snapshot).toMatchObject({ objectiveId: '1', monthlyRate: 30000, confidenceScore: 0.5 })
  })

  it('400 cuando no hay ahorro neto', () => {
    expect(() => goalForecast(casa, { income: 10000, expense: 10000, oldest: daysAgo(30), count: 3 }, null, now)).toThrow(/gastos superan/)
  })

  it('meta cumplida', () => {
    const { result } = goalForecast(objective({ targetAmount: 100000, currentAmount: 100000 }), { income: 0, expense: 0, oldest: null, count: 0 }, null, now)
    expect(result).toMatchObject({ remainingAmount: 0, estimatedDays: 0, trend: 'stable', confidenceScore: 1, estimatedDate: now.toISOString() })
  })

  it('aplica el % de ahorro asignado y la tendencia contra la foto anterior', () => {
    const { result } = goalForecast({ ...casa, savingAllocation: 50 }, { income: 50000, expense: 20000, oldest: daysAgo(30), count: 40 }, 20000, now)
    expect(result).toMatchObject({ avgMonthlySaving: 15000, totalMonthlySaving: 30000, savingAllocation: 50, trend: 'down', confidenceScore: 0.9 })
  })
})

describe('debtForecast', () => {
  const tarjeta = (currentAmount: number) => objective({ id: 'debt1', type: 'DEBT_PAYOFF', name: 'Tarjeta', currentAmount })

  it('deuda pagada', () => {
    expect(debtForecast(tarjeta(0), { total: 0, count: 0 }, null, now).result).toMatchObject({ remainingAmount: 0, trend: 'stable', confidenceScore: 1 })
  })

  it('sin pagos todavía: sin proyección y sin foto', () => {
    const r = debtForecast(tarjeta(1000), { total: 0, count: 0 }, null, now)
    expect(r.result).toMatchObject({ remainingAmount: 1000, avgMonthlyPayment: 0, confidenceScore: 0 })
    expect(r.snapshot).toBeNull()
  })

  it('tendencia "up" si el ritmo de pago subió; "stable" sin foto anterior', () => {
    const up = debtForecast(tarjeta(1000), { total: 600, count: 3 }, 400, now)
    expect(up.result.trend).toBe('up')
    expect(up.snapshot).toMatchObject({ objectiveId: 'debt1' })
    expect(debtForecast(tarjeta(1000), { total: 500, count: 2 }, null, now).result.trend).toBe('stable')
  })
})

describe('recálculo después de cada cambio', () => {
  let h: ReturnType<typeof createHarness>
  beforeEach(() => {
    h = createHarness()
  })
  afterEach(() => vi.useRealTimers())

  it('guarda una foto por objetivo que se pueda proyectar y la usa para la tendencia', async () => {
    const debt = await h.post('/objectives', { type: 'DEBT_PAYOFF', name: 'Tarjeta', targetAmount: 1000 })
    await h.post('/objectives', { type: 'SAVING_GOAL', name: 'Viaje', targetAmount: 100 }) // sin ingresos: no se puede proyectar
    await h.post(`/objectives/${debt.id}/entries`, { type: 'PAYMENT', amount: 100 })
    const snaps = () => h.sqlite.prepare('SELECT objective_id, monthly_rate FROM objective_forecast_snapshots').all()
    expect(snaps()).toEqual([{ objective_id: debt.id, monthly_rate: 100 }])
    await h.post(`/objectives/${debt.id}/entries`, { type: 'PAYMENT', amount: 200 })
    expect(snaps()).toHaveLength(2)
    expect((await h.call('GET', `/objectives/${debt.id}/forecast`)).body).toMatchObject({ avgMonthlyPayment: 300, trend: 'stable' })
  })
})
