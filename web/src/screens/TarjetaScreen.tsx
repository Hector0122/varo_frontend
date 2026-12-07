import { mdiCartPlus, mdiCashCheck, mdiChevronDown, mdiChevronUp, mdiHistory, mdiMinus, mdiPlus, mdiPlusCircleOutline } from '@mdi/js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Cabecera, Cargando, DayStepper, ErrorCaja } from '../components/comunes'
import { DebtHistory } from '../components/DebtHistory'
import { DebtSchedule } from '../components/DebtSchedule'
import { confirmarBorrado } from '../dialogo'
import { errorMsg } from '../hooks/queries'
import { Icon } from '../Icon'
import { back } from '../router'
import { objectivesApi } from '../services/objectives'
import { Toast } from '../toast'
import type { FinancialObjective } from '../types'
import { todayIso } from '../utils/dates'
import { money } from '../utils/money'

const MONTH_OPTIONS = [1, 3, 4, 6, 9, 12, 18, 24]

/** Igual que el Worker y el banco: mensualidades a centavos, la última absorbe el redondeo. */
export function installmentParts(amount: number, n: number) {
  const base = Math.round((amount / n) * 100) / 100
  return Array.from({ length: n }, (_, m) => (m === n - 1 ? Math.round((amount - base * (n - 1)) * 100) / 100 : base))
}

/** Próxima fecha con día `day` (para guardar el día de pago como dueDate; el Worker solo usa el día). */
function nextDateWithDay(day: number) {
  const now = new Date()
  const monthOffset = now.getDate() <= day ? 0 : 1
  const last = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0).getDate()
  const d = new Date(now.getFullYear(), now.getMonth() + monthOffset, Math.min(day, last))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const dueDayOf = (debt: FinancialObjective) => (debt.dueDate ? Number(debt.dueDate.slice(8, 10)) : null)

export function TarjetaScreen({ debtId }: { debtId: string }) {
  const { data: debt, isLoading, isError, refetch } = useQuery({ queryKey: ['debt', debtId], queryFn: () => objectivesApi.get(debtId) })
  const { data: schedule } = useQuery({ queryKey: ['debt-schedule', debtId], queryFn: () => objectivesApi.getSchedule(debtId) })
  const [historial, setHistorial] = useState(false)

  if (isLoading) return <Cargando />
  if (isError || !debt) return <ErrorCaja mensaje="No se pudo cargar la tarjeta." onRetry={refetch} />

  const balance = Number(debt.currentAmount)
  const limit = debt.creditLimit != null ? Number(debt.creditLimit) : null
  const usage = limit ? Math.min(balance / limit, 1) : 0
  const usageColor = usage > 0.8 ? 'var(--danger)' : usage > 0.5 ? 'var(--warning)' : 'var(--primary)'

  return (
    <main className="pantalla tarjeta-detalle">
      <Cabecera titulo={debt.name} />
      <div className="dos-columnas">
        <div className="columna">
          <div className="tarjeta">
            <span className="etiqueta">Saldo</span>
            <strong className="cifra grande">{money(balance)}</strong>
            <span className="pista">Saldo total, incluye mensualidades futuras</span>
            {limit ? (
              <>
                <div className="barra">
                  <div style={{ width: `${usage * 100}%`, background: usageColor }} />
                </div>
                <div className="deuda-fila">
                  <span>
                    <span className="pista">Disponible</span>
                    <strong>{money(Math.max(limit - balance, 0))}</strong>
                  </span>
                  <span className="derecha">
                    <span className="pista">Límite</span>
                    <strong className="tenue">{money(limit)}</strong>
                  </span>
                </div>
                <p className="pista">Si no coincide con la app del banco, falta registrar algo.</p>
              </>
            ) : (
              <p className="pista">
                <Icon path={mdiPlusCircleOutline} size={16} className="verde" /> Agrega tu límite en Ajustes para ver el disponible.
              </p>
            )}
          </div>
          <Movimiento debtId={debtId} balance={balance} />
          <Ajustes debt={debt} />
          <button type="button" className="boton ancho" onClick={() => setHistorial(true)}>
            <Icon path={mdiHistory} size={18} /> Historial de movimientos
          </button>
          <Eliminar debtId={debtId} />
        </div>
        <div className="columna">{schedule ? <DebtSchedule debt={debt} schedule={schedule} /> : null}</div>
      </div>
      {historial ? <DebtHistory debtId={debtId} debtName={debt.name} onClose={() => setHistorial(false)} /> : null}
    </main>
  )
}

