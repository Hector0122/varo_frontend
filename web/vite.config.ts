import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

// Versión visible en Perfil (como viñeta): si no llega VITE_APP_VERSION, git describe (ej. v1.7.0-3-gabc1234).
process.env.VITE_APP_VERSION ??= (() => {
  try {
    return execSync('git describe --tags --always --dirty', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'dev'
  }
})()

const VERDE = '#2FBF71' // --primary de data-app="varo" (src/theme/tokens.css)

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate', // la versión nueva se instala sola la próxima vez que abres la app
      manifest: {
        name: 'Varo',
        short_name: 'Varo',
        description: 'Tus gastos, tarjetas y proyección del mes',
        lang: 'es',
        start_url: '/',
        display: 'standalone',
        theme_color: VERDE,
        background_color: '#0A0B0D',
        icons: [
          { src: '/icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icono-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icono-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Mantener presionado el ícono: lo mismo que el atajo de la app nativa.
        shortcuts: [{ name: 'Registrar gasto', short_name: 'Gasto', url: '/movimientos?gasto' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        // pdf.worker de pdf-parse (~2 MB) solo se usa al importar; no se precachea.
        globIgnores: ['**/pdf.worker*'],
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  // En desarrollo, /api va al Worker local (`pnpm dev` en ../worker) o al que diga VARO_API.
  server: { proxy: { '/api': { target: process.env.VARO_API ?? 'http://localhost:8787', changeOrigin: true } } },
  test: { globals: true, environment: 'node' },
})
