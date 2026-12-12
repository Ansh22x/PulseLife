import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import SegmentedControl from '@react-native-segmented-control/segmented-control';
import { BottomSheetBackdrop, BottomSheetModal, BottomSheetView } from '@gorhom/bottom-sheet';
import { colors, radii } from '@pulselife/ui-tokens';
import { calculatePlates, e1rm, ExerciseItem } from '@pulselife/domain';
import {
  activatePlanLocal,
  deleteSetLocal,
  finishSessionLocal,
  generatePlanLocal,
  getActivePlanLocal,
  getActiveSessionLocal,
  getExerciseHistoryLocal,
  getExercisesLocal,
  getNextPlanDayLocal,
  getPlansLocal,
  LocalPlanRecord,
  LocalWorkoutSession,
  logSetLocal,
  startSessionLocal,
} from '../../lib/sqlite-fitness';
import { cancelScheduledNotification, scheduleRestTimerNotification } from '../../lib/notifications';
import { useProfile } from '../../lib/profile-context';

const NativeSegmentedControl = SegmentedControl as unknown as React.ComponentType<{
  values: string[];
  selectedIndex: number;
  onChange: (event: { nativeEvent: { selectedSegmentIndex: number } }) => void;
}>;

const SUB_TABS = ['Active Session', 'Routines & Plans'];
const MUSCLES = ['all', 'chest', 'back', 'legs', 'shoulders', 'arms', 'core'];
const REST_PRESETS = [60, 90, 120, 180];