function useInvalidateDebt(debtId: string) {
  const qc = useQueryClient()
  return () => {
    for (const key of [['debt', debtId], ['debts'], ['debt-schedule', debtId], ['debt-payments', debtId], ['monthly-spending'], ['transactions']]) {
      qc.invalidateQueries({ queryKey: key })
    }
  }
}

function Movimiento({ debtId, balance }: { debtId: string; balance: number }) {
  const invalidate = useInvalidateDebt(debtId)
  const [mode, setMode] = useState<'pay' | 'add'>('pay')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [months, setMonths] = useState(1)
  const [currentInstallment, setCurrentInstallment] = useState(1)
  const [date, setDate] = useState(todayIso())
  const isAdd = mode === 'add'

  const entry = useMutation({
    mutationFn: (value: number) =>
      objectivesApi.addEntry(debtId, {
        type: isAdd ? 'INCREASE' : 'PAYMENT',
        amount: value,
        ...(note && { note }),
        date,
        ...(isAdd && { installments: months, ...(currentInstallment > 1 && { currentInstallment }) }),
      }),
    onSuccess: () => {
      invalidate()
      Toast.show({ text1: isAdd ? 'Compra agregada' : 'Pago registrado' })
      setAmount('')
      setNote('')
      setMonths(1)
      setCurrentInstallment(1)
      setDate(todayIso())
    },
    onError: (err) => Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo guardar el movimiento') }),
  })

  const value = parseFloat(amount.replace(',', '.'))
  const parts = value > 0 && months > 1 ? installmentParts(value, months) : null
  const alreadyPaid = parts ? parts.slice(0, currentInstallment - 1).reduce((s, p) => s + p, 0) : 0

  return (
    <form
      className="tarjeta campos"
      onSubmit={(e) => {
        e.preventDefault()
        if (!(value > 0)) return Toast.show({ type: 'error', text1: 'Ingresa un monto válido' })
        if (!isAdd && value > balance) return Toast.show({ type: 'error', text1: 'El pago no puede ser mayor al saldo pendiente' })
        entry.mutate(value)
      }}
    >
      <div className="segmentado" role="tablist">
        {(['pay', 'add'] as const).map((m) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'activo' : ''} onClick={() => setMode(m)}>
            <Icon path={m === 'pay' ? mdiCashCheck : mdiCartPlus} size={18} /> {m === 'pay' ? 'Pagar' : 'Compra'}
          </button>
        ))}
      </div>
      <label className="campo">
        {isAdd ? 'Precio total de la compra' : 'Monto del pago'}
        <input className="input grande" inputMode="decimal" placeholder="$0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {isAdd ? (
        <>
          <div className="campo">
            Meses sin intereses
            <div className="chips">
              {MONTH_OPTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`chip${months === m ? ' activo' : ''}`}
                  aria-pressed={months === m}
                  onClick={() => {
                    setMonths(m)
                    setCurrentInstallment(1)
                  }}
                >
                  {m === 1 ? 'Contado' : m}
                </button>
              ))}
            </div>
          </div>
          {months > 1 ? (
            <div className="subtarjeta">
              <div className="deuda-fila">
                <span className="lista-info">
                  <strong>¿En qué mensualidad vas?</strong>
                  <span className="pista">La que viene en tu próximo pago. Deja 1 si es compra nueva.</span>
                </span>
                <div className="stepper">
                  <button type="button" aria-label="Mensualidad anterior" disabled={currentInstallment <= 1} onClick={() => setCurrentInstallment((c) => Math.max(1, c - 1))}>
                    <Icon path={mdiMinus} size={18} />
                  </button>
                  <output>
                    {currentInstallment}
                    <span className="tenue">/{months}</span>
                  </output>
                  <button type="button" aria-label="Mensualidad siguiente" disabled={currentInstallment >= months} onClick={() => setCurrentInstallment((c) => Math.min(months, c + 1))}>
                    <Icon path={mdiPlus} size={18} />
                  </button>
                </div>
              </div>
              {parts ? (
                <p>
                  {months} mensualidades de <strong>{money(parts[0])}</strong>
                  {currentInstallment > 1 ? (
                    <span className="tenue">
                      <br />
                      Ya pagaste {currentInstallment - 1} ({money(alreadyPaid)}): se suman <strong>{money(value - alreadyPaid)}</strong> al saldo
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
      {!(isAdd && currentInstallment > 1) ? (
        <label className="campo">
          Fecha
          <input className="input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
      ) : null}
      <input className="input" aria-label="Nota" placeholder={isAdd ? '¿Qué compraste? (opcional)' : 'Nota (opcional)'} value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="pista">{isAdd ? 'Registrar una compra aquí no crea un gasto en Movimientos.' : 'El pago se registra solo como gasto en Movimientos.'}</p>
      <button type="submit" className={`boton ancho ${isAdd ? 'peligro lleno' : 'primario'}`} disabled={entry.isPending}>
        {entry.isPending ? 'Guardando…' : isAdd ? 'Agregar compra' : 'Registrar pago'}
      </button>
    </form>
  )
}

function Ajustes({ debt }: { debt: FinancialObjective }) {
  const invalidate = useInvalidateDebt(debt.id)
  const [open, setOpen] = useState(false)
  const [statementDay, setStatementDay] = useState(debt.statementDay ?? 1)
  const [dueDay, setDueDay] = useState<number | null>(dueDayOf(debt))
  const [creditLimit, setCreditLimit] = useState(debt.creditLimit != null ? String(Number(debt.creditLimit)) : '')
  const limit = debt.creditLimit != null ? Number(debt.creditLimit) : null

  const save = useMutation({
    mutationFn: () => {
      const l = parseFloat(creditLimit)
      return objectivesApi.update(debt.id, { statementDay, ...(dueDay !== null && { dueDate: nextDateWithDay(dueDay) }), ...(l >= 0 && { creditLimit: l }) })
    },
    onSuccess: () => {
      invalidate()
      setOpen(false)
      Toast.show({ text1: 'Ajustes guardados' })
    },
    onError: (err) => Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudieron guardar los ajustes') }),
  })

  return (
    <div className="tarjeta">
      <button type="button" className="ciclo-fila" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="lista-info">
          <strong>Ajustes de la tarjeta</strong>
          <span className="pista">
            Corte día {debt.statementDay ?? 1}
            {dueDayOf(debt) ? ` · paga el ${dueDayOf(debt)}` : ''}
            {limit ? ` · límite ${money(limit)}` : ''}
          </span>
        </span>
        <Icon path={open ? mdiChevronUp : mdiChevronDown} className="tenue" />
      </button>
      {open ? (
        <form
          className="campos"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <div className="campo">
            Día de corte
            <DayStepper value={statementDay} onChange={setStatementDay} label="Día de corte" />
          </div>
          <div className="campo">
            Día límite de pago
            <DayStepper value={dueDay ?? 1} onChange={setDueDay} label="Día límite de pago" />
          </div>
          <label className="campo">
            Límite de crédito
            <input className="input" inputMode="decimal" placeholder="$0.00" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
          </label>
          <button type="submit" className="boton primario ancho" disabled={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar ajustes'}
          </button>
        </form>
      ) : null}
    </div>
  )
}

function Eliminar({ debtId }: { debtId: string }) {
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: () => objectivesApi.remove(debtId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['debts'] })
      qc.invalidateQueries({ queryKey: ['monthly-spending'] })
      Toast.show({ text1: 'Deuda eliminada' })
      back()
    },
    onError: (err) => Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo eliminar') }),
  })
  return (
    <button
      type="button"
      className="enlace-tenue"
      onClick={async () => (await confirmarBorrado('Eliminar deuda', '¿Estás seguro? Se borrará todo el historial.')) && remove.mutate()}
    >
      Eliminar deuda
    </button>
  )
}
