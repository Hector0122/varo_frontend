import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, ScrollView } from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme } from '../theme/ThemeContext';
import { iconSize, radius, spacing } from '../theme/tokens';
import { useToast } from '../hooks/useToast';
import { objectivesApi } from '../services/objectives';
import LoadingScreen from '../components/LoadingScreen';
import ErrorMessage from '../components/ErrorMessage';
import DebtPaymentHistoryModal from '../components/DebtPaymentHistoryModal';
import DebtSchedule from '../components/DebtSchedule';
import StatementDayPicker from '../components/StatementDayPicker';
import DateField, { todayIso } from '../components/DateField';
import { money } from '../utils/money';
import type { DebtSchedule as Schedule, FinancialObjective } from '../types';
import type { RootStackParamList } from '../navigation/AppNavigator';

type DebtDetailRouteProp = RouteProp<RootStackParamList, 'DebtDetail'>;

const MONTH_OPTIONS = [1, 3, 4, 6, 9, 12, 18, 24];

/** Igual que el backend y el banco: mensualidades a centavos, la última absorbe el redondeo. */
function installmentParts(amount: number, n: number) {
  const base = Math.round((amount / n) * 100) / 100;
  return Array.from({ length: n }, (_, m) => (m === n - 1 ? Math.round((amount - base * (n - 1)) * 100) / 100 : base));
}

/** Próxima fecha con día `day` (para guardar el día de pago como dueDate; el backend solo usa el día). */
function nextDateWithDay(day: number) {
  const now = new Date();
  const monthOffset = now.getDate() <= day ? 0 : 1;
  const last = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0).getDate();
  const d = new Date(now.getFullYear(), now.getMonth() + monthOffset, Math.min(day, last));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const dueDayOf = (debt: FinancialObjective) => (debt.dueDate ? Number(debt.dueDate.slice(8, 10)) : null);

