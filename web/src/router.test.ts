import { href, parse, type Ruta } from './router'

const rutas: Ruta[] = [
  { p: 'inicio' },
  { p: 'movimientos' },
  { p: 'proyeccion' },
  { p: 'perfil' },
  { p: 'tarjeta', id: 'aaaaaaaa-0000-4000-8000-000000000001' },
  { p: 'categorias' },
  { p: 'fijos' },
  { p: 'importar' },
]

it('href y parse son inversos', () => {
  for (const r of rutas) expect(parse(new URL(href(r), 'https://varo.test').pathname)).toEqual(r)
})

it('una ruta desconocida va a Inicio', () => {
  expect(parse('/nada')).toEqual({ p: 'inicio' })
})
