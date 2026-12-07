# Varo 💰

App de finanzas personales: registra gastos e ingresos, lleva tus tarjetas y deudas, tus gastos fijos y la proyección del saldo del mes. Es una PWA (se instala desde el navegador en Android, iOS o escritorio) servida por un Cloudflare Worker con D1.

**En uso:** https://varo.hectorparamo.workers.dev

## Qué hace

- 📊 Inicio con resumen de ingresos, gastos y ahorro del mes
- 🧾 Escaneo de tickets e importación de estados de cuenta (PDF) con IA (Groq)
- 💳 Tarjetas y deudas: ciclo de corte, calendario de pagos e historial
- 🔁 Gastos e ingresos fijos, generados solos cada día por un cron
- 📈 Proyección del saldo de la cuenta y de metas y deudas
- 📴 Funciona sin conexión: los movimientos se encolan y se sincronizan al volver
- 🔒 Una sola llave personal (`SYNC_TOKEN`) protege toda la API

## Estructura

| Carpeta | Qué hay |
|---|---|
| `web/` | La PWA: React DOM + Vite + TanStack Query |
| `worker/` | La API (`/api/*`) en un Cloudflare Worker con D1; también sirve `web/dist` como assets estáticos. Detalle en [`worker/README.md`](worker/README.md) |

## Correr en local

Requiere Node ≥ 22.11 y pnpm.

```sh
cd worker
pnpm install
cp .dev.vars.example .dev.vars   # pon una SYNC_TOKEN cualquiera (y GROQ_API_KEY si quieres la IA)
pnpm migrate:local               # crea la D1 local
pnpm build:web && pnpm dev       # PWA + API en http://localhost:8787
```

Para editar la PWA con recarga en caliente, deja `pnpm dev` corriendo en `worker/` y en otra terminal:

```sh
cd web
pnpm install
pnpm dev        # Vite manda /api a localhost:8787
```

Tests: `pnpm test` en la raíz corre los de `web/` y `worker/`. En cada carpeta también hay `pnpm test`; en `web/` además `pnpm lint` y `pnpm build`, y en `worker/` `pnpm typecheck`.

## Desplegar

Desde `worker/`, con `wrangler` autenticado en la cuenta de Cloudflare:

```sh
pnpm migrate:remote   # solo si hay migraciones nuevas en worker/migrations
pnpm run deploy       # compila web/ y despliega el Worker con la PWA
```

(`pnpm deploy` a secas es otro comando de pnpm; usa `pnpm run deploy`.) Los secretos se ponen con `wrangler secret put SYNC_TOKEN` y `wrangler secret put GROQ_API_KEY`.

CI (`.github/workflows/`): `web.yml` corre lint, tests y build de la PWA, y `worker.yml` typecheck y tests del Worker, en cada PR que toque su carpeta.

## Licencia

MIT — ver [LICENSE](LICENSE)
