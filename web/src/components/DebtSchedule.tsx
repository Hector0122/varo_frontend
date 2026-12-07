import { mdiCalendarClock, mdiChevronDown, mdiChevronUp, mdiContentCut } from '@mdi/js'
import { useState } from 'react'
import { Icon } from '../Icon'
import type { DebtSchedule as Schedule, FinancialObjective } from '../types'
import { money } from '../utils/money'

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** '2027-01-07' → '7 ene' (o '7 ene 2027' si no es este año). Sin Date para no correr el día por zona horaria. */
export function shortDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  const year = y === new Date().getFullYear() ? '' : ` ${y}`
  return `${d} ${MESES[m - 1]}${year}`
}

const monthYear = (iso: string) => {
  const [y, m] = iso.split('-').map(Number)
  return `${MESES[m - 1]} ${y}`
}

// Saldo sin desglosar menor a esto es redondeo, no algo que falte.
const UNITEMIZED_TOLERANCE = 0.5

/** Próximo pago, compras a meses y calendario de pagos de una tarjeta. */
export function DebtSchedule({ debt, schedule }: { debt: FinancialObjective; schedule: Schedule }) {
  const [expanded, setExpanded] = useState<string | null>(schedule.cycles[0]?.cut ?? null)
  const payable = schedule.cycles.find((c) => c.cut === schedule.payableCut)
  const hasLump = schedule.unitemized > UNITEMIZED_TOLERANCE
  const manualNext = Number(debt.nextPayment ?? 0)
  // Con saldo sin desglose no sabemos cuánto de él entra en este corte: manda el capturado a mano.
  const useManual = hasLump && manualNext > 0
  const nextAmount = useManual ? manualNext : (payable?.total ?? 0)

  return (
    <>
      <div className="tarjeta">
        <span className="etiqueta">Próximo pago</span>
        <strong className="cifra grande">{money(nextAmount)}</strong>
        <div className="pastillas">
          {schedule.payableDue ? (
            <span className="pastilla">
              <Icon path={mdiCalendarClock} size={14} /> Vence {shortDate(schedule.payableDue)}
            </span>
          ) : null}
          <span className="pastilla">
            <Icon path={mdiContentCut} size={14} /> Corte {shortDate(schedule.payableCut)}
          </span>
        </div>
        {useManual ? (
          <p className="pista">Monto capturado a mano: {money(schedule.unitemized)} del saldo no tiene compras registradas, así que Varo no puede calcularlo solo.</p>
        ) : null}
        {!schedule.payableDue ? <p className="pista">Agrega tu día de pago en Ajustes para ver la fecha límite.</p> : null}
      </div>

      {schedule.plans.length ? (
        <div className="tarjeta">
          <div className="seccion-titulo">
            <h2>Compras a meses</h2>
            <span className="pista">{money(schedule.plans.reduce((s, p) => s + p.monthly, 0))}/mes</span>
          </div>
          {schedule.plans.map((plan) => (
            <div key={plan.entryId} className="plan">
              <div className="plan-fila">
                <span className="lista-info">
                  <strong className="recorte">{plan.note || 'Compra a meses'}</strong>
                  <span className="pista">
                    {money(plan.monthly)}/mes · termina {monthYear(plan.lastCut)}
                  </span>
                </span>
                <span className="derecha">
                  <strong>
                    {plan.paid + 1} <span className="tenue">de {plan.installments}</span>
                  </strong>
                  <span className="pista">Restan {money(plan.remaining)}</span>
                </span>
              </div>
              <div className="segmentos" aria-hidden="true">
                {Array.from({ length: plan.installments }, (_, s) => (
                  <span key={s} className={s < plan.paid ? 'pagada' : s === plan.paid ? 'siguiente' : ''} />
                ))}
              </div>
            </div>
          ))}
          <p className="leyenda pista">
            <span className="punto pagada" /> Pagada <span className="punto siguiente" /> En el próximo pago
          </p>
        </div>
      ) : null}

      {schedule.cycles.length ? (
        <div className="tarjeta">
          <h2>Calendario de pagos</h2>
          {schedule.cycles.map((cycle) => {
            const open = expanded === cycle.cut
            return (
              <div key={cycle.cut} className="ciclo">
                <button type="button" className="ciclo-fila" aria-expanded={open} onClick={() => setExpanded(open ? null : cycle.cut)}>
                  <span className="lista-info">
                    <span>
                      <strong>{cycle.due ? shortDate(cycle.due) : `Corte ${shortDate(cycle.cut)}`}</strong>
                      {cycle.cut === schedule.payableCut ? <span className="insignia">Siguiente</span> : null}
                    </span>
                    <span className="pista">
                      {cycle.items.length} {cycle.items.length === 1 ? 'cargo' : 'cargos'}
                    </span>
                  </span>
                  <strong>{money(cycle.total)}</strong>
                  <Icon path={open ? mdiChevronUp : mdiChevronDown} size={18} className="tenue" />
                </button>
                {open ? (
                  <ul className="ciclo-detalle">
                    {cycle.items.map((item) => (
                      <li key={`${item.entryId}-${item.number}`}>
                        <span className="recorte">
                          {item.note || 'Compra'}
                          {item.of > 1 ? (
                            <span className="tenue">
                              {' '}
                              {item.number}/{item.of}
                            </span>
                          ) : null}
                        </span>
                        <span>{money(item.amount)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            )
          })}
          <div className="total-fila">
            <span className="pista">Total por pagar</span>
            <strong>{money(schedule.scheduledTotal)}</strong>
          </div>
          {hasLump ? (
            <div className="total-fila">
              <span className="pista">Saldo sin compras registradas</span>
              <strong className="aviso">{money(schedule.unitemized)}</strong>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