export default function DebtDetailScreen() {
  const { colors } = useTheme();
  const route = useRoute<DebtDetailRouteProp>();
  const { debtId } = route.params;
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [actionMode, setActionMode] = useState<'pay' | 'add'>('pay');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [months, setMonths] = useState(1);
  const [currentInstallment, setCurrentInstallment] = useState(1);
  const [movementDate, setMovementDate] = useState(todayIso());
  const [historyVisible, setHistoryVisible] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statementDay, setStatementDay] = useState(1);
  const [dueDay, setDueDay] = useState<number | null>(null);
  const [creditLimit, setCreditLimit] = useState('');

  const { data: debt, isLoading, isError, refetch } = useQuery<FinancialObjective>({
    queryKey: ['debt', debtId],
    queryFn: () => objectivesApi.get(debtId),
  });
  const { data: schedule } = useQuery<Schedule>({
    queryKey: ['debt-schedule', debtId],
    queryFn: () => objectivesApi.getSchedule(debtId),
  });

  const invalidateDebt = () => {
    for (const key of [['debt', debtId], ['debts'], ['debt-schedule', debtId], ['debt-payments', debtId], ['monthly-spending']]) {
      queryClient.invalidateQueries({ queryKey: key });
    }
  };

  const resetForm = () => {
    setAmount('');
    setNote('');
    setMonths(1);
    setCurrentInstallment(1);
    setMovementDate(todayIso());
  };

  const entryMutation = useMutation({
    mutationFn: (value: number) =>
      objectivesApi.addEntry(debtId, {
        type: actionMode === 'pay' ? 'PAYMENT' : 'INCREASE',
        amount: value,
        ...(note && { note }),
        date: movementDate,
        ...(actionMode === 'add' && {
          installments: months,
          ...(currentInstallment > 1 && { currentInstallment }),
        }),
      }),
    onSuccess: () => {
      invalidateDebt();
      showToast(actionMode === 'pay' ? 'Pago registrado' : 'Compra agregada');
      resetForm();
    },
    onError: (err: any) => {
      Alert.alert('Error', err.response?.data?.message || 'No se pudo guardar el movimiento');
    },
  });

  const settingsMutation = useMutation({
    mutationFn: () => {
      const limit = parseFloat(creditLimit);
      return objectivesApi.update(debtId, {
        statementDay,
        ...(dueDay !== null && { dueDate: nextDateWithDay(dueDay) }),
        ...(limit >= 0 && { creditLimit: limit }),
      });
    },
    onSuccess: () => {
      invalidateDebt();
      setSettingsOpen(false);
      showToast('Ajustes guardados');
    },
    onError: (err: any) => {
      Alert.alert('Error', err.response?.data?.message || 'No se pudieron guardar los ajustes');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => objectivesApi.remove(debtId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['debts'] });
      showToast('Deuda eliminada');
      navigation.goBack();
    },
    onError: (err: any) => {
      Alert.alert('Error', err.response?.data?.message || 'No se pudo eliminar');
    },
  });

  const confirmDelete = () => {
    Alert.alert('Eliminar deuda', '¿Estás seguro? Se borrará todo el historial.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: () => deleteMutation.mutate() },
    ]);
  };

  useEffect(() => {
    if (debt) {
      setStatementDay(debt.statementDay ?? 1);
      setDueDay(dueDayOf(debt));
      setCreditLimit(debt.creditLimit != null ? String(Number(debt.creditLimit)) : '');
    }
    // Solo al cargar otra deuda, no en cada refetch: si no, se pisa lo que estás editando.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debt?.id]);

  if (isLoading) return <LoadingScreen />;
  if (isError) return <ErrorMessage message="No se pudo cargar la deuda." onRetry={refetch} />;
  if (!debt) return null;

  const balance = Number(debt.currentAmount);
  const limit = debt.creditLimit != null ? Number(debt.creditLimit) : null;
  const usage = limit ? Math.min(balance / limit, 1) : 0;
  const usageColor = usage > 0.8 ? colors.red : usage > 0.5 ? colors.yellow : colors.green;

  const value = parseFloat(amount);
  const parts = value > 0 && months > 1 ? installmentParts(value, months) : null;
  const alreadyPaid = parts ? parts.slice(0, currentInstallment - 1).reduce((s, p) => s + p, 0) : 0;
  const isAdd = actionMode === 'add';
  const accent = isAdd ? colors.red : colors.green;

  const submit = () => {
    if (!value || value <= 0) return Alert.alert('Error', 'Ingresa un monto válido');
    if (!isAdd && value > balance) return Alert.alert('Error', 'El pago no puede ser mayor al saldo pendiente');
    entryMutation.mutate(value);
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={styles.content}>
      {/* Saldo y límite */}
      <View style={[styles.card, { backgroundColor: colors.bgCard }]}>
        <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>{debt.name.toUpperCase()}</Text>
        <Text style={[styles.balance, { color: colors.text }]}>{money(balance)}</Text>
        <Text style={[styles.caption, { color: colors.textTertiary }]}>Saldo total, incluye mensualidades futuras</Text>
        {limit ? (
          <>
            <View style={[styles.bar, { backgroundColor: colors.progressBg }]}>
              <View style={[styles.barFill, { backgroundColor: usageColor, width: `${usage * 100}%` }]} />
            </View>
            <View style={styles.row}>
              <View>
                <Text style={[styles.caption, { color: colors.textTertiary }]}>Disponible</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>{money(Math.max(limit - balance, 0))}</Text>
              </View>
              <View style={styles.alignEnd}>
                <Text style={[styles.caption, { color: colors.textTertiary }]}>Límite</Text>
                <Text style={[styles.statValue, { color: colors.textSecondary }]}>{money(limit)}</Text>
              </View>
            </View>
            <Text style={[styles.caption, { color: colors.textMuted, marginTop: spacing.xs }]}>
              Si no coincide con la app del banco, falta registrar algo.
            </Text>
          </>
        ) : (
          <TouchableOpacity onPress={() => setSettingsOpen(true)} style={styles.inlineLink}>
            <Icon name="plus-circle-outline" size={iconSize.sm} color={colors.green} />
            <Text style={[styles.linkText, { color: colors.green }]}>Agrega tu límite para ver el disponible</Text>
          </TouchableOpacity>
        )}
      </View>

      {schedule && <DebtSchedule debt={debt} schedule={schedule} />}

      {/* Movimiento */}
      <View style={[styles.card, { backgroundColor: colors.bgCard }]}>
        <View style={[styles.segmented, { backgroundColor: colors.bgSecondary }]}>
          {(['pay', 'add'] as const).map(mode => {
            const active = actionMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                style={[styles.segmentBtn, active && { backgroundColor: colors.bgCard }]}
                onPress={() => setActionMode(mode)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Icon
                  name={mode === 'pay' ? 'cash-check' : 'cart-plus'}
                  size={iconSize.sm}
                  color={active ? (mode === 'pay' ? colors.green : colors.red) : colors.textTertiary}
                />
                <Text style={[styles.segmentText, { color: active ? colors.text : colors.textTertiary }]}>
                  {mode === 'pay' ? 'Pagar' : 'Compra'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
          {isAdd ? 'Precio total de la compra' : 'Monto del pago'}
        </Text>
        <TextInput
          style={[styles.input, styles.amountInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.inputBg }]}
          placeholder="$0.00"
          placeholderTextColor={colors.textMuted}
          keyboardType="decimal-pad"
          value={amount}
          onChangeText={setAmount}
          accessibilityLabel={isAdd ? 'Precio total de la compra' : 'Monto del pago'}
        />

        {isAdd && (
          <>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Meses sin intereses</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {MONTH_OPTIONS.map(m => {
                const active = months === m;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[
                      styles.chip,
                      { borderColor: active ? colors.red : colors.border, backgroundColor: active ? colors.red : 'transparent' },
                    ]}
                    onPress={() => {
                      setMonths(m);
                      setCurrentInstallment(1);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipText, { color: active ? '#fff' : colors.text }]}>
                      {m === 1 ? 'Contado' : `${m}`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {months > 1 && (
              <View style={[styles.subCard, { backgroundColor: colors.bgSecondary }]}>
                <View style={styles.row}>
                  <View style={styles.flex}>
                    <Text style={[styles.subTitle, { color: colors.text }]}>¿En qué mensualidad vas?</Text>
                    <Text style={[styles.caption, { color: colors.textTertiary }]}>
                      La que viene en tu próximo pago. Deja 1 si es compra nueva.
                    </Text>
                  </View>
                  <View style={styles.stepper}>
                    <TouchableOpacity
                      style={[styles.stepBtn, { borderColor: colors.border }]}
                      onPress={() => setCurrentInstallment(c => Math.max(1, c - 1))}
                      disabled={currentInstallment <= 1}
                      accessibilityLabel="Mensualidad anterior"
                    >
                      <Icon name="minus" size={iconSize.sm} color={currentInstallment <= 1 ? colors.textMuted : colors.text} />
                    </TouchableOpacity>
                    <Text style={[styles.stepValue, { color: colors.text }]}>
                      {currentInstallment}
                      <Text style={{ color: colors.textTertiary }}>/{months}</Text>
                    </Text>
                    <TouchableOpacity
                      style={[styles.stepBtn, { borderColor: colors.border }]}
                      onPress={() => setCurrentInstallment(c => Math.min(months, c + 1))}
                      disabled={currentInstallment >= months}
                      accessibilityLabel="Mensualidad siguiente"
                    >
                      <Icon name="plus" size={iconSize.sm} color={currentInstallment >= months ? colors.textMuted : colors.text} />
                    </TouchableOpacity>
                  </View>
                </View>
                {parts && (
                  <Text style={[styles.preview, { color: colors.text }]}>
                    {months} mensualidades de <Text style={styles.bold}>{money(parts[0])}</Text>
                    {currentInstallment > 1 && (
                      <Text style={{ color: colors.textSecondary }}>
                        {'\n'}Ya pagaste {currentInstallment - 1} ({money(alreadyPaid)}): se suman{' '}
                        <Text style={styles.bold}>{money(value - alreadyPaid)}</Text> al saldo
                      </Text>
                    )}
                  </Text>
                )}
              </View>
            )}
          </>
        )}

        {!(isAdd && currentInstallment > 1) && <DateField value={movementDate} onChange={setMovementDate} />}
        <TextInput
          style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.inputBg }]}
          placeholder={isAdd ? '¿Qué compraste? (opcional)' : 'Nota (opcional)'}
          placeholderTextColor={colors.textMuted}
          value={note}
          onChangeText={setNote}
        />

        <Text style={[styles.caption, { color: colors.textTertiary, marginBottom: spacing.sm }]}>
          {isAdd
            ? 'Registrar una compra aquí no crea un gasto en Movimientos.'
            : 'El pago se registra solo como gasto en Movimientos.'}
        </Text>

        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: accent }, entryMutation.isPending && styles.disabled]}
          onPress={submit}
          disabled={entryMutation.isPending}
        >
          <Text style={styles.primaryBtnText}>
            {entryMutation.isPending ? 'Guardando...' : isAdd ? 'Agregar compra' : 'Registrar pago'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Ajustes */}
      <View style={[styles.card, { backgroundColor: colors.bgCard }]}>
        <TouchableOpacity style={styles.row} onPress={() => setSettingsOpen(o => !o)} accessibilityRole="button">
          <View style={styles.flex}>
            <Text style={[styles.subTitle, { color: colors.text }]}>Ajustes de la tarjeta</Text>
            <Text style={[styles.caption, { color: colors.textTertiary }]}>
              Corte día {debt.statementDay ?? 1}
              {dueDayOf(debt) ? ` · paga el ${dueDayOf(debt)}` : ''}
              {limit ? ` · límite ${money(limit)}` : ''}
            </Text>
          </View>
          <Icon name={settingsOpen ? 'chevron-up' : 'chevron-down'} size={iconSize.md} color={colors.textMuted} />
        </TouchableOpacity>
        {settingsOpen && (
          <View style={styles.settingsBody}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Día de corte</Text>
            <StatementDayPicker value={statementDay} onChange={setStatementDay} />
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Día límite de pago</Text>
            <StatementDayPicker value={dueDay ?? 1} onChange={setDueDay} />
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Límite de crédito</Text>
            <TextInput
              style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.inputBg }]}
              placeholder="$0.00"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              value={creditLimit}
              onChangeText={setCreditLimit}
              accessibilityLabel="Límite de crédito"
            />
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: colors.green }, settingsMutation.isPending && styles.disabled]}
              onPress={() => settingsMutation.mutate()}
              disabled={settingsMutation.isPending}
            >
              <Text style={styles.primaryBtnText}>{settingsMutation.isPending ? 'Guardando...' : 'Guardar ajustes'}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <TouchableOpacity style={[styles.secondaryBtn, { borderColor: colors.border }]} onPress={() => setHistoryVisible(true)}>
        <Icon name="history" size={iconSize.sm} color={colors.text} />
        <Text style={[styles.secondaryBtnText, { color: colors.text }]}>Historial de movimientos</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.deleteBtn} onPress={confirmDelete}>
        <Text style={[styles.deleteText, { color: colors.textMuted }]}>Eliminar deuda</Text>
      </TouchableOpacity>

      <DebtPaymentHistoryModal
        visible={historyVisible}
        debtId={debtId}
        debtName={debt.name}
        onClose={() => setHistoryVisible(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  card: { borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  flex: { flex: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  alignEnd: { alignItems: 'flex-end' },
  eyebrow: { fontSize: 11, fontWeight: '600', letterSpacing: 0.8 },
  balance: { fontSize: 34, fontWeight: '700', marginTop: spacing.xxs },
  caption: { fontSize: 12, lineHeight: 17 },
  bar: { height: 8, borderRadius: 4, marginTop: spacing.md, marginBottom: spacing.sm, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  statValue: { fontSize: 17, fontWeight: '700', marginTop: 2 },
  inlineLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, marginTop: spacing.sm, minHeight: 44 },
  linkText: { fontSize: 14, fontWeight: '600' },
  segmented: { flexDirection: 'row', borderRadius: radius.sm, padding: 3, marginBottom: spacing.md },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
    paddingVertical: spacing.xs,
    borderRadius: radius.xs + 2,
    minHeight: 40,
  },
  segmentText: { fontSize: 14, fontWeight: '600' },
  fieldLabel: { fontSize: 13, fontWeight: '600', marginBottom: spacing.xxs, marginTop: spacing.xxs },
  input: { borderWidth: 1, borderRadius: radius.sm, padding: spacing.sm, marginBottom: spacing.sm, fontSize: 16 },
  amountInput: { fontSize: 22, fontWeight: '600' },
  chips: { gap: spacing.xs, paddingBottom: spacing.sm },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.md, minHeight: 36, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '600' },
  subCard: { borderRadius: radius.sm, padding: spacing.sm, marginBottom: spacing.sm },
  subTitle: { fontSize: 15, fontWeight: '600' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  stepBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stepValue: { fontSize: 16, fontWeight: '700', minWidth: 40, textAlign: 'center' },
  preview: { fontSize: 14, marginTop: spacing.sm, lineHeight: 20 },
  bold: { fontWeight: '700' },
  primaryBtn: { paddingVertical: spacing.sm, borderRadius: radius.sm, alignItems: 'center', minHeight: 48, justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  settingsBody: { marginTop: spacing.sm, gap: spacing.xxs },
  secondaryBtn: {
    flexDirection: 'row',
    gap: spacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    marginBottom: spacing.xs,
    minHeight: 48,
  },
  secondaryBtnText: { fontSize: 15, fontWeight: '600' },
  deleteBtn: { paddingVertical: spacing.sm, alignItems: 'center' },
  deleteText: { fontSize: 14 },
});
