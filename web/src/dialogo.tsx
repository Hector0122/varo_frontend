import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'

// En vez de window.confirm (bloquea la pestaña y no se ve como la app):
// `await confirmar({...})` devuelve el `valor` del botón elegido, o null.
type Accion = { texto: string; valor: string; peligro?: boolean }
type Pedido = { titulo: string; mensaje?: string; acciones: Accion[]; responder: (v: string | null) => void }

let actual: Pedido | null = null
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())

export function confirmar(p: Omit<Pedido, 'responder'>): Promise<string | null> {
  actual?.responder(null)
  return new Promise((resolve) => {
    actual = {
      ...p,
      responder: (v) => {
        actual = null
        avisar()
        resolve(v)
      },
    }
    avisar()
  })
}

/** Atajo para lo más común: "¿Eliminar X?" con Cancelar / Eliminar. */
export const confirmarBorrado = async (titulo: string, mensaje?: string, texto = 'Eliminar') =>
  (await confirmar({ titulo, mensaje, acciones: [{ texto, valor: 'si', peligro: true }] })) === 'si'

export function Dialogos() {
  const p = useSyncExternalStore(
    (f) => {
      oyentes.add(f)
      return () => oyentes.delete(f)
    },
    () => actual,
  )
  if (!p) return null
  return (
    <Hoja onClose={() => p.responder(null)} titulo={p.titulo} chica>
      {p.mensaje ? <p className="dialogo-mensaje">{p.mensaje}</p> : null}
      <div className="dialogo-acciones">
        <button type="button" className="boton" onClick={() => p.responder(null)}>
          Cancelar
        </button>
        {p.acciones.map((a) => (
          <button key={a.valor} type="button" className={`boton ${a.peligro ? 'peligro lleno' : 'primario'}`} onClick={() => p.responder(a.valor)}>
            {a.texto}
          </button>
        ))}
      </div>
    </Hoja>
  )
}

/**
 * Hoja modal (el <Modal> de la app nativa): <dialog> nativo, así Esc, el foco
 * y el botón atrás de teclado funcionan solos. Abajo en el celular, centrada
 * en la laptop. Tocar fuera la cierra.
 */
export function Hoja({ titulo, onClose, children, chica }: { titulo?: string; onClose: () => void; children: ReactNode; chica?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const cerrar = useRef(onClose)
  cerrar.current = onClose
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`hoja${chica ? ' chica' : ''}`}
      aria-label={titulo}
      onCancel={(e) => {
        e.preventDefault()
        cerrar.current()
      }}
      onClick={(e) => e.target === e.currentTarget && cerrar.current()}
    >
      <div className="hoja-cuerpo">
        {titulo ? <h2 className="hoja-titulo">{titulo}</h2> : null}
        {children}
      </div>
    </dialog>
  )
}
