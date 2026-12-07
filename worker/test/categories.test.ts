import { beforeEach, describe, expect, it } from 'vitest'
import { createHarness } from './fakes'

let h: ReturnType<typeof createHarness>
beforeEach(() => {
  h = createHarness()
})

describe('categorías', () => {
  it('crea, lista por nombre (y por tipo), rechaza duplicados y borra', async () => {
    const comida = await h.post('/categories', { name: 'Comida', type: 'EXPENSE' })
    expect(comida).toEqual({ id: comida.id, name: 'Comida', type: 'EXPENSE' })
    await h.post('/categories', { name: 'Abono', type: 'INCOME' })
    expect((await h.call('GET', '/categories')).body.map((c: any) => c.name)).toEqual(['Abono', 'Comida'])
    expect((await h.call('GET', '/categories?type=INCOME')).body.map((c: any) => c.name)).toEqual(['Abono'])
    expect((await h.call('POST', '/categories', { name: 'Comida', type: 'BOTH' })).body).toEqual({ statusCode: 409, message: 'Ya existe una categoría con ese nombre', error: 'Conflict' })
    expect((await h.call('POST', '/categories', { name: 'X', type: 'OTRO' })).status).toBe(400)
    expect((await h.call('DELETE', `/categories/${comida.id}`)).body).toEqual(comida)
    expect((await h.call('DELETE', `/categories/${comida.id}`)).status).toBe(404)
  })
})

describe('DELETE /users/me/data', () => {
  it('deja todo en ceros', async () => {
    const d = await h.post('/objectives', { type: 'DEBT_PAYOFF', name: 'T', targetAmount: 100 })
    await h.post(`/objectives/${d.id}/entries`, { type: 'PAYMENT', amount: 10 })
    await h.post('/categories', { name: 'Comida', type: 'EXPENSE' })
    await h.post('/recurring-transactions', { amount: 1, type: 'EXPENSE', category: 'x', frequency: 'MONTHLY', startDate: '2026-01-01' })
    expect((await h.call('DELETE', '/users/me/data')).body).toEqual({ ok: true })
    for (const path of ['/transactions', '/objectives', '/categories', '/recurring-transactions']) expect((await h.call('GET', path)).body).toEqual([])
  })
})
