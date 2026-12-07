// Una sola persona: una llave larga y aleatoria (secreto SYNC_TOKEN). Se
// comparan los hashes para que el tiempo de respuesta no revele la llave.
const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

/** true si la request trae la llave configurada. Sin llave configurada no entra nadie. */
export async function isAuthorized(request: Request, token: string | undefined): Promise<boolean> {
  if (!token) return false
  const given = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!given) return false
  const [a, b] = await Promise.all([sha256(given), sha256(token)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}
