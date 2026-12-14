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
import {
  calculatePlates,
  DerivedRoutine,
  deriveRoutineFromSession,
  e1rm,
  searchExercises,
} from '@pulselife/domain';
import {
  activatePlanLocal,
  createCustomExerciseLocal,
  createRoutineLocal,
  deleteRoutineLocal,
  deleteSetLocal,
  duplicateRoutineLocal,
  finishSessionLocal,
  generatePlanLocal,
  getActivePlanLocal,
  getActiveSessionLocal,
  getExerciseHistoryLocal,
  getExercisesLocal,
  getPlansLocal,
  listRoutinesLocal,
  LocalExerciseItem,
  LocalPlanRecord,
  LocalWorkoutRoutine,
  LocalWorkoutSession,
  logSetLocal,
  pinRoutineLocal,
  RoutineExerciseInput,
  startSessionFromRoutineLocal,
  startSessionLocal,
  updateRoutineLocal,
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

  // ── M6 Active Session State (Search-first: never auto-select) ──
  const [exercises, setExercises] = useState<LocalExerciseItem[]>(() => getExercisesLocal());
  const [muscleFilter, setMuscleFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedExercise, setSelectedExercise] = useState<LocalExerciseItem | null>(null);
  const [activeSession, setActiveSession] = useState<LocalWorkoutSession | null>(() =>
    getActiveSessionLocal()
  );
  const [routines, setRoutines] = useState<LocalWorkoutRoutine[]>(() => listRoutinesLocal());

  // Custom Exercise Modal
  const [customExModalOpen, setCustomExModalOpen] = useState(false);
  const [customExName, setCustomExName] = useState('');
  const [customExMuscle, setCustomExMuscle] = useState('chest');
  const [customExEquip, setCustomExEquip] = useState('dumbbell');

  // Routine Picker & Editor Modals
  const [routinePickerOpen, setRoutinePickerOpen] = useState(false);
  const [routineEditorOpen, setRoutineEditorOpen] = useState(false);
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [routineDraftName, setRoutineDraftName] = useState('');
  const [routineDraftExercises, setRoutineDraftExercises] = useState<RoutineExerciseInput[]>([]);
  const [routineExSearch, setRoutineExSearch] = useState('');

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
    derived: DerivedRoutine;
    sourceRoutineId: string | null;
  } | null>(null);
  const [routineSaveName, setRoutineSaveName] = useState('');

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
      setExercises(getExercisesLocal());
      setActiveSession(getActiveSessionLocal());
      setRoutines(listRoutinesLocal());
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

  const filteredExercises = useMemo(
    () => searchExercises(exercises, searchTerm, muscleFilter),
    [exercises, muscleFilter, searchTerm]
  );

  const exerciseHistory = useMemo(
    () =>
      selectedExercise
        ? getExerciseHistoryLocal(selectedExercise.id, activeSession?.id)
        : { ghostSets: [], bestE1rmKg: 0, history: [] },
    [selectedExercise, activeSession?.id, activeSession?.sets.length]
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

  const activeRoutine = useMemo(() => {
    if (!activeSession?.routine_id) return null;
    return routines.find((r) => r.id === activeSession.routine_id) ?? null;
  }, [activeSession?.routine_id, routines]);

  const handleStartSession = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setActiveSession(startSessionLocal());
  };

  const handleStartRoutine = (routine: LocalWorkoutRoutine) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const sess = startSessionFromRoutineLocal(routine.id);
    setActiveSession(sess);
    setRoutines(listRoutinesLocal());
    if (routine.exercises[0]) {
      const first = routine.exercises[0];
      const found = exercises.find((e) => e.id === first.exercise_id);
      if (found) {
        selectExercise(found, first.rep_min, first.suggested_weight_kg);
      }
    }
    setRoutinePickerOpen(false);
    setSubTabIndex(0);
  };

  const handleFinishSession = () => {
    if (!activeSession) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    const setsSnapshot = [...activeSession.sets];
    const sourceRoutineId = activeSession.routine_id;
    const summary = finishSessionLocal(activeSession.id);
    setActiveSession(null);
    stopRestTimer(true);
    if (summary.completedSets > 0) {
      const muscleMap: Record<string, string> = {};
      for (const ex of exercises) muscleMap[ex.id] = ex.muscle_group;
      const derived = deriveRoutineFromSession(setsSnapshot, muscleMap);
      setRoutineSaveName(derived.defaultName);
      setSummaryModal({ ...summary, derived, sourceRoutineId });
    }
  };

  /** Select an exercise; pre-fill weight/reps from the last session (or routine target). */
  const selectExercise = (
    ex: LocalExerciseItem,
    plannedReps?: number,
    suggestedWeightKg?: number
  ) => {
    setSelectedExercise(ex);
    const last = getExerciseHistoryLocal(ex.id, activeSession?.id).ghostSets[0];
    if (last) {
      setWeightStr(String(last.weight_kg));
      setRepsStr(String(plannedReps ?? last.reps));
    } else {
      if (suggestedWeightKg && suggestedWeightKg > 0) {
        setWeightStr(String(suggestedWeightKg));
      }
      if (plannedReps) {
        setRepsStr(String(plannedReps));
      }
    }
  };

  const handleDeleteSet = (setId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setActiveSession(deleteSetLocal(setId));
  };

  const handleLogSet = () => {
    if (!selectedExercise) {
      Alert.alert('Select Exercise', 'Search and pick an exercise before logging a set.');
      return;
    }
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
    () =>
      selectedExercise
        ? (activeSession?.sets ?? []).filter((s) => s.exercise_id === selectedExercise.id)
        : [],
    [activeSession, selectedExercise]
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
                <View style={{ flex: 1 }}>
                  <Text style={styles.kicker}>{activeSession ? 'LIVE SESSION' : 'READY TO TRAIN'}</Text>
                  <Text style={styles.cardTitle}>
                    {activeSession
                      ? `${activeSession.sets.length} Set(s) Logged`
                      : 'Start Workout Session'}
                  </Text>
                </View>
                <View style={styles.rowGap}>
                  {routines.length > 0 && (
                    <Pressable
                      onPress={() => setRoutinePickerOpen(true)}
                      style={styles.secondaryPill}
                    >
                      <Text style={styles.secondaryPillText}>Start from routine</Text>
                    </Pressable>
                  )}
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
            </View>

            {/* Queued exercises when started from a routine */}
            {activeRoutine && (
              <View style={styles.card}>
                <Text style={styles.kicker}>ROUTINE QUEUE · {activeRoutine.name.toUpperCase()}</Text>
                <View style={{ gap: 6 }}>
                  {activeRoutine.exercises.map((re, idx) => {
                    const done = (activeSession?.sets ?? []).filter(
                      (x) => x.exercise_id === re.exercise_id
                    ).length;
                    const complete = done >= re.target_sets;
                    return (
                      <Pressable
                        key={`${re.id}_${idx}`}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          const found = exercises.find((item) => item.id === re.exercise_id) ?? {
                            id: re.exercise_id,
                            name: re.exercise_name,
                            muscle_group: 'other',
                            is_compound: false,
                            equipment: 'other',
                          };
                          selectExercise(found, re.rep_min, re.suggested_weight_kg);
                        }}
                        style={[
                          styles.exerciseRow,
                          selectedExercise?.id === re.exercise_id && styles.exerciseRowActive,
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.exerciseName}>
                            {idx + 1}. {re.exercise_name}
                          </Text>
                          <Text style={styles.exerciseMeta}>
                            {re.target_sets} × {re.rep_min}
                            {re.rep_max !== re.rep_min ? `-${re.rep_max}` : ''} reps
                            {re.suggested_weight_kg > 0 ? ` · ${re.suggested_weight_kg} kg` : ''} ·{' '}
                            {done}/{re.target_sets} done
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
              </View>
            )}

            {/* Search-First Exercise Picker */}
            <View style={styles.card}>
              <Text style={styles.kicker}>SEARCH EXERCISES</Text>
              <TextInput
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholder="Search (e.g. bench, ohp, rdl, lat pulldown)..."
                style={styles.input}
                autoCorrect={false}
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
                {filteredExercises.length === 0 ? (
                  <View style={{ gap: 8, paddingVertical: 8 }}>
                    <Text style={styles.exerciseMeta}>
                      No exercises matched "{searchTerm.trim()}".
                    </Text>
                    <Pressable
                      onPress={() => {
                        setCustomExName(searchTerm.trim());
                        setCustomExMuscle(muscleFilter === 'all' ? 'chest' : muscleFilter);
                        setCustomExEquip('dumbbell');
                        setCustomExModalOpen(true);
                      }}
                      style={styles.primaryPill}
                    >
                      <Ionicons name="add" size={16} color={colors.surface} />
                      <Text style={styles.primaryPillText}>Add custom exercise</Text>
                    </Pressable>
                  </View>
                ) : (
                  filteredExercises.slice(0, searchTerm.trim() ? 30 : 12).map((ex) => (
                    <Pressable
                      key={ex.id}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        selectExercise(ex);
                      }}
                      style={[
                        styles.exerciseRow,
                        selectedExercise?.id === ex.id && styles.exerciseRowActive,
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.exerciseName}>
                          {ex.name}
                          {ex.is_custom ? ' (Custom)' : ''}
                        </Text>
                        <Text style={styles.exerciseMeta}>
                          {ex.muscle_group} · {ex.equipment} {ex.is_compound ? '· Compound' : ''}
                        </Text>
                      </View>
                      {selectedExercise?.id === ex.id && (
                        <Ionicons name="checkmark-circle" size={20} color={colors.brand.indigo} />
                      )}
                    </Pressable>
                  ))
                )}
              </View>
            </View>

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

            {/* Selected Exercise Set Logger or Empty State */}
            {!selectedExercise ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Search an exercise to start</Text>
                <Text style={styles.exerciseMeta}>
                  Pick an exercise above (or start from a saved routine) to log weight, reps, RPE,
                  and rest time.
                </Text>
              </View>
            ) : (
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
            )}
          </>
        )}

        {/* ── SUB-TAB 1: ROUTINES & PLANS (M7) ── */}
        {subTabIndex === 1 && (
          <>
            {/* My Routines */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.kicker}>MY ROUTINES</Text>
                  <Text style={styles.cardTitle}>Saved Routines ({routines.length})</Text>
                </View>
                <Pressable
                  onPress={() => {
                    setEditingRoutineId(null);
                    setRoutineDraftName('');
                    setRoutineDraftExercises([]);
                    setRoutineExSearch('');
                    setRoutineEditorOpen(true);
                  }}
                  style={styles.primaryPill}
                >
                  <Ionicons name="add" size={16} color={colors.surface} />
                  <Text style={styles.primaryPillText}>New Routine</Text>
                </Pressable>
              </View>

              {routines.length === 0 ? (
                <Text style={styles.exerciseMeta}>
                  No saved routines yet. Create one from scratch or finish a workout to save it as a
                  routine.
                </Text>
              ) : (
                <View style={{ gap: 10 }}>
                  {routines.map((rt) => (
                    <View key={rt.id} style={styles.routineCard}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.exerciseName}>
                            {rt.pinned ? '★ ' : ''}
                            {rt.name}
                          </Text>
                          <Text style={styles.exerciseMeta}>
                            {rt.exercises.length} exercise(s)
                            {rt.last_used_at
                              ? ` · Last used ${rt.last_used_at.slice(0, 10)}`
                              : ' · Never used'}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => {
                            pinRoutineLocal(rt.pinned ? null : rt.id);
                            setRoutines(listRoutinesLocal());
                          }}
                          style={styles.secondaryPill}
                        >
                          <Text style={styles.secondaryPillText}>
                            {rt.pinned ? 'Unpin' : 'Pin'}
                          </Text>
                        </Pressable>
                      </View>
                      {rt.exercises.slice(0, 4).map((re) => (
                        <Text key={re.id} style={styles.exerciseMeta}>
                          • {re.exercise_name} ({re.target_sets}×{re.rep_min}
                          {re.rep_max !== re.rep_min ? `-${re.rep_max}` : ''}
                          {re.suggested_weight_kg > 0 ? ` @ ${re.suggested_weight_kg}kg` : ''})
                        </Text>
                      ))}
                      <View style={styles.rowGap}>
                        <Pressable
                          onPress={() => handleStartRoutine(rt)}
                          style={[styles.primaryPill, { flex: 1, justifyContent: 'center' }]}
                        >
                          <Ionicons name="play" size={14} color={colors.surface} />
                          <Text style={styles.primaryPillText}>Start routine</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            setEditingRoutineId(rt.id);
                            setRoutineDraftName(rt.name);
                            setRoutineDraftExercises(
                              rt.exercises.map((e) => ({
                                exerciseId: e.exercise_id,
                                exerciseName: e.exercise_name,
                                targetSets: e.target_sets,
                                repMin: e.rep_min,
                                repMax: e.rep_max,
                                suggestedWeightKg: e.suggested_weight_kg,
                              }))
                            );
                            setRoutineExSearch('');
                            setRoutineEditorOpen(true);
                          }}
                          style={styles.secondaryPill}
                        >
                          <Text style={styles.secondaryPillText}>Edit</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            duplicateRoutineLocal(rt.id);
                            setRoutines(listRoutinesLocal());
                          }}
                          style={styles.secondaryPill}
                        >
                          <Text style={styles.secondaryPillText}>Duplicate</Text>
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            Alert.alert(
                              'Delete Routine?',
                              `Delete "${rt.name}"? Your past workout history will not be affected.`,
                              [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Delete',
                                  style: 'destructive',
                                  onPress: () => {
                                    deleteRoutineLocal(rt.id);
                                    setRoutines(listRoutinesLocal());
                                  },
                                },
                              ]
                            )
                          }
                          style={styles.secondaryPill}
                        >
                          <Text style={[styles.secondaryPillText, { color: '#EF4444' }]}>
                            Delete
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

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
            <Text style={styles.cardTitle}>{selectedExercise?.name ?? 'Exercise'} History</Text>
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

      {/* Session Saved + Save as Routine Modal */}
      <Modal visible={Boolean(summaryModal)} transparent animationType="fade">
        <View style={styles.summaryOverlay}>
          <View style={styles.summaryCard}>
            <Text style={styles.kicker}>SESSION SAVED</Text>
            <Text style={styles.cardTitle}>Workout Completed!</Text>
            <Text style={styles.exerciseMeta}>
              Volume: {summaryModal?.totalVolumeKg ?? 0} kg · Sets: {summaryModal?.completedSets ?? 0} · Duration:{' '}
              {summaryModal?.durationMin ?? 1} min
            </Text>

            {summaryModal && summaryModal.derived.exercises.length > 0 && (
              <View style={{ gap: 8, marginTop: 4 }}>
                <Text style={styles.label}>Save as routine</Text>
                <TextInput
                  value={routineSaveName}
                  onChangeText={setRoutineSaveName}
                  placeholder="Routine name"
                  style={styles.input}
                />
                <View style={{ gap: 4 }}>
                  {summaryModal.derived.exercises.map((de) => (
                    <Text key={de.exerciseId} style={styles.exerciseMeta}>
                      • {de.exerciseName}: {de.targetSets} × {de.repMin}
                      {de.repMax !== de.repMin ? `-${de.repMax}` : ''}
                      {de.suggestedWeightKg > 0 ? ` @ ${de.suggestedWeightKg} kg` : ''}
                    </Text>
                  ))}
                </View>
                <View style={styles.rowGap}>
                  <Pressable
                    onPress={() => {
                      createRoutineLocal({
                        name: routineSaveName.trim() || summaryModal.derived.defaultName,
                        exercises: summaryModal.derived.exercises,
                        lastUsedAt: new Date().toISOString(),
                      });
                      setRoutines(listRoutinesLocal());
                      setSummaryModal(null);
                    }}
                    style={[styles.primaryBtn, { flex: 1 }]}
                  >
                    <Text style={styles.primaryBtnText}>Save routine</Text>
                  </Pressable>
                  {summaryModal.sourceRoutineId && (
                    <Pressable
                      onPress={() => {
                        updateRoutineLocal(summaryModal.sourceRoutineId!, {
                          exercises: summaryModal.derived.exercises,
                        });
                        setRoutines(listRoutinesLocal());
                        setSummaryModal(null);
                      }}
                      style={[styles.secondaryPill, { paddingVertical: 14 }]}
                    >
                      <Text style={styles.secondaryPillText}>Update routine</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            )}

            <Pressable onPress={() => setSummaryModal(null)} style={styles.secondaryPill}>
              <Text style={styles.secondaryPillText}>Skip</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Add Custom Exercise Modal */}
      <Modal
        visible={customExModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setCustomExModalOpen(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>Add Custom Exercise</Text>
            <Pressable onPress={() => setCustomExModalOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            <Text style={styles.label}>Exercise name</Text>
            <TextInput
              value={customExName}
              onChangeText={setCustomExName}
              placeholder="e.g. Zercher Squat"
              style={styles.input}
            />
            <Text style={styles.label}>Muscle group</Text>
            <View style={styles.volumeWrap}>
              {MUSCLES.filter((m) => m !== 'all').map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setCustomExMuscle(m)}
                  style={[styles.filterPill, customExMuscle === m && styles.presetBtnActive]}
                >
                  <Text style={[styles.presetText, customExMuscle === m && styles.presetTextActive]}>
                    {m.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Equipment</Text>
            <View style={styles.volumeWrap}>
              {['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell'].map((eq) => (
                <Pressable
                  key={eq}
                  onPress={() => setCustomExEquip(eq)}
                  style={[styles.filterPill, customExEquip === eq && styles.presetBtnActive]}
                >
                  <Text style={[styles.presetText, customExEquip === eq && styles.presetTextActive]}>
                    {eq.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              onPress={() => {
                if (!customExName.trim()) {
                  Alert.alert('Required', 'Enter an exercise name.');
                  return;
                }
                const created = createCustomExerciseLocal({
                  name: customExName,
                  muscleGroup: customExMuscle,
                  equipment: customExEquip,
                });
                setExercises(getExercisesLocal());
                selectExercise(created);
                setCustomExModalOpen(false);
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Save Custom Exercise</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Start From Routine Picker Modal */}
      <Modal
        visible={routinePickerOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setRoutinePickerOpen(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>Start From Routine</Text>
            <Pressable onPress={() => setRoutinePickerOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
            {routines.map((rt) => (
              <Pressable
                key={rt.id}
                onPress={() => handleStartRoutine(rt)}
                style={styles.routineCard}
              >
                <Text style={styles.exerciseName}>
                  {rt.pinned ? '★ ' : ''}
                  {rt.name}
                </Text>
                <Text style={styles.exerciseMeta}>
                  {rt.exercises.length} exercise(s) ·{' '}
                  {rt.exercises.map((e) => e.exercise_name).join(', ')}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Create / Edit Routine Modal */}
      <Modal
        visible={routineEditorOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setRoutineEditorOpen(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>
              {editingRoutineId ? 'Edit Routine' : 'New Routine'}
            </Text>
            <Pressable onPress={() => setRoutineEditorOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            <Text style={styles.label}>Routine name</Text>
            <TextInput
              value={routineDraftName}
              onChangeText={setRoutineDraftName}
              placeholder="e.g. Upper Push"
              style={styles.input}
            />
            <Text style={styles.kicker}>EXERCISES ({routineDraftExercises.length})</Text>
            {routineDraftExercises.map((re, idx) => (
              <View key={`${re.exerciseId}_${idx}`} style={styles.routineCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.exerciseName}>
                    {idx + 1}. {re.exerciseName}
                  </Text>
                  <View style={styles.rowGap}>
                    {idx > 0 && (
                      <Pressable
                        onPress={() => {
                          const next = [...routineDraftExercises];
                          [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                          setRoutineDraftExercises(next);
                        }}
                      >
                        <Ionicons name="arrow-up" size={18} color={colors.slate.primary} />
                      </Pressable>
                    )}
                    {idx < routineDraftExercises.length - 1 && (
                      <Pressable
                        onPress={() => {
                          const next = [...routineDraftExercises];
                          [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                          setRoutineDraftExercises(next);
                        }}
                      >
                        <Ionicons name="arrow-down" size={18} color={colors.slate.primary} />
                      </Pressable>
                    )}
                    <Pressable
                      onPress={() =>
                        setRoutineDraftExercises(routineDraftExercises.filter((_, i) => i !== idx))
                      }
                    >
                      <Ionicons name="trash-outline" size={18} color="#EF4444" />
                    </Pressable>
                  </View>
                </View>
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.exerciseMeta}>Sets</Text>
                    <TextInput
                      value={String(re.targetSets)}
                      keyboardType="number-pad"
                      style={styles.input}
                      onChangeText={(v) => {
                        const next = [...routineDraftExercises];
                        next[idx] = { ...re, targetSets: Math.max(1, Number(v) || 1) };
                        setRoutineDraftExercises(next);
                      }}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.exerciseMeta}>Min Reps</Text>
                    <TextInput
                      value={String(re.repMin)}
                      keyboardType="number-pad"
                      style={styles.input}
                      onChangeText={(v) => {
                        const next = [...routineDraftExercises];
                        next[idx] = { ...re, repMin: Math.max(1, Number(v) || 1) };
                        setRoutineDraftExercises(next);
                      }}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.exerciseMeta}>Max Reps</Text>
                    <TextInput
                      value={String(re.repMax)}
                      keyboardType="number-pad"
                      style={styles.input}
                      onChangeText={(v) => {
                        const next = [...routineDraftExercises];
                        next[idx] = { ...re, repMax: Math.max(1, Number(v) || 1) };
                        setRoutineDraftExercises(next);
                      }}
                    />
                  </View>
                </View>
              </View>
            ))}

            <Text style={styles.kicker}>ADD EXERCISE</Text>
            <TextInput
              value={routineExSearch}
              onChangeText={setRoutineExSearch}
              placeholder="Search exercise to add..."
              style={styles.input}
            />
            {searchExercises(exercises, routineExSearch, 'all')
              .slice(0, 8)
              .map((ex) => (
                <Pressable
                  key={ex.id}
                  onPress={() =>
                    setRoutineDraftExercises([
                      ...routineDraftExercises,
                      {
                        exerciseId: ex.id,
                        exerciseName: ex.name,
                        targetSets: 3,
                        repMin: 8,
                        repMax: 12,
                        suggestedWeightKg: 0,
                      },
                    ])
                  }
                  style={styles.exerciseRow}
                >
                  <Text style={styles.exerciseName}>{ex.name}</Text>
                  <Ionicons name="add-circle" size={20} color={colors.brand.indigo} />
                </Pressable>
              ))}

            <Pressable
              onPress={() => {
                if (routineDraftExercises.length === 0) {
                  Alert.alert('Add Exercise', 'Add at least one exercise to save the routine.');
                  return;
                }
                if (editingRoutineId) {
                  updateRoutineLocal(editingRoutineId, {
                    name: routineDraftName.trim() || 'Workout',
                    exercises: routineDraftExercises,
                  });
                } else {
                  createRoutineLocal({
                    name: routineDraftName.trim() || 'Workout',
                    exercises: routineDraftExercises,
                  });
                }
                setRoutines(listRoutinesLocal());
                setRoutineEditorOpen(false);
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Save Routine</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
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
  routineCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 14,
    padding: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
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
