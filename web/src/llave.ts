import { useSyncExternalStore } from 'react'

// La llave personal (SYNC_TOKEN del Worker) se guarda solo en este
// dispositivo. Si el navegador no deja usar localStorage (modo privado), vive
// en memoria mientras la pestaña esté abierta.
const CLAVE = 'varo.llave'
const oyentes = new Set<() => void>()
let enMemoria: string | null = null

export function leerLlave(): string | null {
  try {
    return localStorage.getItem(CLAVE) ?? enMemoria
  } catch {
    return enMemoria
  }
}

export function guardarLlave(llave: string | null) {
  enMemoria = llave
  try {
    if (llave) localStorage.setItem(CLAVE, llave)
    else localStorage.removeItem(CLAVE)
  } catch {
    /* sin almacenamiento */
  }
  oyentes.forEach((f) => f())
}

export const olvidarLlave = () => guardarLlave(null)

export function useLlave() {
  return useSyncExternalStore((f) => {
    oyentes.add(f)
    return () => oyentes.delete(f)
  }, leerLlave)
}

/** Prueba la llave contra el Worker antes de guardarla. */
export async function probarLlave(llave: string): Promise<'ok' | 'incorrecta' | 'sin-conexion'> {
  try {
    const r = await fetch('/api/categories', { headers: { authorization: `Bearer ${llave}` } })
    return r.ok ? 'ok' : r.status === 401 ? 'incorrecta' : 'sin-conexion'
  } catch {
    return 'sin-conexion'
  }
}
