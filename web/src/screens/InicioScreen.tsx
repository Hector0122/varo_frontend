import { mdiCashPlus, mdiChevronLeft, mdiChevronRight, mdiCloudUploadOutline, mdiFileDocumentOutline, mdiPiggyBank, mdiPlus, mdiTrendingDown, mdiTrendingUp } from '@mdi/js'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { CategoryBreakdown, Cargando, DayStepper, ErrorCaja } from '../components/comunes'
import { DebtHistory } from '../components/DebtHistory'
import { useQuickAdd } from '../components/QuickAdd'
import { isLinkedCategory } from '../constants/systemCategories'
import { Hoja } from '../dialogo'
import { errorMsg, useDebts, useMonthlySpending, usePending, useTransactions } from '../hooks/queries'
import { Icon } from '../Icon'
import { enlace } from '../router'
import { objectivesApi } from '../services/objectives'
import { Toast } from '../toast'
import type { FinancialObjective } from '../types'
import { money } from '../utils/money'
import { byCategory, inMonth, monthKey, monthLabel, shiftMonth } from '../utils/months'

// periodStart/periodEnd son días (YYYY-MM-DD): sin Date para no correr el día por zona horaria.
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const corto = (iso: string) => `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]}`

export function InicioScreen() {
  const quickAdd = useQuickAdd()
  const { data: pending } = usePending()
  const [month, setMonth] = useState(() => monthKey(new Date()))
  const [nuevaDeuda, setNuevaDeuda] = useState(false)
  const [historial, setHistorial] = useState<FinancialObjective | null>(null)

  const { data: transactions, isLoading, isError, refetch } = useTransactions()
  const { data: debts } = useDebts()
  const { data: spending } = useMonthlySpending()

  if (isLoading) return <Cargando />
  if (isError) return <ErrorCaja mensaje="No se pudieron cargar tus movimientos." onRetry={refetch} />

  // Pagos de tarjeta y movimientos de ahorro son transferencias: no cuentan como gasto ni ingreso.
  const monthTx = inMonth(transactions ?? [], month).filter((t) => !isLinkedCategory(t.category))
  const income = monthTx.filter((t) => t.type === 'INCOME').reduce((s, t) => s + Number(t.amount), 0)
  const expense = monthTx.filter((t) => t.type === 'EXPENSE').reduce((s, t) => s + Number(t.amount), 0)
  const net = income - expense
  const isCurrentMonth = month === monthKey(new Date())
  const isEmpty = !transactions?.length

  return (
    <main className="pantalla">
      <div className="inicio-cabecera">
        <span className="wordmark solo-movil">VARO</span>
        <button type="button" className="boton primario" onClick={() => quickAdd.open()}>
          <Icon path={mdiPlus} /> Registrar gasto
        </button>
      </div>
      {pending ? (
        <p className="pista">
          <Icon path={mdiCloudUploadOutline} size={16} /> {pending} {pending === 1 ? 'movimiento pendiente' : 'movimientos pendientes'} de enviar
        </p>
      ) : null}

      {isEmpty ? (
        <section className="seccion">
          <h2>Para empezar</h2>
          <div className="columnas">
            <a className="tarjeta tarjeta-accion" {...enlace({ p: 'importar' })}>
              <Icon path={mdiFileDocumentOutline} size={28} className="verde" />
              <span>
                <strong>Importa tu estado de cuenta</strong>
                <span className="pista">Sube el PDF del banco y carga todos los gastos del mes de una vez.</span>
              </span>
            </a>
            <a className="tarjeta tarjeta-accion" {...enlace({ p: 'fijos' })}>
              <Icon path={mdiCashPlus} size={28} className="verde" />
              <span>
                <strong>Agrega tu sueldo como ingreso fijo</strong>
                <span className="pista">Se registra solo cada semana o quincena, y puedes cargar los pagos anteriores.</span>
              </span>
            </a>
          </div>
        </section>
      ) : (
        <div className="inicio-grid">
          <section className="seccion">
            <div className="mes">
              <button type="button" className="icono-boton" aria-label="Mes anterior" onClick={() => setMonth(shiftMonth(month, -1))}>
                <Icon path={mdiChevronLeft} />
              </button>
              <h2>{monthLabel(month)}</h2>
              <button type="button" className="icono-boton" aria-label="Mes siguiente" disabled={isCurrentMonth} onClick={() => setMonth(shiftMonth(month, 1))}>
                <Icon path={mdiChevronRight} />
              </button>
            </div>
            <div className="resumen">
              <Resumen titulo="Ingresos" monto={income} icono={mdiTrendingUp} clase="positivo" />
              <Resumen titulo="Gastos" monto={expense} icono={mdiTrendingDown} clase="negativo" />
              <Resumen titulo="Balance del mes" monto={net} icono={mdiPiggyBank} clase={net >= 0 ? 'positivo' : 'negativo'} ancho />
            </div>
            <h2 className="subtitulo">¿En qué se me va?</h2>
            {expense > 0 ? <CategoryBreakdown items={byCategory(monthTx)} /> : <p className="pista">Sin gastos este mes.</p>}
          </section>

          <section className="seccion">
            {debts?.length ? <h2 className="subtitulo primero">Tarjetas y deudas</h2> : null}
            {debts?.map((debt) => {
              const s = spending?.find((x) => x.debtId === debt.id)
              return <DebtCard key={debt.id} debt={debt} spending={s} onHistory={() => setHistorial(debt)} />
            })}
            <button type="button" className="boton contorno ancho" onClick={() => setNuevaDeuda(true)}>
              + Agregar deuda
            </button>
          </section>
        </div>
      )}
      {isEmpty ? (
        <button type="button" className="boton contorno ancho" onClick={() => setNuevaDeuda(true)}>
          + Agregar deuda
        </button>
      ) : null}

      {nuevaDeuda ? <NuevaDeuda onClose={() => setNuevaDeuda(false)} /> : null}
      {historial ? <DebtHistory debtId={historial.id} debtName={historial.name} onClose={() => setHistorial(null)} /> : null}
    </main>
  )
}

