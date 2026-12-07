// Validación de entrada en el borde (antes class-validator en los DTO de Nest).
// Igual que el ValidationPipe con `whitelist`: solo pasan los campos conocidos.
// `undefined` no se valida (como @IsOptional); `null` solo pasa en los campos
// de `nullable` (los que el backend sabía poner en null) y si no, se ignora.
import { badRequest } from './http'

type Rule =
  | { oneOf: readonly unknown[] }
  | { int: readonly [min: number, max?: number] }
  | { num: readonly [min: number, max?: number] }
  | 'boolean'
  | 'string'
  | 'date'

// Como @IsDateString: fecha ISO 8601 (con o sin hora) que además exista.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/
const isDate = (v: unknown) => typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))

function check(v: unknown, rule: Rule): boolean {
  if (rule === 'boolean') return typeof v === 'boolean'
  if (rule === 'string') return typeof v === 'string'
  if (rule === 'date') return isDate(v)
  if ('oneOf' in rule) return rule.oneOf.includes(v)
  const [min, max] = 'int' in rule ? rule.int : rule.num
  const n = v as number
  return typeof v === 'number' && Number.isFinite(n) && ('int' in rule ? Number.isInteger(n) : true) && n >= min && (max === undefined || n <= max)
}

function describe(key: string, rule: Rule): string {
  if (rule === 'date') return `${key} debe ser una fecha ISO (YYYY-MM-DD)`
  if (typeof rule === 'string') return `${key} debe ser ${rule === 'boolean' ? 'true o false' : 'texto'}`
  if ('oneOf' in rule) return `${key} debe ser uno de: ${rule.oneOf.join(', ')}`
  const [min, max] = 'int' in rule ? rule.int : rule.num
  return `${key} debe ser un ${'int' in rule ? 'entero' : 'número'} entre ${min} y ${max ?? '∞'}`
}

export function validate<T = Record<string, unknown>>(
  body: unknown,
  rules: Record<string, Rule>,
  { required = [], nullable = [] }: { required?: string[]; nullable?: string[] } = {},
): T {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  const errors: string[] = []
  for (const [key, rule] of Object.entries(rules)) {
    const v = input[key]
    if (v === undefined || v === null) {
      if (required.includes(key)) errors.push(`${key} es obligatorio`)
      else if (v === null && nullable.includes(key)) out[key] = null
      continue
    }
    if (check(v, rule)) out[key] = v
    else errors.push(describe(key, rule))
  }
  if (errors.length) throw badRequest(errors)
  return out as T
}
