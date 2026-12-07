// Portado de backend/src/transactions/transactions.service.spec.ts, ahora por
// HTTP contra el Worker con D1 (sin mocks de Prisma). Los casos de "otro
// usuario" ya no aplican: no hay usuarios.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHarness, groqReply, mockFetch, TRANSACTION_KEYS } from './fakes'

let h: ReturnType<typeof createHarness>
beforeEach(() => {
  h = createHarness()
})
afterEach(() => vi.unstubAllGlobals())

const expense = (extra: Record<string, unknown> = {}) => h.post('/transactions', { amount: 25, type: 'EXPENSE', category: 'Comida', date: '2026-11-17', ...extra })
const account = (currentAmount = 1000) => h.post('/objectives', { type: 'SAVING_GOAL', name: 'Mercado Pago', targetAmount: 1, currentAmount })
const card = (currentAmount = 0) => h.post('/objectives', { type: 'DEBT_PAYOFF', name: 'BBVA', targetAmount: 1000, currentAmount, statementDay: 20 })

describe('llave personal y errores', () => {
  it('rechaza sin llave, con otra llave o sin SYNC_TOKEN configurado', async () => {
    expect((await h.call('GET', '/transactions', undefined, null)).status).toBe(401)
    expect((await h.call('GET', '/transactions', undefined, 'otra')).body).toEqual({ statusCode: 401, message: 'Llave incorrecta', error: 'Unauthorized' })
    h = createHarness({ SYNC_TOKEN: undefined })
    expect((await h.call('GET', '/transactions')).status).toBe(401)
  })

  it('fuera de /api sirve la PWA, sin pedir llave', async () => {
    const { default: worker } = await import('../src/index')
    const res = await worker.fetch(new Request('https://varo.test/movimientos'), h.env)
    expect(await res.text()).toBe('pwa /movimientos')
  })

  it('errores con la forma de Nest', async () => {
    expect((await h.call('GET', '/nada')).body).toEqual({ statusCode: 404, message: 'Cannot GET /nada', error: 'Not Found' })
    expect((await h.call('DELETE', '/transactions/no-existe')).body).toEqual({ statusCode: 404, message: 'Transaction not found', error: 'Not Found' })
    const bad = await h.call('POST', '/transactions', { amount: 0, type: 'OTRO', date: 'ayer' })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toBe('Bad Request')
    expect(bad.body.message).toHaveLength(4) // amount, type, category, date
  })
})

describe('crear y listar', () => {
  it('guarda la fecha sola a mediodía UTC y responde con la forma del frontend', async () => {
    const tx = await expense({ note: 'Tacos', extra: 'se ignora' })
    expect(Object.keys(tx).sort()).toEqual(TRANSACTION_KEYS)
    expect(tx).toMatchObject({ amount: 25, type: 'EXPENSE', category: 'Comida', note: 'Tacos', date: '2026-11-17T12:00:00.000Z' })
    const [listed] = (await h.call('GET', '/transactions')).body
    expect(listed).toEqual({ ...tx, objectiveEntry: null })
  })

  it('filtra por tipo y categoría y ordena por monto o fecha', async () => {
    await expense({ amount: 10, date: '2026-11-01' })
    await expense({ amount: 30, date: '2026-11-02', category: 'Super' })
    await h.post('/transactions', { amount: 20, type: 'INCOME', category: 'Sueldo', date: '2026-11-03' })
    const amounts = async (qs: string) => (await h.call('GET', `/transactions${qs}`)).body.map((t: any) => t.amount)
    expect(await amounts('')).toEqual([20, 30, 10])
    expect(await amounts('?type=EXPENSE')).toEqual([30, 10])
    expect(await amounts('?category=Super')).toEqual([30])
    expect(await amounts('?sortBy=amount')).toEqual([30, 20, 10])
    expect(await amounts('?sortBy=amount&sortOrder=asc')).toEqual([10, 20, 30])
    expect(await amounts('?sortBy=date&sortOrder=asc')).toEqual([10, 30, 20])
  })

  it('bulk crea los movimientos y las categorías que falten', async () => {
    await h.post('/categories', { name: 'Comida', type: 'EXPENSE' })
    const res = await h.post('/transactions/bulk', {
      transactions: [
        { amount: 1, type: 'EXPENSE', category: 'Comida', date: '2026-11-01' },
        { amount: 2, type: 'EXPENSE', category: 'Gasolina', date: '2026-11-02', note: 'Pemex' },
      ],
    })
    expect(res).toEqual({ count: 2 })
    expect((await h.call('GET', '/transactions')).body).toHaveLength(2)
    expect((await h.call('GET', '/categories')).body.map((c: any) => [c.name, c.type])).toEqual([['Comida', 'EXPENSE'], ['Gasolina', 'EXPENSE']])
    const bad = await h.call('POST', '/transactions/bulk', { transactions: [{ amount: 1, type: 'EXPENSE', category: 'x', date: '2026-11-01' }, { amount: -1 }] })
    expect(bad.status).toBe(400)
    expect(bad.body.message[0]).toMatch(/^transactions\.1\.amount/)
    expect((await h.call('POST', '/transactions/bulk', { transactions: [] })).status).toBe(400)
  })
})

