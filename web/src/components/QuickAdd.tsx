import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isLinkedCategory } from '../constants/systemCategories'
import { confirmarBorrado, Hoja } from '../dialogo'
import { errorMsg, useAccounts, useCategories, useDebts, useTransactions } from '../hooks/queries'
import { Icon } from '../Icon'
import { api } from '../services/api'
import { flushQueue, saveTransaction } from '../services/transactionQueue'
import { Toast } from '../toast'
import type { Transaction } from '../types'
import { categoryIcon } from '../utils/categoryIcon'
import { todayIso } from '../utils/dates'
import { sortByFrequency } from '../utils/frequency'

const PAID_WITH_KEY = 'varo.pagadoCon'
type TxType = 'INCOME' | 'EXPENSE'

export interface OpenOptions {
  category?: string
  type?: TxType
  /** Prellenado (ticket escaneado). */
  amount?: number
  note?: string
  date?: string
  /** Editar un movimiento existente. */
  edit?: Transaction
}

const QuickAddContext = createContext<{ open: (o?: OpenOptions) => void }>({ open: () => {} })
export const useQuickAdd = () => useContext(QuickAddContext)

const VISIBLE_CHIPS = 8
const parseAmount = (s: string) => Number(s.replace(',', '.'))

function leer(clave: string) {
  try {
    return localStorage.getItem(clave)
  } catch {
    return null
  }
}

/**
 * Registro rápido (igual que la app nativa): monto y tus categorías frecuentes.
 * Con monto escrito, tocar una categoría guarda de una vez. Se abre desde
 * Inicio, Movimientos, el ticket escaneado y el atajo del ícono (/movimientos?gasto).
 */
