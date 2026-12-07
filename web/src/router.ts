import { useSyncExternalStore } from 'react'

// Rutas con URL de verdad (se pueden recargar y el botón atrás de Android
// funciona), sin librería: history.pushState + popstate. Mismo patrón que veya.
export type Ruta =
  | { p: 'inicio' }
  | { p: 'movimientos' }
  | { p: 'proyeccion' }
  | { p: 'perfil' }
  | { p: 'tarjeta'; id: string }
  | { p: 'categorias' }
  | { p: 'fijos' }
  | { p: 'importar' }

const SIMPLES = ['movimientos', 'proyeccion', 'perfil', 'categorias', 'fijos', 'importar'] as const

export function parse(pathname: string): Ruta {
  const tarjeta = /^\/tarjeta\/([^/]+)\/?$/.exec(pathname)
  if (tarjeta) return { p: 'tarjeta', id: decodeURIComponent(tarjeta[1]) }
  const simple = SIMPLES.find((s) => pathname === `/${s}`)
  return simple ? { p: simple } : { p: 'inicio' }
}

export function href(r: Ruta): string {
  if (r.p === 'tarjeta') return `/tarjeta/${encodeURIComponent(r.id)}`
  return r.p === 'inicio' ? '/' : `/${r.p}`
}

const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())
const profundidad = () => (history.state as { i?: number } | null)?.i ?? 0

export function navigate(r: Ruta, { replace = false } = {}) {
  const url = href(r)
  if (replace) history.replaceState({ i: profundidad() }, '', url)
  else history.pushState({ i: profundidad() + 1 }, '', url)
  scrollTo(0, 0)
  avisar()
}

/** Atrás dentro de la app; si se entró directo a esta URL, a `fallback`. */
export function back(fallback: Ruta = { p: 'inicio' }) {
  if (profundidad() > 0) history.back()
  else navigate(fallback, { replace: true })
}

let actual = { key: '', ruta: { p: 'inicio' } as Ruta }
function leer(): Ruta {
  if (location.pathname !== actual.key) actual = { key: location.pathname, ruta: parse(location.pathname) }
  return actual.ruta
}

export function useRuta(): Ruta {
  return useSyncExternalStore((f) => {
    oyentes.add(f)
    addEventListener('popstate', f)
    return () => {
      oyentes.delete(f)
      removeEventListener('popstate', f)
    }
  }, leer)
}

/** Props de un <a> que navega dentro de la app (y deja abrir en otra pestaña con Ctrl/⌘). */
export function enlace(r: Ruta) {
  return {
    href: href(r),
    onClick: (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; button: number; preventDefault: () => void }) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
      e.preventDefault()
      navigate(r)
    },
  }
}
