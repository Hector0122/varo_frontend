import { buildForecast } from '../utils/forecast';

const base = {
  balance: 7000,
  balanceDate: '2026-11-17',
  today: '2026-11-17',
  ratePct: 0,
  weeks: 4,
};

test('sueldo semanal, pensión, renta y pago de tarjeta', () => {
  const f = buildForecast({
    ...base,
    recurring: [
      { amount: 5471, type: 'INCOME', category: 'Sueldo', frequency: 'WEEKLY', startDate: '2026-11-20', isActive: true },
      { amount: 1600, type: 'EXPENSE', category: 'Pensión', frequency: 'WEEKLY', startDate: '2026-11-20', isActive: true },
      { amount: 2200, type: 'EXPENSE', category: 'Renta', frequency: 'MONTHLY', startDate: '2026-12-01', isActive: true },
    ],
    cards: [{ name: 'MP', dueDay: 7, nextPayment: 2260.26, byDue: {}, estimate: 0 }],
  });
  // 4 viernes (20, 27 nov, 4, 11 dic): +4×3871; renta 1 dic; pago MP 7 dic.
  expect(f.endBalance).toBeCloseTo(7000 + 4 * 3871 - 2200 - 2260.26, 2);
  expect(f.weeks[0].events.map(e => e.label)).toEqual(['Sueldo', 'Pensión']);
  expect(f.weeks[2].events.map(e => e.label)).toEqual(['Sueldo', 'Pensión', 'Pago MP']);
});

test('lo que pasó desde el último saldo ya cuenta hoy; no se resta gasto variable', () => {
  const f = buildForecast({
    ...base,
    balanceDate: '2026-11-10',
    weeks: 1,
    recurring: [
      { amount: 1000, type: 'INCOME', category: 'Sueldo', frequency: 'WEEKLY', startDate: '2026-11-13', isActive: true },
    ],
    cards: [],
  });
  expect(f.todayBalance).toBeCloseTo(7000 + 1000, 6);
  // Próxima semana: solo el sueldo del 20 nov, sin promedio de gasto.
  expect(f.endBalance).toBeCloseTo(7000 + 2000, 6);
});

test('el capturado solo cuenta para el próximo pago; los siguientes salen del calendario', () => {
  const f = buildForecast({
    ...base,
    today: '2026-12-16',
    balanceDate: '2026-12-16',
    weeks: 13,
    recurring: [],
    cards: [
      {
        name: 'BBVA',
        dueDay: 10,
        nextPayment: 10683,
        // Las mensualidades a meses van terminando: cada corte paga menos.
        byDue: { '2027-01-10': 10683.67, '2027-02-10': 3579.3, '2027-03-10': 2109.67 },
        estimate: 10683.67,
      },
    ],
  });
  const pagos = f.weeks.flatMap(w => w.events).filter(e => e.label === 'Pago BBVA');
  expect(pagos).toEqual([
    { date: '2027-01-10', label: 'Pago BBVA', amount: -10683 },
    { date: '2027-02-10', label: 'Pago BBVA', amount: -3579.3 },
    { date: '2027-03-10', label: 'Pago BBVA', amount: -2109.67 },
  ]);
  expect(f.endBalance).toBeCloseTo(7000 - 10683 - 3579.3 - 2109.67, 2);
});

test('sin capturado, el próximo pago también sale del calendario; un corte sin nada no cobra', () => {
  const f = buildForecast({
    ...base,
    today: '2026-12-16',
    balanceDate: '2026-12-16',
    weeks: 9,
    recurring: [],
    cards: [{ name: 'MP', dueDay: 7, nextPayment: 0, byDue: { '2027-01-07': 4075.21 }, estimate: 9999 }],
  });
  const pagos = f.weeks.flatMap(w => w.events).filter(e => e.label === 'Pago MP');
  expect(pagos).toEqual([{ date: '2027-01-07', label: 'Pago MP', amount: -4075.21 }]);
});

test('un vencimiento ya pasado desde el último saldo usa el estimado del periodo', () => {
  const f = buildForecast({
    ...base,
    balanceDate: '2026-12-05',
    today: '2026-12-16',
    weeks: 1,
    recurring: [],
    cards: [{ name: 'BBVA', dueDay: 10, nextPayment: 10683, byDue: {}, estimate: 500 }],
  });
  expect(f.todayBalance).toBeCloseTo(7000 - 500, 6);
});

test('rendimiento diario y saldo mínimo', () => {
  const f = buildForecast({
    ...base,
    ratePct: 12,
    weeks: 1,
    recurring: [],
    cards: [{ name: 'BBVA', dueDay: 20, nextPayment: 9000, byDue: {}, estimate: 500 }],
  });
  expect(f.min.date).toBe('2026-11-20');
  expect(f.min.balance).toBeLessThan(0);
});
