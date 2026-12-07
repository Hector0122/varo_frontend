import { useSyncExternalStore } from 'react'
import { brands, createAppTheme } from './theme/tokens'

// Los mismos colores de la app nativa (src/theme/tokens.ts), como variables
// CSS. Claro u oscuro: lo que elijas en Perfil; si nunca eliges, el del sistema.
export type Modo = 'light' | 'dark'
const CLAVE = 'varo.tema'
const temas = createAppTheme(brands.varo)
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

function aplicar() {
  const m = modo()
  const s = document.documentElement.style
  for (const [nombre, valor] of Object.entries(temas[m])) s.setProperty(`--${nombre}`, valor)
  s.colorScheme = m
  oyentes.forEach((f) => f())
}

export function cambiarModo(m: Modo) {
  elegido = m
  try {
    localStorage.setItem(CLAVE, m)
  } catch {
    /* sin almacenamiento: solo esta sesión */
  }
  aplicar()
}

export function useModo() {
  return useSyncExternalStore((f) => {
    oyentes.add(f)
    return () => oyentes.delete(f)
  }, modo)
}

sistema.addEventListener('change', aplicar)
aplicar()
