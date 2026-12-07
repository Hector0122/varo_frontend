import { mdiCamera, mdiImageMultipleOutline, mdiPlus, mdiReceiptTextOutline, mdiSort } from '@mdi/js'
import { useMemo, useRef, useState } from 'react'
import { Cargando, ErrorCaja, TransactionItem } from '../components/comunes'
import { useQuickAdd } from '../components/QuickAdd'
import { Hoja } from '../dialogo'
import { errorMsg, useTransactions } from '../hooks/queries'
import { Icon } from '../Icon'
import { api } from '../services/api'
import { Toast } from '../toast'
import type { Transaction } from '../types'
import { categoryIcon } from '../utils/categoryIcon'
import { parseIsoDate, todayIso, toIsoDate } from '../utils/dates'
import { aDataUrl, MAX_MB } from '../utils/imagen'
import { money } from '../utils/money'

interface ScannedReceipt {
  amount: number
  category: string
  note: string
  date: string
  type: 'EXPENSE'
}

type Filter = 'ALL' | 'EXPENSE' | 'INCOME'
type Sort = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc'
const SORT_LABEL: Record<Sort, string> = { 'date-desc': 'Recientes', 'date-asc': 'Antiguos', 'amount-desc': 'Mayor monto', 'amount-asc': 'Menor monto' }
const SORTS = Object.keys(SORT_LABEL) as Sort[]

