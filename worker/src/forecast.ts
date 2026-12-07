// Proyección de metas y deudas, portada de ForecastService (backend Nest).
// La cuenta es la misma; lo que cambia es cómo se lee D1: todo lo que hace
// falta sale en un solo db.batch() y las fotos (snapshots) se guardan con una
// sola sentencia, para no pasarse del límite de consultas por invocación de D1.
import { nowIso, toObjective, uuid, type Objective } from './db'
import { badRequest } from './http'

const MONTH_MS = 1000 * 60 * 60 * 24 * 30.44
type Trend = 'up' | 'stable' | 'down'

export interface ForecastResult {
  goalId: string
  goalName: string
  remainingAmount: number
  avgMonthlySaving: number
  monthlyNeeded: number
  estimatedDays: number
  estimatedDate: string
  trend: Trend
  confidenceScore: number
  savingAllocation: number
  totalMonthlySaving: number
}

export interface DebtForecastResult {
  debtId: string
  debtName: string
  remainingAmount: number
  avgMonthlyPayment: number
  estimatedDays: number
  estimatedDate: string
  trend: Trend
  confidenceScore: number
}

export interface Snapshot {
  objectiveId: string
  projectedDate: string
  monthlyRate: number
  confidenceScore: number
}

/** Totales de todos los movimientos (antes tres aggregate y un count de Prisma). */
export interface TxStats {
  income: number
  expense: number
  oldest: string | null
  count: number
}

const plusDays = (now: Date, days: number) => new Date(now.getTime() + days * 86400000).toISOString()

// Remaining/rate -> months -> estimated date, then confidence by data volume
// and trend by comparison to the previous rate.
function calculateProjection(remainingAmount: number, effectiveRate: number, previousRate: number | null, dataPointCount: number, now: Date) {
  const estimatedDays = Math.ceil((remainingAmount / effectiveRate) * 30)

  let confidenceScore = 0.9
  if (dataPointCount < 5) confidenceScore = 0.2
  else if (dataPointCount < 15) confidenceScore = 0.5
  else if (dataPointCount < 30) confidenceScore = 0.7

  let trend: Trend = 'stable'
  if (previousRate !== null) {
    if (effectiveRate > previousRate * 1.05) trend = 'up'
    else if (effectiveRate < previousRate * 0.95) trend = 'down'
  }
  return { estimatedDays, estimatedDate: plusDays(now, estimatedDays), confidenceScore, trend }
}

/** Meta de ahorro. Lanza 400 si los gastos igualan o superan a los ingresos (como Nest). */
export function goalForecast(goal: Objective, stats: TxStats, previousRate: number | null, now = new Date()): { result: ForecastResult; snapshot: Snapshot } {
  const monthsElapsed = stats.oldest ? Math.max(1, (now.getTime() - Date.parse(stats.oldest)) / MONTH_MS) : 1
  const monthlySaving = (stats.income - stats.expense) / monthsElapsed
  const savingAllocation = goal.savingAllocation ?? 100
  const effectiveMonthlySaving = monthlySaving * (savingAllocation / 100)
  const remainingAmount = goal.targetAmount - goal.currentAmount
  const base = { goalId: goal.id, goalName: goal.name, savingAllocation, totalMonthlySaving: monthlySaving }

  if (remainingAmount <= 0) {
    const today = now.toISOString()
    return {
      result: { ...base, remainingAmount: 0, avgMonthlySaving: 0, monthlyNeeded: 0, estimatedDays: 0, estimatedDate: today, trend: 'stable', confidenceScore: 1 },
      snapshot: { objectiveId: goal.id, projectedDate: today, monthlyRate: 0, confidenceScore: 1 },
    }
  }
  if (effectiveMonthlySaving <= 0) {
    throw badRequest(
      'No se puede calcular el forecast porque tus gastos superan o igualan tus ingresos. Ajusta tus movimientos para generar ahorro.',
    )
  }
  const p = calculateProjection(remainingAmount, effectiveMonthlySaving, previousRate, stats.count, now)
  return {
    result: {
      ...base,
      remainingAmount,
      avgMonthlySaving: effectiveMonthlySaving,
      monthlyNeeded: Math.ceil(effectiveMonthlySaving),
      estimatedDays: p.estimatedDays,
      estimatedDate: p.estimatedDate,
      trend: p.trend,
      confidenceScore: p.confidenceScore,
    },
    snapshot: { objectiveId: goal.id, projectedDate: p.estimatedDate, monthlyRate: effectiveMonthlySaving, confidenceScore: p.confidenceScore },
  }
}

