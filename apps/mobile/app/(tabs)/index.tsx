import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radii } from '@pulselife/ui-tokens';
import { Goal } from '@pulselife/domain';
import { CalorieDonut } from '../../components/CalorieDonut';
import { formatReadableDate, getTodayDateStr, shiftDateStr } from '../../lib/date';
import {
  addTodoLocal,
  getDayMealsLocal,
  getTodosLocal,
  getWaterSummaryLocal,
  undoLastWaterLocal,
  LocalTodosSummary,
  LocalWaterSummary,
  logWaterLocal,
  toggleTodoLocal,
} from '../../lib/sqlite';
import {
  getActivePlanLocal,
  getNextPlanDayLocal,
  getWeightTrendLocal,
  hasWeighInOn,
  hasWorkoutOn,
} from '../../lib/sqlite-fitness';
import { computeTargets, waterTargetMl } from '../../lib/targets';
import { getFocusStatsLocal } from '../../lib/sqlite-focus';
import { useTodayRollover } from '../../lib/useTodayRollover';
import { useProfile } from '../../lib/profile-context';
import { getDailyRemindersEnabled, toggleDailyReminders } from '../../lib/notifications';

function loadNextPlanDay(goal: Goal): string {
  const plan = getActivePlanLocal(goal);
  return getNextPlanDayLocal(plan).day?.label ?? 'Rest day';
}