function Resumen({ titulo, monto, icono, clase, ancho }: { titulo: string; monto: number; icono: string; clase: string; ancho?: boolean }) {
  return (
    <div className={`tarjeta resumen-item${ancho ? ' ancho' : ''}`}>
      <Icon path={icono} size={18} className={clase} />
      <span className="pista">{titulo}</span>
      <strong className={`cifra ${clase}`}>{money(monto)}</strong>
    </div>
  )
}

function DebtCard({ debt, spending, onHistory }: { debt: FinancialObjective; spending?: { monthlySpending: number; periodStart: string; periodEnd: string }; onHistory: () => void }) {
  const target = Number(debt.targetAmount)
  const paid = target - Number(debt.currentAmount)
  const progress = target > 0 ? (paid / target) * 100 : 0
  return (
    <div className="deuda">
      <a className="tarjeta deuda-tarjeta" {...enlace({ p: 'tarjeta', id: debt.id })}>
        <div className="deuda-fila">
          <strong className="recorte">{debt.name}</strong>
          <strong className="negativo">{money(Number(debt.currentAmount))}</strong>
        </div>
        <div className="barra">
          <div style={{ width: `${Math.min(Math.max(progress, 0), 100)}%`, background: 'var(--danger)' }} />
        </div>
        <div className="deuda-fila pista">
          <span>
            Pagado {money(paid)} de {money(target)}
          </span>
          <span className="negativo">{Math.round(progress)}%</span>
        </div>
        {spending && spending.monthlySpending > 0 ? (
          <span className="pista">
            Gasto del corte ({corto(spending.periodStart)} – {corto(spending.periodEnd)}): {money(spending.monthlySpending)}
          </span>
        ) : null}
      </a>
      <button type="button" className="enlace" onClick={onHistory}>
        Ver historial
      </button>
    </div>
  )
}

function NuevaDeuda({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [total, setTotal] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [statementDay, setStatementDay] = useState(1)
  const create = useMutation({
    mutationFn: () => objectivesApi.create({ type: 'DEBT_PAYOFF', name: name.trim(), targetAmount: parseFloat(total), dueDate: dueDate || undefined, statementDay }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['debts'] })
      qc.invalidateQueries({ queryKey: ['monthly-spending'] })
      Toast.show({ text1: 'Deuda creada' })
      onClose()
    },
    onError: (err) => Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo crear la deuda') }),
  })
  return (
    <Hoja titulo="Nueva deuda" onClose={onClose}>
      <form
        className="campos"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate()
        }}
      >
        <label className="campo">
          Nombre
          <input className="input" required placeholder="Ej: Tarjeta de crédito" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="campo">
          Monto total
          <input className="input" required inputMode="decimal" pattern="[0-9]*[.,]?[0-9]*" placeholder="Ej: 5000" value={total} onChange={(e) => setTotal(e.target.value.replace(',', '.'))} />
        </label>
        <label className="campo">
          Fecha de vencimiento (opcional)
          <input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </label>
        <div className="campo">
          Día de corte (si aplica)
          <DayStepper value={statementDay} onChange={setStatementDay} label="Día de corte" />
        </div>
        <div className="dialogo-acciones">
          <button type="button" className="boton" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="boton primario" disabled={create.isPending || !name.trim() || !(parseFloat(total) > 0)}>
            {create.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Hoja>
  )
}
