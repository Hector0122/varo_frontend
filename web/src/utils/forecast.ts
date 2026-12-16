import { parseIsoDate, toIsoDate } from './dates';
import { datesBetween, type Frequency } from './occurrences';

export interface ForecastRecurring {
  amount: number;
  type: 'INCOME' | 'EXPENSE';
  category: string;
  frequency: Frequency | 'DAILY';
  startDate: string; // ISO
  endDate?: string | null;
  isActive: boolean;
}

export interface ForecastCard {
  name: string;
  dueDay: number; // día del mes en que vence el pago
  nextPayment: number; // capturado a mano: solo para el próximo vencimiento; 0 = usar el calendario
  byDue: Record<string, number>; // calendario de la tarjeta: fecha límite (YYYY-MM-DD) → total de ese corte
  estimate: number; // lo cargado en el periodo actual: solo para vencimientos ya pasados desde el último saldo
}

export interface ForecastInput {
  balance: number;
  balanceDate: string; // ISO: el saldo es al final de ese día
  today: string; // ISO
  ratePct: number; // rendimiento anual
  weeks: number;
  recurring: ForecastRecurring[];
  cards: ForecastCard[];
}

export interface ForecastEvent {
  date: string;
  label: string;
  amount: number; // + entra, − sale
}

export interface ForecastWeek {
  start: string;
  end: string;
  events: ForecastEvent[];
  endBalance: number;
}

const addDays = (iso: string, n: number) => {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + n);
  return toIsoDate(d);
};

/** Días de pago de una tarjeta (cada mes en `dueDay`) en (after, until]. */
function cardDueDates(dueDay: number, afterIso: string, untilIso: string) {
  const a = parseIsoDate(afterIso);
  const firstMonth = new Date(a.getFullYear(), a.getMonth() - 1, Math.min(dueDay, 28));
  return datesBetween(toIsoDate(firstMonth), 'MONTHLY', afterIso, untilIso).map(iso => {
    // datesBetween ancla en el día del primer mes; corrige a dueDay (ajustado a fin de mes).
    const d = parseIsoDate(iso);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return toIsoDate(new Date(d.getFullYear(), d.getMonth(), Math.min(dueDay, last)));
  });
}

/**
 * Simula el saldo de la cuenta día por día desde el último "Actualizar saldo":
 * fijos en su fecha, pagos de tarjeta en su vencimiento y rendimiento diario
 * sobre saldo positivo. Sin gasto variable promedio: solo lo que está anotado.
 * Lo que pasó entre la fecha del saldo y hoy ya cuenta para el saldo de hoy.
 */
export function buildForecast(input: ForecastInput) {
  const end = addDays(input.today, input.weeks * 7);
  const events: ForecastEvent[] = [];

  for (const r of input.recurring) {
    if (!r.isActive) continue;
    const until = r.endDate && r.endDate < end ? r.endDate : end;
    for (const date of datesBetween(r.startDate.slice(0, 10), r.frequency, input.balanceDate, until)) {
      events.push({ date, label: r.category, amount: r.type === 'INCOME' ? r.amount : -r.amount });
    }
  }
  for (const c of input.cards) {
    cardDueDates(c.dueDay, input.balanceDate, end).forEach(date => {
      // El capturado a mano solo aplica al próximo vencimiento desde hoy; los demás
      // salen del calendario de la tarjeta (lo que le toca a cada corte, con sus
      // mensualidades a meses). Los vencimientos ya pasados desde el último saldo
      // no están en el calendario: usan el estimado del periodo.
      const upcoming = date >= input.today;
      const first = upcoming && !events.some(e => e.label === `Pago ${c.name}` && e.date >= input.today);
      const amount = first && c.nextPayment > 0 ? c.nextPayment : upcoming ? (c.byDue[date] ?? 0) : c.estimate;
      if (amount > 0) events.push({ date, label: `Pago ${c.name}`, amount: -amount });
    });
  }
  events.sort((a, b) => a.date.localeCompare(b.date));

  const rate = input.ratePct / 100 / 365;
  let balance = input.balance;
  let todayBalance = input.balance;
  let min = { balance: Infinity, date: input.today };
  const byDay = new Map<string, number>();
  for (const e of events) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amount);
  const balances = new Map<string, number>();

  for (let day = addDays(input.balanceDate, 1); day <= end; day = addDays(day, 1)) {
    balance += byDay.get(day) ?? 0;
    if (balance > 0) balance += balance * rate;
    balances.set(day, balance);
    if (day === input.today) todayBalance = balance;
    if (day > input.today && balance < min.balance) min = { balance, date: day };
  }
  if (input.balanceDate >= input.today) todayBalance = input.balance;

  const weeks: ForecastWeek[] = [];
  for (let i = 0; i < input.weeks; i++) {
    const start = addDays(input.today, i * 7 + 1);
    const wEnd = addDays(input.today, (i + 1) * 7);
    weeks.push({
      start,
      end: wEnd,
      events: events.filter(e => e.date >= start && e.date <= wEnd),
      endBalance: balances.get(wEnd) ?? balance,
    });
  }
  const endBalance = balances.get(end) ?? balance;
  return {
    todayBalance,
    endBalance,
    weeklyFree: (endBalance - todayBalance) / input.weeks,
    min,
    weeks,
  };
}
