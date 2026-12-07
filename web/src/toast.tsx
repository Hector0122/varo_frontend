import { useEffect, useRef, useSyncExternalStore } from 'react'

// Lo mismo que react-native-toast-message en la app nativa: los hooks llaman
// `Toast.show({ type, text1 })` y <Toaster /> los muestra unos segundos.
type Item = { id: number; type: 'success' | 'error'; text1: string }

let items: Item[] = []
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())
let siguiente = 0

export const Toast = {
  show({ type = 'success', text1 }: { type?: Item['type']; text1: string }) {
    const item = { id: siguiente++, type, text1 }
    items = [...items, item]
    avisar()
    setTimeout(() => {
      items = items.filter((i) => i !== item)
      avisar()
    }, 3000)
  },
}

export function Toaster() {
  const lista = useSyncExternalStore(
    (f) => {
      oyentes.add(f)
      return () => oyentes.delete(f)
    },
    () => items,
  )
  // Popover: así queda encima de las hojas (<dialog> abiertas en el top layer).
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el?.showPopover) return
    if (el.matches(':popover-open')) el.hidePopover()
    if (lista.length) el.showPopover()
  }, [lista])
  return (
    <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">
      {lista.map((t) => (
        <div key={t.id} className={`toast ${t.type}`}>
          {t.text1}
        </div>
      ))}
    </div>
  )
}
