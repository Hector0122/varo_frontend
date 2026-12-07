import axios from 'axios'
import { leerLlave, olvidarLlave } from '../llave'

// Mismo origen que el Worker: sin URLs aparte ni CORS. Sin login ni refresh
// de JWT: cada request lleva la llave personal; si el Worker la rechaza, se
// olvida y la app la vuelve a pedir.
export const api = axios.create({ baseURL: '/api', timeout: 10000 })

api.interceptors.request.use((config) => {
  const llave = leerLlave()
  if (llave) config.headers.Authorization = `Bearer ${llave}`
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401) olvidarLlave()
    return Promise.reject(error)
  },
)
