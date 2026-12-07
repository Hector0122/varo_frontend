import { categoryIcon } from '../utils/categoryIcon'
import { mdiTagOutline } from '@mdi/js'

it('cada ícono de categoryStyle tiene su SVG', () => {
  const nombres = ['Comida', 'Super', 'Uber', 'Gasolina', 'Netflix', 'Luz', 'Farmacia', 'Amazon', 'Cine', 'Ropa', 'Renta', 'Intereses', 'Sueldo', 'Abono', 'Ahorro', 'Deuda', 'Curso', 'Perro', 'Regalo']
  for (const n of nombres) expect(categoryIcon(n).path, n).not.toBe(mdiTagOutline)
  expect(categoryIcon('Otra cosa').path).toBe(mdiTagOutline)
})
