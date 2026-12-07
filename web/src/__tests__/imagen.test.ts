import { medidas } from '../utils/imagen'

it('achica el lado mayor y no agranda', () => {
  expect(medidas(4000, 3000)).toEqual({ w: 1200, h: 900 })
  expect(medidas(3000, 4000)).toEqual({ w: 900, h: 1200 })
  expect(medidas(800, 600)).toEqual({ w: 800, h: 600 })
})
