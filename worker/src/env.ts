export interface Env {
  DB: D1Database
  /** La PWA (../web/dist), servida por este mismo Worker. */
  ASSETS: Fetcher
  /** Llave personal: todo /api/* exige `Authorization: Bearer <SYNC_TOKEN>`. */
  SYNC_TOKEN?: string
  GROQ_API_KEY?: string
}
