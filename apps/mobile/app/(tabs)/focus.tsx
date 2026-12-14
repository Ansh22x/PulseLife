import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import SegmentedControl from '@react-native-segmented-control/segmented-control';
import { colors, radii } from '@pulselife/ui-tokens';
import {
  APP_BLOCK_PRESETS,
  buildPomodoroCycle,
  computeFocusScore,
  computeSessionElapsedSeconds,
  computeSessionRemainingSeconds,
  formatAwayDuration,
  FocusSessionRecord,
  InterruptionRecord,
  isNeverBlockPackage,
  summarizeInterruptions,
  FocusStatsSummary,
  PeakStudyAnalytics,
  PersonalRecordsSummary,
  PomodoroPlanStep,
  StudySubjectRecord,
} from '@pulselife/domain';
import {
  addBlockedAppLocal,
  AppBlockSettingsRecord,
  BlockedAppRecord,
  BlockedAttemptSummary,
  getAppBlockSettingsLocal,
  getBlockedAttemptSummaryLocal,
  listBlockedAppsLocal,
  removeBlockedAppLocal,
  setBlockDuringSessionsLocal,
  startManualBlockLocal,
  stopManualBlockLocal,
} from '../../lib/sqlite-appblock';
import {
  drainNativeBlockedAttemptsIntoDb,
  getAppBlockerBackend,
  getAppBlockerCapabilities,
  listInstalledLaunchableApps,
  syncAppBlockerWithState,
} from '../../lib/app-blocker';
import type {
  AppBlockerCapabilities,
  InstalledLaunchableApp,
} from '../../modules/pulselife-appblock/src';
import { getTodayDateStr } from '../../lib/date';
import {
  cancelScheduledNotification,
  restoreAppRemindersAfterFocus,
  scheduleFocusEndNotification,
  suppressAppRemindersForFocus,
} from '../../lib/notifications';
import {
  addManualFocusSessionLocal,
  awayOptionsFromSettings,
  buildMyWeekShareCodeLocal,
  closeStaleInterruptionsLocal,
  createStudySubjectLocal,
  deleteFocusSessionLocal,
  deleteFriendLocal,
  finishFocusSessionLocal,
  FocusSettingsRecord,
  getActiveOrPausedFocusSessionLocal,
  getFocusSettingsLocal,
  getFocusStatsLocal,
  getInterruptionCountsLocal,
  getInterruptionSummaryLocal,
  getPeakStudyAnalyticsLocal,
  getPersonalRecordsLocal,
  importFriendShareCodeLocal,
  listFocusSessionsLocal,
  listFriendsLocal,
  listInterruptionsLocal,
  listStudySubjectsLocal,
  pauseFocusSessionLocal,
  resumeFocusSessionLocal,
  saveFocusSettingsLocal,
  setInterruptionExcusedLocal,
  startFocusSessionLocal,
  StudyFriendRecord,
  updateFocusSessionLocal,
  updateStudySubjectLocal,
} from '../../lib/sqlite-focus';
import {
  DndResult,
  disableFocusDnd,
  enableFocusDnd,
  getInterruptionCapabilities,
  getInterruptionDiagnostics,
  getIosFocusFilterActive,
  InterruptionCapabilities,
  interruptionFilterLabel,
  openPolicyAccessSettings,
  openSystemModeSettings,
} from '../../modules/pulselife-interruption/src';
import { AwayReturnInfo, suppressAwayDetectionFor, useAwayDetection } from '../../lib/useAwayDetection';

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
  const [diagText, setDiagText] = useState<string | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);

  // Away detection (the user left the app during a session)
  const [interruptions, setInterruptions] = useState<InterruptionRecord[]>([]);
  const [awayBanner, setAwayBanner] = useState<AwayReturnInfo | null>(null);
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
  // Latest values for async callbacks / AppState handlers (they must not see stale closures).
  const activeSessionRef = useRef<FocusSessionRecord | null>(null);
  const settingsRef = useRef<FocusSettingsRecord | null>(null);
  const dndActiveRef = useRef(false);
  const dndPromptedRef = useRef(false);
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

  // Phase 3: Peak Hours, Personal Records & Offline Friends
  const [peakDaysWindow, setPeakDaysWindow] = useState<30 | 90>(30);
  const [peakAnalytics, setPeakAnalytics] = useState<PeakStudyAnalytics>(() =>
    getPeakStudyAnalyticsLocal(30, getTodayDateStr())
  );
  const [personalRecords, setPersonalRecords] = useState<PersonalRecordsSummary>(() =>
    getPersonalRecordsLocal()
  );
  const [friends, setFriends] = useState<StudyFriendRecord[]>(() => listFriendsLocal());
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareDisplayName, setShareDisplayName] = useState('Me');
  const [shareIncludeSubjects, setShareIncludeSubjects] = useState(false);
  const [generatedCode, setGeneratedCode] = useState('');
  const [addFriendModalOpen, setAddFriendModalOpen] = useState(false);
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  // Phase 4: App Blocking
  const [blockedApps, setBlockedApps] = useState<BlockedAppRecord[]>(() => listBlockedAppsLocal());
  const [blockSettings, setBlockSettings] = useState<AppBlockSettingsRecord>(() =>
    getAppBlockSettingsLocal()
  );
  const [blockCaps, setBlockCaps] = useState<AppBlockerCapabilities>(() =>
    getAppBlockerCapabilities()
  );
  const [blockAttempts, setBlockAttempts] = useState<BlockedAttemptSummary>(() =>
    getBlockedAttemptSummaryLocal()
  );
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const [installedApps, setInstalledApps] = useState<InstalledLaunchableApp[]>([]);
  const [appSearch, setAppSearch] = useState('');

  activeSessionRef.current = activeSession;
  settingsRef.current = settings;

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
    setPeakAnalytics(getPeakStudyAnalyticsLocal(peakDaysWindow, getTodayDateStr()));
    setPersonalRecords(getPersonalRecordsLocal());
    setFriends(listFriendsLocal());

    const currentRunning = getActiveOrPausedFocusSessionLocal();
    drainNativeBlockedAttemptsIntoDb(currentRunning?.id ?? null);
    syncAppBlockerWithState(Boolean(currentRunning));
    setBlockedApps(listBlockedAppsLocal());
    setBlockSettings(getAppBlockSettingsLocal());
    setBlockCaps(getAppBlockerCapabilities());
    setBlockAttempts(getBlockedAttemptSummaryLocal());
    if (activeList.length > 0 && !activeList.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(activeList[0].id);
    }
  }, [selectedSubjectId, peakDaysWindow]);

  const refreshCapabilities = useCallback(async (): Promise<InterruptionCapabilities> => {
    const c = await getInterruptionCapabilities();
    setCaps(c);
    if (Platform.OS === 'ios') {
      const f = await getIosFocusFilterActive();
      setIosFilter(f);
    }
    return c;
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshAll();
      refreshCapabilities();
    }, [refreshAll, refreshCapabilities])
  );

  const applyDndResult = (res: DndResult) => {
    dndActiveRef.current = res.activated;
    setDndActive(res.activated);
    setDndBannerMsg(
      res.activated
        ? null
        : res.reason ?? 'System interruptions are not being silenced. PulseLife reminders are paused.'
    );
  };

  const tryEnableDnd = async (): Promise<DndResult> => {
    const st = settingsRef.current ?? settings;
    const res = await enableFocusDnd({
      allowStarredCalls: st.allowStarredCalls,
      allowRepeatCallers: st.allowRepeatCallers,
    });
    applyDndResult(res);
    return res;
  };

  const openDndAccessSettings = () => {
    // Going to Android settings on purpose must not be counted as leaving the session.
    suppressAwayDetectionFor(120_000);
    openPolicyAccessSettings();
  };

  const promptForDndAccess = () => {
    Alert.alert(
      'Silence notifications during sessions?',
      'Android needs a one-time "Do Not Disturb access" permission for PulseLife. Calls from starred contacts and alarms still come through. Your session keeps running either way.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: openDndAccessSettings },
      ]
    );
  };

  // Returning from Android Settings: refresh capabilities and, if access was just granted while a session is
  // running, turn Do Not Disturb on right away (it used to stay off until the next session).
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return;
      setNowMs(Date.now());
      const c = await refreshCapabilities();
      const running = activeSessionRef.current;
      if (running && running.status !== 'abandoned' && !dndActiveRef.current && c.hasPolicyAccess && c.nativeAvailable) {
        await tryEnableDnd();
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshCapabilities]);

  // Startup reconcile: with no session in progress, never leave Do Not Disturb on from a previous run.
  useEffect(() => {
    const running = getActiveOrPausedFocusSessionLocal();
    if (!running) {
      disableFocusDnd();
    } else {
      // The app was killed while a session ran: any absence that was still open is closed now.
      closeStaleInterruptionsLocal(running.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    dndActiveRef.current = false;
    setDndActive(false);
    setDndBannerMsg(null);
  };

  const activateInterruptions = async (durationMin: number, label: string) => {
    await suppressAppRemindersForFocus();
    const res = await tryEnableDnd();
    if (!res.activated && res.code === 'no_permission' && !dndPromptedRef.current) {
      dndPromptedRef.current = true; // ask once per session, never nag
      promptForDndAccess();
    }
    if (durationMin > 0) {
      const id = await scheduleFocusEndNotification(durationMin * 60, `${label} Complete`);
      endNotifIdRef.current = id;
    }
  };

  /** "Fix it" button in the full-screen timer: grant access if missing, otherwise retry and show the real error. */
  const handleFixDnd = async () => {
    Haptics.selectionAsync().catch(() => {});
    const c = await refreshCapabilities();
    if (!c.nativeAvailable) {
      Alert.alert(
        'Development build required',
        'Do Not Disturb control is a native feature. It does not run in Expo Go. Rebuild the app with: npx expo prebuild --clean && npx expo run:android'
      );
      return;
    }
    if (!c.hasPolicyAccess) {
      openDndAccessSettings();
      return;
    }
    const res = await tryEnableDnd();
    if (!res.activated) {
      Alert.alert('Do Not Disturb could not be turned on', res.reason ?? 'Unknown error');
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
    dndPromptedRef.current = false;
    setInterruptions([]);
    setAwayBanner(null);
    setReconcileSession(null);
    setActiveSession(created);
    setNowMs(Date.now());
    setFullScreenOpen(true);

    const subjName = subjects.find((s) => s.id === subjectId)?.name;
    const label = kind === 'study' && subjName ? `${subjName} Study` : 'Focus Session';
    await activateInterruptions(minutes, label);
    syncAppBlockerWithState(true);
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
    const finishingId = activeSession.id;
    const elapsedAtFinish = computeSessionElapsedSeconds(activeSession, Date.now());
    drainNativeBlockedAttemptsIntoDb(finishingId);
    finishFocusSessionLocal(finishingId, outcome);
    // Summarise AFTER finishing: finishing closes an absence that was still open.
    const awaySum = getInterruptionSummaryLocal(finishingId, settings);
    const blkSum = getBlockedAttemptSummaryLocal(finishingId);
    setActiveSession(null);
    setFullScreenOpen(false);
    setAwayBanner(null);
    setInterruptions([]);
    await cleanupInterruptions();
    syncAppBlockerWithState(false);
    if (outcome === 'completed' && ((settings.awayMode !== 'off' && awaySum.count > 0) || blkSum.totalCount > 0)) {
      const lines: string[] = [];
      if (awaySum.count > 0) {
        lines.push(`${awaySum.count} distraction${awaySum.count === 1 ? '' : 's'} · ${formatAwayDuration(awaySum.totalAwayS)} away`);
      }
      if (blkSum.totalCount > 0) {
        const topApps = blkSum.byApp.slice(0, 3).map((a) => `${a.appName} (${a.count})`).join(', ');
        lines.push(`${blkSum.totalCount} blocked app attempt${blkSum.totalCount === 1 ? '' : 's'}: ${topApps}`);
      }
      lines.push(`Focus score: ${computeFocusScore(elapsedAtFinish, awaySum)}%`);
      Alert.alert('Session saved', lines.join('\n'));
    }
    if (outcome === 'completed' && pomodoroEnabled) {
      setPomodoroStepIdx((idx) => (idx + 1) % pomodoroPlan.length);
    }
    refreshAll();
  };

  // ── Away detection (left the app during a session) ──
  const refreshInterruptions = useCallback(() => {
    const running = activeSessionRef.current;
    setInterruptions(running ? listInterruptionsLocal(running.id) : []);
  }, []);

  // Load the counters when a session appears (including one recovered after the app was killed).
  useEffect(() => {
    refreshInterruptions();
  }, [activeSession?.id, refreshInterruptions]);

  useAwayDetection({
    session: activeSession,
    settings,
    onChanged: refreshInterruptions,
    // Strict mode paused or resumed the timer: keep the UI and the end-of-session alert in sync with it.
    onSessionChanged: async (updated) => {
      setActiveSession(updated);
      setNowMs(Date.now());
      const pendingId = endNotifIdRef.current;
      if (updated?.status === 'paused') {
        endNotifIdRef.current = null;
        if (pendingId) await cancelScheduledNotification(pendingId);
      } else if (updated?.status === 'active') {
        const rem = computeSessionRemainingSeconds(updated, Date.now());
        if (rem && rem > 0) {
          endNotifIdRef.current = await scheduleFocusEndNotification(rem, 'Focus Session Complete');
        }
      }
    },
    onReturn: (info) => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setAwayBanner(info);
    },
    onAutoAbandon: (info) => {
      Alert.alert(
        'Session ended',
        `You were away for ${formatAwayDuration(info.awayS)}, longer than your ${settings.awayAbandonMin}-minute limit, so Strict mode ended this session.`
      );
      handleFinishSession('abandoned');
    },
  });

  const handleExcuseAway = () => {
    if (!awayBanner) return;
    Haptics.selectionAsync().catch(() => {});
    setInterruptionExcusedLocal(awayBanner.interruption.id, true);
    setAwayBanner(null);
    refreshInterruptions();
  };

  const awayOpts = useMemo(
    () => awayOptionsFromSettings(settings),
    [settings.awayGraceS, settings.awayCountScreenOff] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const awaySummary = useMemo(
    () => summarizeInterruptions(interruptions, awayOpts, nowMs),
    [interruptions, awayOpts, nowMs]
  );
  const awayBannerView = awayBanner ? (
    <View style={styles.awayBannerBox}>
      <Text style={styles.awayBannerText}>
        You left the app for {formatAwayDuration(awayBanner.awayS)}.
      </Text>
      <View style={styles.rowGap}>
        <Pressable onPress={handleExcuseAway} style={styles.awayBtn}>
          <Text style={styles.awayBtnText}>It was a call, excuse it</Text>
        </Pressable>
        <Pressable onPress={() => setAwayBanner(null)} style={styles.awayBtn}>
          <Text style={styles.awayBtnText}>Dismiss</Text>
        </Pressable>
      </View>
    </View>
  ) : null;

  // ── Do Not Disturb diagnostics (Settings) ──
  const runDndDiagnostics = async () => {
    setDiagBusy(true);
    try {
      const d = await getInterruptionDiagnostics();
      if (!d) {
        setDiagText(
          'Native module not available. Expo Go cannot run it: build a development build (npx expo prebuild --clean && npx expo run:android).'
        );
        return;
      }
      setDiagText(
        [
          `Android API ${d.apiLevel} (app targets ${d.targetSdk}) · ${d.manufacturer} ${d.model}`,
          `Do Not Disturb access: ${d.policyAccessGranted ? 'GRANTED' : 'NOT granted'}`,
          `Current system filter: ${interruptionFilterLabel(d.currentFilter)}`,
          `PulseLife has DND on: ${d.pulseLifeDndActive ? 'yes' : 'no'}`,
          `Method: ${d.usesImplicitRule ? "app's own Focus rule (Android 15+)" : 'system priority mode'}`,
          d.legacyRulePresent ? 'Old manual rule found; it will be removed on the next enable/disable.' : '',
          !d.policyAccessGranted ? '→ Tap "Grant DND Access" on the Focus tab and enable PulseLife.' : '',
        ]
          .filter(Boolean)
          .join('\n')
      );
    } finally {
      setDiagBusy(false);
    }
  };

  const runDndTest = async () => {
    if (activeSession) {
      Alert.alert('Session running', 'Finish your session first. The test would interfere with it.');
      return;
    }
    setDiagBusy(true);
    try {
      const st = settingsRef.current ?? settings;
      const res = await enableFocusDnd({
        allowStarredCalls: st.allowStarredCalls,
        allowRepeatCallers: st.allowRepeatCallers,
      });
      setDiagText(
        res.activated
          ? `ON for 5 seconds (system filter: ${interruptionFilterLabel(res.appliedFilter)}). Check your status bar now.`
          : `FAILED (${res.code ?? 'unknown'}): ${res.reason ?? 'no details'}`
      );
      if (res.activated) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
      await disableFocusDnd();
      if (res.activated) setDiagText((t) => `${t ?? ''}\nTest finished: Do Not Disturb turned off again.`);
    } finally {
      setDiagBusy(false);
    }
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

  const distractionCounts = useMemo(
    () => getInterruptionCountsLocal(sessions.slice(0, 15).map((x) => x.id), settings),
    [sessions, settings.awayGraceS, settings.awayCountScreenOff] // eslint-disable-line react-hooks/exhaustive-deps
  );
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

      {/* Mid-session AccessibilityService switched off warning */}
      {Boolean(activeSession) &&
        blockSettings.blockDuringSessions &&
        blockedApps.length > 0 &&
        Platform.OS === 'android' &&
        !blockCaps.accessibilityEnabled && (
          <View style={styles.reconcileCard}>
            <Text style={styles.kicker}>APP BLOCKER DISABLED MID-SESSION</Text>
            <Text style={styles.reconcileText}>
              Accessibility permission was turned off. Chosen apps are not currently blocked.
            </Text>
            <Pressable onPress={() => setDisclosureOpen(true)} style={styles.secondaryPill}>
              <Text style={styles.secondaryPillText}>Re-enable App Blocker</Text>
            </Pressable>
          </View>
        )}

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
                const recovered = reconcileSession;
                setActiveSession(recovered);
                setReconcileSession(null);
                setFullScreenOpen(true);
                // Do Not Disturb and the end-of-session alert did not survive the app being killed: restore them.
                const rem = computeSessionRemainingSeconds(recovered, Date.now());
                const label = recovered.kind === 'study' ? 'Study' : 'Focus Session';
                if (recovered.status === 'active') {
                  activateInterruptions(rem && rem > 0 ? Math.ceil(rem / 60) : 0, label);
                }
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

      {awayBannerView}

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
                      <Pressable onPress={() => openDndAccessSettings()} style={styles.secondaryPill}>
                        <Text style={styles.secondaryPillText}>Grant DND Access</Text>
                      </Pressable>
                    )}
                    {caps?.nativeAvailable && (
                      <Pressable
                        onPress={() => {
                          suppressAwayDetectionFor(120_000);
                          openSystemModeSettings();
                        }}
                        style={styles.secondaryPill}
                      >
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

            {/* App Blocking Card */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.kicker}>APP BLOCKING</Text>
                  <Text style={styles.cardTitle}>
                    {Platform.OS === 'ios'
                      ? blockCaps.iosFamilyControlsEntitled
                        ? 'iOS Screen Time Shield'
                        : 'Unavailable on iOS'
                      : blockCaps.accessibilityEnabled
                        ? `Ready · ${blockedApps.length} app(s) selected`
                        : 'Permission needed (Android)'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    if (Platform.OS === 'android') {
                      setInstalledApps(listInstalledLaunchableApps());
                    }
                    setBlockModalOpen(true);
                  }}
                  style={styles.secondaryPill}
                >
                  <Text style={styles.secondaryPillText}>Manage</Text>
                </Pressable>
              </View>
              <Text style={styles.subHint}>
                {Platform.OS === 'ios'
                  ? 'iOS blocking requires Apple Family Controls (Screen Time) entitlement (currently disabled). PulseLife does not fake app blocking.'
                  : 'Strong friction during Focus/Study sessions or manual timed blocks. A determined user can still disable Accessibility permission in system settings.'}
              </Text>
              {Platform.OS === 'android' && !blockCaps.accessibilityEnabled && (
                <Pressable
                  onPress={() => setDisclosureOpen(true)}
                  style={styles.primaryPill}
                >
                  <Ionicons name="shield-outline" size={16} color={colors.surface} />
                  <Text style={styles.primaryPillText}>Enable App Blocker</Text>
                </Pressable>
              )}
            </View>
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
                          {distractionCounts[sess.id]
                            ? ` · ${distractionCounts[sess.id]} distraction${distractionCounts[sess.id] === 1 ? '' : 's'}`
                            : ''}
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

            {/* Peak Study Hours & 7x24 Heatmap */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.kicker}>PEAK STUDY HOURS</Text>
                <View style={styles.rowGap}>
                  {([30, 90] as const).map((w) => (
                    <Pressable
                      key={w}
                      onPress={() => {
                        setPeakDaysWindow(w);
                        setPeakAnalytics(getPeakStudyAnalyticsLocal(w, getTodayDateStr()));
                      }}
                      style={[
                        styles.windowPill,
                        peakDaysWindow === w && styles.windowPillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.windowPillText,
                          peakDaysWindow === w && styles.windowPillTextActive,
                        ]}
                      >
                        {w}d
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {!peakAnalytics.hasEnoughData ? (
                <Text style={styles.subHint}>
                  Need 7 days of data ({peakAnalytics.activeDaysCount}/7 active days in the last{' '}
                  {peakDaysWindow} days). Keep logging sessions to unlock your peak hour, best
                  weekday, and golden window.
                </Text>
              ) : (
                <>
                  <View style={styles.wrapRow}>
                    {peakAnalytics.bestHour && (
                      <View style={styles.insightChip}>
                        <Text style={styles.insightLabel}>BEST HOUR</Text>
                        <Text style={styles.insightVal}>
                          {String(peakAnalytics.bestHour.hour).padStart(2, '0')}:00
                        </Text>
                        <Text style={styles.subHint}>{peakAnalytics.bestHour.totalMin}m</Text>
                      </View>
                    )}
                    {peakAnalytics.bestWeekday && (
                      <View style={styles.insightChip}>
                        <Text style={styles.insightLabel}>BEST WEEKDAY</Text>
                        <Text style={styles.insightVal}>{peakAnalytics.bestWeekday.label}</Text>
                        <Text style={styles.subHint}>{peakAnalytics.bestWeekday.totalMin}m</Text>
                      </View>
                    )}
                    {peakAnalytics.goldenWindow && (
                      <View style={styles.insightChip}>
                        <Text style={styles.insightLabel}>GOLDEN WINDOW</Text>
                        <Text style={styles.insightVal}>
                          {String(peakAnalytics.goldenWindow.startHour).padStart(2, '0')}:00–
                          {String(peakAnalytics.goldenWindow.endHour % 24).padStart(2, '0')}:00
                        </Text>
                        <Text style={styles.subHint}>{peakAnalytics.goldenWindow.totalMin}m</Text>
                      </View>
                    )}
                  </View>

                  {/* 24h Hour-of-Day Bar Chart */}
                  {(() => {
                    const maxH = Math.max(15, ...peakAnalytics.hourBuckets.map((b) => b.totalMin));
                    return (
                      <View style={{ gap: 4 }}>
                        <Text style={styles.subHint}>By hour of day (local time)</Text>
                        <View style={styles.hourChartRow}>
                          {peakAnalytics.hourBuckets.map((b) => {
                            const hPct = b.totalMin > 0 ? Math.max(8, Math.round((b.totalMin / maxH) * 100)) : 0;
                            return (
                              <View key={b.hour} style={styles.hourBarCol}>
                                <View style={styles.hourBarTrack}>
                                  {hPct > 0 && (
                                    <View style={[styles.hourBarFill, { height: `${hPct}%` }]} />
                                  )}
                                </View>
                                <Text style={styles.hourBarLabel}>
                                  {b.hour % 6 === 0 ? String(b.hour) : ''}
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                      </View>
                    );
                  })()}

                  {/* 7x24 Weekday x Hour Heatmap */}
                  {(() => {
                    const maxCell = Math.max(
                      10,
                      ...peakAnalytics.heatmap.flatMap((r) => r.hours)
                    );
                    return (
                      <View style={{ gap: 4 }}>
                        <Text style={styles.subHint}>Weekday × Hour heatmap (Mon–Sun, 0–23h)</Text>
                        {peakAnalytics.heatmap.map((row) => (
                          <View key={row.weekday} style={styles.heatmapRow}>
                            <Text style={styles.heatmapDayLabel}>{row.label}</Text>
                            <View style={styles.heatmapCellsRow}>
                              {row.hours.map((m, hr) => {
                                const ratio = m / maxCell;
                                const bg =
                                  m <= 0
                                    ? colors.surfaceSubtle
                                    : ratio < 0.25
                                      ? 'rgba(79, 70, 229, 0.25)'
                                      : ratio < 0.5
                                        ? 'rgba(79, 70, 229, 0.5)'
                                        : ratio < 0.75
                                          ? 'rgba(79, 70, 229, 0.75)'
                                          : colors.brand.indigo;
                                return (
                                  <View
                                    key={hr}
                                    style={[styles.heatmapCell, { backgroundColor: bg }]}
                                  />
                                );
                              })}
                            </View>
                          </View>
                        ))}
                      </View>
                    );
                  })()}
                </>
              )}
            </View>

            {/* Personal Records */}
            <View style={styles.card}>
              <Text style={styles.kicker}>PERSONAL RECORDS</Text>
              <View style={styles.prGrid}>
                <View style={styles.prItem}>
                  <Text style={styles.prLabel}>Longest Session</Text>
                  <Text style={styles.prValue}>
                    {personalRecords.longestSession
                      ? `${personalRecords.longestSession.minutes}m`
                      : '—'}
                  </Text>
                  <Text style={styles.subHint}>
                    {personalRecords.longestSession
                      ? `${personalRecords.longestSession.label} · ${personalRecords.longestSession.dateStr}`
                      : 'No completed sessions'}
                  </Text>
                </View>
                <View style={styles.prItem}>
                  <Text style={styles.prLabel}>Best Day</Text>
                  <Text style={styles.prValue}>
                    {personalRecords.bestDay ? `${personalRecords.bestDay.minutes}m` : '—'}
                  </Text>
                  <Text style={styles.subHint}>
                    {personalRecords.bestDay ? personalRecords.bestDay.dateStr : '—'}
                  </Text>
                </View>
                <View style={styles.prItem}>
                  <Text style={styles.prLabel}>Best Week</Text>
                  <Text style={styles.prValue}>
                    {personalRecords.bestWeek ? `${personalRecords.bestWeek.minutes}m` : '—'}
                  </Text>
                  <Text style={styles.subHint}>
                    {personalRecords.bestWeek
                      ? `Week of ${personalRecords.bestWeek.weekStartStr}`
                      : '—'}
                  </Text>
                </View>
                <View style={styles.prItem}>
                  <Text style={styles.prLabel}>Longest Streak</Text>
                  <Text style={styles.prValue}>{personalRecords.longestStreak}d</Text>
                  <Text style={styles.subHint}>Consecutive active days</Text>
                </View>
                <View style={styles.prItem}>
                  <Text style={styles.prLabel}>Best Focus Score</Text>
                  <Text style={styles.prValue}>
                    {personalRecords.bestFocusScore
                      ? `${personalRecords.bestFocusScore.score}%`
                      : '—'}
                  </Text>
                  <Text style={styles.subHint}>
                    {personalRecords.bestFocusScore ? personalRecords.bestFocusScore.dateStr : '—'}
                  </Text>
                </View>
                <View style={styles.prItem}>
                  <Text style={styles.prLabel}>Most-Studied Subject</Text>
                  <Text style={styles.prValue} numberOfLines={1}>
                    {personalRecords.mostStudiedSubject
                      ? personalRecords.mostStudiedSubject.name
                      : '—'}
                  </Text>
                  <Text style={styles.subHint}>
                    {personalRecords.mostStudiedSubject
                      ? `${personalRecords.mostStudiedSubject.minutes}m total`
                      : '—'}
                  </Text>
                </View>
              </View>
            </View>

            {/* Blocked App Attempts (separate from leaving app) */}
            <View style={styles.card}>
              <Text style={styles.kicker}>BLOCKED APP ATTEMPTS</Text>
              <Text style={styles.statVal}>{blockAttempts.totalCount}</Text>
              <Text style={styles.subHint}>
                Counted separately from leaving PulseLife.
              </Text>
              {blockAttempts.byApp.length > 0 && (
                <View style={{ gap: 4, marginTop: 4 }}>
                  {blockAttempts.byApp.slice(0, 6).map((item) => (
                    <View key={item.packageName} style={styles.rowBetween}>
                      <Text style={styles.subjectName}>{item.appName}</Text>
                      <Text style={styles.subHint}>{item.count} attempt(s)</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Offline Friends Comparison */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.kicker}>FRIENDS COMPARISON (OFFLINE)</Text>
              </View>
              <Text style={styles.subHint}>
                Self-reported — cannot be verified. Share codes contain only weekly totals (no
                server, no accounts).
              </Text>
              <View style={styles.rowGap}>
                <Pressable
                  onPress={() => {
                    const code = buildMyWeekShareCodeLocal(
                      shareDisplayName.trim() || 'Me',
                      shareIncludeSubjects,
                      getTodayDateStr()
                    );
                    setGeneratedCode(code);
                    setShareModalOpen(true);
                  }}
                  style={[styles.smallBtn, { backgroundColor: colors.brand.indigo }]}
                >
                  <Text style={styles.smallBtnTextWhite}>Share my week</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setFriendCodeInput('');
                    setQrScannerOpen(false);
                    setAddFriendModalOpen(true);
                  }}
                  style={[styles.smallBtn, { backgroundColor: colors.surfaceSubtle }]}
                >
                  <Text style={styles.smallBtnText}>Add friend</Text>
                </Pressable>
              </View>

              {(() => {
                const board = [
                  {
                    id: '__me__',
                    name: `${shareDisplayName.trim() || 'You'} (You)`,
                    weekMin: stats.weekMin,
                    streak: stats.currentStreak,
                    avgFocusScore: personalRecords.bestFocusScore?.score ?? 100,
                    subjects: undefined as string[] | undefined,
                    isMe: true,
                  },
                  ...friends.map((f) => ({
                    id: f.id,
                    name: f.name,
                    weekMin: f.weekMin,
                    streak: f.streak,
                    avgFocusScore: f.avgFocusScore,
                    subjects: f.subjects,
                    isMe: false,
                  })),
                ].sort((a, b) => b.weekMin - a.weekMin);

                return board.map((entry, idx) => (
                  <View key={entry.id} style={styles.historyRow}>
                    <Text style={styles.rankBadge}>#{idx + 1}</Text>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.subjectName}>{entry.name}</Text>
                      <Text style={styles.subHint}>
                        {entry.weekMin}m this week · {entry.streak}d streak · {entry.avgFocusScore}%
                        focus
                        {entry.subjects && entry.subjects.length > 0
                          ? ` · ${entry.subjects.join(', ')}`
                          : ''}
                      </Text>
                    </View>
                    {!entry.isMe && (
                      <Pressable
                        onPress={() => {
                          deleteFriendLocal(entry.id);
                          refreshAll();
                        }}
                        style={styles.iconAction}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.slate.secondary} />
                      </Pressable>
                    )}
                  </View>
                ));
              })()}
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
            {settings.awayMode !== 'off' && (
              <Text style={styles.fsAwayLine}>
                {awaySummary.count === 0
                  ? 'No distractions so far'
                  : `Left the app ${awaySummary.count}× · ${formatAwayDuration(awaySummary.totalAwayS)} away`}
                {settings.awayMode === 'strict' ? ' · Strict' : ''}
              </Text>
            )}
            {awayBannerView}
            <View style={styles.fsHonestBox}>
              <Text style={styles.fsHonestText}>
                {dndActive
                  ? 'System DND active (starred/repeat calls & alarms allowed). PulseLife reminders paused.'
                  : dndBannerMsg ?? 'PulseLife reminders paused. System DND is not active.'}
              </Text>
              {!dndActive && Platform.OS === 'android' && (
                <Pressable onPress={handleFixDnd} style={styles.fsDndBtn}>
                  <Text style={styles.fsDndBtnText}>
                    {caps && !caps.hasPolicyAccess ? 'Grant Do Not Disturb access' : 'Turn on Do Not Disturb'}
                  </Text>
                </Pressable>
              )}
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
            <Text style={styles.cardTitle}>Away Detection</Text>
            <Text style={styles.subHint}>
              Notices when you leave PulseLife during a session (home button, switching apps, a call screen). It cannot
              tell the home screen from another app, so it reports "left the app".
            </Text>
            <View style={styles.rowGap}>
              {(['off', 'gentle', 'strict'] as const).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setSettings(saveFocusSettingsLocal({ awayMode: m }))}
                  style={[styles.modeChip, settings.awayMode === m && styles.modeChipActive]}
                >
                  <Text style={[styles.modeChipText, settings.awayMode === m && styles.modeChipTextActive]}>
                    {m === 'off' ? 'Off' : m === 'gentle' ? 'Gentle' : 'Strict'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.subHint}>
              {settings.awayMode === 'off'
                ? 'Nothing is tracked when you leave the app.'
                : settings.awayMode === 'gentle'
                  ? 'Counts each absence, nudges you to come back, and lowers your focus score. The timer keeps running.'
                  : 'Pauses the timer while you are away. If you stay away too long, the session is ended.'}
            </Text>
            {settings.awayMode !== 'off' && (
              <>
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Ignore under (s)</Text>
                    <TextInput
                      value={String(settings.awayGraceS)}
                      onChangeText={(t) => {
                        const n = Math.round(Number(t));
                        if (Number.isFinite(n) && n >= 0) setSettings(saveFocusSettingsLocal({ awayGraceS: n }));
                      }}
                      keyboardType="number-pad"
                      style={styles.input}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Nudge after (s)</Text>
                    <TextInput
                      value={String(settings.awayNudgeS)}
                      onChangeText={(t) => {
                        const n = Math.round(Number(t));
                        if (Number.isFinite(n) && n > 0) setSettings(saveFocusSettingsLocal({ awayNudgeS: n }));
                      }}
                      keyboardType="number-pad"
                      style={styles.input}
                    />
                  </View>
                  {settings.awayMode === 'strict' && (
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>End after (min)</Text>
                      <TextInput
                        value={String(settings.awayAbandonMin)}
                        onChangeText={(t) => {
                          const n = Math.round(Number(t));
                          if (Number.isFinite(n) && n >= 0) setSettings(saveFocusSettingsLocal({ awayAbandonMin: n }));
                        }}
                        keyboardType="number-pad"
                        style={styles.input}
                      />
                    </View>
                  )}
                </View>
                {Platform.OS === 'android' && (
                  <View style={styles.rowBetween}>
                    <Text style={styles.label}>Count a locked screen as a distraction</Text>
                    <Switch
                      value={settings.awayCountScreenOff}
                      onValueChange={(v) => setSettings(saveFocusSettingsLocal({ awayCountScreenOff: v }))}
                    />
                  </View>
                )}
              </>
            )}

            {Platform.OS === 'android' && (
              <View style={styles.diagBox}>
                <Text style={styles.label}>Do Not Disturb troubleshooting</Text>
                <View style={styles.rowGap}>
                  <Pressable onPress={runDndDiagnostics} disabled={diagBusy} style={styles.secondaryPill}>
                    <Text style={styles.secondaryPillText}>Check status</Text>
                  </Pressable>
                  <Pressable onPress={runDndTest} disabled={diagBusy} style={styles.secondaryPill}>
                    <Text style={styles.secondaryPillText}>Test for 5 s</Text>
                  </Pressable>
                  <Pressable onPress={() => openDndAccessSettings()} style={styles.secondaryPill}>
                    <Text style={styles.secondaryPillText}>Access settings</Text>
                  </Pressable>
                </View>
                {diagText && <Text style={styles.diagText}>{diagText}</Text>}
              </View>
            )}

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

      {/* ── SHARE MY WEEK MODAL ── */}
      <Modal visible={shareModalOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>Share My Week</Text>
            <Pressable onPress={() => setShareModalOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
            <Text style={styles.subHint}>
              Creates a compact offline code with your display name, this week’s study minutes,
              streak, and average focus score. Self-reported — cannot be verified.
            </Text>
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Display name</Text>
              <TextInput
                style={styles.input}
                value={shareDisplayName}
                onChangeText={(txt) => {
                  setShareDisplayName(txt);
                  if (txt.trim()) {
                    setGeneratedCode(
                      buildMyWeekShareCodeLocal(
                        txt.trim(),
                        shareIncludeSubjects,
                        getTodayDateStr()
                      )
                    );
                  }
                }}
                placeholder="Your name"
                maxLength={32}
              />
            </View>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Include subject names</Text>
                <Text style={styles.subHint}>Off = weekly aggregates only</Text>
              </View>
              <Switch
                value={shareIncludeSubjects}
                onValueChange={(v) => {
                  setShareIncludeSubjects(v);
                  setGeneratedCode(
                    buildMyWeekShareCodeLocal(
                      shareDisplayName.trim() || 'Me',
                      v,
                      getTodayDateStr()
                    )
                  );
                }}
              />
            </View>
            <View style={styles.diagBox}>
              <Text style={styles.kicker}>YOUR SHARE CODE (SELECTABLE)</Text>
              <Text selectable style={styles.diagText}>
                {generatedCode}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                Share.share({
                  message: `PulseLife Weekly Study Summary (self-reported):\n${generatedCode}`,
                }).catch(() => {});
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Share Code</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* ── ADD FRIEND MODAL (PASTE OR QR SCAN) ── */}
      <Modal visible={addFriendModalOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>Add Friend (Offline)</Text>
            <Pressable
              onPress={() => {
                setQrScannerOpen(false);
                setAddFriendModalOpen(false);
              }}
            >
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
            <Text style={styles.subHint}>
              Paste a friend’s PLW1 code or scan a QR code. Numbers are self-reported and stored
              only on this device.
            </Text>

            {qrScannerOpen ? (
              <View style={{ gap: 10 }}>
                <View style={styles.qrCameraWrap}>
                  <CameraView
                    style={{ flex: 1 }}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={({ data }) => {
                      if (!data) return;
                      setQrScannerOpen(false);
                      try {
                        importFriendShareCodeLocal(data);
                        refreshAll();
                        setAddFriendModalOpen(false);
                      } catch (e) {
                        setFriendCodeInput(data);
                        Alert.alert(
                          'Invalid QR Code',
                          e instanceof Error ? e.message : 'Could not parse friend code.'
                        );
                      }
                    }}
                  />
                </View>
                <Pressable
                  onPress={() => setQrScannerOpen(false)}
                  style={styles.secondaryPill}
                >
                  <Text style={styles.secondaryPillText}>Close Scanner</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                onPress={async () => {
                  const granted =
                    cameraPermission?.granted || (await requestCameraPermission()).granted;
                  if (!granted) {
                    Alert.alert(
                      'Camera Permission Needed',
                      'Allow camera access to scan a friend QR code, or paste the PLW1 code below.'
                    );
                    return;
                  }
                  setQrScannerOpen(true);
                }}
                style={[styles.secondaryPill, { alignSelf: 'stretch', alignItems: 'center' }]}
              >
                <Text style={styles.secondaryPillText}>Scan QR Code</Text>
              </Pressable>
            )}

            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Friend code (PLW1:...)</Text>
              <TextInput
                style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
                value={friendCodeInput}
                onChangeText={setFriendCodeInput}
                placeholder="PLW1:..."
                multiline
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <Pressable
              onPress={() => {
                try {
                  importFriendShareCodeLocal(friendCodeInput);
                  refreshAll();
                  setAddFriendModalOpen(false);
                } catch (e) {
                  Alert.alert(
                    'Invalid Friend Code',
                    e instanceof Error ? e.message : 'Could not parse friend code.'
                  );
                }
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Import Friend</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* ── APP BLOCK LIST & CONTROLS MODAL ── */}
      <Modal visible={blockModalOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>App Blocking</Text>
            <Pressable onPress={() => setBlockModalOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
            {Platform.OS === 'ios' ? (
              <View style={styles.diagBox}>
                <Text style={styles.kicker}>IOS SCREEN TIME</Text>
                <Text style={styles.diagText}>
                  {blockCaps.iosFamilyControlsEntitled
                    ? 'Family Controls entitlement detected. ManagedSettings shield is ready.'
                    : 'iOS app blocking is unavailable without Apple’s Family Controls (Screen Time) entitlement, which requires Apple approval. PulseLife keeps this behind a disabled feature flag and does not fake blocking.'}
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.diagBox}>
                  <Text style={styles.kicker}>ACCESSIBILITY SERVICE</Text>
                  <Text style={styles.diagText}>
                    Status: {blockCaps.accessibilityEnabled ? 'Enabled' : 'Not enabled'} · Never
                    blocks PulseLife, SystemUI, Launcher, Phone/In-Call UI, Emergency, or Settings.
                  </Text>
                  {!blockCaps.accessibilityEnabled && (
                    <Pressable onPress={() => setDisclosureOpen(true)} style={styles.primaryBtn}>
                      <Text style={styles.primaryBtnText}>Review Disclosure & Enable</Text>
                    </Pressable>
                  )}
                </View>

                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Block during Focus/Study sessions</Text>
                    <Text style={styles.subHint}>
                      {activeSession
                        ? 'Locked while a session is active (cannot be turned off casually).'
                        : 'Automatically blocks selected apps when a session starts.'}
                    </Text>
                  </View>
                  <Switch
                    value={blockSettings.blockDuringSessions}
                    disabled={Boolean(activeSession)}
                    onValueChange={(v) => {
                      const next = setBlockDuringSessionsLocal(v, Boolean(activeSession));
                      setBlockSettings(next);
                      syncAppBlockerWithState(Boolean(activeSession));
                    }}
                  />
                </View>

                <View style={{ gap: 8 }}>
                  <Text style={styles.kicker}>MANUAL TIMED BLOCK</Text>
                  <View style={styles.rowGap}>
                    {[15, 30, 60].map((mins) => (
                      <Pressable
                        key={mins}
                        onPress={() => {
                          startManualBlockLocal(mins);
                          syncAppBlockerWithState(Boolean(activeSession));
                          refreshAll();
                        }}
                        style={[styles.smallBtn, { backgroundColor: colors.surfaceSubtle }]}
                      >
                        <Text style={styles.smallBtnText}>Block {mins}m</Text>
                      </Pressable>
                    ))}
                    {!activeSession && blockSettings.manualBlockUntil && (
                      <Pressable
                        onPress={() => {
                          stopManualBlockLocal(false);
                          syncAppBlockerWithState(false);
                          refreshAll();
                        }}
                        style={[styles.smallBtn, { backgroundColor: '#FEE2E2' }]}
                      >
                        <Text style={[styles.smallBtnText, { color: '#B91C1C' }]}>Stop</Text>
                      </Pressable>
                    )}
                  </View>
                </View>

                <View style={{ gap: 8 }}>
                  <Text style={styles.kicker}>ONE-TAP PRESETS (INSTALLED)</Text>
                  <Text style={styles.subHint}>
                    Note: Blocking WhatsApp or Telegram also blocks their calling screens.
                  </Text>
                  <View style={styles.wrapRow}>
                    {APP_BLOCK_PRESETS.map((preset) => {
                      const matched = installedApps.filter((a) =>
                        preset.packages.includes(a.packageName)
                      );
                      if (matched.length === 0) return null;
                      const allSelected = matched.every((m) =>
                        blockedApps.some((b) => b.packageName === m.packageName)
                      );
                      return (
                        <Pressable
                          key={preset.id}
                          onPress={() => {
                            if (activeSession) {
                              Alert.alert('Session Active', 'Finish your session before removing blocked apps.');
                              return;
                            }
                            if (preset.callingWarning && !allSelected) {
                              Alert.alert('Calling Screen Notice', preset.callingWarning);
                            }
                            for (const m of matched) {
                              if (allSelected) {
                                removeBlockedAppLocal(m.packageName);
                              } else {
                                addBlockedAppLocal(m.packageName, m.appName);
                              }
                            }
                            setBlockedApps(listBlockedAppsLocal());
                            syncAppBlockerWithState(Boolean(activeSession));
                          }}
                          style={[
                            styles.windowPill,
                            allSelected && styles.windowPillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.windowPillText,
                              allSelected && styles.windowPillTextActive,
                            ]}
                          >
                            {preset.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={{ gap: 8 }}>
                  <Text style={styles.kicker}>
                    ALL LAUNCHABLE APPS ({installedApps.length})
                  </Text>
                  <TextInput
                    value={appSearch}
                    onChangeText={setAppSearch}
                    placeholder="Search installed apps..."
                    style={styles.input}
                  />
                  {installedApps.length === 0 ? (
                    <Text style={styles.subHint}>
                      No launchable apps returned (requires Android development build).
                    </Text>
                  ) : (
                    installedApps
                      .filter((a) => {
                        if (isNeverBlockPackage(a.packageName)) return false;
                        const q = appSearch.trim().toLowerCase();
                        return !q || a.appName.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q);
                      })
                      .slice(0, 40)
                      .map((app) => {
                        const isBlocked = blockedApps.some(
                          (b) => b.packageName === app.packageName
                        );
                        return (
                          <Pressable
                            key={app.packageName}
                            onPress={() => {
                              if (activeSession && isBlocked) {
                                Alert.alert(
                                  'Session Active',
                                  'Blocked apps cannot be removed mid-session.'
                                );
                                return;
                              }
                              if (isBlocked) {
                                removeBlockedAppLocal(app.packageName);
                              } else {
                                addBlockedAppLocal(app.packageName, app.appName);
                              }
                              setBlockedApps(listBlockedAppsLocal());
                              syncAppBlockerWithState(Boolean(activeSession));
                            }}
                            style={styles.historyRow}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={styles.subjectName}>{app.appName}</Text>
                              <Text style={styles.subHint}>{app.packageName}</Text>
                            </View>
                            <Ionicons
                              name={isBlocked ? 'checkmark-circle' : 'ellipse-outline'}
                              size={22}
                              color={isBlocked ? colors.brand.indigo : colors.slate.secondary}
                            />
                          </Pressable>
                        );
                      })
                  )}
                </View>
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* ── ACCESSIBILITY PROMINENT DISCLOSURE MODAL ── */}
      <Modal visible={disclosureOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <Text style={styles.cardTitle}>App Blocker Disclosure</Text>
            <Pressable onPress={() => setDisclosureOpen(false)}>
              <Ionicons name="close" size={24} color={colors.slate.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
            <Text style={styles.cardTitle}>What PulseLife Accessibility Service reads</Text>
            <Text style={styles.subHint}>
              PulseLife uses Android’s AccessibilityService solely to detect when an app on your
              Focus Block List enters the foreground during an active Focus/Study session or timed
              block.
            </Text>
            <Text style={styles.label}>
              • Only the foreground app’s package name is checked locally on your device.
            </Text>
            <Text style={styles.label}>
              • Window text, keystrokes, and screen contents are NOT read, stored, or transmitted.
            </Text>
            <Text style={styles.label}>
              • Only local blocked-attempt counts are stored in your device database.
            </Text>
            <View style={styles.diagBox}>
              <Text style={styles.kicker}>ANDROID 13+ SIDELOADED APK HELP</Text>
              <Text style={styles.diagText}>
                If Android grays out Accessibility with “Restricted setting”, open App Info → tap
                the ⋮ menu (top-right) → “Allow restricted settings”, then return to Accessibility.
              </Text>
              <Pressable
                onPress={() => {
                  suppressAwayDetectionFor(120_000);
                  getAppBlockerBackend().openAppDetailsSettings();
                }}
                style={styles.secondaryPill}
              >
                <Text style={styles.secondaryPillText}>Open App Info (Restricted Settings)</Text>
              </Pressable>
            </View>
            <Pressable
              onPress={() => {
                setDisclosureOpen(false);
                suppressAwayDetectionFor(120_000);
                getAppBlockerBackend().openAccessibilitySettings();
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Continue to Accessibility Settings</Text>
            </Pressable>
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
  fsAwayLine: { color: '#94A3B8', fontSize: 13, fontWeight: '700', textAlign: 'center' },
  fsDndBtn: { marginTop: 10, alignSelf: 'center', backgroundColor: colors.brand.indigo, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  fsDndBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  awayBannerBox: { backgroundColor: '#FEF3C7', borderRadius: 14, padding: 12, marginHorizontal: 16, marginTop: 8, gap: 8 },
  awayBannerText: { color: '#92400E', fontSize: 13, fontWeight: '700' },
  awayBtn: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, alignItems: 'center' },
  awayBtnText: { color: '#92400E', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  modeChip: { flex: 1, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.surfaceSubtle, alignItems: 'center' },
  modeChipActive: { backgroundColor: colors.brand.indigo },
  modeChipText: { fontSize: 13, fontWeight: '800', color: colors.slate.primary },
  modeChipTextActive: { color: colors.surface },
  diagBox: { backgroundColor: colors.surfaceSubtle, borderRadius: 14, padding: 12, gap: 8 },
  diagText: { fontSize: 12, color: colors.slate.primary, lineHeight: 18 },
  fsControls: { flexDirection: 'row', gap: 10 },
  fsBtn: { flex: 1, paddingVertical: 16, borderRadius: 16, alignItems: 'center' },
  fsBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  modalSafe: { flex: 1, backgroundColor: colors.surface },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  swatch: { width: 28, height: 28, borderRadius: 14 },
  swatchActive: { borderWidth: 3, borderColor: colors.slate.primary },
  windowPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: colors.surfaceSubtle },
  windowPillActive: { backgroundColor: colors.brand.indigo },
  windowPillText: { fontSize: 11, fontWeight: '800', color: colors.slate.primary },
  windowPillTextActive: { color: colors.surface },
  insightChip: { minWidth: '30%', flex: 1, backgroundColor: colors.surfaceSubtle, borderRadius: 12, padding: 10, gap: 2 },
  insightLabel: { fontSize: 9, fontWeight: '800', color: colors.brand.indigo, letterSpacing: 0.4 },
  insightVal: { fontSize: 16, fontWeight: '900', color: colors.slate.primary },
  hourChartRow: { flexDirection: 'row', alignItems: 'flex-end', height: 76, gap: 2, paddingTop: 6 },
  hourBarCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  hourBarTrack: { width: '100%', height: 54, backgroundColor: colors.surfaceSubtle, borderRadius: 3, justifyContent: 'flex-end', overflow: 'hidden' },
  hourBarFill: { width: '100%', backgroundColor: colors.brand.indigo, borderRadius: 3 },
  hourBarLabel: { fontSize: 8, fontWeight: '700', color: colors.slate.secondary, marginTop: 2 },
  heatmapRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heatmapDayLabel: { width: 26, fontSize: 9, fontWeight: '700', color: colors.slate.secondary },
  heatmapCellsRow: { flex: 1, flexDirection: 'row', gap: 2 },
  heatmapCell: { flex: 1, height: 11, borderRadius: 2 },
  prGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  prItem: { width: '48%', backgroundColor: colors.surfaceSubtle, borderRadius: 12, padding: 10, gap: 2 },
  prLabel: { fontSize: 10, fontWeight: '800', color: colors.slate.secondary },
  prValue: { fontSize: 18, fontWeight: '900', color: colors.slate.primary },
  rankBadge: { width: 28, fontSize: 13, fontWeight: '900', color: colors.brand.indigo },
  qrCameraWrap: { height: 240, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' },
});
