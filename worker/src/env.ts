export interface Env {
  DB: D1Database
  /** Llave personal: todo /api/* exige `Authorization: Bearer <SYNC_TOKEN>`. */
  SYNC_TOKEN?: string
  GROQ_API_KEY?: string
}
