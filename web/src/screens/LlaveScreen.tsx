import { mdiKeyVariant } from '@mdi/js'
import { useState } from 'react'
import { Icon } from '../Icon'
import { guardarLlave, probarLlave } from '../llave'

const ERRORES = {
  incorrecta: 'Esa llave no es. Revisa que sea la misma SYNC_TOKEN del Worker.',
  'sin-conexion': 'No se pudo comprobar la llave. Revisa tu conexión e intenta de nuevo.',
}

/** Sin login: la llave personal se pide una vez y se guarda en este dispositivo. */
export function LlaveScreen() {
  const [llave, setLlave] = useState('')
  const [estado, setEstado] = useState<'listo' | 'probando' | keyof typeof ERRORES>('listo')

  return (
    <main className="llave">
      <form
        className="tarjeta"
        onSubmit={async (e) => {
          e.preventDefault()
          setEstado('probando')
          const r = await probarLlave(llave.trim())
          if (r === 'ok') guardarLlave(llave.trim())
          else setEstado(r)
        }}
      >
        <span className="wordmark">VARO</span>
        <span className="wordmark-raya" />
        <label className="campo">
          <span>
            <Icon path={mdiKeyVariant} size={18} /> Llave personal
          </span>
          <input
            type="password"
            value={llave}
            onChange={(e) => setLlave(e.target.value)}
            autoComplete="current-password"
            autoFocus
            required
            aria-describedby="llave-ayuda"
          />
        </label>
        <p id="llave-ayuda" className="pista">
          Se pide una sola vez y se guarda solo en este dispositivo.
        </p>
        {estado in ERRORES ? (
          <p className="error" role="alert">
            {ERRORES[estado as keyof typeof ERRORES]}
          </p>
        ) : null}
        <button type="submit" className="boton primario ancho" disabled={!llave.trim() || estado === 'probando'}>
          {estado === 'probando' ? 'Comprobando…' : 'Entrar'}
        </button>
      </form>
    </main>
  )
}
