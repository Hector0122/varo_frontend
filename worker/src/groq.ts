// IA de Groq (Llama 4 Scout), igual que en TransactionsService del backend:
// leer tickets (visión) y sugerir categorías para un estado de cuenta.
import { badRequest } from './http'

const URL = 'https://api.groq.com/openai/v1/chat/completions'
const MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct'

export interface ScannedReceipt {
  amount: number
  category: string
  note: string
  date: string
  type: 'EXPENSE'
}

async function chat(apiKey: string, body: Record<string, unknown>) {
  return fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: MODEL, ...body }),
  })
}

const contentOf = async (res: Response) =>
  ((await res.json()) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content

/** `image` es un data URL (data:image/jpeg;base64,...). */
export async function scanReceipt(apiKey: string | undefined, image: string): Promise<ScannedReceipt> {
  if (!apiKey) throw badRequest('GROQ_API_KEY no configurada')

  // Groq tiene un límite aproximado de 4MB para imágenes base64,
  // pero protegemos el tier gratuito con un tope más bajo
  const base64SizeMB = new TextEncoder().encode(image).length / (1024 * 1024)
  if (base64SizeMB > 1.5) {
    throw badRequest(
      `La imagen es demasiado grande (${base64SizeMB.toFixed(1)}MB). Intenta con una foto de menor resolución o más cercana al ticket.`,
    )
  }

  const response = await chat(apiKey, {
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Extrae los datos de este ticket/comprobante. Solo necesito el TOTAL FINAL a pagar, la fecha de la transacción, una categoría general y el nombre del lugar/establecimiento. Ignora completamente el desglose de items individuales; este ticket representa UN SOLO movimiento. Devuelve SOLO un JSON válido con: amount (número, el total final), category (string: "Comida", "Transporte", "Supermercado", "Servicios", "Salud", "Entretenimiento", "Ropa", "Otro"), note (string: nombre del lugar/establecimiento), date (YYYY-MM-DD, la fecha del ticket o hoy si no aparece), type ("EXPENSE"). Sin texto adicional, solo el JSON.',
          },
          { type: 'image_url', image_url: { url: image } },
        ],
      },
    ],
    temperature: 0.1,
    max_tokens: 500,
  })
  if (!response.ok) throw badRequest(`Error al procesar imagen: ${response.status} ${await response.text()}`)

  const jsonMatch = ((await contentOf(response)) ?? '').match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw badRequest('No se pudieron extraer datos del ticket')
  try {
    return JSON.parse(jsonMatch[0]) as ScannedReceipt
  } catch {
    throw badRequest('Error al parsear los datos extraídos')
  }
}

/**
 * Categoría para cada descripción pendiente, preguntándole a Groq por
 * posición (para no depender de que la IA repita la descripción exacta).
 * Nunca lanza: si algo falla devuelve {} y esas filas quedan en "Otro".
 */
export async function categorizeWithAi(apiKey: string | undefined, pending: string[], userCategories: string[]): Promise<Record<string, string>> {
  const result: Record<string, string> = {}
  if (!apiKey || !pending.length) return result
  try {
    const response = await chat(apiKey, {
      response_format: { type: 'json_object' },
      temperature: 0.1,
      max_tokens: 2000,
      messages: [
        {
          role: 'user',
          content:
            'Son descripciones de cargos de una tarjeta bancaria en México (comercios, a veces abreviados). ' +
            'Asigna una categoría de gasto a cada una, deduciendo el tipo de comercio por el nombre. ' +
            `Usa de preferencia estas categorías del usuario: ${JSON.stringify(userCategories)}. ` +
            'Si ninguna encaja usa una de: Comida, Supermercado, Transporte, Gasolina, Servicios, Suscripciones, Salud, Entretenimiento, Ropa, Hogar, Compras en línea, Intereses y comisiones. ' +
            'Usa "Otro" solo si de verdad no se puede deducir. ' +
            `Devuelve SOLO JSON {"categorias": [...]} con exactamente ${pending.length} categorías, en el mismo orden.\n` +
            pending.map((d, i) => `${i + 1}. ${d}`).join('\n'),
        },
      ],
    })
    if (!response.ok) {
      console.warn(`Groq categorizar: ${response.status} ${(await response.text()).slice(0, 300)}`)
      return result
    }
    const content = (await contentOf(response)) ?? '{}'
    const parsed = JSON.parse(content) as { categorias?: unknown }
    if (!Array.isArray(parsed.categorias)) {
      console.warn(`Groq categorizar: respuesta inesperada ${content.slice(0, 300)}`)
      return result
    }
    pending.forEach((d, i) => {
      const c = (parsed.categorias as unknown[])[i]
      if (typeof c === 'string' && c.trim()) result[d] = c.trim()
    })
  } catch (e) {
    console.warn('Groq categorizar falló', e)
  }
  return result
}
