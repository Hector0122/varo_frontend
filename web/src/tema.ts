import { useSyncExternalStore } from 'react'

// Los colores salen de src/theme/tokens.css (arcd_kit) con data-app="varo".
// Claro u oscuro: lo que elijas en Perfil (data-theme en <html>); si nunca
// eliges, el del sistema. El script de index.html lo pone antes del primer pintado.
export type Modo = 'light' | 'dark'
const CLAVE = 'varo.tema' // la misma que lee index.html
const oyentes = new Set<() => void>()
const sistema = matchMedia('(prefers-color-scheme: dark)')

function guardado(): Modo | null {
  try {
    const v = localStorage.getItem(CLAVE)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

let elegido: Modo | null = guardado()
const modo = (): Modo => elegido ?? (sistema.matches ? 'dark' : 'light')
const avisar = () => oyentes.forEach((f) => f())

export function cambiarModo(m: Modo) {
  elegido = m
  try {
    localStorage.setItem(CLAVE, m)
  } catch {
    /* sin almacenamiento: solo esta sesión */
  }
  document.documentElement.dataset.theme = m
  avisar()
}

export function useModo() {
  return useSyncExternalStore((f) => {
    oyentes.add(f)
    return () => oyentes.delete(f)
  }, modo)
}

sistema.addEventListener('change', avisar)
