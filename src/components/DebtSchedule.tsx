import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme } from '../theme/ThemeContext';
import { iconSize, radius, spacing } from '../theme/tokens';
import { money } from '../utils/money';
import type { DebtSchedule as Schedule, FinancialObjective } from '../types';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** '2027-01-07' → '7 ene' (o '7 ene 2027' si no es este año). Sin Date para no correr el día por zona horaria. */
export function shortDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const year = y === new Date().getFullYear() ? '' : ` ${y}`;
  return `${d} ${MESES[m - 1]}${year}`;
}

const monthYear = (iso: string) => {
  const [y, m] = iso.split('-').map(Number);
  return `${MESES[m - 1]} ${y}`;
};

// Saldo sin desglosar menor a esto es redondeo, no algo que falte.
const UNITEMIZED_TOLERANCE = 0.5;

interface Props {
  debt: FinancialObjective;
  schedule: Schedule;
}

export default function DebtSchedule({ debt, schedule }: Props) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState<string | null>(schedule.cycles[0]?.cut ?? null);

  const payable = schedule.cycles.find(c => c.cut === schedule.payableCut);
  const hasLump = schedule.unitemized > UNITEMIZED_TOLERANCE;
  const manualNext = Number(debt.nextPayment ?? 0);
  // Con saldo sin desglose no sabemos cuánto de él entra en este corte: manda el capturado a mano.
  const useManual = hasLump && manualNext > 0;
  const nextAmount = useManual ? manualNext : payable?.total ?? 0;

  return (
    <>
      {/* Próximo pago */}
      <View style={[styles.card, { backgroundColor: colors.bgCard }]}>
        <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>PRÓXIMO PAGO</Text>
        <Text style={[styles.bigAmount, { color: colors.text }]}>{money(nextAmount)}</Text>
        <View style={styles.metaRow}>
          {schedule.payableDue && (
            <View style={[styles.pill, { backgroundColor: colors.bgSecondary }]}>
              <Icon name="calendar-clock" size={14} color={colors.textSecondary} />
              <Text style={[styles.pillText, { color: colors.textSecondary }]}>
                Vence {shortDate(schedule.payableDue)}
              </Text>
            </View>
          )}
          <View style={[styles.pill, { backgroundColor: colors.bgSecondary }]}>
            <Icon name="content-cut" size={14} color={colors.textSecondary} />
            <Text style={[styles.pillText, { color: colors.textSecondary }]}>
              Corte {shortDate(schedule.payableCut)}
            </Text>
          </View>
        </View>
        {useManual && (
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            Monto capturado a mano: {money(schedule.unitemized)} del saldo no tiene compras registradas, así que
            Varo no puede calcularlo solo.
          </Text>
        )}
        {!schedule.payableDue && (
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            Agrega tu día de pago en Ajustes para ver la fecha límite.
          </Text>
        )}
      </View>

      {/* Compras a meses */}
      {schedule.plans.length > 0 && (
        <View style={[styles.card, { backgroundColor: colors.bgCard }]}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Compras a meses</Text>
            <Text style={[styles.sectionAside, { color: colors.textTertiary }]}>
              {money(schedule.plans.reduce((s, p) => s + p.monthly, 0))}/mes
            </Text>
          </View>
          {schedule.plans.map((plan, i) => {
            const current = plan.paid + 1;
            return (
              <View
                key={plan.entryId}
                style={[styles.plan, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
              >
                <View style={styles.planTop}>
                  <View style={styles.flex}>
                    <Text style={[styles.planName, { color: colors.text }]} numberOfLines={1}>
                      {plan.note || 'Compra a meses'}
                    </Text>
                    <Text style={[styles.planSub, { color: colors.textTertiary }]}>
                      {money(plan.monthly)}/mes · termina {monthYear(plan.lastCut)}
                    </Text>
                  </View>
                  <View style={styles.planRight}>
                    <Text style={[styles.planCount, { color: colors.text }]}>
                      {current} <Text style={{ color: colors.textTertiary }}>de {plan.installments}</Text>
                    </Text>
                    <Text style={[styles.planSub, { color: colors.textTertiary }]}>Restan {money(plan.remaining)}</Text>
                  </View>
                </View>
                <View style={styles.segments}>
                  {Array.from({ length: plan.installments }, (_, s) => (
                    <View
                      key={s}
                      style={[
                        styles.segment,
                        {
                          backgroundColor:
                            s < plan.paid ? colors.green : s === plan.paid ? colors.yellow : colors.progressBg,
                        },
                      ]}
                    />
                  ))}
                </View>
              </View>
            );
          })}
          <View style={styles.legend}>
            <View style={[styles.dot, { backgroundColor: colors.green }]} />
            <Text style={[styles.legendText, { color: colors.textMuted }]}>Pagada</Text>
            <View style={[styles.dot, { backgroundColor: colors.yellow }]} />
            <Text style={[styles.legendText, { color: colors.textMuted }]}>En el próximo pago</Text>
          </View>
        </View>
      )}

      {/* Calendario */}
      {schedule.cycles.length > 0 && (
        <View style={[styles.card, { backgroundColor: colors.bgCard }]}>
          <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: spacing.xs }]}>Calendario de pagos</Text>
          {schedule.cycles.map((cycle, i) => {
            const open = expanded === cycle.cut;
            const isNext = cycle.cut === schedule.payableCut;
            return (
              <View key={cycle.cut} style={i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
                <TouchableOpacity
                  style={styles.cycleRow}
                  onPress={() => setExpanded(open ? null : cycle.cut)}
                  accessibilityRole="button"
                  accessibilityLabel={`Pago del ${shortDate(cycle.due ?? cycle.cut)}: ${money(cycle.total)}`}
                >
                  <View style={styles.flex}>
                    <View style={styles.cycleTitleRow}>
                      <Text style={[styles.cycleDate, { color: colors.text }]}>
                        {cycle.due ? shortDate(cycle.due) : `Corte ${shortDate(cycle.cut)}`}
                      </Text>
                      {isNext && (
                        <View style={[styles.nextBadge, { backgroundColor: colors.greenLight }]}>
                          <Text style={[styles.nextBadgeText, { color: colors.green }]}>Siguiente</Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.planSub, { color: colors.textTertiary }]}>
                      {cycle.items.length} {cycle.items.length === 1 ? 'cargo' : 'cargos'}
                    </Text>
                  </View>
                  <Text style={[styles.cycleTotal, { color: colors.text }]}>{money(cycle.total)}</Text>
                  <Icon name={open ? 'chevron-up' : 'chevron-down'} size={iconSize.sm} color={colors.textMuted} />
                </TouchableOpacity>
                {open && (
                  <View style={[styles.breakdown, { backgroundColor: colors.bgSecondary }]}>
                    {cycle.items.map(item => (
                      <View key={`${item.entryId}-${item.number}`} style={styles.itemRow}>
                        <Text style={[styles.itemName, { color: colors.textSecondary }]} numberOfLines={1}>
                          {item.note || 'Compra'}
                          {item.of > 1 && <Text style={{ color: colors.textMuted }}>  {item.number}/{item.of}</Text>}
                        </Text>
                        <Text style={[styles.itemAmount, { color: colors.textSecondary }]}>{money(item.amount)}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          })}
          <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.planSub, { color: colors.textTertiary }]}>Total por pagar</Text>
            <Text style={[styles.totalValue, { color: colors.text }]}>{money(schedule.scheduledTotal)}</Text>
          </View>
          {hasLump && (
            <View style={styles.totalRow}>
              <Text style={[styles.planSub, { color: colors.textTertiary }]}>Saldo sin compras registradas</Text>
              <Text style={[styles.totalValue, { color: colors.yellow }]}>{money(schedule.unitemized)}</Text>
            </View>
          )}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  flex: { flex: 1 },
  eyebrow: { fontSize: 11, fontWeight: '600', letterSpacing: 0.8 },
  bigAmount: { fontSize: 32, fontWeight: '700', marginTop: spacing.xxs },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
    borderRadius: radius.pill,
  },
  pillText: { fontSize: 12, fontWeight: '500' },
  hint: { fontSize: 12, marginTop: spacing.xs, lineHeight: 17 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: spacing.xxs },
  sectionTitle: { fontSize: 16, fontWeight: '600' },
  sectionAside: { fontSize: 13, fontWeight: '500' },
  plan: { paddingVertical: spacing.sm },
  planTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  planName: { fontSize: 15, fontWeight: '600' },
  planSub: { fontSize: 12, marginTop: 2 },
  planRight: { alignItems: 'flex-end' },
  planCount: { fontSize: 15, fontWeight: '700' },
  segments: { flexDirection: 'row', gap: 3, marginTop: spacing.xs },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, marginTop: spacing.xxs },
  dot: { width: 8, height: 8, borderRadius: 4, marginLeft: spacing.xxs },
  legendText: { fontSize: 11, marginRight: spacing.xs },
  cycleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm, minHeight: 48 },
  cycleTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  cycleDate: { fontSize: 15, fontWeight: '600' },
  nextBadge: { paddingHorizontal: spacing.xs, paddingVertical: 2, borderRadius: radius.pill },
  nextBadgeText: { fontSize: 11, fontWeight: '700' },
  cycleTotal: { fontSize: 16, fontWeight: '700' },
  breakdown: { borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, marginBottom: spacing.sm },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.xxs, gap: spacing.sm },
  itemName: { flex: 1, fontSize: 13 },
  itemAmount: { fontSize: 13, fontWeight: '500' },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.sm,
    marginTop: spacing.xxs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
  },
  totalValue: { fontSize: 15, fontWeight: '700' },
});
