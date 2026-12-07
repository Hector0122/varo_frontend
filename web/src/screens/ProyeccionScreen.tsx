import { mdiAlertOutline, mdiRefresh } from '@mdi/js'
import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Cargando } from '../components/comunes'
import { isLinkedCategory } from '../constants/systemCategories'
import { Hoja } from '../dialogo'
import { errorMsg, useAccounts, useDebts, useMonthlySpending, useRecurring, useTransactions } from '../hooks/queries'
import { Icon } from '../Icon'
import { objectivesApi } from '../services/objectives'
import { Toast } from '../toast'
import type { FinancialObjective } from '../types'
import { parseIsoDate, todayIso, toIsoDate } from '../utils/dates'
import { buildForecast } from '../utils/forecast'
import { money } from '../utils/money'

const WEEKS = 13 // 3 meses
const DEFAULT_VARIABLE = 300 // pasajes en efectivo, mientras no haya historial
const short = (iso: string) => parseIsoDate(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
const num = (s: string) => Number(s.replace(/[$,\s]/g, ''))
const dueDayOf = (c: FinancialObjective) => (c.dueDate ? Number(c.dueDate.slice(8, 10)) : 0)

type Editing = { kind: 'balance' } | { kind: 'setup' } | { kind: 'card'; card: FinancialObjective }

/**
 * Proyección a 3 meses del saldo de tu cuenta principal (p. ej. Mercado Pago):
 * sueldos y fijos en su fecha, pagos de tarjeta en su vencimiento, gasto
 * variable promedio y rendimiento. "Actualizar saldo" la recalcula desde lo real.
 */
export function ProyeccionScreen() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [form, setForm] = useState({ a: '', b: '', c: '' })
  const [saving, setSaving] = useState(false)

  const accounts = useAccounts()
  const cards = useDebts()
  const spending = useMonthlySpending()
  const recurring = useRecurring()
  const transactions = useTransactions()
  const account = accounts.data?.[0]
  const today = todayIso()

  // Gasto variable: lo que pagaste sin tarjeta (no fijos ni transferencias) desde
  // que llevas la cuenta aquí, máximo las últimas 4 semanas.
  const variable = useMemo(() => {
    if (!account) return { weekly: DEFAULT_VARIABLE, estimated: true }
    const d = parseIsoDate(today)
    d.setDate(d.getDate() - 28)
    const since = [toIsoDate(d), account.createdAt.slice(0, 10)].sort()[1]
    const days = (parseIsoDate(today).getTime() - parseIsoDate(since).getTime()) / 86400000
    if (days < 7) return { weekly: DEFAULT_VARIABLE, estimated: true }
    const total = (transactions.data ?? [])
      .filter(
        (t) =>
          t.type === 'EXPENSE' &&
          t.date.slice(0, 10) >= since &&
          t.objectiveEntry?.type !== 'INCREASE' && // compras con tarjeta no salen de la cuenta
          !isLinkedCategory(t.category) &&
          !/recurrente/i.test(t.note ?? ''),
      )
      .reduce((s, t) => s + Number(t.amount), 0)
    return { weekly: (total / days) * 7, estimated: false }
  }, [account, transactions.data, today])

  const forecast = useMemo(() => {
    if (!account) return null
    return buildForecast({
      balance: Number(account.currentAmount),
      balanceDate: (account.balanceDate ?? account.createdAt).slice(0, 10),
      today,
      ratePct: account.interestRate ?? 0,
      weeks: WEEKS,
      variableWeekly: variable.weekly,
      recurring: (recurring.data ?? []).map((r) => ({ ...r, amount: Number(r.amount) })),
      cards: (cards.data ?? [])
        .filter((c) => dueDayOf(c) > 0)
        .map((c) => ({
          name: c.name,
          dueDay: dueDayOf(c),
          nextPayment: Number(c.nextPayment ?? 0),
          estimate: spending.data?.find((s) => s.debtId === c.id)?.monthlySpending ?? 0,
        })),
    })
  }, [account, today, variable.weekly, recurring.data, cards.data, spending.data])

  const open = (e: Editing) => {
    if (e.kind === 'card') setForm({ a: e.card.nextPayment ? String(Number(e.card.nextPayment)) : '', b: String(dueDayOf(e.card) || ''), c: '' })
    else if (e.kind === 'setup') setForm({ a: 'Mercado Pago', b: '', c: '12' })
    else setForm({ a: '', b: '', c: '' })
    setEditing(e)
  }

  const submit = async () => {
    if (!editing) return
    setSaving(true)
    try {
      if (editing.kind === 'setup') {
        const balance = num(form.b)
        if (!form.a.trim() || !form.b.trim() || Number.isNaN(balance)) throw new Error('Escribe el nombre y el saldo.')
        await objectivesApi.create({
          type: 'SAVING_GOAL',
          name: form.a.trim(),
          targetAmount: Math.max(balance, 1),
          currentAmount: balance,
          interestRate: num(form.c) || 0,
          balanceDate: today,
        })
      } else if (editing.kind === 'balance') {
        const balance = num(form.a)
        if (Number.isNaN(balance) || !form.a.trim()) throw new Error('Escribe el saldo que ves en tu app del banco.')
        await objectivesApi.update(account!.id, { currentAmount: balance, balanceDate: today })
      } else {
        const day = Math.round(num(form.b))
        if (!(day >= 1 && day <= 31)) throw new Error('El día de pago va del 1 al 31.')
        // dueDate guarda el próximo vencimiento; la proyección solo usa el día.
        const d = parseIsoDate(today)
        const due = new Date(d.getFullYear(), d.getMonth() + (d.getDate() > day ? 1 : 0), day)
        await objectivesApi.update(editing.card.id, { nextPayment: num(form.a) || 0, dueDate: toIsoDate(due) })
      }
      qc.invalidateQueries({ queryKey: ['accounts'] })
      qc.invalidateQueries({ queryKey: ['debts'] })
      setEditing(null)
    } catch (err) {
      Toast.show({ type: 'error', text1: errorMsg(err, (err as Error).message) })
    } finally {
      setSaving(false)
    }
  }

  if (accounts.isLoading || cards.isLoading) return <Cargando />

  const input = (value: string, onChange: (v: string) => void, label: string, numeric = true) => (
    <label className="campo">
      {label}
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} inputMode={numeric ? 'decimal' : 'text'} />
    </label>
  )

  return (
    <main className="pantalla proyeccion">
      <h1>Proyección</h1>
      {!account || !forecast ? (
        <div className="tarjeta angosta">
          <h2>Tu cuenta principal</h2>
          <p className="pista">La cuenta donde cae tu dinero y de donde pagas (por ejemplo Mercado Pago). Con su saldo de hoy, Varo proyecta los próximos 3 meses.</p>
          <button type="button" className="boton primario ancho" onClick={() => open({ kind: 'setup' })}>
            Configurar
          </button>
        </div>
      ) : (
        <div className="proyeccion-grid">
          <div>
            <div className="tarjeta">
              <span className="pista">{account.name} hoy (estimado)</span>
              <strong className={`cifra grande${forecast.todayBalance < 0 ? ' negativo' : ''}`}>{money(Math.round(forecast.todayBalance * 100) / 100)}</strong>
              <button type="button" className="enlace" onClick={() => open({ kind: 'balance' })}>
                <Icon path={mdiRefresh} size={16} /> Actualizar saldo · último {short((account.balanceDate ?? account.createdAt).slice(0, 10))}
              </button>
            </div>
            {forecast.min.balance < 0 ? (
              <div className="alerta" role="alert">
                <Icon path={mdiAlertOutline} className="negativo" />
                <span>
                  El {short(forecast.min.date)} tu saldo quedaría en {money(Math.round(forecast.min.balance))}.
                </span>
              </div>
            ) : null}
            <div className="resumen">
              <div className="tarjeta resumen-item">
                <span className="pista">En 3 meses</span>
                <strong className={`cifra ${forecast.endBalance >= 0 ? 'positivo' : 'negativo'}`}>{money(Math.round(forecast.endBalance))}</strong>
              </div>
              <div className="tarjeta resumen-item">
                <span className="pista">Te sobra por semana</span>
                <strong className={`cifra ${forecast.weeklyFree >= 0 ? 'positivo' : 'negativo'}`}>{money(Math.round(forecast.weeklyFree))}</strong>
              </div>
            </div>
            <p className="pista">
              Incluye gasto variable de {money(Math.round(variable.weekly))}/semana
              {variable.estimated ? ' (estimado inicial)' : ' (tu promedio en efectivo)'} y rendimiento del {account.interestRate ?? 0}% anual.
            </p>
            {cards.data?.length ? (
              <>
                <h2 className="subtitulo">Tarjetas</h2>
                {cards.data.map((c) => {
                  const est = spending.data?.find((s) => s.debtId === c.id)?.monthlySpending ?? 0
                  const next = Number(c.nextPayment ?? 0)
                  return (
                    <button key={c.id} type="button" className="tarjeta fila-tarjeta" onClick={() => open({ kind: 'card', card: c })}>
                      <span>
                        <strong>{c.name}</strong>
                        <span className="pista">
                          Debes {money(Number(c.currentAmount))}
                          {c.statementDay ? ` · corte día ${c.statementDay}` : ''}
                        </span>
                      </span>
                      {dueDayOf(c) ? (
                        <span className="derecha">
                          <strong>{money(next || est)}</strong>
                          <span className="pista">
                            {next ? 'capturado' : 'estimado'} · día {dueDayOf(c)}
                          </span>
                        </span>
                      ) : (
                        <span className="verde">Poner día de pago</span>
                      )}
                    </button>
                  )
                })}
              </>
            ) : null}
          </div>
          <section>
            <h2 className="subtitulo primero">Semana por semana</h2>
            {forecast.weeks.map((w) => (
              <div key={w.start} className="semana">
                <div className="semana-cabecera">
                  <span>
                    {short(w.start)} – {short(w.end)}
                  </span>
                  <strong className={w.endBalance < 0 ? 'negativo' : ''}>{money(Math.round(w.endBalance))}</strong>
                </div>
                {w.events.map((e, i) => (
                  <div key={i} className="evento">
                    <span className="recorte">
                      {short(e.date)} · {e.label}
                    </span>
                    <span className={e.amount > 0 ? 'positivo' : ''}>
                      {e.amount > 0 ? '+' : '−'}
                      {money(Math.abs(e.amount))}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </section>
        </div>
      )}

      {editing ? (
        <Hoja titulo={editing.kind === 'setup' ? 'Tu cuenta principal' : editing.kind === 'balance' ? 'Actualizar saldo' : editing.card.name} onClose={() => setEditing(null)}>
          <form
            className="campos"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            {editing.kind === 'setup' ? (
              <>
                {input(form.a, (a) => setForm({ ...form, a }), 'Nombre (ej. Mercado Pago)', false)}
                {input(form.b, (b) => setForm({ ...form, b }), 'Saldo de hoy')}
                {input(form.c, (c) => setForm({ ...form, c }), 'Rendimiento anual % (ej. 12)')}
              </>
            ) : editing.kind === 'balance' ? (
              <>
                <p className="pista">Pon lo que dice hoy tu app de {account?.name}. La proyección sigue desde ahí.</p>
                {input(form.a, (a) => setForm({ ...form, a }), 'Saldo real de hoy')}
              </>
            ) : (
              <>
                <p className="pista">Próximo pago: el monto del estado de cuenta (para no generar intereses). Déjalo vacío para usar el estimado con lo que llevas cargado en el periodo.</p>
                {input(form.a, (a) => setForm({ ...form, a }), 'Próximo pago')}
                {input(form.b, (b) => setForm({ ...form, b }), 'Día de pago (1–31)')}
              </>
            )}
            <div className="dialogo-acciones">
              <button type="button" className="boton" onClick={() => setEditing(null)}>
                Cancelar
              </button>
              <button type="submit" className="boton primario" disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </form>
        </Hoja>
      ) : null}
    </main>
  )
}