export default function WorkoutScreen() {
  const { profile } = useProfile();
  const profileGoal = profile?.goal ?? 'maintain';
  const [subTabIndex, setSubTabIndex] = useState(0);

  // ── M6 Active Session State ──
  const [exercises] = useState<ExerciseItem[]>(() => getExercisesLocal());
  const [muscleFilter, setMuscleFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedExercise, setSelectedExercise] = useState<ExerciseItem>(
    () => getExercisesLocal()[0]
  );
  const [activeSession, setActiveSession] = useState<LocalWorkoutSession | null>(() =>
    getActiveSessionLocal()
  );

  const [weightStr, setWeightStr] = useState('80');
  const [repsStr, setRepsStr] = useState('8');
  const [rpeStr, setRpeStr] = useState('8');
  const [restSeconds, setRestSeconds] = useState(90);
  const [timerLeft, setTimerLeft] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const restNotifIdRef = useRef<string | null>(null);

  // The countdown is derived from an absolute end time, so it stays correct after the app was
  // backgrounded (JS timers are paused in the background and a plain "-1 per second" counter drifts).
  const timerEndRef = useRef<number | null>(null);

  const startRestTimer = useCallback((seconds: number) => {
    const prevId = restNotifIdRef.current;
    restNotifIdRef.current = null;
    if (prevId) cancelScheduledNotification(prevId);
    timerEndRef.current = Date.now() + seconds * 1000;
    setTimerLeft(seconds);
    setTimerRunning(true);
    scheduleRestTimerNotification(seconds).then((id) => {
      restNotifIdRef.current = id;
    });
  }, []);

  const stopRestTimer = useCallback((resetZero: boolean) => {
    const end = timerEndRef.current;
    timerEndRef.current = null;
    setTimerRunning(false);
    setTimerLeft(resetZero || end === null ? 0 : Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    const prevId = restNotifIdRef.current;
    restNotifIdRef.current = null;
    if (prevId) cancelScheduledNotification(prevId);
  }, []);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [summaryModal, setSummaryModal] = useState<{
    totalVolumeKg: number;
    completedSets: number;
    durationMin: number;
  } | null>(null);

  // Plate Calculator Bottom Sheet
  const plateSheetRef = useRef<BottomSheetModal>(null);
  const [plateBarKg, setPlateBarKg] = useState<20 | 15>(20);

  // ── M7 Plans State ──
  const [plans, setPlans] = useState<LocalPlanRecord[]>(() => getPlansLocal(profileGoal));
  const [activePlan, setActivePlan] = useState<LocalPlanRecord>(() => getActivePlanLocal(profileGoal));
  const [planGoalIndex, setPlanGoalIndex] = useState(() => ['lose', 'maintain', 'gain'].indexOf(profileGoal));
  const [planDays, setPlanDays] = useState(4);
  const [planExpIndex, setPlanExpIndex] = useState(1); // intermediate

  useFocusEffect(
    useCallback(() => {
      setActiveSession(getActiveSessionLocal());
      setPlans(getPlansLocal(profileGoal));
      setActivePlan(getActivePlanLocal(profileGoal));
    }, [profileGoal])
  );

  // Rest Timer Countdown
  useEffect(() => {
    if (!timerRunning) return;
    const tick = () => {
      const end = timerEndRef.current;
      if (end === null) return;
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setTimerLeft(left);
      if (left <= 0) {
        timerEndRef.current = null;
        setTimerRunning(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        // App is in the foreground: the timer UI + haptic is enough, so drop the pending notification.
        const prevId = restNotifIdRef.current;
        restNotifIdRef.current = null;
        if (prevId) cancelScheduledNotification(prevId);
      }
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [timerRunning]);

  const filteredExercises = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return exercises.filter((ex) => {
      const mMatch = muscleFilter === 'all' || ex.muscle_group.toLowerCase() === muscleFilter;
      const qMatch = !q || ex.name.toLowerCase().includes(q) || ex.equipment.toLowerCase().includes(q);
      return mMatch && qMatch;
    });
  }, [exercises, muscleFilter, searchTerm]);

  const exerciseHistory = useMemo(
    () => getExerciseHistoryLocal(selectedExercise.id, activeSession?.id),
    [selectedExercise.id, activeSession?.id, activeSession?.sets.length]
  );

  const liveE1rm = useMemo(() => {
    const w = Number(weightStr) || 0;
    const r = Number(repsStr) || 0;
    return e1rm(w, r);
  }, [weightStr, repsStr]);

  const plateBreakdown = useMemo(() => {
    const target = Number(weightStr) || plateBarKg;
    return calculatePlates(target, plateBarKg);
  }, [weightStr, plateBarKg]);

  const handleStartSession = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setActiveSession(startSessionLocal());
  };

  const handleFinishSession = () => {
    if (!activeSession) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    const summary = finishSessionLocal(activeSession.id);
    setActiveSession(null);
    stopRestTimer(true);
    setSummaryModal(summary);
  };

  /** Select an exercise; pre-fill weight/reps from the last session (or the plan's rep target). */
  const selectExercise = (ex: ExerciseItem, plannedReps?: number) => {
    setSelectedExercise(ex);
    const last = getExerciseHistoryLocal(ex.id, activeSession?.id).ghostSets[0];
    if (last) {
      setWeightStr(String(last.weight_kg));
      setRepsStr(String(plannedReps ?? last.reps));
    } else if (plannedReps) {
      setRepsStr(String(plannedReps));
    }
  };

  const handleDeleteSet = (setId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setActiveSession(deleteSetLocal(setId));
  };

  // Next day of the active plan (rotates by completed sessions) and its sets-done progress.
  const nextPlanDay = useMemo(() => getNextPlanDayLocal(activePlan), [activePlan, activeSession]);

  const handleLogSet = () => {
    const w = Number(weightStr.replace(',', '.'));
    const r = Number(repsStr);
    if (!Number.isFinite(w) || w <= 0 || !Number.isInteger(r) || r <= 0) {
      Alert.alert('Invalid Set', 'Enter a positive weight and a whole number of reps.');
      return;
    }
    // Only create the session once the input is known to be valid (no empty sessions on bad input).
    const sess = activeSession ?? startSessionLocal();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const updated = logSetLocal({
      sessionId: sess.id,
      exerciseId: selectedExercise.id,
      exerciseName: selectedExercise.name,
      weightKg: w,
      reps: r,
      rpe: Number(rpeStr.replace(',', '.')) || null,
      restS: restSeconds,
    });
    setActiveSession(updated);
    startRestTimer(restSeconds);
  };

  const handleGeneratePlan = () => {
    const goals: Array<'lose' | 'maintain' | 'gain'> = ['lose', 'maintain', 'gain'];
    const exps: Array<'beginner' | 'intermediate' | 'advanced'> = ['beginner', 'intermediate', 'advanced'];
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    const created = generatePlanLocal({
      goal: goals[planGoalIndex] ?? 'gain',
      days_per_week: planDays,
      experience: exps[planExpIndex] ?? 'intermediate',
    });
    setActivePlan(created);
    setPlans(getPlansLocal(profileGoal));
    Alert.alert('Split Generated', `${created.split} (${created.days_per_week} days) is now active.`);
  };

  const handleActivatePlan = (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    const updated = activatePlanLocal(id, profileGoal);
    setPlans(updated);
    setActivePlan(getActivePlanLocal(profileGoal));
  };

  const currentSetsForSelected = useMemo(
    () => (activeSession?.sets ?? []).filter((s) => s.exercise_id === selectedExercise.id),
    [activeSession, selectedExercise.id]
  );

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.safeArea}>
      <View style={styles.topSegmentWrap}>
        <NativeSegmentedControl
          values={SUB_TABS}
          selectedIndex={subTabIndex}
          onChange={(e) => {
            Haptics.selectionAsync().catch(() => {});
            setSubTabIndex(e.nativeEvent.selectedSegmentIndex);
          }}
        />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* ── SUB-TAB 0: ACTIVE WORKOUT SESSION (M6) ── */}
        {subTabIndex === 0 && (
          <>
            {/* Session Banner */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.kicker}>{activeSession ? 'LIVE SESSION' : 'READY TO TRAIN'}</Text>
                  <Text style={styles.cardTitle}>
                    {activeSession
                      ? `${activeSession.sets.length} Set(s) Logged`
                      : 'Start Workout Session'}
                  </Text>
                </View>
                {activeSession ? (
                  <Pressable onPress={handleFinishSession} style={styles.finishBtn}>
                    <Text style={styles.primaryPillText}>Finish</Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={handleStartSession} style={styles.primaryPill}>
                    <Ionicons name="play" size={14} color={colors.surface} />
                    <Text style={styles.primaryPillText}>Start</Text>
                  </Pressable>
                )}
              </View>
            </View>

            {/* Today's planned workout (next day of the active plan) */}
            {nextPlanDay.day && (
              <View style={styles.card}>
                <Text style={styles.kicker}>
                  UP NEXT · DAY {nextPlanDay.index + 1} OF {activePlan.days.length}
                </Text>
                <Text style={styles.cardTitle}>{nextPlanDay.day.label}</Text>
                <View style={{ gap: 6 }}>
                  {nextPlanDay.day.exercises.map((pe, idx) => {
                    const done = (activeSession?.sets ?? []).filter((x) => x.exercise_id === pe.exercise_id).length;
                    const complete = done >= pe.target_sets;
                    return (
                      <Pressable
                        key={`${pe.exercise_id}_${idx}`}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          const found = exercises.find((item) => item.id === pe.exercise_id);
                          if (found) selectExercise(found, pe.rep_low);
                        }}
                        style={[
                          styles.exerciseRow,
                          selectedExercise.id === pe.exercise_id && styles.exerciseRowActive,
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.exerciseName}>
                            {idx + 1}. {pe.name}
                          </Text>
                          <Text style={styles.exerciseMeta}>
                            {pe.target_sets} × {pe.rep_low}-{pe.rep_high} · {done}/{pe.target_sets} sets done
                          </Text>
                        </View>
                        <Ionicons
                          name={complete ? 'checkmark-circle' : 'ellipse-outline'}
                          size={22}
                          color={complete ? '#10B981' : colors.brand.indigo}
                        />
                      </Pressable>
                    );
                  })}
                </View>
                {!activeSession && (
                  <Text style={styles.exerciseMeta}>Tap Start above, then tap an exercise to log it.</Text>
                )}
              </View>
            )}

            {/* Rest Timer Card */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.kicker}>REST TIMER</Text>
                  <Text style={styles.timerValue}>
                    {Math.floor(timerLeft / 60)}:{String(timerLeft % 60).padStart(2, '0')}
                  </Text>
                </View>
                <View style={styles.rowGap}>
                  <Pressable
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      if (timerRunning) {
                        stopRestTimer(false);
                      } else {
                        startRestTimer(timerLeft > 0 ? timerLeft : restSeconds);
                      }
                    }}
                    style={styles.secondaryPill}
                  >
                    <Text style={styles.secondaryPillText}>{timerRunning ? 'Pause' : 'Start'}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => stopRestTimer(true)}
                    style={styles.secondaryPill}
                  >
                    <Text style={styles.secondaryPillText}>Reset</Text>
                  </Pressable>
                </View>
              </View>
              <View style={styles.rowGap}>
                {REST_PRESETS.map((sec) => (
                  <Pressable
                    key={sec}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setRestSeconds(sec);
                      startRestTimer(sec);
                    }}
                    style={[styles.presetBtn, restSeconds === sec && styles.presetBtnActive]}
                  >
                    <Text style={[styles.presetText, restSeconds === sec && styles.presetTextActive]}>
                      {sec}s
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {/* Selected Exercise Set Logger */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.kicker}>{selectedExercise.muscle_group.toUpperCase()}</Text>
                  <Text style={styles.cardTitle}>{selectedExercise.name}</Text>
                </View>
                <View style={styles.rowGap}>
                  <Pressable
                    onPress={() => plateSheetRef.current?.present()}
                    style={styles.secondaryPill}
                  >
                    <Text style={styles.secondaryPillText}>Plates</Text>
                  </Pressable>
                  <Pressable onPress={() => setHistoryOpen(true)} style={styles.secondaryPill}>
                    <Text style={styles.secondaryPillText}>History</Text>
                  </Pressable>
                </View>
              </View>

              {exerciseHistory.ghostSets[0] && (
                <Text style={styles.ghostText}>
                  Ghost Set 1: {exerciseHistory.ghostSets[0].weight_kg} kg ×{' '}
                  {exerciseHistory.ghostSets[0].reps} (Best e1RM: {exerciseHistory.bestE1rmKg} kg)
                </Text>
              )}

              <View style={styles.rowGap}>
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
                  <Text style={styles.label}>Reps</Text>
                  <TextInput
                    value={repsStr}
                    onChangeText={setRepsStr}
                    keyboardType="number-pad"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>RPE</Text>
                  <TextInput
                    value={rpeStr}
                    onChangeText={setRpeStr}
                    keyboardType="decimal-pad"
                    style={styles.input}
                  />
                </View>
              </View>

              <Text style={styles.e1rmLine}>Estimated 1RM (Epley): {liveE1rm} kg</Text>

              <Pressable onPress={handleLogSet} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Log Set & Start {restSeconds}s Rest</Text>
              </Pressable>

              {currentSetsForSelected.length > 0 && (
                <View style={{ gap: 6, marginTop: 6 }}>
                  {currentSetsForSelected.map((s) => (
                    <View key={s.id} style={styles.loggedSetRow}>
                      <Text style={styles.loggedSetText}>
                        Set {s.set_index}: {s.weight_kg} kg × {s.reps} {s.rpe ? `@ RPE ${s.rpe}` : ''}
                      </Text>
                      <Text style={styles.loggedSetE1rm}>e1RM {s.e1rm_kg} kg</Text>
                      <Pressable onPress={() => handleDeleteSet(s.id)} hitSlop={10} accessibilityLabel="Delete set">
                        <Ionicons name="close-circle" size={20} color={colors.slate.secondary} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Exercise Library Picker */}
            <View style={styles.card}>
              <Text style={styles.kicker}>EXERCISE LIBRARY ({exercises.length})</Text>
              <TextInput
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholder="Search exercise..."
                style={styles.input}
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.rowGap}>
                  {MUSCLES.map((m) => (
                    <Pressable
                      key={m}
                      onPress={() => setMuscleFilter(m)}
                      style={[styles.filterPill, muscleFilter === m && styles.presetBtnActive]}
                    >
                      <Text style={[styles.presetText, muscleFilter === m && styles.presetTextActive]}>
                        {m.toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
              <View style={{ gap: 6 }}>
                {filteredExercises.map((ex) => (
                  <Pressable
                    key={ex.id}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      selectExercise(ex);
                    }}
                    style={[
                      styles.exerciseRow,
                      selectedExercise.id === ex.id && styles.exerciseRowActive,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.exerciseName}>{ex.name}</Text>
                      <Text style={styles.exerciseMeta}>
                        {ex.muscle_group} · {ex.equipment} {ex.is_compound ? '· Compound' : ''}
                      </Text>
                    </View>
                    {selectedExercise.id === ex.id && (
                      <Ionicons name="checkmark-circle" size={20} color={colors.brand.indigo} />
                    )}
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        )}

        {/* ── SUB-TAB 1: ROUTINES & PLANS (M7) ── */}
        {subTabIndex === 1 && (
          <>
            <View style={styles.card}>
              <Text style={styles.kicker}>ACTIVE SPLIT</Text>
              <Text style={styles.cardTitle}>{activePlan.split}</Text>
              <Text style={styles.exerciseMeta}>
                {activePlan.days_per_week} Days / Week · Goal: {activePlan.goal.toUpperCase()}
              </Text>
              <View style={styles.volumeWrap}>
                {Object.entries(activePlan.weekly_volume).map(([muscle, sets]) => (
                  <View key={muscle} style={styles.volChip}>
                    <Text style={styles.volChipText}>
                      {muscle}: {sets} sets
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Structured Training Days */}
            {activePlan.days.map((day) => (
              <View key={day.day_index} style={styles.card}>
                <Text style={styles.kicker}>DAY {day.day_index}</Text>
                <Text style={styles.cardTitle}>{day.label}</Text>
                <View style={{ gap: 6 }}>
                  {day.exercises.map((ex, idx) => (
                    <Pressable
                      key={`${day.day_index}_${ex.exercise_id}_${idx}`}
                      onPress={() => {
                        const found = exercises.find((item) => item.id === ex.exercise_id);
                        if (found) selectExercise(found, ex.rep_low);
                        setSubTabIndex(0);
                      }}
                      style={styles.exerciseRow}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.exerciseName}>
                          {idx + 1}. {ex.name}
                        </Text>
                        <Text style={styles.exerciseMeta}>
                          {ex.target_sets} × {ex.rep_low}-{ex.rep_high} {ex.is_compound ? '· Compound' : ''}
                        </Text>
                      </View>
                      <Ionicons name="arrow-forward-circle" size={20} color={colors.brand.indigo} />
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}

            {/* AI / Deterministic Split Generator */}
            <View style={styles.card}>
              <Text style={styles.kicker}>SPLIT GENERATOR</Text>
              <Text style={styles.label}>Goal</Text>
              <NativeSegmentedControl
                values={['Lose', 'Maintain', 'Gain']}
                selectedIndex={planGoalIndex}
                onChange={(e) => setPlanGoalIndex(e.nativeEvent.selectedSegmentIndex)}
              />
              <Text style={styles.label}>Days per Week</Text>
              <View style={styles.rowGap}>
                {[2, 3, 4, 5, 6].map((d) => (
                  <Pressable
                    key={d}
                    onPress={() => setPlanDays(d)}
                    style={[styles.presetBtn, planDays === d && styles.presetBtnActive]}
                  >
                    <Text style={[styles.presetText, planDays === d && styles.presetTextActive]}>
                      {d}d
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.label}>Experience</Text>
              <NativeSegmentedControl
                values={['Beginner', 'Intermediate', 'Advanced']}
                selectedIndex={planExpIndex}
                onChange={(e) => setPlanExpIndex(e.nativeEvent.selectedSegmentIndex)}
              />
              <Pressable onPress={handleGeneratePlan} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Generate & Activate Split</Text>
              </Pressable>
            </View>

            {/* Saved Plans */}
            <View style={styles.card}>
              <Text style={styles.kicker}>SAVED PLANS ({plans.length})</Text>
              {plans.map((p) => (
                <View key={p.id} style={styles.loggedSetRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.exerciseName}>{p.split}</Text>
                    <Text style={styles.exerciseMeta}>
                      {p.days_per_week}d · {p.goal}
                    </Text>
                  </View>
                  {p.is_active ? (
                    <Text style={styles.activeBadge}>ACTIVE</Text>
                  ) : (
                    <Pressable onPress={() => handleActivatePlan(p.id)} style={styles.secondaryPill}>
                      <Text style={styles.secondaryPillText}>Activate</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {/* Bottom Sheet Plate Calculator */}
      <BottomSheetModal
        ref={plateSheetRef}
        snapPoints={['45%']}
        backdropComponent={(props) => (
          <BottomSheetBackdrop {...props} disappearsOnIndex={-1} appearsOnIndex={0} />
        )}
      >
        <BottomSheetView style={styles.sheetContent}>
          <Text style={styles.cardTitle}>Plate Calculator ({weightStr || 0} kg)</Text>
          <View style={styles.rowGap}>
            {([20, 15] as const).map((bar) => (
              <Pressable
                key={bar}
                onPress={() => setPlateBarKg(bar)}
                style={[styles.presetBtn, plateBarKg === bar && styles.presetBtnActive]}
              >
                <Text style={[styles.presetText, plateBarKg === bar && styles.presetTextActive]}>
                  {bar} kg Bar
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.e1rmLine}>Per Side Plates:</Text>
          {plateBreakdown.platesPerSide.length === 0 ? (
            <Text style={styles.exerciseMeta}>Bar weight only ({plateBarKg} kg)</Text>
          ) : (
            <View style={styles.volumeWrap}>
              {Array.from(
                plateBreakdown.platesPerSide.reduce((acc, w) => {
                  acc.set(w, (acc.get(w) ?? 0) + 1);
                  return acc;
                }, new Map<number, number>())
              ).map(([plateKg, count]) => (
                <View key={plateKg} style={styles.volChip}>
                  <Text style={styles.volChipText}>
                    {count} × {plateKg} kg
                  </Text>
                </View>
              ))}
            </View>
          )}
          <Text style={styles.exerciseMeta}>
            Total Loaded: {plateBreakdown.actualTotalKg} kg (Remainder: {plateBreakdown.remainderKg} kg)
          </Text>
        </BottomSheetView>
      </BottomSheetModal>

      {/* Exercise History Modal */}
      <Modal
        visible={historyOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setHistoryOpen(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>{selectedExercise.name} History</Text>
            <Pressable onPress={() => setHistoryOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
            {exerciseHistory.history.length === 0 ? (
              <Text style={styles.exerciseMeta}>No sets logged yet for this exercise.</Text>
            ) : (
              exerciseHistory.history.map((s) => (
                <View key={s.id} style={styles.loggedSetRow}>
                  <Text style={styles.loggedSetText}>
                    {s.weight_kg} kg × {s.reps}
                  </Text>
                  <Text style={styles.loggedSetE1rm}>e1RM {s.e1rm_kg} kg</Text>
                </View>
              ))
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Session Summary Modal */}
      <Modal visible={Boolean(summaryModal)} transparent animationType="fade">
        <View style={styles.summaryOverlay}>
          <View style={styles.summaryCard}>
            <Text style={styles.cardTitle}>Workout Completed!</Text>
            <Text style={styles.exerciseMeta}>
              Volume: {summaryModal?.totalVolumeKg ?? 0} kg · Sets: {summaryModal?.completedSets ?? 0} · Duration:{' '}
              {summaryModal?.durationMin ?? 1} min
            </Text>
            <Pressable onPress={() => setSummaryModal(null)} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  topSegmentWrap: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 32 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowGap: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  kicker: { fontSize: 10, fontWeight: '800', color: colors.brand.indigo, letterSpacing: 0.6 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: colors.slate.primary },
  timerValue: { fontSize: 28, fontWeight: '800', color: colors.slate.primary },
  primaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.brand.indigo,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
  },
  finishBtn: { backgroundColor: colors.accent.coral, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  primaryPillText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  secondaryPill: { backgroundColor: colors.surfaceSubtle, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  secondaryPillText: { color: colors.slate.primary, fontSize: 12, fontWeight: '700' },
  presetBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.surfaceSubtle, alignItems: 'center' },
  filterPill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: colors.surfaceSubtle },
  presetBtnActive: { backgroundColor: colors.brand.indigo },
  presetText: { fontSize: 11, fontWeight: '800', color: colors.slate.primary },
  presetTextActive: { color: colors.surface },
  label: { fontSize: 11, fontWeight: '700', color: colors.slate.secondary, marginBottom: 4 },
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
  ghostText: { fontSize: 12, fontWeight: '700', color: colors.brand.indigo },
  e1rmLine: { fontSize: 12, fontWeight: '800', color: colors.slate.primary },
  primaryBtn: { backgroundColor: colors.brand.indigo, borderRadius: radii.button, paddingVertical: 13, alignItems: 'center' },
  primaryBtnText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
  loggedSetRow: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 12,
    padding: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  loggedSetText: { fontSize: 13, fontWeight: '700', color: colors.slate.primary },
  loggedSetE1rm: { fontSize: 12, fontWeight: '800', color: colors.brand.indigo },
  exerciseRow: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 12,
    padding: 11,
    flexDirection: 'row',
    alignItems: 'center',
  },
  exerciseRowActive: { backgroundColor: colors.macro.caloriesBg, borderWidth: 1.5, borderColor: colors.brand.indigo },
  exerciseName: { fontSize: 13, fontWeight: '700', color: colors.slate.primary },
  exerciseMeta: { fontSize: 11, fontWeight: '600', color: colors.slate.secondary, marginTop: 2 },
  volumeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  volChip: { backgroundColor: colors.macro.caloriesBg, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  volChipText: { fontSize: 11, fontWeight: '800', color: colors.brand.indigo },
  activeBadge: { fontSize: 10, fontWeight: '800', color: colors.brand.indigo },
  sheetContent: { padding: 20, gap: 12 },
  modalContainer: { flex: 1, backgroundColor: colors.surface },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  summaryOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 24,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 24,
    gap: 14,
  },
});
