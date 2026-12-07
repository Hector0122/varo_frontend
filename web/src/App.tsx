import { mdiAccountCircleOutline, mdiChartLine, mdiCreditCardOutline, mdiHomeVariant } from '@mdi/js'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { QuickAddProvider } from './components/QuickAdd'
import { Icon } from './Icon'
import { useLlave } from './llave'
import { enlace, useRuta, type Ruta } from './router'
import { CategoriasScreen } from './screens/CategoriasScreen'
import { FijosScreen } from './screens/FijosScreen'
import { ImportarScreen } from './screens/ImportarScreen'
import { InicioScreen } from './screens/InicioScreen'
import { LlaveScreen } from './screens/LlaveScreen'
import { MovimientosScreen } from './screens/MovimientosScreen'
import { PerfilScreen } from './screens/PerfilScreen'
import { ProyeccionScreen } from './screens/ProyeccionScreen'
import { TarjetaScreen } from './screens/TarjetaScreen'
import { queryPersister } from './services/queryPersister'

// Las mismas pestañas de la app nativa; Perfil pasa de botón del header a pestaña.
const TABS: { ruta: Ruta; label: string; icon: string }[] = [
  { ruta: { p: 'inicio' }, label: 'Inicio', icon: mdiHomeVariant },
  { ruta: { p: 'movimientos' }, label: 'Movimientos', icon: mdiCreditCardOutline },
  { ruta: { p: 'proyeccion' }, label: 'Proyección', icon: mdiChartLine },
  { ruta: { p: 'perfil' }, label: 'Perfil', icon: mdiAccountCircleOutline },
]

function Pantalla({ ruta }: { ruta: Ruta }) {
  switch (ruta.p) {
    case 'tarjeta':
      return <TarjetaScreen key={ruta.id} debtId={ruta.id} />
    case 'movimientos':
      return <MovimientosScreen />
    case 'proyeccion':
      return <ProyeccionScreen />
    case 'perfil':
      return <PerfilScreen />
    case 'categorias':
      return <CategoriasScreen />
    case 'fijos':
      return <FijosScreen />
    case 'importar':
      return <ImportarScreen />
    default:
      return <InicioScreen />
  }
}

export function App() {
  const llave = useLlave()
  const ruta = useRuta()
  const queryClient = useQueryClient()

  // Sin llave (o si el Worker la rechazó) no queda nada de tus finanzas en este dispositivo.
  useEffect(() => {
    if (!llave) {
      queryClient.clear()
      queryPersister.removeClient()
    }
  }, [llave, queryClient])

  if (!llave) return <LlaveScreen />

  // Tarjeta, Categorías, Fijos e Importar son pantallas "encima" (como el stack
  // nativo): en el celular esconden las pestañas; en la laptop la barra lateral se queda.
  const encima = !TABS.some((t) => t.ruta.p === ruta.p)
  const activa = ruta.p === 'tarjeta' ? 'inicio' : encima ? 'perfil' : ruta.p
  return (
    <QuickAddProvider>
      <div className={`app${encima ? ' encima' : ''}`}>
        <nav className="tabs" aria-label="Secciones">
          <span className="wordmark solo-escritorio">VARO</span>
          {TABS.map((t) => (
            <a key={t.label} {...enlace(t.ruta)} aria-current={activa === t.ruta.p ? 'page' : undefined}>
              <Icon path={t.icon} />
              <span>{t.label}</span>
            </a>
          ))}
        </nav>
        <Pantalla ruta={ruta} />
      </div>
    </QuickAddProvider>
  )
}
