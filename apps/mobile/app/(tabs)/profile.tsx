import React, { useMemo, useState } from 'react';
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
import * as Haptics from 'expo-haptics';
import {
  Goal,
  macroSplit,
  mifflinStJeor,
  Sex,
  targetKcal,
  tdee,
} from '@pulselife/domain';
import { colors, radii } from '@pulselife/ui-tokens';
import { useProfile } from '../../lib/profile-context';

export default function ProfileScreen() {
  const { profile, saveProfile, resetProfile } = useProfile();

  const [name, setName] = useState(profile?.name ?? '');
  const [weightStr, setWeightStr] = useState(String(profile?.weightKg ?? 78));
  const [heightStr, setHeightStr] = useState(String(profile?.heightCm ?? 175));
  const [ageStr, setAgeStr] = useState(String(profile?.age ?? 26));
  const [sex, setSex] = useState<Sex>(profile?.sex ?? 'male');
  const [goal, setGoal] = useState<Goal>(profile?.goal ?? 'lose');
  const [activityFactor] = useState<number>(profile?.activityFactor ?? 1.55);

  const computed = useMemo(() => {
    const w = Math.max(30, Number(weightStr) || 75);
    const h = Math.max(100, Number(heightStr) || 175);
    const a = Math.max(13, Number(ageStr) || 26);
    const bmr = mifflinStJeor(w, h, a, sex);
    const tdeeVal = tdee(bmr, activityFactor);
    const target = targetKcal(tdeeVal, goal, bmr, sex);
    const macros = macroSplit(target, w, goal);
    return { bmr, tdeeVal, target, macros };
  }, [weightStr, heightStr, ageStr, sex, goal, activityFactor]);

  const handleSave = () => {
    if (!name.trim()) {
      Alert.alert('Name required', 'Please enter your name.');
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    saveProfile({
      name: name.trim(),
      weightKg: Number(weightStr) || 75,
      heightCm: Number(heightStr) || 175,
      age: Number(ageStr) || 26,
      sex,
      goal,
      activityFactor,
    });
    Alert.alert('Saved', 'Your local profile and calorie targets have been updated.');
  };

  const handleReset = () => {
    Alert.alert(
      'Reset Local Profile?',
      'This will return you to the Name & Profile setup screen.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            resetProfile();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <Text style={styles.kicker}>OFFLINE PROFILE</Text>
          <Text style={styles.title}>{profile?.name || 'Athlete'}</Text>
          <Text style={styles.sub}>100% serverless · Stored locally in SQLite</Text>

          <Text style={styles.label}>Name</Text>
          <TextInput value={name} onChangeText={setName} style={styles.input} />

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

          <View style={styles.segmentRow}>
            {(['male', 'female'] as Sex[]).map((s) => (
              <Pressable
                key={s}
                onPress={() => setSex(s)}
                style={[styles.segmentBtn, sex === s && styles.segmentActive]}
              >
                <Text style={[styles.segmentText, sex === s && styles.segmentTextActive]}>
                  {s === 'male' ? 'Male' : 'Female'}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.segmentRow}>
            {(['lose', 'maintain', 'gain'] as Goal[]).map((g) => (
              <Pressable
                key={g}
                onPress={() => setGoal(g)}
                style={[styles.segmentBtn, goal === g && styles.segmentActive]}
              >
                <Text style={[styles.segmentText, goal === g && styles.segmentTextActive]}>
                  {g.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.summaryBox}>
            <Text style={styles.summaryTitle}>Target: {computed.target} kcal / day</Text>
            <Text style={styles.summarySub}>
              Protein {computed.macros.protein_g}g · Carbs {computed.macros.carb_g}g · Fat {computed.macros.fat_g}g
            </Text>
          </View>

          <Pressable onPress={handleSave} style={styles.saveBtn}>
            <Text style={styles.saveBtnText}>Save Profile & Targets</Text>
          </Pressable>

          <Pressable onPress={handleReset} style={styles.resetBtn}>
            <Text style={styles.resetBtnText}>Switch / Reset Name Profile</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 16 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  kicker: { fontSize: 10, fontWeight: '800', color: colors.brand.indigo, letterSpacing: 0.6 },
  title: { fontSize: 22, fontWeight: '800', color: colors.slate.primary },
  sub: { fontSize: 12, fontWeight: '600', color: colors.slate.secondary, marginBottom: 4 },
  label: { fontSize: 12, fontWeight: '700', color: colors.slate.secondary },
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
  row: { flexDirection: 'row', gap: 10 },
  segmentRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
  },
  segmentActive: { backgroundColor: colors.brand.indigo },
  segmentText: { fontSize: 12, fontWeight: '700', color: colors.slate.primary },
  segmentTextActive: { color: colors.surface },
  summaryBox: {
    marginTop: 6,
    backgroundColor: colors.macro.caloriesBg,
    borderRadius: 14,
    padding: 12,
  },
  summaryTitle: { fontSize: 15, fontWeight: '800', color: colors.brand.indigo },
  summarySub: { fontSize: 12, fontWeight: '700', color: colors.slate.primary, marginTop: 2 },
  saveBtn: {
    marginTop: 8,
    backgroundColor: colors.brand.indigo,
    borderRadius: radii.button,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveBtnText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
  resetBtn: {
    marginTop: 4,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.button,
    paddingVertical: 12,
    alignItems: 'center',
  },
  resetBtnText: { color: colors.accent.coral, fontSize: 13, fontWeight: '700' },
});