/** Deuda: ritmo de pago desde que se creó. Sin pagos no hay proyección (ni foto). */
export function debtForecast(
  debt: Objective,
  payments: { total: number; count: number },
  previousRate: number | null,
  now = new Date(),
): { result: DebtForecastResult; snapshot: Snapshot | null } {
  const base = { debtId: debt.id, debtName: debt.name }
  const remainingAmount = debt.currentAmount
  const today = now.toISOString()
  if (remainingAmount <= 0) {
    return {
      result: { ...base, remainingAmount: 0, avgMonthlyPayment: 0, estimatedDays: 0, estimatedDate: today, trend: 'stable', confidenceScore: 1 },
      snapshot: { objectiveId: debt.id, projectedDate: today, monthlyRate: 0, confidenceScore: 1 },
    }
  }
  if (payments.count === 0) {
    return {
      result: { ...base, remainingAmount, avgMonthlyPayment: 0, estimatedDays: 0, estimatedDate: today, trend: 'stable', confidenceScore: 0 },
      snapshot: null,
    }
  }
  const monthsSinceCreated = Math.max(1, (now.getTime() - Date.parse(debt.createdAt)) / MONTH_MS)
  const effectiveMonthlyPayment = payments.total / monthsSinceCreated
  const p = calculateProjection(remainingAmount, effectiveMonthlyPayment, previousRate, payments.count, now)
  return {
    result: {
      ...base,
      remainingAmount,
      avgMonthlyPayment: effectiveMonthlyPayment,
      estimatedDays: p.estimatedDays,
      estimatedDate: p.estimatedDate,
      trend: p.trend,
      confidenceScore: p.confidenceScore,
    },
    snapshot: { objectiveId: debt.id, projectedDate: p.estimatedDate, monthlyRate: effectiveMonthlyPayment, confidenceScore: p.confidenceScore },
  }
}

type Row = Record<string, unknown>

/** Lee en un solo viaje lo que necesita la proyección (de un objetivo o de todos). */
async function load(db: D1Database, id?: string) {
  const where = id ? ' WHERE objective_id = ?1' : ''
  const bind = (sql: string) => (id ? db.prepare(sql).bind(id) : db.prepare(sql))
  const [objectives, stats, payments, last] = await db.batch<Row>([
    bind(`SELECT * FROM financial_objectives${id ? ' WHERE id = ?1' : ''}`),
    db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN type = 'INCOME' THEN amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN type = 'EXPENSE' THEN amount END), 0) AS expense,
              MIN(date) AS oldest, COUNT(*) AS count
       FROM transactions`,
    ),
    bind(`SELECT objective_id, SUM(amount) AS total, COUNT(*) AS count FROM objective_entries WHERE type = 'PAYMENT'${id ? ' AND objective_id = ?1' : ''} GROUP BY objective_id`),
    bind(
      `SELECT objective_id, monthly_rate FROM objective_forecast_snapshots s
       WHERE created_at = (SELECT MAX(created_at) FROM objective_forecast_snapshots WHERE objective_id = s.objective_id)${where.replace('WHERE', 'AND')}`,
    ),
  ])
  const s = stats.results[0]
  return {
    objectives: objectives.results.map(toObjective),
    stats: { income: Number(s.income), expense: Number(s.expense), oldest: s.oldest as string | null, count: Number(s.count) },
    payments: new Map(payments.results.map((r) => [r.objective_id as string, { total: Number(r.total), count: Number(r.count) }])),
    lastRate: new Map(last.results.map((r) => [r.objective_id as string, Number(r.monthly_rate)])),
  }
}

function compute(o: Objective, data: Awaited<ReturnType<typeof load>>, now: Date) {
  const previous = data.lastRate.get(o.id) ?? null
  return o.type === 'SAVING_GOAL'
    ? goalForecast(o, data.stats, previous, now)
    : debtForecast(o, data.payments.get(o.id) ?? { total: 0, count: 0 }, previous, now)
}

async function saveSnapshots(db: D1Database, snapshots: Snapshot[]) {
  if (!snapshots.length) return
  const rows = snapshots.map((s) => ({ id: uuid(), ...s }))
  await db
    .prepare(
      `INSERT INTO objective_forecast_snapshots (id, objective_id, projected_date, monthly_rate, confidence_score, created_at)
       SELECT j.value ->> 'id', j.value ->> 'objectiveId', j.value ->> 'projectedDate', j.value ->> 'monthlyRate', j.value ->> 'confidenceScore', ?2
       FROM json_each(?1) AS j`,
    )
    .bind(JSON.stringify(rows), nowIso())
    .run()
}

/** GET /objectives/:id/forecast (y /forecast/:goalId): calcula y guarda la foto, como Nest. */
export async function forecastFor(db: D1Database, objective: Objective) {
  const now = new Date()
  const { result, snapshot } = compute(objective, await load(db, objective.id), now)
  if (snapshot) await saveSnapshots(db, [snapshot])
  return result
}

/** Después de cada cambio: una foto por objetivo (los que no se pueden proyectar se saltan). */
export async function recalculateAll(db: D1Database) {
  const now = new Date()
  const data = await load(db)
  const snapshots: Snapshot[] = []
  for (const o of data.objectives) {
    try {
      const { snapshot } = compute(o, data, now)
      if (snapshot) snapshots.push(snapshot)
    } catch {
      // Ignorar objetivos que no pueden generar forecast (tasa <= 0)
    }
  }
  await saveSnapshots(db, snapshots)
}

/** El recálculo es un efecto derivado: si falla, no tumba el guardado que ya se hizo. */
export async function safeRecalculate(db: D1Database) {
  try {
    await recalculateAll(db)
  } catch (e) {
    console.warn('recálculo de forecast falló', e)
  }
}
