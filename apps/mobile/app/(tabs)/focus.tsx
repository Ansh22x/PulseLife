import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import SegmentedControl from '@react-native-segmented-control/segmented-control';
import { colors, radii } from '@pulselife/ui-tokens';
import {
  buildPomodoroCycle,
  computeSessionElapsedSeconds,
  computeSessionRemainingSeconds,
  FocusSessionRecord,
  FocusStatsSummary,
  PomodoroPlanStep,
  StudySubjectRecord,
} from '@pulselife/domain';
import { getTodayDateStr } from '../../lib/date';
import {
  cancelScheduledNotification,
  restoreAppRemindersAfterFocus,
  scheduleFocusEndNotification,
  suppressAppRemindersForFocus,
} from '../../lib/notifications';
import {
  addManualFocusSessionLocal,
  createStudySubjectLocal,
  deleteFocusSessionLocal,
  finishFocusSessionLocal,
  FocusSettingsRecord,
  getActiveOrPausedFocusSessionLocal,
  getFocusSettingsLocal,
  getFocusStatsLocal,
  listFocusSessionsLocal,
  listStudySubjectsLocal,
  pauseFocusSessionLocal,
  resumeFocusSessionLocal,
  saveFocusSettingsLocal,
  startFocusSessionLocal,
  updateFocusSessionLocal,
  updateStudySubjectLocal,
} from '../../lib/sqlite-focus';
import {
  disableFocusDnd,
  enableFocusDnd,
  getInterruptionCapabilities,
  getIosFocusFilterActive,
  InterruptionCapabilities,
  openPolicyAccessSettings,
  openSystemModeSettings,
} from '../../modules/pulselife-interruption/src';

const NativeSegmentedControl = SegmentedControl as unknown as React.ComponentType<{
  values: string[];
  selectedIndex: number;
  onChange: (event: { nativeEvent: { selectedSegmentIndex: number } }) => void;
}>;

