import { mdiArrowLeft, mdiMinus, mdiPlus } from '@mdi/js'
import type { ReactNode } from 'react'
import { isLinkedCategory } from '../constants/systemCategories'
import { Icon } from '../Icon'
import { back, type Ruta } from '../router'
import type { Transaction } from '../types'
import { categoryIcon } from '../utils/categoryIcon'
import { money } from '../utils/money'

/** Título de una pantalla "encima" (Tarjeta, Categorías…) con botón atrás. */
export function Cabecera({ titulo, volverA = { p: 'inicio' }, children }: { titulo: string; volverA?: Ruta; children?: ReactNode }) {
  return (
    <header className="cabecera">
      <button type="button" className="icono-boton" aria-label="Atrás" onClick={() => back(volverA)}>
        <Icon path={mdiArrowLeft} />
      </button>
      <h1>{titulo}</h1>
      {children}
    </header>
  )
}

export const Cargando = () => <div className="cargando" role="status" aria-label="Cargando" />

export function ErrorCaja({ mensaje, onRetry }: { mensaje: string; onRetry: () => void }) {
  return (
    <div className="vacio" role="alert">
      <p>{mensaje}</p>
      <button type="button" className="boton" onClick={onRetry}>
        Reintentar
      </button>
    </div>
  )
}

export function TransactionItem({ transaction: t, onClick }: { transaction: Transaction; onClick?: () => void }) {
  const isIncome = t.type === 'INCOME'
  const { path, color } = categoryIcon(t.category)
  return (
    <button type="button" className="movimiento" onClick={onClick}>
      <span className="movimiento-icono" style={{ color, background: `${color}22` }}>
        <Icon path={path} size={20} />
      </span>
      <span className="movimiento-info">
        <span className="recorte">
          {t.category}
          {isLinkedCategory(t.category) ? <span className="tenue"> · auto</span> : null}
        </span>
        {t.note ? <span className="recorte tenue chico">{t.note}</span> : null}
      </span>
      <span className={`movimiento-monto${isIncome ? ' positivo' : ''}`}>
        {isIncome ? '+' : '−'}
        {money(Number(t.amount))}
      </span>
    </button>
  )
}

const TOP = 6

/** Gastos del mes por categoría, con barras. */
export function CategoryBreakdown({ items }: { items: { category: string; total: number }[] }) {
  if (!items.length) return null
  const rest = items.slice(TOP).reduce((s, i) => s + i.total, 0)
  const rows = rest ? [...items.slice(0, TOP), { category: 'Otras', total: rest }] : items
  const sum = items.reduce((s, i) => s + i.total, 0)
  const max = rows[0].total
  return (
    <ul className="tarjeta desglose">
      {rows.map(({ category, total }) => {
        const { path, color } = categoryIcon(category)
        return (
          <li key={category}>
            <div className="desglose-fila">
              <span className="recorte">
                <Icon path={path} size={16} style={{ color }} /> {category}
              </span>
              <span className="tenue">
                {money(total)} · {Math.round((total / sum) * 100)}%
              </span>
            </div>
            <div className="barra">
              <div style={{ width: `${(total / max) * 100}%`, background: color }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Día del mes (1–31) con − y + (día de corte, día de pago). */
export function DayStepper({ value, onChange, label }: { value: number; onChange: (d: number) => void; label: string }) {
  const step = (d: number) => onChange(Math.min(31, Math.max(1, value + d)))
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => step(-1)} disabled={value <= 1} aria-label="Un día antes">
        <Icon path={mdiMinus} size={18} />
      </button>
      <output>
        {value} <span className="tenue chico">de cada mes</span>
      </output>
      <button type="button" onClick={() => step(1)} disabled={value >= 31} aria-label="Un día después">
        <Icon path={mdiPlus} size={18} />
      </button>
    </div>
  )
}
