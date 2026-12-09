import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useNetworkState } from 'expo-network';
import { Goal, Sex } from '@pulselife/domain';
import { colors, radii } from '@pulselife/ui-tokens';
import { useProfile } from '../../lib/profile-context';
import { computeTargets, parseDecimal, validateBiometrics } from '../../lib/targets';
import { getDailyRemindersEnabled, toggleDailyReminders } from '../../lib/notifications';
import { getPendingSyncCount } from '../../lib/sqlite';

export default function ProfileScreen() {
  const { profile, saveProfile, resetProfile } = useProfile();

  const [name, setName] = useState(profile?.name ?? '');
  const [weightStr, setWeightStr] = useState(String(profile?.weightKg ?? 78));
  const [heightStr, setHeightStr] = useState(String(profile?.heightCm ?? 175));
  const [ageStr, setAgeStr] = useState(String(profile?.age ?? 26));
  const [sex, setSex] = useState<Sex>(profile?.sex ?? 'male');
  const [goal, setGoal] = useState<Goal>(profile?.goal ?? 'lose');
  const [activityFactor, setActivityFactor] = useState<number>(profile?.activityFactor ?? 1.55);
  const [remindersOn, setRemindersOn] = useState(false);
  const [pendingSync, setPendingSync] = useState(() => getPendingSyncCount());
  const networkState = useNetworkState();
  const isOnline = networkState.isConnected !== false && networkState.isInternetReachable !== false;

  useEffect(() => {
    getDailyRemindersEnabled().then(setRemindersOn);
  }, []);

  useFocusEffect(
    useCallback(() => {
      setPendingSync(getPendingSyncCount());
      getDailyRemindersEnabled().then(setRemindersOn);
    }, [])
  );

  const computed = useMemo(() => {
    const w = parseDecimal(weightStr);
    const h = parseDecimal(heightStr);
    const a = parseDecimal(ageStr);
    const t = computeTargets(
      {
        weightKg: Number.isFinite(w) ? w : 75,
        heightCm: Number.isFinite(h) ? h : 175,
        age: Number.isFinite(a) ? a : 26,
        sex,
        goal,
        activityFactor,
      },
      goal === profile?.goal ? profile?.kcalAdjustment ?? 0 : 0
    );
    return { bmr: t.bmr, tdeeVal: t.tdee, target: t.target, macros: t.macros };
  }, [weightStr, heightStr, ageStr, sex, goal, activityFactor, profile?.goal, profile?.kcalAdjustment]);

  const handleSave = () => {
    if (!name.trim()) {
      Alert.alert('Name required', 'Please enter your name.');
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
    // Changing the goal invalidates any adaptive adjustment that was tuned for the old goal.
    const goalChanged = goal !== profile?.goal;
    saveProfile({
      name: name.trim(),
      weightKg,
      heightCm,
      age,
      sex,
      goal,
      activityFactor,
      kcalAdjustment: goalChanged ? 0 : undefined,
      kcalAdjustedOn: goalChanged ? null : undefined,
    });
    Alert.alert('Saved', 'Your local profile and calorie targets have been updated.');
  };

  const handleReset = () => {
    Alert.alert(
      'Reset Local Profile?',
      'This permanently deletes your profile and ALL logged meals, water, weigh-ins and workouts on this device, then returns you to setup.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete everything',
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
    <SafeAreaView edges={['left', 'right']} style={styles.container}>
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

          <Text style={styles.label}>Activity Level</Text>
          <View style={styles.segmentRow}>
            {([
              ['Sedentary', 1.2],
              ['Light', 1.375],
              ['Moderate', 1.55],
              ['Very Active', 1.725],
            ] as Array<[string, number]>).map(([label, value]) => (
              <Pressable
                key={value}
                onPress={() => setActivityFactor(value)}
                style={[styles.segmentBtn, activityFactor === value && styles.segmentActive]}
              >
                <Text style={[styles.segmentText, activityFactor === value && styles.segmentTextActive]}>
                  {label}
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

        {/* 24/7 Reminders Card */}
        <View style={styles.card}>
          <Text style={styles.kicker}>24/7 REMINDERS</Text>
          <Text style={styles.sectionTitle}>Daily Check-In Notifications</Text>
          <Text style={styles.sub}>
            Status: {remindersOn ? 'Scheduled daily at 09:00' : 'Disabled'}
          </Text>
          <View style={styles.row}>
            <Pressable
              onPress={async () => {
                Haptics.selectionAsync().catch(() => {});
                const next = await toggleDailyReminders(true);
                setRemindersOn(next);
                Alert.alert(
                  next ? 'Reminders Enabled' : 'Permission Required',
                  next
                    ? 'Daily check-in reminder scheduled for 09:00.'
                    : 'Enable notification permissions in system settings.'
                );
              }}
              style={[styles.segmentBtn, remindersOn && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, remindersOn && styles.segmentTextActive]}>
                Enable
              </Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                Haptics.selectionAsync().catch(() => {});
                await toggleDailyReminders(false);
                setRemindersOn(false);
              }}
              style={styles.segmentBtn}
            >
              <Text style={styles.segmentText}>Cancel All Reminders</Text>
            </Pressable>
          </View>
        </View>

        {/* Native Haptics Card */}
        <View style={styles.card}>
          <Text style={styles.kicker}>NATIVE HAPTICS</Text>
          <Text style={styles.sectionTitle}>Tactile Feedback Test</Text>
          <View style={styles.row}>
            <Pressable
              onPress={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})}
              style={styles.segmentBtn}
            >
              <Text style={styles.segmentText}>Tap Light</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
              }
              style={styles.segmentBtn}
            >
              <Text style={styles.segmentText}>Tap Success</Text>
            </Pressable>
          </View>
        </View>

        {/* Offline & Serverless Status Card */}
        <View style={styles.card}>
          <Text style={styles.kicker}>OFFLINE & SERVERLESS</Text>
          <Text style={styles.sectionTitle}>Local SQLite Storage</Text>
          <Text style={styles.sub}>
            Network: {isOnline ? 'Online' : 'Offline'} · Local Sync Queue: {pendingSync} item(s)
          </Text>
          <Text style={styles.sub}>
            All biometrics, meals, workouts, plans, and weight logs persist locally in expo-sqlite with zero login required.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 16, gap: 14 },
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
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.slate.primary },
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
