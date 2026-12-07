import { mdiCheckboxBlankOutline, mdiCheckboxMarked, mdiFileDocumentOutline } from '@mdi/js'
import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Cabecera, Cargando } from '../components/comunes'
import { Hoja } from '../dialogo'
import { errorMsg, useCategories, useTransactions } from '../hooks/queries'
import { Icon } from '../Icon'
import { back } from '../router'
import { api } from '../services/api'
import { Toast } from '../toast'
import { parseIsoDate } from '../utils/dates'
import { isDuplicate } from '../utils/duplicates'
import { textoDePdf } from '../utils/pdf'

interface Row {
  date: string
  description: string
  amount: number
  type: 'INCOME' | 'EXPENSE'
  category: string
  selected: boolean
  duplicate: boolean
}

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * Importa los cargos de un estado de cuenta en PDF. El navegador saca el texto,
 * el Worker los movimientos y sugiere categorías; aquí se revisan antes de guardar.
 * Los abonos (pagos a la tarjeta) y los posibles duplicados vienen desmarcados.
 */
export function ImportarScreen() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const { data: transactions } = useTransactions()
  const { data: categories } = useCategories()

  const choosePdf = async (file: File | undefined) => {
    if (!file) return
    setLoading(true)
    try {
      let text: string
      try {
        text = await textoDePdf(file)
      } catch {
        throw new Error('No se pudo leer el PDF. ¿Tiene contraseña o está dañado?')
      }
      const res = await api.post<Omit<Row, 'selected' | 'duplicate'>[]>('/transactions/import-statement', { text }, { timeout: 90000 })
      setRows(
        res.data.map((r) => {
          const duplicate = isDuplicate(r, transactions ?? [])
          return { ...r, duplicate, selected: r.type === 'EXPENSE' && !duplicate }
        }),
      )
    } catch (err) {
      Toast.show({ type: 'error', text1: errorMsg(err, (err as Error).message || 'No se pudo leer el estado de cuenta') })
    } finally {
      setLoading(false)
    }
  }

  const selected = rows?.filter((r) => r.selected) ?? []
  const total = selected.reduce((s, r) => s + (r.type === 'EXPENSE' ? r.amount : 0), 0)

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs && rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  // Cambiar la categoría de un comercio la cambia en todos sus cargos.
  const setCategory = (i: number, category: string) => {
    const desc = rows![i].description
    setRows((rs) => rs && rs.map((r) => (r.description === desc ? { ...r, category } : r)))
    setEditing(null)
  }

  const save = async () => {
    setSaving(true)
    try {
      const res = await api.post<{ count: number }>('/transactions/bulk', {
        transactions: selected.map((r) => ({ amount: r.amount, type: r.type, category: r.category, note: r.description, date: r.date })),
      })
      for (const key of ['transactions', 'categories', 'monthly-spending']) qc.invalidateQueries({ queryKey: [key] })
      Toast.show({ text1: `${res.data.count} movimientos importados` })
      back({ p: 'movimientos' })
    } catch (err) {
      Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo guardar') })
    } finally {
      setSaving(false)
    }
  }

  const options = rows
    ? Array.from(new Set([...(categories ?? []).filter((c) => c.type !== 'INCOME').map((c) => c.name), ...rows.filter((r) => r.type === 'EXPENSE').map((r) => r.category)])).sort()
    : []

  return (
    <main className="pantalla angosta">
      <Cabecera titulo="Importar estado de cuenta" volverA={{ p: 'perfil' }} />
      <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => (choosePdf(e.target.files?.[0]), (e.target.value = ''))} />
      {loading ? (
        <div className="vacio">
          <Cargando />
          <p>Leyendo el estado de cuenta…</p>
        </div>
      ) : !rows ? (
        <div className="vacio">
          <Icon path={mdiFileDocumentOutline} size={56} className="verde" />
          <p>
            Elige el PDF que te manda tu banco. Varo saca los cargos y les pone categoría; tú los revisas antes de guardar. Tu nombre, dirección y número de cuenta no se envían
            a la IA.
          </p>
          <button type="button" className="boton primario" onClick={() => input.current?.click()}>
            Elegir PDF
          </button>
        </div>
      ) : (
        <>
          <p className="pista">{rows.length} movimientos. Toca la categoría para cambiarla. Los abonos y los que ya registraste vienen desmarcados.</p>
          <ul className="lista">
            {rows.map((r, i) => (
              <li key={i} className={`lista-fila${r.selected ? '' : ' apagado'}`}>
                <button type="button" className="icono-boton" role="checkbox" aria-checked={r.selected} aria-label={r.description} onClick={() => update(i, { selected: !r.selected })}>
                  <Icon path={r.selected ? mdiCheckboxMarked : mdiCheckboxBlankOutline} className={r.selected ? 'verde' : 'tenue'} />
                </button>
                <span className="lista-info">
                  <span className="recorte">{r.description}</span>
                  <span className="tenue chico">
                    {parseIsoDate(r.date).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}
                    {r.type === 'INCOME' ? ' · abono' : ''}
                    {r.duplicate ? ' · posible duplicado' : ''}
                  </span>
                  {r.type === 'EXPENSE' ? (
                    <button type="button" className="chip activo chip-chico" onClick={() => setEditing(i)}>
                      {r.category}
                    </button>
                  ) : null}
                </span>
                <strong className={r.type === 'INCOME' ? 'positivo' : ''}>
                  {r.type === 'INCOME' ? '+' : ''}
                  {money(r.amount)}
                </strong>
              </li>
            ))}
          </ul>
          <div className="barra-guardar">
            <button type="button" className="boton primario ancho" disabled={!selected.length || saving} onClick={save}>
              {saving ? 'Guardando…' : `Guardar ${selected.length} (${money(total)})`}
            </button>
          </div>
        </>
      )}
      {editing !== null ? (
        <Hoja titulo="Categoría" onClose={() => setEditing(null)}>
          <div className="chips">
            {options.map((name) => (
              <button key={name} type="button" className={`chip${rows?.[editing]?.category === name ? ' activo' : ''}`} onClick={() => setCategory(editing, name)}>
                {name}
              </button>
            ))}
          </div>
        </Hoja>
      ) : null}
    </main>
  )
}
