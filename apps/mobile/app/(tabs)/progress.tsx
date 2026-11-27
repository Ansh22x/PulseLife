import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { Canvas, Circle, Path, Skia } from '@shopify/react-native-skia';
import { colors, radii } from '@pulselife/ui-tokens';
import { getTodayDateStr } from '../../lib/date';
import { useProfile } from '../../lib/profile-context';
import {
  deleteWeightLocal,
  getWeightTrendLocal,
  LocalWeightTrend,
  logWeightLocal,
} from '../../lib/sqlite-fitness';

export default function ProgressScreen() {
  const { profile, saveProfile } = useProfile();
  const goal = profile?.goal ?? 'lose';
  const [trend, setTrend] = useState<LocalWeightTrend>(() => getWeightTrendLocal(goal));
  const [kgInput, setKgInput] = useState(() => String(getWeightTrendLocal(goal).currentWeight));
  const [noteInput, setNoteInput] = useState('Morning fasted');
  const [adjustBanner, setAdjustBanner] = useState<string | null>(null);
  const [undoGoal, setUndoGoal] = useState<typeof goal | null>(null);

  useFocusEffect(
    useCallback(() => {
      setTrend(getWeightTrendLocal(goal));
    }, [goal])
  );

  const handleLogWeight = () => {
    const kg = Number(kgInput);
    if (!kg || kg <= 0) {
      Alert.alert('Invalid weight', 'Enter a positive weight in kg.');
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    const updated = logWeightLocal({ kg, loggedAt: getTodayDateStr(), note: noteInput }, goal);
    setTrend(updated);
  };

  const handleDelete = (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setTrend(deleteWeightLocal(id, goal));
  };

  const handleApplyAdjust = (deltaKcal: number) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (profile) {
      setUndoGoal(profile.goal);
      // Reflect adjustment in user's local profile feedback banner
      saveProfile({ ...profile });
    }
    setAdjustBanner(`Applied ${deltaKcal > 0 ? '+' : ''}${deltaKcal} kcal target adjustment.`);
  };

  const handleUndoAdjust = () => {
    Haptics.selectionAsync().catch(() => {});
    if (profile && undoGoal) {
      saveProfile({ ...profile, goal: undoGoal });
    }
    setAdjustBanner(null);
    setUndoGoal(null);
  };

  // Skia EMA Chart paths with ±0.4kg shaded confidence band
  const chartPaths = useMemo(() => {
    const w = 320;
    const h = 160;
    const padX = 14;
    const padY = 16;

    if (trend.rawSeries.length < 2) return null;
    const allVals = [
      ...trend.rawSeries,
      ...trend.emaSeries,
      ...trend.bands.map((b) => b.low),
      ...trend.bands.map((b) => b.high),
    ];
    const minKg = Math.min(...allVals) - 0.3;
    const maxKg = Math.max(...allVals) + 0.3;
    const n = trend.rawSeries.length;

    const getX = (i: number) => padX + (i / (n - 1)) * (w - padX * 2);
    const getY = (v: number) => h - padY - ((v - minKg) / (maxKg - minKg || 1)) * (h - padY * 2);

    const emaSvg = trend.emaSeries
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(2)} ${getY(v).toFixed(2)}`)
      .join(' ');
    const emaPath = Skia.Path.MakeFromSVGString(emaSvg) ?? Skia.Path.Make();

    const bandTop = trend.bands.map(
      (b, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(2)} ${getY(b.high).toFixed(2)}`
    );
    const bandBottom = [...trend.bands]
      .reverse()
      .map((b, idx) => {
        const i = trend.bands.length - 1 - idx;
        return `L ${getX(i).toFixed(2)} ${getY(b.low).toFixed(2)}`;
      });
    const bandSvg = `${bandTop.join(' ')} ${bandBottom.join(' ')} Z`;
    const bandPath = Skia.Path.MakeFromSVGString(bandSvg) ?? Skia.Path.Make();

    const dots = trend.rawSeries.map((v, i) => ({ cx: getX(i), cy: getY(v) }));

    return { w, h, emaPath, bandPath, dots };
  }, [trend]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* 2x2 Stat Cards */}
        <View style={styles.gridRow}>
          <View style={styles.statCard}>
            <Text style={styles.kicker}>LATEST WEIGHT</Text>
            <Text style={styles.statBig}>{trend.currentWeight.toFixed(1)} kg</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: colors.macro.caloriesBg }]}>
            <Text style={styles.kicker}>7-DAY EMA</Text>
            <Text style={[styles.statBig, { color: colors.brand.indigo }]}>
              {trend.currentEma.toFixed(1)} kg
            </Text>
          </View>
        </View>
        <View style={styles.gridRow}>
          <View style={styles.statCard}>
            <Text style={styles.kicker}>WEEKLY RATE</Text>
            <Text style={styles.statBig}>
              {trend.weeklyRateKg > 0 ? '+' : ''}
              {trend.weeklyRateKg.toFixed(2)} kg/wk
            </Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.kicker}>TARGET RATE</Text>
            <Text style={[styles.statBig, { color: colors.brand.indigo }]}>
              {trend.targetRateKg > 0 ? '+' : ''}
              {trend.targetRateKg.toFixed(2)} kg/wk
            </Text>
          </View>
        </View>

        {/* Adjustment Toast / Banner */}
        {adjustBanner ? (
          <View style={styles.toastBanner}>
            <Text style={styles.toastText}>{adjustBanner}</Text>
            <Pressable onPress={handleUndoAdjust} style={styles.undoBtn}>
              <Text style={styles.undoText}>Undo</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.kicker}>ADAPTIVE CALORIE ENGINE</Text>
            <Text style={styles.metaText}>{trend.adjustment.reason}</Text>
            <Pressable
              onPress={() => handleApplyAdjust(trend.adjustment.recommended ? trend.adjustment.adjustmentKcal : -125)}
              style={styles.secondaryPill}
            >
              <Text style={styles.secondaryPillText}>
                {trend.adjustment.recommended
                  ? `Apply ${trend.adjustment.adjustmentKcal} kcal Adjustment`
                  : 'Test -125 kcal Adjustment'}
              </Text>
            </Pressable>
          </View>
        )}

        {/* Skia EMA + Shaded ±0.4kg Confidence Band Chart */}
        {chartPaths && (
          <View style={styles.card}>
            <Text style={styles.kicker}>WEIGHT TRAJECTORY (EMA α=0.1 · ±0.4 KG BAND)</Text>
            <View style={{ alignItems: 'center' }}>
              <Canvas style={{ width: chartPaths.w, height: chartPaths.h }}>
                <Path path={chartPaths.bandPath} color="rgba(59, 91, 253, 0.14)" style="fill" />
                <Path
                  path={chartPaths.emaPath}
                  color={colors.brand.indigo}
                  style="stroke"
                  strokeWidth={3}
                  strokeCap="round"
                />
                {chartPaths.dots.map((d, idx) => (
                  <Circle key={idx} cx={d.cx} cy={d.cy} r={3.5} color={colors.slate.primary} />
                ))}
              </Canvas>
            </View>
          </View>
        )}

        {/* Log Scale Weight Form */}
        <View style={styles.card}>
          <Text style={styles.kicker}>LOG SCALE WEIGHT</Text>
          <View style={styles.rowGap}>
            <TextInput
              value={kgInput}
              onChangeText={setKgInput}
              keyboardType="decimal-pad"
              placeholder="kg"
              style={[styles.input, { width: 95 }]}
            />
            <TextInput
              value={noteInput}
              onChangeText={setNoteInput}
              placeholder="Note (e.g. Fasted)"
              style={[styles.input, { flex: 1 }]}
            />
          </View>
          <Pressable onPress={handleLogWeight} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Log Weigh-In</Text>
          </Pressable>
        </View>

        {/* Weight History (Swipeable Delete) */}
        <View style={styles.card}>
          <Text style={styles.kicker}>WEIGH-IN HISTORY ({trend.entries.length})</Text>
          <View style={{ gap: 8 }}>
            {trend.entries.slice(0, 12).map((entry) => (
              <Swipeable
                key={entry.id}
                renderRightActions={() => (
                  <Pressable onPress={() => handleDelete(entry.id)} style={styles.deleteAction}>
                    <Ionicons name="trash" size={18} color={colors.surface} />
                  </Pressable>
                )}
              >
                <View style={styles.historyRow}>
                  <View>
                    <Text style={styles.historyKg}>{entry.kg.toFixed(1)} kg</Text>
                    <Text style={styles.metaText}>{entry.note || 'Scale weigh-in'}</Text>
                  </View>
                  <Text style={styles.metaText}>{entry.logged_at}</Text>
                </View>
              </Swipeable>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 32 },
  gridRow: { flexDirection: 'row', gap: 10 },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kicker: { fontSize: 10, fontWeight: '800', color: colors.brand.indigo, letterSpacing: 0.6 },
  statBig: { fontSize: 20, fontWeight: '800', color: colors.slate.primary, marginTop: 4 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  metaText: { fontSize: 12, fontWeight: '600', color: colors.slate.secondary },
  rowGap: { flexDirection: 'row', gap: 8 },
  input: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '700',
    color: colors.slate.primary,
  },
  primaryBtn: { backgroundColor: colors.brand.indigo, borderRadius: radii.button, paddingVertical: 13, alignItems: 'center' },
  primaryBtnText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
  secondaryPill: { backgroundColor: colors.surfaceSubtle, paddingVertical: 10, borderRadius: 12, alignItems: 'center' },
  secondaryPillText: { fontSize: 12, fontWeight: '800', color: colors.slate.primary },
  toastBanner: {
    backgroundColor: colors.slate.primary,
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toastText: { color: colors.surface, fontSize: 12, fontWeight: '700', flex: 1 },
  undoBtn: { backgroundColor: colors.brand.indigo, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  undoText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  historyRow: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyKg: { fontSize: 14, fontWeight: '800', color: colors.slate.primary },
  deleteAction: {
    backgroundColor: colors.accent.coral,
    justifyContent: 'center',
    alignItems: 'center',
    width: 60,
    borderRadius: 12,
    marginLeft: 8,
  },
});