function dayLabel(iso: string) {
  const y = new Date()
  y.setDate(y.getDate() - 1)
  if (iso === todayIso()) return 'Hoy'
  if (iso === toIsoDate(y)) return 'Ayer'
  const label = parseIsoDate(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function MovimientosScreen() {
  const quickAdd = useQuickAdd()
  const camara = useRef<HTMLInputElement>(null)
  const galeria = useRef<HTMLInputElement>(null)
  const [scanning, setScanning] = useState(false)
  const [filter, setFilter] = useState<Filter>('ALL')
  const [category, setCategory] = useState('')
  const [picker, setPicker] = useState(false)
  const [sort, setSort] = useState<Sort>('date-desc')
  const { data: transactions, isLoading, isError, refetch } = useTransactions()

  const usedCategories = useMemo(() => [...new Set((transactions ?? []).map((t) => t.category))].sort(), [transactions])

  const sections = useMemo(() => {
    const list = (transactions ?? [])
      .filter((t) => (filter === 'ALL' || t.type === filter) && (!category || t.category === category))
      .sort((a, b) => {
        const [key, dir] = sort.split('-')
        const d = key === 'date' ? a.date.localeCompare(b.date) : Number(a.amount) - Number(b.amount)
        return dir === 'asc' ? d : -d
      })
    if (sort.startsWith('amount')) return list.length ? [{ title: SORT_LABEL[sort], total: 0, data: list }] : []
    const byDay = new Map<string, Transaction[]>()
    for (const t of list) {
      const day = t.date.slice(0, 10)
      byDay.set(day, [...(byDay.get(day) ?? []), t])
    }
    return [...byDay.entries()].map(([day, data]) => ({
      title: dayLabel(day),
      total: data.reduce((s, t) => s + (t.type === 'EXPENSE' ? Number(t.amount) : 0), 0),
      data,
    }))
  }, [transactions, filter, category, sort])

  // El ticket escaneado se revisa en la misma hoja del registro rápido.
  const scan = async (file: File | undefined) => {
    if (!file) return
    setScanning(true)
    try {
      const image = await aDataUrl(file)
      const mb = image.length / (1024 * 1024)
      if (mb > MAX_MB) {
        Toast.show({ type: 'error', text1: `La imagen pesa ${mb.toFixed(1)} MB. Sácala más cerca del ticket.` })
        return
      }
      const data = (await api.post<ScannedReceipt>('/transactions/scan-receipt', { image }, { timeout: 60000 })).data
      quickAdd.open({ type: data.type ?? 'EXPENSE', amount: Number(data.amount) || undefined, category: data.category, note: data.note, date: data.date })
    } catch (err) {
      Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo procesar el ticket') })
    } finally {
      setScanning(false)
    }
  }

  if (isLoading) return <Cargando />
  if (isError) return <ErrorCaja mensaje="No se pudieron cargar los movimientos." onRetry={refetch} />

  return (
    <main className="pantalla movimientos">
      <div className="movimientos-cabecera">
        <h1>Movimientos</h1>
        <div className="acciones solo-escritorio">
          <button type="button" className="boton" onClick={() => galeria.current?.click()}>
            <Icon path={mdiReceiptTextOutline} /> Escanear ticket
          </button>
          <button type="button" className="boton primario" onClick={() => quickAdd.open()}>
            <Icon path={mdiPlus} /> Registrar
          </button>
        </div>
      </div>
      <div className="filtros">
        {(['ALL', 'EXPENSE', 'INCOME'] as Filter[]).map((f) => (
          <button key={f} type="button" className={`chip${filter === f ? ' activo' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === 'ALL' ? 'Todos' : f === 'EXPENSE' ? 'Gastos' : 'Ingresos'}
          </button>
        ))}
        <button type="button" className={`chip recorte${category ? ' activo' : ''}`} onClick={() => setPicker(true)}>
          {category || 'Categoría'} ▾
        </button>
        <button
          type="button"
          className={`icono-boton${sort !== 'date-desc' ? ' verde' : ''}`}
          aria-label={`Orden: ${SORT_LABEL[sort]}`}
          title={`Orden: ${SORT_LABEL[sort]}`}
          onClick={() => setSort(SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length])}
        >
          <Icon path={mdiSort} />
        </button>
      </div>
      {sort !== 'date-desc' ? <p className="pista">Orden: {SORT_LABEL[sort]}</p> : null}

      {sections.length ? (
        sections.map((s) => (
          <section key={s.title} className="dia">
            <div className="dia-cabecera">
              <span>{s.title}</span>
              {s.total > 0 ? <span>−{money(s.total)}</span> : null}
            </div>
            {s.data.map((t) => (
              <TransactionItem key={t.id} transaction={t} onClick={() => quickAdd.open({ edit: t })} />
            ))}
          </section>
        ))
      ) : (
        <div className="vacio">
          <Icon path={mdiReceiptTextOutline} size={48} />
          <p>{filter !== 'ALL' || category ? 'Nada con estos filtros.' : 'Aún no hay movimientos. Toca + para registrar uno.'}</p>
        </div>
      )}

      {/* Celular: + registra y la cámara escanea (capture abre la cámara directo). */}
      <div className="fabs solo-movil">
        <button type="button" className="fab secundario" aria-label="Escanear ticket de la galería" onClick={() => galeria.current?.click()}>
          <Icon path={mdiImageMultipleOutline} />
        </button>
        <button type="button" className="fab secundario" aria-label="Escanear ticket con la cámara" onClick={() => camara.current?.click()}>
          <Icon path={mdiCamera} />
        </button>
        <button type="button" className="fab" aria-label="Registrar gasto" onClick={() => quickAdd.open()}>
          <Icon path={mdiPlus} size={28} />
        </button>
      </div>
      <input ref={camara} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (scan(e.target.files?.[0]), (e.target.value = ''))} />
      <input ref={galeria} type="file" accept="image/*" hidden onChange={(e) => (scan(e.target.files?.[0]), (e.target.value = ''))} />

      {scanning ? (
        <div className="cubierta" role="status">
          <Cargando />
          <p>Analizando ticket…</p>
        </div>
      ) : null}

      {picker ? (
        <Hoja titulo="Categoría" onClose={() => setPicker(false)}>
          <div className="chips">
            {['', ...usedCategories].map((name) => (
              <button
                key={name || '_todas'}
                type="button"
                className={`chip${category === name ? ' activo' : ''}`}
                onClick={() => {
                  setCategory(name)
                  setPicker(false)
                }}
              >
                {name ? (
                  <>
                    <Icon path={categoryIcon(name).path} size={16} style={{ color: categoryIcon(name).color }} /> {name}
                  </>
                ) : (
                  'Todas'
                )}
              </button>
            ))}
          </div>
        </Hoja>
      ) : null}
    </main>
  )
}
