# varo — Worker

API de varo en un Cloudflare Worker con D1. Mismo contrato que el backend Nest
(`/transactions`, `/objectives`, `/categories`, `/recurring-transactions`,
`/forecast`, `/users/me/data`), ahora bajo `/api`, sin usuarios ni login: todo
`/api/*` exige la llave personal `Authorization: Bearer <SYNC_TOKEN>`.
En la etapa 2 este mismo Worker servirá la PWA (assets estáticos), como viñeta.

```sh
pnpm install
pnpm test            # vitest: D1 falso sobre node:sqlite con las migraciones reales
pnpm typecheck
pnpm migrate:local   # D1 local para wrangler dev
cp .dev.vars.example .dev.vars   # y pon una SYNC_TOKEN cualquiera
pnpm dev             # http://localhost:8787/api/...
curl "http://localhost:8787/cdn-cgi/handler/scheduled"   # corre el cron de gastos fijos a mano
```

| Archivo | Qué hay |
|---|---|
| `src/index.ts` | rutas, validación, llave personal, errores con la forma de Nest y el cron |
| `src/db.ts` | filas de D1 ↔ JSON (misma forma que Prisma, sin `userId`, montos como número) |
| `src/transactions.ts`, `objectives.ts`, `recurring.ts`, `categories.ts` | servicios portados de Nest, SQL directo; los `$transaction` de Prisma son `db.batch()` |
| `src/forecast.ts` | proyección de metas y deudas (funciones puras + lectura en un solo batch) |
| `src/groq.ts` | IA de Groq: leer tickets y sugerir categorías |
| `src/lib/` | copiados tal cual del backend: ciclo de corte, calendario de pagos, parser de estados de cuenta, fechas |
| `migrations/` | esquema D1 (`wrangler d1 migrations apply`) |
| `scripts/pg-to-d1.ts` | `pg_dump` de Railway → SQL para `wrangler d1 execute --file` |

Secretos (`wrangler secret put`): `SYNC_TOKEN`, `GROQ_API_KEY`.
Los pasos para crear la D1, migrar los datos y desplegar están en la descripción del PR que agregó esta carpeta.
