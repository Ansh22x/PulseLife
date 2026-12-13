import React, { useMemo, useState } from 'react';
import {
  Alert,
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
import * as Haptics from 'expo-haptics';
import { Goal, Sex } from '@pulselife/domain';
import { colors, radii } from '@pulselife/ui-tokens';
import { useProfile } from '../../lib/profile-context';
import { computeTargets, parseDecimal, validateBiometrics } from '../../lib/targets';
import {
  listRegionPacksLocal,
  RegionPackInfo,
  setRegionPackEnabledLocal,
} from '../../lib/sqlite-food-v2';

const ACTIVITY_OPTIONS = [
  { label: 'Sedentary (1.2x)', value: 1.2 },
  { label: 'Light (1.375x)', value: 1.375 },
  { label: 'Moderate (1.55x)', value: 1.55 },
  { label: 'Very Active (1.725x)', value: 1.725 },
];

const GOAL_OPTIONS: Array<{ label: string; value: Goal }> = [
  { label: 'Lose Fat', value: 'lose' },
  { label: 'Maintain', value: 'maintain' },
  { label: 'Gain Muscle', value: 'gain' },
];

export default function CreateProfileScreen() {
  const { saveProfile } = useProfile();

  const [name, setName] = useState('');
  const [weightStr, setWeightStr] = useState('78');
  const [heightStr, setHeightStr] = useState('175');
  const [ageStr, setAgeStr] = useState('26');
  const [sex, setSex] = useState<Sex>('male');
  const [goal, setGoal] = useState<Goal>('lose');
  const [activityFactor, setActivityFactor] = useState<number>(1.55);
  const [packs, setPacks] = useState<RegionPackInfo[]>(() => listRegionPacksLocal());

  const preview = useMemo(() => {
    // computeTargets clamps to plausible ranges, so a half-typed field can never crash the preview.
    const w = parseDecimal(weightStr);
    const h = parseDecimal(heightStr);
    const a = parseDecimal(ageStr);
    const t = computeTargets({
      weightKg: Number.isFinite(w) ? w : 75,
      heightCm: Number.isFinite(h) ? h : 175,
      age: Number.isFinite(a) ? a : 26,
      sex,
      goal,
      activityFactor,
    });
    return { bmr: t.bmr, tdeeVal: t.tdee, target: t.target, macros: t.macros };
  }, [weightStr, heightStr, ageStr, sex, goal, activityFactor]);

  const handleCreate = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert('Name required', 'Enter your name to create your offline profile.');
      return;
    }
    const weightKg = parseDecimal(weightStr);
    const heightCm = parseDecimal(heightStr);
    const age = parseDecimal(ageStr);
    const problem = validateBiometrics(weightKg, heightCm, age);
    if (problem) {
      Alert.alert('Check your measurements', problem);
      return;
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    saveProfile({
      name: trimmed,
      weightKg,
      heightCm,
      age,
      sex,
      goal,
      activityFactor,
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Text style={styles.brand}>PulseLife</Text>
            <Text style={styles.subtitle}>Create Your Offline Profile — No Account Needed</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>Your Name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="e.g. Ansh"
              placeholderTextColor={colors.slate.muted}
              autoCapitalize="words"
              style={styles.input}
            />

            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Weight (kg)</Text>
                <TextInput
                  value={weightStr}
                  onChangeText={setWeightStr}
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Height (cm)</Text>
                <TextInput
                  value={heightStr}
                  onChangeText={setHeightStr}
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Age</Text>
                <TextInput
                  value={ageStr}
                  onChangeText={setAgeStr}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
            </View>

            <Text style={styles.label}>Sex</Text>
            <View style={styles.segmentRow}>
              {(['male', 'female'] as Sex[]).map((s) => (
                <Pressable
                  key={s}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setSex(s);
                  }}
                  style={[styles.segmentBtn, sex === s && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, sex === s && styles.segmentTextActive]}>
                    {s === 'male' ? 'Male' : 'Female'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Goal</Text>
            <View style={styles.segmentRow}>
              {GOAL_OPTIONS.map((g) => (
                <Pressable
                  key={g.value}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setGoal(g.value);
                  }}
                  style={[styles.segmentBtn, goal === g.value && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, goal === g.value && styles.segmentTextActive]}>
                    {g.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Activity Level</Text>
            <View style={styles.wrapRow}>
              {ACTIVITY_OPTIONS.map((a) => (
                <Pressable
                  key={a.value}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setActivityFactor(a.value);
                  }}
                  style={[styles.chipBtn, activityFactor === a.value && styles.segmentBtnActive]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      activityFactor === a.value && styles.segmentTextActive,
                    ]}
                  >
                    {a.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Food Region Packs (Optional)</Text>
            <View style={styles.wrapRow}>
              {packs.map((p) => (
                <Pressable
                  key={p.id}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setPacks(setRegionPackEnabledLocal(p.id, !p.enabled));
                  }}
                  style={[styles.chipBtn, p.enabled && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, p.enabled && styles.segmentTextActive]}>
                    {p.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Live Deterministic Target Preview */}
            <View style={styles.previewBox}>
              <View style={styles.previewTop}>
                <Text style={styles.previewLabel}>Daily Target</Text>
                <Text style={styles.previewKcal}>{preview.target} kcal</Text>
              </View>
              <Text style={styles.previewMeta}>
                BMR {Math.round(preview.bmr)} kcal · TDEE {Math.round(preview.tdeeVal)} kcal
              </Text>
              <View style={styles.macroRow}>
                <Text style={styles.macroChip}>P: {preview.macros.protein_g}g</Text>
                <Text style={styles.macroChip}>C: {preview.macros.carb_g}g</Text>
                <Text style={styles.macroChip}>F: {preview.macros.fat_g}g</Text>
              </View>
            </View>

            <Pressable onPress={handleCreate} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Create Profile & Start</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 20, paddingBottom: 40 },
  header: { marginBottom: 20, alignItems: 'center', marginTop: 12 },
  brand: { fontSize: 32, fontWeight: '800', color: colors.slate.primary, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, fontWeight: '600', color: colors.brand.indigo, marginTop: 4, textAlign: 'center' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  label: { fontSize: 12, fontWeight: '700', color: colors.slate.secondary, marginTop: 4 },
  input: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: '700',
    color: colors.slate.primary,
  },
  row: { flexDirection: 'row', gap: 10 },
  segmentRow: { flexDirection: 'row', gap: 8 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  chipBtn: {
    width: '48%',
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: colors.brand.indigo,
    borderColor: colors.brand.indigo,
  },
  segmentText: { fontSize: 12, fontWeight: '700', color: colors.slate.primary },
  segmentTextActive: { color: colors.surface },
  previewBox: {
    marginTop: 8,
    backgroundColor: colors.macro.caloriesBg,
    borderRadius: 16,
    padding: 14,
    gap: 4,
  },
  previewTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  previewLabel: { fontSize: 12, fontWeight: '800', color: colors.brand.indigo },
  previewKcal: { fontSize: 20, fontWeight: '800', color: colors.brand.indigo },
  previewMeta: { fontSize: 11, fontWeight: '600', color: colors.slate.secondary },
  macroRow: { flexDirection: 'row', gap: 12, marginTop: 4 },
  macroChip: { fontSize: 12, fontWeight: '800', color: colors.slate.primary },
  primaryButton: {
    marginTop: 10,
    backgroundColor: colors.brand.indigo,
    borderRadius: radii.button,
    paddingVertical: 15,
    alignItems: 'center',
  },
  primaryButtonText: { color: colors.surface, fontSize: 15, fontWeight: '800' },
});