describe('linked transaction sync', () => {
  it('borrar un pago de deuda regresa el saldo de la deuda', async () => {
    const debt = await card(500)
    await h.post(`/objectives/${debt.id}/entries`, { type: 'PAYMENT', amount: 100 })
    expect((await h.getObjective(debt.id)).currentAmount).toBe(400)
    const [tx] = (await h.call('GET', '/transactions')).body
    expect(tx).toMatchObject({ category: 'Debt Payment', objectiveEntry: { objectiveId: debt.id, type: 'PAYMENT' } })
    await h.call('DELETE', `/transactions/${tx.id}`)
    expect((await h.getObjective(debt.id)).currentAmount).toBe(500)
    expect(await h.getObjective(debt.id).then(() => h.call('GET', `/objectives/${debt.id}/entries`))).toMatchObject({ body: [] })
  })

  it('borrar un abono a meta regresa el ahorro', async () => {
    const goal = await h.post('/objectives', { type: 'SAVING_GOAL', name: 'Viaje', targetAmount: 5000 })
    await h.post(`/objectives/${goal.id}/entries`, { type: 'ADD', amount: 300 })
    const [tx] = (await h.call('GET', '/transactions')).body
    expect(tx).toMatchObject({ type: 'EXPENSE', category: 'Savings', note: 'Ahorro: Viaje' })
    await h.call('DELETE', `/transactions/${tx.id}`)
    expect((await h.getObjective(goal.id)).currentAmount).toBe(0)
  })

  it('cambiar el monto de un pago re-ajusta la deuda; sin cambio de monto no la toca', async () => {
    const debt = await card(500)
    await h.post(`/objectives/${debt.id}/entries`, { type: 'PAYMENT', amount: 100 })
    const [tx] = (await h.call('GET', '/transactions')).body
    expect((await h.call('PATCH', `/transactions/${tx.id}`, { amount: 150 })).body.amount).toBe(150)
    expect((await h.getObjective(debt.id)).currentAmount).toBe(350)
    await h.call('PATCH', `/transactions/${tx.id}`, { amount: 150, note: 'igual' })
    expect((await h.getObjective(debt.id)).currentAmount).toBe(350)
  })
})

