import { QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Dialogos } from './dialogo'
import './index.css'
import './tema'
import { queryPersistOptions } from './services/queryPersister'
import { Toaster } from './toast'

// pide al navegador que no borre la caché guardada cuando falte espacio
navigator.storage?.persist?.().catch(() => {})

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Lo guardado se muestra al instante, pero se vuelve a pedir (sin red se queda lo guardado). */}
    <PersistQueryClientProvider client={queryClient} persistOptions={queryPersistOptions} onSuccess={() => queryClient.invalidateQueries()}>
      <App />
      <Toaster />
      <Dialogos />
    </PersistQueryClientProvider>
  </StrictMode>,
)