const SUB_TABS = ['Focus', 'Study', 'Stats'];
const PRESET_MINUTES = [15, 25, 45, 60];
const SUBJECT_COLORS = ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6'];
const KEEP_AWAKE_TAG = 'pulselife-focus-timer';

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function FocusScreen() {
  const [subTabIndex, setSubTabIndex] = useState(0);
  const [settings, setSettings] = useState<FocusSettingsRecord>(() => getFocusSettingsLocal());
  const [subjects, setSubjects] = useState<StudySubjectRecord[]>(() => listStudySubjectsLocal(false));
  const [archivedSubjects, setArchivedSubjects] = useState<StudySubjectRecord[]>(() =>
    listStudySubjectsLocal(true).filter((s) => s.archived)
  );
  const [sessions, setSessions] = useState<FocusSessionRecord[]>(() => listFocusSessionsLocal(50));
  const [stats, setStats] = useState<FocusStatsSummary>(() => getFocusStatsLocal(getTodayDateStr()));
  const [activeSession, setActiveSession] = useState<FocusSessionRecord | null>(() =>
    getActiveOrPausedFocusSessionLocal()
  );

  // Interruption capabilities & DND status
  const [caps, setCaps] = useState<InterruptionCapabilities | null>(null);
  const [dndActive, setDndActive] = useState(false);
  const [dndBannerMsg, setDndBannerMsg] = useState<string | null>(null);
  const [iosFilter, setIosFilter] = useState<{ active: boolean; title: string | null }>({
    active: false,
    title: null,
  });

  // Timer configuration
  const [plannedMin, setPlannedMin] = useState<number>(25);
  const [customMinStr, setCustomMinStr] = useState('25');
  const [pomodoroEnabled, setPomodoroEnabled] = useState(false);
  const [pomodoroStepIdx, setPomodoroStepIdx] = useState(0);
  const [fullScreenOpen, setFullScreenOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const endNotifIdRef = useRef<string | null>(null);
  const completedAlertedIdRef = useRef<string | null>(null);

  // Kill & Reconcile modal
  const [reconcileSession, setReconcileSession] = useState<FocusSessionRecord | null>(() =>
    getActiveOrPausedFocusSessionLocal()
  );

  // Study subject selection & modal
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(
    () => listStudySubjectsLocal(false)[0]?.id ?? null
  );
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [subjectName, setSubjectName] = useState('');
  const [subjectColor, setSubjectColor] = useState(SUBJECT_COLORS[0]);
  const [subjectGoalStr, setSubjectGoalStr] = useState('60');

  // Manual / Edit session modal
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [manualDurationStr, setManualDurationStr] = useState('30');
  const [manualSubjectId, setManualSubjectId] = useState<string | null>(null);
  const [manualNote, setManualNote] = useState('');

  // Stats range & Settings / iOS Guide modals
  const [statsRangeIdx, setStatsRangeIdx] = useState(0); // 0=Today, 1=7d, 2=30d
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const pomodoroPlan: PomodoroPlanStep[] = useMemo(
    () => buildPomodoroCycle(settings),
    [settings]
  );

  const refreshAll = useCallback(() => {
    const activeList = listStudySubjectsLocal(false);
    setSubjects(activeList);
    setArchivedSubjects(listStudySubjectsLocal(true).filter((s) => s.archived));
    setSessions(listFocusSessionsLocal(50));
    setStats(getFocusStatsLocal(getTodayDateStr()));
    setSettings(getFocusSettingsLocal());
    if (activeList.length > 0 && !activeList.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(activeList[0].id);
    }
  }, [selectedSubjectId]);

  const refreshCapabilities = useCallback(async () => {
    const c = await getInterruptionCapabilities();
    setCaps(c);
    if (Platform.OS === 'ios') {
      const f = await getIosFocusFilterActive();
      setIosFilter(f);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshAll();
      refreshCapabilities();
    }, [refreshAll, refreshCapabilities])
  );

  // Re-check capabilities when returning from Android Settings
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setNowMs(Date.now());
        refreshCapabilities();
      }
    });
    return () => sub.remove();
  }, [refreshCapabilities]);

  // Keep awake while an active session runs
  useEffect(() => {
    if (activeSession?.status === 'active' && settings.keepAwake) {
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    } else {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [activeSession?.status, settings.keepAwake]);

  // Live clock tick derived from Date.now() (never -1/sec)
  useEffect(() => {
    if (!activeSession || activeSession.status !== 'active') return;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => clearInterval(id);
  }, [activeSession?.id, activeSession?.status]);

  const elapsedS = activeSession ? computeSessionElapsedSeconds(activeSession, nowMs) : 0;
  const remainingS = activeSession ? computeSessionRemainingSeconds(activeSession, nowMs) : null;

  // Trigger foreground completion alert when countdown reaches 0
  useEffect(() => {
    if (
      activeSession &&
      activeSession.status === 'active' &&
      remainingS !== null &&
      remainingS <= 0 &&
      completedAlertedIdRef.current !== activeSession.id
    ) {
      completedAlertedIdRef.current = activeSession.id;
      const notifId = endNotifIdRef.current;
      endNotifIdRef.current = null;
      if (notifId) cancelScheduledNotification(notifId);

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (settings.endSound) {
        Alert.alert(
          'Session Complete',
          pomodoroEnabled
            ? 'Cycle finished! Ready for your break or next block.'
            : 'Focus timer finished!',
          [
            {
              text: 'Finish & Save',
              onPress: () => handleFinishSession('completed'),
            },
          ]
        );
      }
    }
  }, [activeSession, remainingS, settings.endSound, pomodoroEnabled]);

  const cleanupInterruptions = async () => {
    const notifId = endNotifIdRef.current;
    endNotifIdRef.current = null;
    if (notifId) await cancelScheduledNotification(notifId);
    await disableFocusDnd();
    await restoreAppRemindersAfterFocus();
    setDndActive(false);
    setDndBannerMsg(null);
  };

  const activateInterruptions = async (durationMin: number, label: string) => {
    await suppressAppRemindersForFocus();
    const res = await enableFocusDnd({
      allowStarredCalls: settings.allowStarredCalls,
      allowRepeatCallers: settings.allowRepeatCallers,
    });
    setDndActive(res.activated);
    if (!res.activated) {
      setDndBannerMsg(
        res.reason ?? 'System interruptions are not being silenced. PulseLife reminders are paused.'
      );
    } else {
      setDndBannerMsg(null);
    }
    if (durationMin > 0) {
      const id = await scheduleFocusEndNotification(durationMin * 60, `${label} Complete`);
      endNotifIdRef.current = id;
    }
  };

  const handleStartSession = async (kind: 'focus' | 'study', subjectId: string | null) => {
    const minutes = pomodoroEnabled
      ? pomodoroPlan[pomodoroStepIdx]?.durationMin ?? settings.workMin
      : Math.max(1, Math.min(360, Math.round(Number(customMinStr) || plannedMin)));

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const created = startFocusSessionLocal({
      kind,
      subjectId,
      plannedMin: minutes,
    });
    completedAlertedIdRef.current = null;
    setReconcileSession(null);
    setActiveSession(created);
    setNowMs(Date.now());
    setFullScreenOpen(true);

    const subjName = subjects.find((s) => s.id === subjectId)?.name;
    const label = kind === 'study' && subjName ? `${subjName} Study` : 'Focus Session';
    await activateInterruptions(minutes, label);
    refreshAll();
  };

  const handlePauseSession = async () => {
    if (!activeSession) return;
    Haptics.selectionAsync().catch(() => {});
    const notifId = endNotifIdRef.current;
    endNotifIdRef.current = null;
    if (notifId) await cancelScheduledNotification(notifId);
    const updated = pauseFocusSessionLocal(activeSession.id);
    setActiveSession(updated);
    setNowMs(Date.now());
  };

  const handleResumeSession = async () => {
    if (!activeSession) return;
    Haptics.selectionAsync().catch(() => {});
    const updated = resumeFocusSessionLocal(activeSession.id);
    setActiveSession(updated);
    const now = Date.now();
    setNowMs(now);
    if (updated) {
      const rem = computeSessionRemainingSeconds(updated, now);
      if (rem && rem > 0) {
        const id = await scheduleFocusEndNotification(rem, 'Focus Session Complete');
        endNotifIdRef.current = id;
      }
    }
  };

  const handleFinishSession = async (outcome: 'completed' | 'abandoned' = 'completed') => {
    if (!activeSession) return;
    Haptics.notificationAsync(
      outcome === 'completed'
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Warning
    ).catch(() => {});
    finishFocusSessionLocal(activeSession.id, outcome);
    setActiveSession(null);
    setFullScreenOpen(false);
    await cleanupInterruptions();
    if (outcome === 'completed' && pomodoroEnabled) {
      setPomodoroStepIdx((idx) => (idx + 1) % pomodoroPlan.length);
    }
    refreshAll();
  };

  // ── Subject CRUD ──
  const openNewSubjectModal = () => {
    setEditingSubjectId(null);
    setSubjectName('');
    setSubjectColor(SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length]);
    setSubjectGoalStr('60');
    setSubjectModalOpen(true);
  };

  const openEditSubjectModal = (subj: StudySubjectRecord) => {
    setEditingSubjectId(subj.id);
    setSubjectName(subj.name);
    setSubjectColor(subj.color);
    setSubjectGoalStr(subj.daily_goal_min ? String(subj.daily_goal_min) : '');
    setSubjectModalOpen(true);
  };

  const handleSaveSubject = () => {
    if (!subjectName.trim()) {
      Alert.alert('Subject name required', 'Enter a subject name (e.g. Anatomy, Calculus).');
      return;
    }
    const goalNum = Number(subjectGoalStr);
    const dailyGoalMin = Number.isFinite(goalNum) && goalNum > 0 ? Math.round(goalNum) : null;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (editingSubjectId) {
      updateStudySubjectLocal(editingSubjectId, {
        name: subjectName.trim(),
        color: subjectColor,
        dailyGoalMin,
      });
    } else {
      const created = createStudySubjectLocal({
        name: subjectName.trim(),
        color: subjectColor,
        dailyGoalMin,
      });
      setSelectedSubjectId(created.id);
    }
    setSubjectModalOpen(false);
    refreshAll();
  };

  // ── Manual / Edit Past Session ──
  const openAddManualSession = () => {
    setEditingSessionId(null);
    setManualDurationStr('30');
    setManualSubjectId(selectedSubjectId);
    setManualNote('');
    setSessionModalOpen(true);
  };

  const openEditSession = (sess: FocusSessionRecord) => {
    setEditingSessionId(sess.id);
    const mins = Math.max(1, Math.round(computeSessionElapsedSeconds(sess) / 60));
    setManualDurationStr(String(mins));
    setManualSubjectId(sess.subject_id);
    setManualNote(sess.note ?? '');
    setSessionModalOpen(true);
  };

  const handleSaveManualSession = () => {
    const mins = Math.round(Number(manualDurationStr));
    if (!Number.isFinite(mins) || mins < 1) {
      Alert.alert('Invalid duration', 'Enter at least 1 minute.');
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (editingSessionId) {
      updateFocusSessionLocal(editingSessionId, {
        subjectId: manualSubjectId,
        durationMin: mins,
        note: manualNote.trim() || null,
      });
    } else {
      addManualFocusSessionLocal({
        kind: manualSubjectId ? 'study' : 'focus',
        subjectId: manualSubjectId,
        startedAtIso: new Date(Date.now() - mins * 60 * 1000).toISOString(),
        durationMin: mins,
        note: manualNote.trim() || null,
      });
    }
    setSessionModalOpen(false);
    refreshAll();
  };

  const activeSubject = subjects.find((s) => s.id === activeSession?.subject_id) ?? null;
  const activeStep = pomodoroPlan[pomodoroStepIdx];

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <NativeSegmentedControl
            values={SUB_TABS}
            selectedIndex={subTabIndex}
            onChange={(e) => {
              Haptics.selectionAsync().catch(() => {});
              setSubTabIndex(e.nativeEvent.selectedSegmentIndex);
            }}
          />
        </View>
        <Pressable onPress={() => setSettingsModalOpen(true)} style={styles.gearBtn}>
          <Ionicons name="settings-outline" size={20} color={colors.slate.primary} />
        </Pressable>
      </View>

      {/* Kill-and-Reconcile Banner */}
      {reconcileSession && (
        <View style={styles.reconcileCard}>
          <Text style={styles.kicker}>UNFINISHED SESSION RECOVERED</Text>
          <Text style={styles.reconcileText}>
            {reconcileSession.kind === 'study' ? 'Study' : 'Focus'} session started at{' '}
            {new Date(reconcileSession.started_at).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            ({Math.floor(computeSessionElapsedSeconds(reconcileSession, nowMs) / 60)}m active).
          </Text>
          <View style={styles.rowGap}>
            <Pressable
              onPress={() => {
                setActiveSession(reconcileSession);
                setReconcileSession(null);
                setFullScreenOpen(true);
              }}
              style={[styles.smallBtn, { backgroundColor: colors.brand.indigo }]}
            >
              <Text style={styles.smallBtnTextWhite}>Resume</Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                finishFocusSessionLocal(reconcileSession.id, 'completed');
                setReconcileSession(null);
                setActiveSession(null);
                await cleanupInterruptions();
                refreshAll();
              }}
              style={[styles.smallBtn, { backgroundColor: colors.accent.mint }]}
            >
              <Text style={styles.smallBtnText}>Keep & Finish</Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                finishFocusSessionLocal(reconcileSession.id, 'abandoned');
                setReconcileSession(null);
                setActiveSession(null);
                await cleanupInterruptions();
                refreshAll();
              }}
              style={[styles.smallBtn, { backgroundColor: colors.surfaceSubtle }]}
            >
              <Text style={[styles.smallBtnText, { color: colors.accent.coral }]}>Discard</Text>
            </Pressable>
          </View>
        </View>
      )}

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* ── SUB-TAB 0: FOCUS MODE ── */}
        {subTabIndex === 0 && (
          <>
            {/* Honest Interruption Status Card */}
            <View style={styles.card}>
              <Text style={styles.kicker}>INTERRUPTION CONTROL</Text>
              {Platform.OS === 'android' ? (
                <>
                  <Text style={styles.subHint}>
                    {!caps?.nativeAvailable
                      ? 'Development build required for Android DND control (Expo Go does not load local native modules). Timer still works and PulseLife reminders are paused.'
                      : caps.hasPolicyAccess
                        ? caps.requiresZenRule
                          ? 'Android 15+ Zen Rule ready: activates an app-owned Focus rule allowing starred/repeat calls & alarms and silencing other notifications.'
                          : 'DND Policy Access granted: sets Priority Mode allowing calls & alarms and restores your previous filter when done.'
                        : 'DND Policy Access is not granted. The timer still works, but other apps will not be silenced.'}
                  </Text>
                  <View style={styles.rowGap}>
                    {caps?.nativeAvailable && !caps.hasPolicyAccess && (
                      <Pressable onPress={() => openPolicyAccessSettings()} style={styles.secondaryPill}>
                        <Text style={styles.secondaryPillText}>Grant DND Access</Text>
                      </Pressable>
                    )}
                    {caps?.nativeAvailable && (
                      <Pressable onPress={() => openSystemModeSettings()} style={styles.secondaryPill}>
                        <Text style={styles.secondaryPillText}>App Allow-List (System)</Text>
                      </Pressable>
                    )}
                  </View>
                </>
              ) : (
                <>
                  <Text style={styles.subHint}>
                    iOS does not allow third-party apps to enable system Focus programmatically. PulseLife silences its own reminders during sessions; use Apple Focus for system-wide silencing.
                  </Text>
                  {iosFilter.active && (
                    <Text style={styles.iosFilterBadge}>
                      iOS Focus Filter active: {iosFilter.title ?? 'Study Focus'}
                    </Text>
                  )}
                  <Pressable onPress={() => setIosGuideOpen(true)} style={styles.secondaryPill}>
                    <Text style={styles.secondaryPillText}>iOS Study Focus Setup Guide</Text>
                  </Pressable>
                </>
              )}
            </View>

            {/* Active Banner or Timer Setup */}
            {activeSession ? (
              <View style={styles.card}>
                <Text style={styles.kicker}>SESSION IN PROGRESS</Text>
                <Text style={styles.bigTimer}>
                  {remainingS !== null ? formatClock(remainingS) : formatClock(elapsedS)}
                </Text>
                <Text style={styles.subHint}>
                  Elapsed: {formatClock(elapsedS)} · Status: {activeSession.status.toUpperCase()}
                </Text>
                <View style={styles.rowGap}>
                  <Pressable onPress={() => setFullScreenOpen(true)} style={[styles.primaryBtn, { flex: 1 }]}>
                    <Text style={styles.primaryBtnText}>Open Full-Screen Timer</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.kicker}>DISTRACTION-FREE FOCUS</Text>
                <Text style={styles.cardTitle}>Choose Duration</Text>
                <View style={styles.presetRow}>
                  {PRESET_MINUTES.map((m) => (
                    <Pressable
                      key={m}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setPlannedMin(m);
                        setCustomMinStr(String(m));
                      }}
                      style={[styles.presetBtn, plannedMin === m && styles.presetBtnActive]}
                    >
                      <Text style={[styles.presetText, plannedMin === m && styles.presetTextActive]}>
                        {m}m
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <View style={styles.rowGap}>
                  <Text style={styles.label}>Custom (min):</Text>
                  <TextInput
                    value={customMinStr}
                    onChangeText={(t) => {
                      setCustomMinStr(t);
                      const n = Math.round(Number(t));
                      if (n > 0) setPlannedMin(n);
                    }}
                    keyboardType="number-pad"
                    style={[styles.input, { flex: 1 }]}
                  />
                </View>

                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Pomodoro Mode</Text>
                    <Text style={styles.subHint}>
                      {settings.workMin}m work / {settings.shortBreakMin}m break × {settings.cyclesBeforeLongBreak} → {settings.longBreakMin}m long break
                    </Text>
                  </View>
                  <Switch value={pomodoroEnabled} onValueChange={setPomodoroEnabled} />
                </View>

                {pomodoroEnabled && activeStep && (
                  <View style={styles.pomoChip}>
                    <Text style={styles.pomoChipText}>
                      Next: Cycle {activeStep.cycleIndex}/{settings.cyclesBeforeLongBreak} ·{' '}
                      {activeStep.phase.replace('_', ' ').toUpperCase()} ({activeStep.durationMin}m)
                    </Text>
                  </View>
                )}

                <Pressable onPress={() => handleStartSession('focus', null)} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>
                    Start {pomodoroEnabled ? `${activeStep?.durationMin ?? settings.workMin}m Pomodoro` : `${plannedMin}m Focus`}
                  </Text>
                </Pressable>
              </View>
            )}
          </>
        )}

        {/* ── SUB-TAB 1: STUDY ZONE ── */}
        {subTabIndex === 1 && (
          <>
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.kicker}>STUDY SUBJECTS</Text>
                  <Text style={styles.cardTitle}>Pick a Subject</Text>
                </View>
                <Pressable onPress={openNewSubjectModal} style={styles.primaryPill}>
                  <Ionicons name="add" size={14} color={colors.surface} />
                  <Text style={styles.primaryPillText}>New Subject</Text>
                </Pressable>
              </View>

              {subjects.length === 0 ? (
                <Text style={styles.subHint}>No subjects yet. Tap "New Subject" to add one.</Text>
              ) : (
                <View style={{ gap: 8 }}>
                  {subjects.map((subj) => {
                    const selected = subj.id === selectedSubjectId;
                    const subjStat = stats.bySubject.find((b) => b.subjectId === subj.id);
                    return (
                      <Pressable
                        key={subj.id}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setSelectedSubjectId(subj.id);
                        }}
                        style={[styles.subjectRow, selected && styles.subjectRowSelected]}
                      >
                        <View style={[styles.colorDot, { backgroundColor: subj.color }]} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.subjectName}>{subj.name}</Text>
                          <Text style={styles.subHint}>
                            Today: {subjStat?.todayMin ?? 0}m
                            {subj.daily_goal_min ? ` / ${subj.daily_goal_min}m goal` : ''}
                          </Text>
                        </View>
                        <Pressable onPress={() => openEditSubjectModal(subj)} style={styles.iconAction}>
                          <Ionicons name="create-outline" size={18} color={colors.slate.secondary} />
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            updateStudySubjectLocal(subj.id, { archived: true });
                            refreshAll();
                          }}
                          style={styles.iconAction}
                        >
                          <Ionicons name="archive-outline" size={18} color={colors.slate.secondary} />
                        </Pressable>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <Pressable
                onPress={() => {
                  if (!selectedSubjectId) {
                    Alert.alert('Select a subject', 'Create or select a study subject first.');
                    return;
                  }
                  handleStartSession('study', selectedSubjectId);
                }}
                style={[styles.primaryBtn, !selectedSubjectId && { opacity: 0.45 }]}
                disabled={!selectedSubjectId || Boolean(activeSession)}
              >
                <Text style={styles.primaryBtnText}>
                  {activeSession ? 'Session Already Running' : `Start ${plannedMin}m Study Session`}
                </Text>
              </Pressable>

              {archivedSubjects.length > 0 && (
                <View style={{ marginTop: 8, gap: 6 }}>
                  <Text style={styles.subHint}>Archived ({archivedSubjects.length}) — tap to restore:</Text>
                  <View style={styles.wrapRow}>
                    {archivedSubjects.map((a) => (
                      <Pressable
                        key={a.id}
                        onPress={() => {
                          updateStudySubjectLocal(a.id, { archived: false });
                          refreshAll();
                        }}
                        style={styles.secondaryPill}
                      >
                        <Text style={styles.secondaryPillText}>Restore {a.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </View>

            {/* Past Sessions & Manual Entry */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>Session History</Text>
                <Pressable onPress={openAddManualSession} style={styles.secondaryPill}>
                  <Text style={styles.secondaryPillText}>+ Add Manual</Text>
                </Pressable>
              </View>
              {sessions.length === 0 ? (
                <Text style={styles.subHint}>No focus or study sessions logged yet.</Text>
              ) : (
                sessions.slice(0, 15).map((sess) => {
                  const subj = subjects.find((s) => s.id === sess.subject_id);
                  const mins = Math.round(computeSessionElapsedSeconds(sess, nowMs) / 60);
                  return (
                    <View key={sess.id} style={styles.historyRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.subjectName}>
                          {subj ? subj.name : sess.kind === 'study' ? 'Study' : 'Focus'} · {mins}m ({sess.status})
                        </Text>
                        <Text style={styles.subHint}>
                          {new Date(sess.started_at).toLocaleString()}
                          {sess.note ? ` · ${sess.note}` : ''}
                        </Text>
                      </View>
                      <Pressable onPress={() => openEditSession(sess)} style={styles.iconAction}>
                        <Ionicons name="create-outline" size={18} color={colors.slate.secondary} />
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          deleteFocusSessionLocal(sess.id);
                          refreshAll();
                        }}
                        style={styles.iconAction}
                      >
                        <Ionicons name="trash-outline" size={18} color={colors.accent.coral} />
                      </Pressable>
                    </View>
                  );
                })
              )}
            </View>
          </>
        )}

        {/* ── SUB-TAB 2: STATS ── */}
        {subTabIndex === 2 && (
          <>
            <NativeSegmentedControl
              values={['Today', '7 Days', '30 Days']}
              selectedIndex={statsRangeIdx}
              onChange={(e) => setStatsRangeIdx(e.nativeEvent.selectedSegmentIndex)}
            />

            <View style={styles.statGrid}>
              <View style={styles.statCard}>
                <Text style={styles.kicker}>TOTAL MINUTES</Text>
                <Text style={styles.statVal}>
                  {statsRangeIdx === 0 ? stats.todayMin : statsRangeIdx === 1 ? stats.weekMin : stats.monthMin}m
                </Text>
                <Text style={styles.subHint}>
                  Today: {stats.todayFocusMin}m focus · {stats.todayStudyMin}m study
                </Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.kicker}>STREAK</Text>
                <Text style={styles.statVal}>{stats.currentStreak}d</Text>
                <Text style={styles.subHint}>Longest: {stats.longestStreak} days</Text>
              </View>
            </View>

            {/* Daily Bars */}
            <View style={styles.card}>
              <Text style={styles.kicker}>DAILY BREAKDOWN</Text>
              {(() => {
                const bars = statsRangeIdx === 2 ? stats.dailyBars30.slice(-14) : stats.dailyBars7;
                const maxMin = Math.max(30, ...bars.map((b) => b.totalMin));
                return (
                  <View style={styles.barChartRow}>
                    {bars.map((b) => {
                      const hPct = Math.round((b.totalMin / maxMin) * 100);
                      return (
                        <View key={b.dateStr} style={styles.barCol}>
                          <Text style={styles.barVal}>{b.totalMin > 0 ? b.totalMin : ''}</Text>
                          <View style={styles.barTrack}>
                            <View style={[styles.barFill, { height: `${Math.max(4, hPct)}%` }]} />
                          </View>
                          <Text style={styles.barLabel}>{b.dateStr.slice(8)}</Text>
                        </View>
                      );
                    })}
                  </View>
                );
              })()}
            </View>

            {/* Per-Subject Breakdown */}
            <View style={styles.card}>
              <Text style={styles.kicker}>BY SUBJECT</Text>
              {stats.bySubject.length === 0 ? (
                <Text style={styles.subHint}>No subject study minutes recorded yet.</Text>
              ) : (
                stats.bySubject.map((b) => {
                  const val =
                    statsRangeIdx === 0 ? b.todayMin : statsRangeIdx === 1 ? b.weekMin : b.monthMin;
                  return (
                    <View key={b.subjectId ?? b.name} style={{ gap: 4 }}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.subjectName}>{b.name}</Text>
                        <Text style={styles.subHint}>
                          {val}m{statsRangeIdx === 0 && b.dailyGoalMin ? ` / ${b.dailyGoalMin}m` : ''}
                        </Text>
                      </View>
                      {statsRangeIdx === 0 && b.goalPct !== null && (
                        <View style={styles.goalTrack}>
                          <View
                            style={[
                              styles.goalFill,
                              { width: `${b.goalPct}%`, backgroundColor: b.color },
                            ]}
                          />
                        </View>
                      )}
                    </View>
                  );
                })
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* ── FULL-SCREEN DISTRACTION-FREE TIMER MODAL ── */}
      <Modal visible={fullScreenOpen && Boolean(activeSession)} animationType="slide">
        <SafeAreaView style={styles.fullScreen}>
          <View style={styles.rowBetween}>
            <Pressable onPress={() => setFullScreenOpen(false)} style={styles.fsIconBtn}>
              <Ionicons name="chevron-down" size={22} color="#E2E8F0" />
            </Pressable>
            <View style={styles.fsBadge}>
              <Text style={styles.fsBadgeText}>
                {activeSubject ? activeSubject.name : activeSession?.kind === 'study' ? 'Study' : 'Focus'}
                {pomodoroEnabled && activeStep ? ` · Cycle ${activeStep.cycleIndex}` : ''}
              </Text>
            </View>
            <View style={{ width: 38 }} />
          </View>

          <View style={styles.fsCenter}>
            <Text style={styles.fsClock}>
              {remainingS !== null ? formatClock(remainingS) : formatClock(elapsedS)}
            </Text>
            <Text style={styles.fsSub}>
              {activeSession?.status === 'paused' ? 'PAUSED' : 'ACTIVE'} · Elapsed {formatClock(elapsedS)}
            </Text>
            <View style={styles.fsHonestBox}>
              <Text style={styles.fsHonestText}>
                {dndActive
                  ? 'System DND active (starred/repeat calls & alarms allowed). PulseLife reminders paused.'
                  : dndBannerMsg ?? 'PulseLife reminders paused. System DND is not active.'}
              </Text>
            </View>
          </View>

          <View style={styles.fsControls}>
            {activeSession?.status === 'paused' ? (
              <Pressable onPress={handleResumeSession} style={[styles.fsBtn, { backgroundColor: colors.brand.indigo }]}>
                <Text style={styles.fsBtnText}>Resume</Text>
              </Pressable>
            ) : (
              <Pressable onPress={handlePauseSession} style={[styles.fsBtn, { backgroundColor: '#334155' }]}>
                <Text style={styles.fsBtnText}>Pause</Text>
              </Pressable>
            )}
            <Pressable onPress={() => handleFinishSession('completed')} style={[styles.fsBtn, { backgroundColor: '#10B981' }]}>
              <Text style={styles.fsBtnText}>Finish</Text>
            </Pressable>
            <Pressable onPress={() => handleFinishSession('abandoned')} style={[styles.fsBtn, { backgroundColor: '#EF4444' }]}>
              <Text style={styles.fsBtnText}>Abandon</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ── SUBJECT MODAL ── */}
      <Modal visible={subjectModalOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>{editingSubjectId ? 'Edit Subject' : 'New Study Subject'}</Text>
            <Pressable onPress={() => setSubjectModalOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <View style={{ padding: 16, gap: 12 }}>
            <Text style={styles.label}>Subject Name</Text>
            <TextInput value={subjectName} onChangeText={setSubjectName} placeholder="e.g. Organic Chemistry" style={styles.input} />
            <Text style={styles.label}>Daily Goal (minutes, optional)</Text>
            <TextInput value={subjectGoalStr} onChangeText={setSubjectGoalStr} keyboardType="number-pad" placeholder="60" style={styles.input} />
            <Text style={styles.label}>Color</Text>
            <View style={styles.rowGap}>
              {SUBJECT_COLORS.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setSubjectColor(c)}
                  style={[styles.swatch, { backgroundColor: c }, subjectColor === c && styles.swatchActive]}
                />
              ))}
            </View>
            <Pressable onPress={handleSaveSubject} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Save Subject</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ── MANUAL / EDIT SESSION MODAL ── */}
      <Modal visible={sessionModalOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>{editingSessionId ? 'Edit Session' : 'Add Manual Session'}</Text>
            <Pressable onPress={() => setSessionModalOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <View style={{ padding: 16, gap: 12 }}>
            <Text style={styles.label}>Duration (minutes)</Text>
            <TextInput value={manualDurationStr} onChangeText={setManualDurationStr} keyboardType="number-pad" style={styles.input} />
            <Text style={styles.label}>Subject (optional)</Text>
            <View style={styles.wrapRow}>
              <Pressable
                onPress={() => setManualSubjectId(null)}
                style={[styles.secondaryPill, manualSubjectId === null && { backgroundColor: colors.brand.indigo }]}
              >
                <Text style={[styles.secondaryPillText, manualSubjectId === null && { color: colors.surface }]}>Focus (No Subject)</Text>
              </Pressable>
              {subjects.map((s) => (
                <Pressable
                  key={s.id}
                  onPress={() => setManualSubjectId(s.id)}
                  style={[styles.secondaryPill, manualSubjectId === s.id && { backgroundColor: colors.brand.indigo }]}
                >
                  <Text style={[styles.secondaryPillText, manualSubjectId === s.id && { color: colors.surface }]}>{s.name}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Note</Text>
            <TextInput value={manualNote} onChangeText={setManualNote} placeholder="Optional note..." style={styles.input} />
            <Pressable onPress={handleSaveManualSession} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Save Session</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ── FOCUS SETTINGS MODAL ── */}
      <Modal visible={settingsModalOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>Focus Settings</Text>
            <Pressable onPress={() => setSettingsModalOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Keep Screen Awake</Text>
              <Switch
                value={settings.keepAwake}
                onValueChange={(v) => setSettings(saveFocusSettingsLocal({ keepAwake: v }))}
              />
            </View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>End-of-Session Alert & Sound</Text>
              <Switch
                value={settings.endSound}
                onValueChange={(v) => setSettings(saveFocusSettingsLocal({ endSound: v }))}
              />
            </View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Allow Starred Contact Calls (Android DND)</Text>
              <Switch
                value={settings.allowStarredCalls}
                onValueChange={(v) => setSettings(saveFocusSettingsLocal({ allowStarredCalls: v }))}
              />
            </View>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Allow Repeat Callers (Android DND)</Text>
              <Switch
                value={settings.allowRepeatCallers}
                onValueChange={(v) => setSettings(saveFocusSettingsLocal({ allowRepeatCallers: v }))}
              />
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Work (m)</Text>
                <TextInput
                  value={String(settings.workMin)}
                  onChangeText={(t) => {
                    const n = Math.round(Number(t));
                    if (n > 0) setSettings(saveFocusSettingsLocal({ workMin: n }));
                  }}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Short Break</Text>
                <TextInput
                  value={String(settings.shortBreakMin)}
                  onChangeText={(t) => {
                    const n = Math.round(Number(t));
                    if (n > 0) setSettings(saveFocusSettingsLocal({ shortBreakMin: n }));
                  }}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Long Break</Text>
                <TextInput
                  value={String(settings.longBreakMin)}
                  onChangeText={(t) => {
                    const n = Math.round(Number(t));
                    if (n > 0) setSettings(saveFocusSettingsLocal({ longBreakMin: n }));
                  }}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
            </View>
            <Text style={styles.subHint}>
              iOS Screen Time / FamilyControls blocking is disabled behind a feature flag (requires Apple com.apple.developer.family-controls entitlement).
            </Text>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* ── iOS GUIDED FOCUS SETUP MODAL ── */}
      <Modal visible={iosGuideOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>iOS Study Focus Setup</Text>
            <Pressable onPress={() => setIosGuideOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            <Text style={styles.subHint}>
              Apple does not allow apps to turn Focus on or off automatically. You can set up a one-time Study Focus in iOS Settings and attach PulseLife's Focus Filter:
            </Text>
            <Text style={styles.label}>1. Open iOS Settings → Focus → Tap "+" → Custom → Name it "Study".</Text>
            <Text style={styles.label}>2. Under People & Apps, choose which contacts/calls are allowed to ring.</Text>
            <Text style={styles.label}>3. Tap Focus Filters → Add Filter → PulseLife → "PulseLife Study Focus".</Text>
            <Text style={styles.subHint}>
              When you toggle Study Focus from Control Center, iOS notifies PulseLife via App Intents.
            </Text>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 10 },
  gearBtn: { padding: 8, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 40 },
  card: { backgroundColor: colors.surface, borderRadius: radii.card, padding: 16, borderWidth: 1, borderColor: colors.border, gap: 10 },
  reconcileCard: { margin: 16, marginBottom: 0, backgroundColor: colors.accent.yellow, borderRadius: radii.card, padding: 14, gap: 8, borderWidth: 1, borderColor: colors.macro.protein },
  reconcileText: { fontSize: 12, fontWeight: '700', color: colors.slate.primary },
  kicker: { fontSize: 10, fontWeight: '800', color: colors.brand.indigo, letterSpacing: 0.6 },
  cardTitle: { fontSize: 17, fontWeight: '800', color: colors.slate.primary },
  subHint: { fontSize: 12, color: colors.slate.secondary, lineHeight: 17 },
  label: { fontSize: 12, fontWeight: '700', color: colors.slate.primary },
  bigTimer: { fontSize: 44, fontWeight: '900', color: colors.slate.primary, textAlign: 'center', fontVariant: ['tabular-nums'] },
  presetRow: { flexDirection: 'row', gap: 8 },
  presetBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.surfaceSubtle, alignItems: 'center' },
  presetBtnActive: { backgroundColor: colors.brand.indigo },
  presetText: { fontSize: 13, fontWeight: '800', color: colors.slate.primary },
  presetTextActive: { color: colors.surface },
  input: { backgroundColor: colors.surfaceSubtle, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, fontWeight: '700', color: colors.slate.primary },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  primaryBtn: { backgroundColor: colors.brand.indigo, borderRadius: radii.button, paddingVertical: 14, alignItems: 'center' },
  primaryBtnText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
  primaryPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.brand.indigo, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  primaryPillText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  secondaryPill: { backgroundColor: colors.surfaceSubtle, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, alignSelf: 'flex-start' },
  secondaryPillText: { color: colors.slate.primary, fontSize: 12, fontWeight: '700' },
  smallBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  smallBtnText: { fontSize: 12, fontWeight: '800', color: colors.slate.primary },
  smallBtnTextWhite: { fontSize: 12, fontWeight: '800', color: colors.surface },
  pomoChip: { backgroundColor: colors.macro.caloriesBg, borderRadius: 10, padding: 10 },
  pomoChipText: { fontSize: 12, fontWeight: '800', color: colors.brand.indigo },
  iosFilterBadge: { fontSize: 12, fontWeight: '800', color: colors.brand.indigo },
  subjectRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: colors.surfaceSubtle },
  subjectRowSelected: { borderWidth: 1.5, borderColor: colors.brand.indigo, backgroundColor: colors.macro.caloriesBg },
  colorDot: { width: 12, height: 12, borderRadius: 6 },
  subjectName: { fontSize: 13, fontWeight: '800', color: colors.slate.primary },
  iconAction: { padding: 6 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.borderLight },
  statGrid: { flexDirection: 'row', gap: 10 },
  statCard: { flex: 1, backgroundColor: colors.surface, borderRadius: radii.card, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 4 },
  statVal: { fontSize: 24, fontWeight: '900', color: colors.slate.primary },
  barChartRow: { flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 4, paddingTop: 12 },
  barCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  barTrack: { width: '75%', height: 80, backgroundColor: colors.surfaceSubtle, borderRadius: 6, justifyContent: 'flex-end', overflow: 'hidden' },
  barFill: { width: '100%', backgroundColor: colors.brand.indigo, borderRadius: 6 },
  barVal: { fontSize: 9, fontWeight: '700', color: colors.slate.secondary, marginBottom: 2 },
  barLabel: { fontSize: 9, fontWeight: '700', color: colors.slate.secondary, marginTop: 4 },
  goalTrack: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceSubtle, overflow: 'hidden' },
  goalFill: { height: '100%', borderRadius: 4 },
  fullScreen: { flex: 1, backgroundColor: '#0F172A', padding: 24, justifyContent: 'space-between' },
  fsIconBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  fsBadge: { backgroundColor: '#1E293B', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  fsBadgeText: { color: '#F8FAFC', fontSize: 13, fontWeight: '800' },
  fsCenter: { alignItems: 'center', gap: 14 },
  fsClock: { fontSize: 72, fontWeight: '900', color: '#F8FAFC', fontVariant: ['tabular-nums'] },
  fsSub: { fontSize: 14, fontWeight: '700', color: '#94A3B8' },
  fsHonestBox: { backgroundColor: '#1E293B', borderRadius: 14, padding: 12, marginTop: 12 },
  fsHonestText: { color: '#CBD5E1', fontSize: 12, textAlign: 'center', lineHeight: 17 },
  fsControls: { flexDirection: 'row', gap: 10 },
  fsBtn: { flex: 1, paddingVertical: 16, borderRadius: 16, alignItems: 'center' },
  fsBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  modalSafe: { flex: 1, backgroundColor: colors.surface },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  swatch: { width: 28, height: 28, borderRadius: 14 },
  swatchActive: { borderWidth: 3, borderColor: colors.slate.primary },
});