describe('update paidWith (cambiar con qué se pagó)', () => {
  it('efectivo → cuenta: crea WITHDRAW y baja el saldo de la cuenta', async () => {
    const mp = await account()
    const tx = await expense()
    await h.call('PATCH', `/transactions/${tx.id}`, { paidWith: mp.id })
    expect((await h.getObjective(mp.id)).currentAmount).toBe(975)
    const [entry] = (await h.call('GET', `/objectives/${mp.id}/entries`)).body
    expect(entry).toMatchObject({ amount: 25, type: 'WITHDRAW', transactionId: tx.id, purchaseDate: '2026-11-17T12:00:00.000Z' })
  })

  it('tarjeta → efectivo: borra la entrada y revierte deuda y total cargado', async () => {
    const bbva = await card()
    const tx = await expense()
    await h.call('PATCH', `/transactions/${tx.id}`, { paidWith: bbva.id })
    expect(await h.getObjective(bbva.id)).toMatchObject({ currentAmount: 25, targetAmount: 1025 })
    await h.call('PATCH', `/transactions/${tx.id}`, { paidWith: null })
    expect(await h.getObjective(bbva.id)).toMatchObject({ currentAmount: 0, targetAmount: 1000 })
    expect((await h.call('GET', `/objectives/${bbva.id}/entries`)).body).toEqual([])
  })

  it('cuenta → tarjeta con nuevo monto: regresa el saldo y carga el monto nuevo a la tarjeta', async () => {
    const mp = await account()
    const bbva = await card()
    const tx = await expense()
    await h.call('PATCH', `/transactions/${tx.id}`, { paidWith: mp.id })
    const res = await h.call('PATCH', `/transactions/${tx.id}`, { paidWith: bbva.id, amount: 30 })
    expect(res.body.amount).toBe(30)
    expect((await h.getObjective(mp.id)).currentAmount).toBe(1000)
    expect(await h.getObjective(bbva.id)).toMatchObject({ currentAmount: 30, targetAmount: 1030 })
    expect((await h.call('GET', `/objectives/${bbva.id}/entries`)).body).toMatchObject([{ amount: 30, type: 'INCREASE' }])
  })

  it('mismo paidWith: no toca nada', async () => {
    const mp = await account()
    const tx = await expense()
    await h.call('PATCH', `/transactions/${tx.id}`, { paidWith: mp.id })
    await h.call('PATCH', `/transactions/${tx.id}`, { paidWith: mp.id })
    expect((await h.getObjective(mp.id)).currentAmount).toBe(975)
  })

  it('rechaza cambiarlo en un pago de deuda, en un ingreso o hacia una tarjeta que no existe', async () => {
    const debt = await card(500)
    await h.post(`/objectives/${debt.id}/entries`, { type: 'PAYMENT', amount: 100 })
    const [payment] = (await h.call('GET', '/transactions')).body
    const res = await h.call('PATCH', `/transactions/${payment.id}`, { paidWith: null })
    expect(res.status).toBe(400)
    expect(res.body.message).toMatch(/deuda o meta/)

    const income = await h.post('/transactions', { amount: 5, type: 'INCOME', category: 'Sueldo', date: '2026-11-01' })
    expect((await h.call('PATCH', `/transactions/${income.id}`, { paidWith: debt.id })).body.message).toMatch(/Solo los gastos/)
    const tx = await expense()
    expect((await h.call('PATCH', `/transactions/${tx.id}`, { paidWith: 'ajena' })).body).toMatchObject({ statusCode: 404, message: 'Tarjeta o cuenta no encontrada' })
  })
})

describe('exportar CSV', () => {
  it('encabezados, filas y escapes', async () => {
    const empty = await h.raw('GET', '/transactions/export/csv')
    expect(await empty.text()).toBe('Fecha,Tipo,Categoria,Monto,Nota')
    await h.post('/transactions', { amount: 250.5, type: 'EXPENSE', category: 'Comida', note: 'Almuerzo', date: '2024-01-15' })
    await h.post('/transactions', { amount: 15000, type: 'INCOME', category: 'Salario', date: '2024-01-20' })
    await h.post('/transactions', { amount: 100, type: 'EXPENSE', category: 'Super, mercado', note: 'Compra "especial"', date: '2024-01-10' })
    const res = await h.raw('GET', '/transactions/export/csv')
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="varo-transacciones-\d{4}-\d\d-\d\d\.csv"$/)
    expect((await res.text()).split('\n')).toEqual([
      'Fecha,Tipo,Categoria,Monto,Nota',
      '2024-01-20,INCOME,Salario,15000,',
      '2024-01-15,EXPENSE,Comida,250.5,Almuerzo',
      '2024-01-10,EXPENSE,"Super, mercado",100,"Compra ""especial"""',
    ])
  })
})

