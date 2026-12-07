import type { CSSProperties } from 'react'

// Iconos Material Design (los mismos MaterialCommunityIcons de la app nativa),
// como SVG en línea: heredan el color del texto.
export function Icon({ path, size = 22, className, style }: { path: string; size?: number; className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className={className} style={style}>
      <path d={path} fill="currentColor" />
    </svg>
  )
}
