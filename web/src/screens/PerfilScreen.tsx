import { mdiCalendarSyncOutline, mdiChevronRight, mdiFileDocumentOutline, mdiKeyVariant, mdiTagOutline, mdiTrayArrowDown, mdiWeatherNight, mdiWeatherSunny } from '@mdi/js'
import { useQueryClient } from '@tanstack/react-query'
import { confirmar, confirmarBorrado } from '../dialogo'
import { errorMsg } from '../hooks/queries'
import { Icon } from '../Icon'
import { olvidarLlave } from '../llave'
import { enlace, type Ruta } from '../router'
import { api } from '../services/api'
import { clearQueue } from '../services/transactionQueue'
import { cambiarModo, useModo } from '../tema'
import { Toast } from '../toast'
import { todayIso } from '../utils/dates'

const OPCIONES: { ruta: Ruta; icono: string; texto: string }[] = [
  { ruta: { p: 'categorias' }, icono: mdiTagOutline, texto: 'Administrar categorías' },
  { ruta: { p: 'fijos' }, icono: mdiCalendarSyncOutline, texto: 'Gastos fijos' },
  { ruta: { p: 'importar' }, icono: mdiFileDocumentOutline, texto: 'Importar estado de cuenta (PDF)' },
]

export function PerfilScreen() {
  const qc = useQueryClient()
  const modo = useModo()

  // En el navegador sí se puede bajar como archivo (la app nativa lo compartía como texto).
  const exportar = async () => {
    try {
      const res = await api.get<string>('/transactions/export/csv', { responseType: 'text' })
      const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: `varo-transacciones-${todayIso()}.csv` })
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo exportar') })
    }
  }

  const borrarTodo = async () => {
    const ok = await confirmarBorrado(
      'Borrar todos mis datos',
      'Se borran movimientos, categorías, tarjetas, cuentas y gastos fijos. No se puede deshacer.',
      'Borrar todo',
    )
    if (!ok) return
    try {
      await api.delete('/users/me/data')
      clearQueue()
      qc.invalidateQueries()
      Toast.show({ text1: 'Listo: Varo quedó en ceros' })
    } catch (err) {
      Toast.show({ type: 'error', text1: errorMsg(err, 'No se pudo borrar') })
    }
  }

  const olvidar = async () => {
    const r = await confirmar({
      titulo: 'Olvidar la llave',
      mensaje: 'Se borra la llave y la caché de este dispositivo. Tus datos se quedan en el Worker; para volver a entrar necesitas la llave.',
      acciones: [{ texto: 'Olvidar', valor: 'si', peligro: true }],
    })
    if (r) {
      clearQueue()
      olvidarLlave()
    }
  }

  return (
    <main className="pantalla perfil">
      <h1>Perfil</h1>
      <div className="opciones">
        <button type="button" className="opcion" onClick={() => cambiarModo(modo === 'dark' ? 'light' : 'dark')}>
          <Icon path={modo === 'dark' ? mdiWeatherSunny : mdiWeatherNight} /> {modo === 'dark' ? 'Modo claro' : 'Modo oscuro'}
        </button>
        {OPCIONES.map((o) => (
          <a key={o.texto} className="opcion" {...enlace(o.ruta)}>
            <Icon path={o.icono} /> {o.texto}
            <Icon path={mdiChevronRight} className="tenue empuja" />
          </a>
        ))}
        <button type="button" className="opcion" onClick={exportar}>
          <Icon path={mdiTrayArrowDown} /> Exportar movimientos (CSV)
        </button>
        <button type="button" className="opcion" onClick={olvidar}>
          <Icon path={mdiKeyVariant} /> Olvidar la llave en este dispositivo
        </button>
      </div>
      <button type="button" className="boton peligro ancho" onClick={borrarTodo}>
        Borrar todos mis datos
      </button>
      <p className="version">Varo {import.meta.env.VITE_APP_VERSION}</p>
    </main>
  )
}
