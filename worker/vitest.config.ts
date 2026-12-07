import { defineConfig } from 'vitest/config'

// Tests en Node, como vibes: el handler del Worker se llama directo con un D1
// falso sobre node:sqlite (test/fakes.ts) que corre las migraciones reales.
// `globals` deja los specs copiados del backend Nest (describe/it/expect) tal cual.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], environment: 'node', globals: true },
})
