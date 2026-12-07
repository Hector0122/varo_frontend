import { mdiTrashCanOutline } from '@mdi/js'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Cabecera, Cargando, ErrorCaja } from '../components/comunes'
import { confirmar, confirmarBorrado, Hoja } from '../dialogo'
import { errorMsg, useCategories, useRecurring, type Recurring } from '../hooks/queries'
import { Icon } from '../Icon'
import { api } from '../services/api'
import { Toast } from '../toast'
import { todayIso } from '../utils/dates'
import { money } from '../utils/money'
import { splitOccurrences, type Frequency } from '../utils/occurrences'

type TxType = 'INCOME' | 'EXPENSE'

const FREQ_LABEL: Record<Recurring['frequency'], string> = {
  DAILY: 'Diario',
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quincenal',
  BIMONTHLY: 'Bimestral',
  MONTHLY: 'Mensual',
  YEARLY: 'Anual',
}

/** Renta, suscripciones, sueldo...: el Worker los registra solos cada periodo (Cron Trigger). */
export function FijosScreen() {
  const qc = useQueryClient()
  const [form, setForm] = useState(false)
  const { data, isLoading, isError, refetch } = useRecurring()
  const invalidate = () => qc.invalidateQueries({ queryKey: ['recurring'] })
  const onError = (err: unknown) => Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo guardar') })

  const toggle = useMutation({
    mutationFn: (r: Recurring) => api.patch(`/recurring-transactions/${r.id}`, { isActive: !r.isActive }),
    onSuccess: invalidate,
    onError,
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/recurring-transactions/${id}`),
    onSuccess: invalidate,
    onError,
  })

  return (
    <main className="pantalla angosta">
      <Cabecera titulo="Gastos fijos" volverA={{ p: 'perfil' }} />
      <p className="pista">
        Se registran solos cada periodo. Si el primer pago ya pasó (por ejemplo, tu sueldo semanal desde hace un mes), puedes registrar esos pagos de una vez.
      </p>
      {isLoading ? (
        <Cargando />
      ) : isError ? (
        <ErrorCaja mensaje="No se pudieron cargar los gastos fijos." onRetry={refetch} />
      ) : data?.length ? (
        <ul className="lista">
          {data.map((r) => (
            <li key={r.id} className={`lista-fila${r.isActive ? '' : ' apagado'}`}>
              <span className="lista-info">
                <span>
                  {r.category} · {money(Number(r.amount))}
                </span>
                <span className={`chico ${r.type === 'INCOME' ? 'positivo' : 'tenue'}`}>
                  {FREQ_LABEL[r.frequency]} · {r.type === 'INCOME' ? 'Ingreso' : 'Gasto'}
                  {r.note ? ` · ${r.note}` : ''}
                </span>
              </span>
              <label className="interruptor" title={r.isActive ? 'Activo' : 'En pausa'}>
                <input type="checkbox" role="switch" checked={r.isActive} aria-label={`${r.category} activo`} onChange={() => toggle.mutate(r)} />
                <span />
              </label>
              <button
                type="button"
                className="icono-boton negativo"
                aria-label={`Eliminar ${r.category}`}
                onClick={async () => (await confirmarBorrado('Eliminar', `¿Eliminar "${r.category}"? Lo ya registrado se queda.`)) && remove.mutate(r.id)}
              >
                <Icon path={mdiTrashCanOutline} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="vacio-linea">Aún no tienes gastos fijos.</p>
      )}
      <button type="button" className="boton primario ancho" onClick={() => setForm(true)}>
        + Agregar gasto fijo
      </button>
      {form ? <NuevoFijo onClose={() => setForm(false)} /> : null}
    </main>
  )
}

function NuevoFijo({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const { data: categories } = useCategories()
  const [type, setType] = useState<TxType>('EXPENSE')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [note, setNote] = useState('')
  const [frequency, setFrequency] = useState<Frequency>('MONTHLY')
  const [startDate, setStartDate] = useState(todayIso())
  const parsedAmount = Number(amount.replace(',', '.'))

  // Los pagos que ya pasaron se registran de una vez; el Worker sigue desde el siguiente.
  const create = useMutation({
    mutationFn: async ({ next, backfill }: { next: string; backfill: string[] }) => {
      const base = { amount: parsedAmount, type, category: category.trim(), note: note.trim() || undefined }
      if (backfill.length) await api.post('/transactions/bulk', { transactions: backfill.map((date) => ({ ...base, date })) })
      await api.post('/recurring-transactions', { ...base, frequency, startDate: next })
      return backfill.length
    },
    onSuccess: (n) => {
      for (const key of ['recurring', 'transactions', 'categories']) qc.invalidateQueries({ queryKey: [key] })
      onClose()
      Toast.show({ text1: n ? `Guardado, con ${n} pagos anteriores` : 'Gasto fijo guardado' })
    },
    onError: (err) => Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo guardar') }),
  })

  const submit = async () => {
    if (!(parsedAmount > 0) || !category.trim()) return Toast.show({ type: 'error', text1: 'Escribe el monto y la categoría.' })
    const { past, next } = splitOccurrences(startDate, frequency, todayIso())
    if (!past.length) return create.mutate({ next, backfill: [] })
    const r = await confirmar({
      titulo: 'Pagos anteriores',
      mensaje: `Desde el primer pago van ${past.length} (${past[0]} a ${past[past.length - 1]}). ¿Los registro también? Serían ${money(past.length * parsedAmount)}.`,
      acciones: [
        { texto: 'Solo los siguientes', valor: 'no' },
        { texto: `Registrar ${past.length}`, valor: 'si' },
      ],
    })
    if (r) create.mutate({ next, backfill: r === 'si' ? past : [] })
  }

  const suggestions = (categories ?? []).filter((c) => c.type === type || c.type === 'BOTH')

  return (
    <Hoja titulo="Nuevo gasto fijo" onClose={onClose}>
      <form
        className="campos"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="segmentado">
          {(['EXPENSE', 'INCOME'] as TxType[]).map((t) => (
            <button key={t} type="button" aria-pressed={type === t} className={type === t ? 'activo' : ''} onClick={() => setType(t)}>
              {t === 'EXPENSE' ? 'Gasto' : 'Ingreso'}
            </button>
          ))}
        </div>
        <input className="input" aria-label="Monto" placeholder="Monto" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <input className="input" aria-label="Categoría" placeholder="Categoría (ej. Renta, Netflix)" value={category} onChange={(e) => setCategory(e.target.value)} />
        {suggestions.length ? (
          <div className="chips">
            {suggestions.slice(0, 8).map((c) => (
              <button key={c.id} type="button" className={`chip${category === c.name ? ' activo' : ''}`} onClick={() => setCategory(c.name)}>
                {c.name}
              </button>
            ))}
          </div>
        ) : null}
        <input className="input" aria-label="Nota" placeholder="Nota (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="chips" role="group" aria-label="Frecuencia">
          {(['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'YEARLY'] as Frequency[]).map((f) => (
            <button key={f} type="button" aria-pressed={frequency === f} className={`chip${frequency === f ? ' activo' : ''}`} onClick={() => setFrequency(f)}>
              {FREQ_LABEL[f]}
            </button>
          ))}
        </div>
        <label className="campo">
          Primer pago (puede ser en el pasado)
          <input className="input" type="date" value={startDate} onChange={(e) => e.target.value && setStartDate(e.target.value)} />
        </label>
        <div className="dialogo-acciones">
          <button type="button" className="boton" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="boton primario" disabled={create.isPending}>
            {create.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Hoja>
  )
}
