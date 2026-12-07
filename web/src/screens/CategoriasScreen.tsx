import { mdiClose } from '@mdi/js'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Cabecera, Cargando, ErrorCaja } from '../components/comunes'
import { confirmarBorrado, Hoja } from '../dialogo'
import { errorMsg, useCategories } from '../hooks/queries'
import { Icon } from '../Icon'
import { api } from '../services/api'
import { Toast } from '../toast'
import type { Category } from '../types'
import { categoryIcon } from '../utils/categoryIcon'

const TIPOS: Record<Category['type'], { texto: string; clase: string }> = {
  INCOME: { texto: 'Ingreso', clase: 'positivo' },
  EXPENSE: { texto: 'Gasto', clase: 'negativo' },
  BOTH: { texto: 'Ambos', clase: 'aviso' },
}

export function CategoriasScreen() {
  const qc = useQueryClient()
  const [nueva, setNueva] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<Category['type']>('EXPENSE')
  const { data: categories, isLoading, isError, refetch } = useCategories()

  const create = useMutation({
    mutationFn: () => api.post('/categories', { name: name.trim(), type }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['categories'] })
      setNueva(false)
      setName('')
      Toast.show({ text1: 'Categoría creada' })
    },
    onError: (err) => Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo crear') }),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/categories/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['categories'] })
      Toast.show({ text1: 'Categoría eliminada' })
    },
    onError: (err) => Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo eliminar') }),
  })

  return (
    <main className="pantalla angosta">
      <Cabecera titulo="Categorías" volverA={{ p: 'perfil' }}>
        <button type="button" className="boton primario solo-escritorio" onClick={() => setNueva(true)}>
          + Nueva
        </button>
      </Cabecera>
      {isLoading ? (
        <Cargando />
      ) : isError ? (
        <ErrorCaja mensaje="No se pudieron cargar las categorías." onRetry={refetch} />
      ) : categories?.length ? (
        <ul className="lista">
          {categories.map((c) => {
            const { path, color } = categoryIcon(c.name)
            return (
              <li key={c.id} className="lista-fila">
                <span className="movimiento-icono" style={{ color, background: `${color}22` }}>
                  <Icon path={path} size={20} />
                </span>
                <span className="lista-info">
                  <span>{c.name}</span>
                  <span className={`chico ${TIPOS[c.type].clase}`}>{TIPOS[c.type].texto}</span>
                </span>
                <button
                  type="button"
                  className="icono-boton negativo"
                  aria-label={`Eliminar ${c.name}`}
                  onClick={async () => (await confirmarBorrado('Eliminar', `¿Eliminar "${c.name}"?`)) && remove.mutate(c.id)}
                >
                  <Icon path={mdiClose} />
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="vacio-linea">Sin categorías. Crea una nueva.</p>
      )}
      <button type="button" className="boton primario ancho solo-movil" onClick={() => setNueva(true)}>
        + Nueva categoría
      </button>

      {nueva ? (
        <Hoja titulo="Nueva categoría" onClose={() => setNueva(false)}>
          <form
            className="campos"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) create.mutate()
            }}
          >
            <label className="campo">
              Nombre
              <input className="input" autoFocus placeholder="Ej: Comida" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="segmentado" role="group" aria-label="Tipo">
              {(['INCOME', 'EXPENSE', 'BOTH'] as const).map((t) => (
                <button key={t} type="button" aria-pressed={type === t} className={type === t ? 'activo' : ''} onClick={() => setType(t)}>
                  {TIPOS[t].texto}
                </button>
              ))}
            </div>
            <div className="dialogo-acciones">
              <button type="button" className="boton" onClick={() => setNueva(false)}>
                Cancelar
              </button>
              <button type="submit" className="boton primario" disabled={!name.trim() || create.isPending}>
                {create.isPending ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </form>
        </Hoja>
      ) : null}
    </main>
  )
}
