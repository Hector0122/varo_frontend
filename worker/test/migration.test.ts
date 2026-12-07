// scripts/pg-to-d1.ts contra un pg_dump real (test/fixtures/railway-dump.sql:
// `prisma db push` del schema del backend en un Postgres 16 local desechable,
// con datos de prueba: tabs, saltos, comillas, barras, ms, dos usuarios).
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { convert, decodeCopyField, pgTimestampToIso } from '../scripts/pg-to-d1'
import { createHarness } from './fakes'

const dump = readFileSync(new URL('./fixtures/railway-dump.sql', import.meta.url).pathname, 'utf-8')
afterEach(() => vi.useRealTimers())

describe('pg-to-d1', () => {
  it('pide --email si hay más de un usuario', () => {
    expect(() => convert(dump)).toThrow(/elige uno con --email \(yo@example.com, otro@example.com\)/)
    expect(() => convert(dump, 'nadie@example.com')).toThrow(/No hay ningún usuario/)
  })

  it('pasa solo los datos de esa persona y nada de su login', () => {
    const { counts, sql } = convert(dump, 'yo@example.com')
    expect(counts).toEqual({
      transactions: 4,
      categories: 2,
      financial_objectives: 2,
      objective_entries: 3,
      objective_forecast_snapshots: 1,
      recurring_transactions: 2,
    })
    expect(sql).not.toMatch(/\$2a\$|otro@example|de otro/)
  })

  it('el SQL entra a D1 y el Worker lo sirve con los mismos UUID, montos y fechas', async () => {
    const h = createHarness()
    h.sqlite.exec(convert(dump, 'yo@example.com').sql)
    vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-12-04T19:00:00Z'))

    const txs = (await h.call('GET', '/transactions')).body
    expect(txs.map((t: any) => [t.id.slice(-1), t.amount, t.date])).toEqual([
      ['4', 500, '2026-11-30T19:45:10.500Z'],
      ['1', 250.5, '2026-11-17T12:00:00.000Z'],
      ['2', 15000, '2026-11-15T12:00:00.123Z'],
      ['3', 289, '2026-10-27T12:00:00.000Z'],
    ])
    expect(txs[1].note).toBe('Tacos "El Güero"\tcon tab\nsalto, coma y \\ barra y \'comilla\'')
    expect(txs[0].objectiveEntry).toEqual({ objectiveId: '44444444-0000-4000-8000-000000000001', type: 'PAYMENT' })

    const [account, card] = (await h.call('GET', '/objectives')).body
    expect(card).toEqual({
      id: '44444444-0000-4000-8000-000000000001',
      type: 'DEBT_PAYOFF',
      name: 'Mercado Pago',
      targetAmount: 10289,
      currentAmount: 9505.25,
      savingAllocation: null,
      dueDate: '2026-12-07T00:00:00.000Z',
      statementDay: 27,
      nextPayment: 1200.1,
      interestRate: null,
      balanceDate: null,
      creditLimit: 20000,
      createdAt: '2026-09-03T18:00:00.250Z',
    })
    expect(account).toMatchObject({ name: 'Cuenta MP', currentAmount: 5321.07, savingAllocation: 100, interestRate: 13.5, balanceDate: '2026-11-30T00:00:00.000Z' })

    const schedule = (await h.call('GET', `/objectives/${card.id}/schedule`)).body
    expect(schedule.plans).toMatchObject([{ total: 289, installments: 4, monthly: 72.25 }])
    expect((await h.call('GET', '/categories')).body.map((c: any) => c.name)).toEqual(['Comida', 'Sueldo'])
    expect((await h.call('GET', '/recurring-transactions')).body).toContainEqual(
      expect.objectContaining({ id: '77777777-0000-4000-8000-000000000002', isActive: false, endDate: '2027-10-12T00:00:00.000Z', lastGeneratedAt: null }),
    )
    // Lo migrado se puede seguir editando: borrar el pago regresa el saldo.
    await h.call('DELETE', `/transactions/${txs[0].id}`)
    expect((await h.getObjective(card.id)).currentAmount).toBe(10005.25)
  })
})

describe('helpers', () => {
  it('decodeCopyField', () => {
    expect(decodeCopyField('\\N')).toBeNull()
    expect(decodeCopyField('a\\tb\\nc\\\\d\\101')).toBe('a\tb\nc\\dA')
  })

  it('pgTimestampToIso: sin zona es UTC (Prisma); con zona se respeta', () => {
    expect(pgTimestampToIso('2026-11-02 18:00:00')).toBe('2026-11-02T18:00:00.000Z')
    expect(pgTimestampToIso('2026-11-02 18:00:00.5')).toBe('2026-11-02T18:00:00.500Z')
    expect(pgTimestampToIso('2026-11-02 18:00:00.123456-06')).toBe('2026-11-03T00:00:00.123Z')
    expect(() => pgTimestampToIso('ayer')).toThrow()
  })
})