export default function TodayScreen() {
  const router = useRouter();
  const { profile } = useProfile();
  const [remindersOn, setRemindersOn] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateStr());
  const [newTodoInput, setNewTodoInput] = useState('');
  useTodayRollover(selectedDate, setSelectedDate);

  // Local-first expo-sqlite state (never fetch-on-mount for water & todos)
  const [water, setWater] = useState<LocalWaterSummary>(() => getWaterSummaryLocal(selectedDate));
  const [todos, setTodos] = useState<LocalTodosSummary>(() => getTodosLocal(selectedDate));

  // Deterministic targets from @pulselife/domain using local profile
  const wKg = profile?.weightKg ?? 78;
  const hCm = profile?.heightCm ?? 175;
  const ageVal = profile?.age ?? 26;
  const sexVal = profile?.sex ?? 'male';
  const goalVal = profile?.goal ?? 'lose';
  const activityVal = profile?.activityFactor ?? 1.55;

  const kcalAdjustment = profile?.kcalAdjustment ?? 0;
  const computedTargets = useMemo(
    () =>
      computeTargets(
        { weightKg: wKg, heightCm: hCm, age: ageVal, sex: sexVal, goal: goalVal, activityFactor: activityVal },
        kcalAdjustment
      ),
    [wKg, hCm, ageVal, sexVal, goalVal, activityVal, kcalAdjustment]
  );
  const defaultTargetKcal = computedTargets.target;
  const defaultMacros = computedTargets.macros;

  const [mealTotals, setMealTotals] = useState(() => getDayMealsLocal(selectedDate).dayTotals);
  const [weightSummary, setWeightSummary] = useState(() => getWeightTrendLocal(goalVal, wKg));
  const [nextPlanDay, setNextPlanDay] = useState(() => loadNextPlanDay(goalVal));
  const [focusSummary, setFocusSummary] = useState(() => getFocusStatsLocal(selectedDate));
  const consumedKcal = mealTotals.kcal;
  const proteinG = mealTotals.protein_g;
  const carbG = mealTotals.carb_g;
  const fatG = mealTotals.fat_g;
  const latestWeightKg = weightSummary.currentWeight;
  const emaWeightKg = weightSummary.currentEma;

  useEffect(() => {
    getDailyRemindersEnabled().then(setRemindersOn);
  }, []);

  const handleToggleReminders = async () => {
    Haptics.selectionAsync().catch(() => {});
    const next = await toggleDailyReminders(!remindersOn);
    setRemindersOn(next);
  };

  const waterTarget = waterTargetMl(wKg);
  const proteinTargetG = defaultMacros.protein_g;

  // Re-read everything for the selected date from local SQLite (cheap, synchronous).
  const refreshAll = useCallback(() => {
    const totals = getDayMealsLocal(selectedDate).dayTotals;
    const w = getWaterSummaryLocal(selectedDate, waterTarget);
    setMealTotals(totals);
    setWater(w);
    setTodos(
      getTodosLocal(selectedDate, {
        weighedIn: hasWeighInOn(selectedDate),
        proteinG: totals.protein_g,
        proteinTargetG,
        waterMl: w.totalMl,
        waterTargetMl: waterTarget,
        trained: hasWorkoutOn(selectedDate),
      })
    );
    setWeightSummary(getWeightTrendLocal(goalVal, wKg));
    setNextPlanDay(loadNextPlanDay(goalVal));
    setFocusSummary(getFocusStatsLocal(selectedDate));
  }, [selectedDate, goalVal, wKg, waterTarget, proteinTargetG]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useFocusEffect(
    useCallback(() => {
      refreshAll();
    }, [refreshAll])
  );

  const handleLogWater = (ml: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    logWaterLocal(selectedDate, ml, waterTarget);
    refreshAll();
  };

  const handleUndoWater = () => {
    Haptics.selectionAsync().catch(() => {});
    undoLastWaterLocal(selectedDate, waterTarget);
    refreshAll();
  };

  const handleToggleTodo = (id: string, currentChecked: boolean) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    toggleTodoLocal(id, !currentChecked, selectedDate);
    refreshAll();
  };

  const handleAddTodo = () => {
    const trimmed = newTodoInput.trim();
    if (!trimmed) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    addTodoLocal(selectedDate, trimmed);
    refreshAll();
    setNewTodoInput('');
  };

  const calPct = Math.min(100, Math.round((consumedKcal / defaultTargetKcal) * 100));
  const remainingKcal = Math.max(0, defaultTargetKcal - consumedKcal);

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Status & Reminders Bar */}
          <View style={styles.statusRow}>
            <View style={styles.statusChip}>
              <View style={[styles.statusDot, { backgroundColor: '#10B981' }]} />
              <Text style={styles.statusText}>Private · stored on this device</Text>
            </View>
            <Pressable
              onPress={handleToggleReminders}
              style={[styles.reminderPill, remindersOn && styles.reminderPillActive]}
            >
              <Ionicons
                name={remindersOn ? 'notifications' : 'notifications-outline'}
                size={14}
                color={remindersOn ? colors.surface : colors.slate.secondary}
              />
              <Text style={[styles.reminderText, remindersOn && { color: colors.surface }]}>
                {remindersOn ? 'Reminders On' : 'Reminders Off'}
              </Text>
            </Pressable>
          </View>

          {/* Date Switcher Header */}
          <View style={styles.dateCard}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setSelectedDate((d) => shiftDateStr(d, -1));
              }}
              style={styles.dateIconBtn}
            >
              <Ionicons name="chevron-back" size={18} color={colors.slate.secondary} />
            </Pressable>

            <View style={styles.datePill}>
              <Ionicons name="calendar-outline" size={15} color={colors.brand.indigo} />
              <Text style={styles.dateText}>{formatReadableDate(selectedDate)}</Text>
            </View>

            <View style={styles.dateRightRow}>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSelectedDate((d) => shiftDateStr(d, 1));
                }}
                style={styles.dateIconBtn}
              >
                <Ionicons name="chevron-forward" size={18} color={colors.slate.secondary} />
              </Pressable>

              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSelectedDate(getTodayDateStr());
                }}
                style={styles.todayBtn}
              >
                <Text style={styles.todayBtnText}>Today</Text>
              </Pressable>
            </View>
          </View>

          {/* Calorie Donut + Macros Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.kicker}>DAILY ENERGY</Text>
                <Text style={styles.cardTitle}>Calorie & Macro Ring</Text>
              </View>
              <Pressable
                onPress={() => router.push('/(tabs)/nutrition')}
                style={styles.pillButton}
              >
                <Ionicons name="add" size={14} color={colors.surface} />
                <Text style={styles.pillButtonText}>Log Food</Text>
              </Pressable>
            </View>

            <View style={styles.donutRow}>
              <CalorieDonut consumed={consumedKcal} target={defaultTargetKcal} pct={calPct} />

              <View style={styles.calorieStats}>
                <View style={styles.statLine}>
                  <Text style={styles.statLabel}>Consumed</Text>
                  <Text style={styles.statValue}>{consumedKcal} kcal</Text>
                </View>
                <View style={styles.statLine}>
                  <Text style={styles.statLabel}>Remaining</Text>
                  <Text style={[styles.statValue, { color: colors.brand.indigo }]}>
                    {remainingKcal} kcal
                  </Text>
                </View>
                <View style={styles.statLine}>
                  <Text style={styles.statLabel}>Daily Target</Text>
                  <Text style={styles.statValue}>{defaultTargetKcal} kcal</Text>
                </View>
              </View>
            </View>

            {/* Macro Progress Bars */}
            <View style={styles.macrosSection}>
              <MacroProgressRow
                label="Protein"
                value={proteinG}
                target={defaultMacros.protein_g}
                color={colors.macro.protein}
                bg={colors.macro.proteinBg}
              />
              <MacroProgressRow
                label="Carbs"
                value={carbG}
                target={defaultMacros.carb_g}
                color={colors.macro.carbs}
                bg={colors.macro.carbsBg}
              />
              <MacroProgressRow
                label="Fat"
                value={fatG}
                target={defaultMacros.fat_g}
                color={colors.macro.fat}
                bg={colors.macro.fatBg}
              />
            </View>
          </View>

          {/* Water Intake Card (expo-sqlite backed) */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={[styles.kicker, { color: colors.accent.water }]}>WATER INTAKE</Text>
                <Text style={styles.waterBig}>
                  {water.totalMl.toLocaleString()}{' '}
                  <Text style={styles.waterSub}>/ {water.targetMl.toLocaleString()} ml</Text>
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.glassesValue}>{water.glasses}</Text>
                <Text style={styles.glassesLabel}>glasses</Text>
              </View>
            </View>

            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${water.pct}%`, backgroundColor: colors.accent.water },
                ]}
              />
            </View>

            <View style={styles.waterBtnRow}>
              <Pressable onPress={() => handleLogWater(250)} style={styles.waterAddBtn}>
                <Ionicons name="add" size={16} color={colors.slate.primary} />
                <Text style={styles.waterAddText}>+250 ml (1 Glass)</Text>
              </Pressable>
              <Pressable onPress={() => handleLogWater(500)} style={styles.waterAddBtn}>
                <Ionicons name="add" size={16} color={colors.slate.primary} />
                <Text style={styles.waterAddText}>+500 ml (Bottle)</Text>
              </Pressable>
              {water.totalMl > 0 && (
                <Pressable onPress={handleUndoWater} style={styles.waterAddBtn} accessibilityLabel="Undo last water entry">
                  <Ionicons name="arrow-undo" size={16} color={colors.slate.primary} />
                  <Text style={styles.waterAddText}>Undo</Text>
                </Pressable>
              )}
            </View>
          </View>

          {/* Daily Habits & Recovery To-Dos (expo-sqlite backed) */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.kicker}>DAILY CHECKLIST</Text>
                <Text style={styles.cardTitle}>
                  Habits & Recovery ({todos.completed}/{todos.total})
                </Text>
              </View>
            </View>

            <View style={styles.todoList}>
              {todos.items.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => handleToggleTodo(item.id, item.checked)}
                  disabled={item.kind === 'auto'}
                  style={styles.todoRow}
                >
                  <Ionicons
                    name={item.checked ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={item.checked ? colors.brand.indigo : colors.slate.muted}
                  />
                  <Text style={[styles.todoText, item.checked && styles.todoTextDone]}>
                    {item.title}
                  </Text>
                  {item.kind === 'auto' && (
                    <View style={styles.autoBadge}>
                      <Text style={styles.autoBadgeText}>Auto</Text>
                    </View>
                  )}
                </Pressable>
              ))}
            </View>

            <View style={styles.addTodoRow}>
              <TextInput
                value={newTodoInput}
                onChangeText={setNewTodoInput}
                onSubmitEditing={handleAddTodo}
                returnKeyType="done"
                placeholder="Add custom task..."
                placeholderTextColor={colors.slate.muted}
                style={styles.todoInput}
              />
              <Pressable
                onPress={handleAddTodo}
                disabled={!newTodoInput.trim()}
                style={[styles.addTodoBtn, !newTodoInput.trim() && { opacity: 0.45 }]}
              >
                <Text style={styles.addTodoBtnText}>Add</Text>
              </Pressable>
            </View>
          </View>

          {/* Next Scheduled Workout Teaser */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.kicker}>NEXT SCHEDULED WORKOUT</Text>
                <Text style={styles.cardTitle}>{nextPlanDay}</Text>
              </View>
              <Pressable
                onPress={() => router.push('/(tabs)/workout')}
                style={styles.pillButton}
              >
                <Ionicons name="play" size={13} color={colors.surface} />
                <Text style={styles.pillButtonText}>Start Workout</Text>
              </Pressable>
            </View>
          </View>

          {/* Weight Trend Teaser */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.kicker}>BODYWEIGHT TREND</Text>
                <Text style={styles.cardTitle}>Scale vs 7-Day EMA</Text>
              </View>
              <Pressable
                onPress={() => router.push('/(tabs)/progress')}
                style={styles.secondaryPill}
              >
                <Text style={styles.secondaryPillText}>View Chart</Text>
              </Pressable>
            </View>

            <View style={styles.weightTeaserRow}>
              <View style={styles.weightBox}>
                <Text style={styles.weightBoxLabel}>Latest Weight</Text>
                <Text style={styles.weightBoxVal}>{latestWeightKg.toFixed(1)} kg</Text>
              </View>
              <View style={[styles.weightBox, { backgroundColor: colors.macro.caloriesBg }]}>
                <Text style={[styles.weightBoxLabel, { color: colors.brand.indigo }]}>
                  7-Day Trend (EMA)
                </Text>
                <Text style={[styles.weightBoxVal, { color: colors.brand.indigo }]}>
                  {emaWeightKg.toFixed(1)} kg
                </Text>
              </View>
            </View>
          </View>

          {/* Focus & Study Summary Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.kicker}>FOCUS & STUDY</Text>
                <Text style={styles.cardTitle}>
                  {focusSummary.todayMin} min today · {focusSummary.currentStreak}d streak
                </Text>
              </View>
              <Pressable
                onPress={() => router.push('/(tabs)/focus' as any)}
                style={styles.secondaryPill}
              >
                <Text style={styles.secondaryPillText}>Open Focus</Text>
              </Pressable>
            </View>
            <View style={styles.weightTeaserRow}>
              <View style={styles.weightBox}>
                <Text style={styles.weightBoxLabel}>Focus / Study</Text>
                <Text style={styles.weightBoxVal}>
                  {focusSummary.todayFocusMin}m / {focusSummary.todayStudyMin}m
                </Text>
              </View>
              <View style={[styles.weightBox, { backgroundColor: colors.macro.caloriesBg }]}>
                <Text style={[styles.weightBoxLabel, { color: colors.brand.indigo }]}>
                  7-Day Total
                </Text>
                <Text style={[styles.weightBoxVal, { color: colors.brand.indigo }]}>
                  {focusSummary.weekMin} min
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function MacroProgressRow({
  label,
  value,
  target,
  color,
  bg,
}: {
  label: string;
  value: number;
  target: number;
  color: string;
  bg: string;
}) {
  const pct = Math.min(100, Math.round((value / Math.max(1, target)) * 100));
  return (
    <View style={{ marginBottom: 10 }}>
      <View style={styles.macroLabelRow}>
        <Text style={styles.macroLabel}>{label}</Text>
        <Text style={styles.macroValue}>
          {value}g / {target}g
        </Text>
      </View>
      <View style={[styles.progressTrack, { backgroundColor: bg, height: 8 }]}>
        <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  dateCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
  },
  dateText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.slate.primary,
  },
  dateRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  todayBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: colors.macro.caloriesBg,
  },
  todayBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.brand.indigo,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  kicker: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.brand.indigo,
    letterSpacing: 0.6,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.slate.primary,
    marginTop: 2,
  },
  pillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.brand.indigo,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
  },
  pillButtonText: {
    color: colors.surface,
    fontSize: 12,
    fontWeight: '800',
  },
  secondaryPill: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  secondaryPillText: {
    color: colors.slate.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  donutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  calorieStats: {
    flex: 1,
    gap: 8,
  },
  statLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.slate.secondary,
  },
  statValue: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.slate.primary,
  },
  macrosSection: {
    marginTop: 4,
  },
  macroLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  macroLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.slate.primary,
  },
  macroValue: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.slate.secondary,
  },
  progressTrack: {
    width: '100%',
    height: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  waterBig: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.slate.primary,
    marginTop: 2,
  },
  waterSub: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.slate.secondary,
  },
  glassesValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.accent.water,
  },
  glassesLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accent.water,
  },
  waterBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  waterAddBtn: {
    flex: 1,
    minWidth: 100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: colors.surfaceSubtle,
  },
  waterAddText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.slate.primary,
  },
  todoList: {
    gap: 8,
  },
  todoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  todoText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.slate.primary,
  },
  todoTextDone: {
    textDecorationLine: 'line-through',
    color: colors.slate.muted,
  },
  autoBadge: {
    backgroundColor: colors.macro.caloriesBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  autoBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.brand.indigo,
  },
  addTodoRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  todoInput: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    fontWeight: '600',
    color: colors.slate.primary,
  },
  addTodoBtn: {
    backgroundColor: colors.brand.indigo,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addTodoBtnText: {
    color: colors.surface,
    fontSize: 12,
    fontWeight: '800',
  },
  weightTeaserRow: {
    flexDirection: 'row',
    gap: 10,
  },
  weightBox: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 16,
    padding: 12,
  },
  weightBoxLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.slate.secondary,
    marginBottom: 4,
  },
  weightBoxVal: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.slate.primary,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 11, fontWeight: '700', color: colors.slate.secondary },
  reminderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reminderPillActive: {
    backgroundColor: colors.brand.indigo,
    borderColor: colors.brand.indigo,
  },
  reminderText: { fontSize: 11, fontWeight: '800', color: colors.slate.secondary },
});