describe('IA de Groq', () => {
  it('scan-receipt manda la imagen a Groq y devuelve el JSON del ticket', async () => {
    const spy = mockFetch(() => groqReply('Aquí está: {"amount": 123.5, "category": "Comida", "note": "Oxxo", "date": "2026-11-20", "type": "EXPENSE"}'))
    const res = await h.call('POST', '/transactions/scan-receipt', { image: 'data:image/jpeg;base64,AAAA' })
    expect(res).toEqual({ status: 201, body: { amount: 123.5, category: 'Comida', note: 'Oxxo', date: '2026-11-20', type: 'EXPENSE' } })
    const [, init] = spy.mock.calls[0]
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer groq-key')
    expect(JSON.parse(init!.body as string).messages[0].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } })
  })

  it('scan-receipt: imagen muy grande, sin llave, Groq caído o sin JSON', async () => {
    mockFetch(() => groqReply('no sé'))
    expect((await h.call('POST', '/transactions/scan-receipt', { image: 'x'.repeat(1.6 * 1024 * 1024) })).body.message).toMatch(/demasiado grande \(1\.6MB\)/)
    expect((await h.call('POST', '/transactions/scan-receipt', { image: 'data:,' })).body.message).toBe('No se pudieron extraer datos del ticket')
    expect((await h.call('POST', '/transactions/scan-receipt', {})).status).toBe(400)
    mockFetch(() => undefined)
    expect((await h.call('POST', '/transactions/scan-receipt', { image: 'data:,' })).body.message).toBe('Error al procesar imagen: 500 caído')
    h = createHarness({ GROQ_API_KEY: undefined })
    expect((await h.call('POST', '/transactions/scan-receipt', { image: 'data:,' })).body.message).toBe('GROQ_API_KEY no configurada')
  })

  const statement = [
    'Fecha Descripción Monto',
    '17-oct-2026 18-oct-2026 STARBUCKS POLANCO $85.00',
    '18-oct-2026 FERRETERIA LA LLAVE $1,240.50',
    '19-oct-2026 SU PAGO GRACIAS - $3,000.00',
  ].join('\n')

  it('import-statement: palabras clave primero, el resto a Groq por posición', async () => {
    await h.post('/categories', { name: 'comida', type: 'EXPENSE' })
    const spy = mockFetch((_, body) => {
      expect(body.messages[0].content).toContain('1. FERRETERIA LA LLAVE')
      expect(body.messages[0].content).toContain('["comida"]')
      return groqReply('{"categorias": ["Hogar"]}')
    })
    const res = await h.call('POST', '/transactions/import-statement', { text: statement })
    expect(res.status).toBe(201)
    expect(res.body).toEqual([
      { date: '2026-10-17', description: 'STARBUCKS POLANCO', amount: 85, type: 'EXPENSE', category: 'comida' },
      { date: '2026-10-18', description: 'FERRETERIA LA LLAVE', amount: 1240.5, type: 'EXPENSE', category: 'Hogar' },
      { date: '2026-10-19', description: 'SU PAGO GRACIAS', amount: 3000, type: 'INCOME', category: 'Abono' },
    ])
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('import-statement: si Groq falla quedan en "Otro"; sin movimientos es 400', async () => {
    mockFetch(() => undefined)
    expect((await h.call('POST', '/transactions/import-statement', { text: statement })).body[1].category).toBe('Otro')
    expect((await h.call('POST', '/transactions/import-statement', { text: 'nada' })).body.message).toMatch(/No encontré movimientos/)
    expect((await h.call('POST', '/transactions/import-statement', {})).body.message).toBe('Sube el PDF del estado de cuenta')
  })
})