export function QuickAddProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const amountRef = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const [type, setType] = useState<TxType>('EXPENSE')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [newCategory, setNewCategory] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [details, setDetails] = useState(false)
  const [note, setNote] = useState('')
  const [date, setDate] = useState(todayIso())
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [paidWith, setPaidWith] = useState<string | null>(() => leer(PAID_WITH_KEY)) // id de tarjeta, 'account' o 'cash'
  const [editPaidWith, setEditPaidWith] = useState('cash') // al editar: no pisa el último elegido para gastos nuevos

  const { data: categories } = useCategories()
  const { data: transactions } = useTransactions()
  const { data: cards } = useDebts()
  const { data: accounts } = useAccounts()
  const account = accounts?.[0]

  // Con qué pagaste: se recuerda el último; si no hay, la tarjeta BBVA o la primera.
  const paidWithValid =
    paidWith === 'cash' || (paidWith === 'account' && !!account) || cards?.some((c) => c.id === paidWith)
      ? (paidWith as string)
      : ((cards?.find((c) => /bbva/i.test(c.name)) ?? cards?.[0])?.id ?? 'cash')

  const choosePaidWith = (v: string) => {
    if (editing) return setEditPaidWith(v)
    setPaidWith(v)
    try {
      localStorage.setItem(PAID_WITH_KEY, v)
    } catch {
      /* sin almacenamiento */
    }
  }

  // Pagos de deuda y abonos a metas se cambian desde su pantalla, no aquí.
  const editableEntry = !editing?.objectiveEntry || ['INCREASE', 'WITHDRAW'].includes(editing.objectiveEntry.type)
  const showPaidWith = type === 'EXPENSE' && !!cards?.length && (!editing || editableEntry)
  const selectedPaidWith = !editing ? paidWithValid : editPaidWith === account?.id ? 'account' : editPaidWith
  const paidWithId = (v: string) => (v === 'cash' ? null : v === 'account' ? (account?.id ?? null) : v)

  const chips = useMemo(
    () =>
      sortByFrequency(
        (categories ?? []).filter((c) => c.type === type || c.type === 'BOTH').map((c) => c.name),
        transactions ?? [],
        type,
      ),
    [categories, transactions, type],
  )

  const open = useCallback((o: OpenOptions = {}) => {
    const tx = o.edit
    setEditing(tx ?? null)
    setEditPaidWith(tx?.objectiveEntry?.objectiveId ?? 'cash')
    setType(tx?.type ?? o.type ?? 'EXPENSE')
    const amt = tx ? Number(tx.amount) : o.amount
    setAmount(amt ? String(amt) : '')
    setCategory(tx?.category ?? o.category ?? '')
    setNewCategory(false)
    setShowAll(false)
    const n = tx?.note ?? o.note ?? ''
    const d = tx ? tx.date.slice(0, 10) : (o.date ?? todayIso())
    setNote(n)
    setDate(d)
    setDetails(!!n || d !== todayIso())
    setVisible(true)
  }, [])

  // Atajo del ícono instalado (manifest → shortcuts): /movimientos?gasto
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    if (!q.has('gasto') && !q.has('ingreso')) return
    open({ type: q.has('ingreso') ? 'INCOME' : 'EXPENSE', category: q.get('categoria') ?? undefined })
    history.replaceState(history.state, '', location.pathname)
  }, [open])

  // Mandar lo que quedó pendiente sin red al abrir, al volver la red o a la pestaña.
  useEffect(() => {
    const flush = () => document.visibilityState === 'visible' && flushQueue(qc)
    flush()
    addEventListener('online', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      removeEventListener('online', flush)
      document.removeEventListener('visibilitychange', flush)
    }
  }, [qc])

  const save = async (cat = category) => {
    const value = parseAmount(amount)
    const name = cat.trim()
    if (!(value > 0)) {
      amountRef.current?.focus()
      return
    }
    if (!name) return
    setSaving(true)
    if (editing) {
      try {
        await api.patch(`/transactions/${editing.id}`, {
          amount: value,
          category: name,
          note: note.trim() || undefined,
          type,
          date,
          ...(showPaidWith &&
            paidWithId(editPaidWith) !== (editing.objectiveEntry?.objectiveId ?? null) && {
              paidWith: paidWithId(editPaidWith),
            }),
        })
        for (const key of ['transactions', 'debts', 'accounts', 'monthly-spending']) qc.invalidateQueries({ queryKey: [key] })
        setVisible(false)
        Toast.show({ text1: 'Movimiento actualizado' })
      } catch (err) {
        Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo actualizar') })
      } finally {
        setSaving(false)
      }
      return
    }
    try {
      const result = await saveTransaction(
        { amount: value, category: name, note: note.trim() || undefined, type, date },
        qc,
        showPaidWith && paidWithValid !== 'cash' && paidWithValid !== 'account' ? paidWithValid : undefined,
        showPaidWith && paidWithValid === 'account' ? account?.id : undefined,
      )
      if (result === 'saved' && !categories?.some((c) => c.name === name)) {
        api.post('/categories', { name, type }).then(
          () => qc.invalidateQueries({ queryKey: ['categories'] }),
          () => {},
        )
      }
      setVisible(false)
      Toast.show({ text1: result === 'queued' ? 'Sin conexión: se enviará al volver la red' : `${type === 'EXPENSE' ? 'Gasto' : 'Ingreso'} guardado` })
    } catch (err) {
      Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo guardar') })
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!editing) return
    const linked = isLinkedCategory(editing.category)
    const ok = await confirmarBorrado(
      'Eliminar movimiento',
      linked
        ? 'Se generó desde una deuda o meta: eliminarlo también revierte ese saldo.'
        : `${editing.category} · $${Number(editing.amount).toLocaleString('es-MX')}`,
    )
    if (!ok) return
    try {
      await api.delete(`/transactions/${editing.id}`)
      for (const key of ['transactions', 'debts', 'accounts', 'monthly-spending']) qc.invalidateQueries({ queryKey: [key] })
      setVisible(false)
      Toast.show({ text1: 'Movimiento eliminado' })
    } catch (err) {
      Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo eliminar') })
    }
  }

  const onChip = (name: string) => {
    // Al editar, tocar una categoría solo la elige; al registrar, con monto guarda de una vez.
    if (!editing && parseAmount(amount) > 0) save(name)
    else {
      setCategory(name)
      amountRef.current?.focus()
    }
  }

  let shown = showAll ? chips : chips.slice(0, VISIBLE_CHIPS)
  // Una categoría que llega por el atajo o el ticket pero aún no está en la lista igual se muestra.
  if (category && !newCategory && !shown.includes(category)) shown = [category, ...shown]

  return (
    <QuickAddContext.Provider value={{ open }}>
      {children}
      {visible ? (
        <Hoja titulo={editing ? 'Editar movimiento' : 'Registrar'} onClose={() => setVisible(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              save()
            }}
          >
            <div className="segmentado">
              {(['EXPENSE', 'INCOME'] as TxType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={type === t ? 'activo' : ''}
                  aria-pressed={type === t}
                  onClick={() => {
                    setType(t)
                    setCategory('')
                  }}
                >
                  {t === 'EXPENSE' ? 'Gasto' : 'Ingreso'}
                </button>
              ))}
            </div>
            <label className="monto-grande">
              <span aria-hidden="true">$</span>
              <input
                ref={amountRef}
                autoFocus={!editing}
                inputMode="decimal"
                placeholder="0"
                aria-label="Monto"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            {showPaidWith ? (
              <div className="chips" role="group" aria-label="Pagado con">
                <span className="etiqueta en-linea">Pagado con</span>
                {[...cards!.map((c) => ({ id: c.id, name: c.name })), ...(account ? [{ id: 'account', name: account.name }] : []), { id: 'cash', name: 'Efectivo' }].map((o) => (
                  <button key={o.id} type="button" className={`chip${selectedPaidWith === o.id ? ' activo' : ''}`} aria-pressed={selectedPaidWith === o.id} onClick={() => choosePaidWith(o.id)}>
                    {o.name}
                  </button>
                ))}
              </div>
            ) : null}
            <p className="pista">{category ? `Categoría: ${category}` : editing ? 'Elige una categoría' : 'Escribe el monto y toca una categoría para guardar'}</p>
            {newCategory ? (
              <input className="input" autoFocus placeholder="Nueva categoría" aria-label="Nueva categoría" value={category} onChange={(e) => setCategory(e.target.value)} />
            ) : (
              <div className="chips">
                {shown.map((name) => {
                  const { path, color } = categoryIcon(name)
                  return (
                    <button key={name} type="button" disabled={saving} className={`chip${category === name ? ' activo' : ''}`} onClick={() => onChip(name)}>
                      <Icon path={path} size={16} style={{ color }} /> {name}
                    </button>
                  )
                })}
                {!showAll && chips.length > VISIBLE_CHIPS ? (
                  <button type="button" className="chip" onClick={() => setShowAll(true)}>
                    Más…
                  </button>
                ) : null}
                <button
                  type="button"
                  className="chip punteado"
                  onClick={() => {
                    setCategory('')
                    setNewCategory(true)
                  }}
                >
                  + Nueva
                </button>
              </div>
            )}
            <button type="button" className="enlace" onClick={() => setDetails(!details)}>
              {details ? 'Ocultar detalles' : 'Nota o fecha'}
            </button>
            {details ? (
              <div className="campos">
                <input className="input" placeholder="Nota (opcional)" aria-label="Nota" value={note} onChange={(e) => setNote(e.target.value)} />
                <input className="input" type="date" aria-label="Fecha" value={date} max="2100-12-31" onChange={(e) => e.target.value && setDate(e.target.value)} />
              </div>
            ) : null}
            <button type="submit" className="boton primario ancho" disabled={saving || !category.trim()}>
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
            {editing ? (
              <button type="button" className="boton peligro ancho" onClick={remove}>
                Eliminar
              </button>
            ) : null}
          </form>
        </Hoja>
      ) : null}
    </QuickAddContext.Provider>
  )
}
