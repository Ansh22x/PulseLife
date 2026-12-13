export type FocusKind = 'focus' | 'study';
export type FocusStatus = 'active' | 'paused' | 'completed' | 'abandoned';

export interface StudySubjectRecord {
  id: string;
  name: string;
  color: string;
  daily_goal_min: number | null;
  archived: boolean;
  created_at: string;
}

export interface FocusSessionRecord {
  id: string;
  kind: FocusKind;
  subject_id: string | null;
  planned_min: number | null;
  started_at: string;
  ended_at: string | null;
  paused_total_s: number;
  paused_at?: string | null;
  status: FocusStatus;
  note: string | null;
}

export interface PomodoroConfig {
  workMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  cyclesBeforeLongBreak: number;
}

export type PomodoroPhase = 'work' | 'short_break' | 'long_break';

export interface PomodoroPlanStep {
  cycleIndex: number; // 1-based work cycle index
  phase: PomodoroPhase;
  durationMin: number;
}

export interface DayFocusBucket {
  dateStr: string;
  focusMin: number;
  studyMin: number;
  totalMin: number;
}

export interface SubjectFocusBucket {
  subjectId: string | null;
  name: string;
  color: string;
  dailyGoalMin: number | null;
  todayMin: number;
  weekMin: number;
  monthMin: number;
  goalPct: number | null;
}

export interface FocusStatsSummary {
  todayMin: number;
  todayFocusMin: number;
  todayStudyMin: number;
  weekMin: number;
  monthMin: number;
  currentStreak: number;
  longestStreak: number;
  dailyBars7: DayFocusBucket[];
  dailyBars30: DayFocusBucket[];
  bySubject: SubjectFocusBucket[];
}

export const DEFAULT_POMODORO_CONFIG: PomodoroConfig = {
  workMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  cyclesBeforeLongBreak: 4,
};

function parseTimestampMs(iso: string | number | null | undefined): number | null {
  if (iso === null || iso === undefined) return null;
  if (typeof iso === 'number') return Number.isFinite(iso) ? iso : null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Formats a timestamp into local YYYY-MM-DD using the local calendar.
 */
export function localDateKeyFromTimestamp(ts: string | number): string {
  const ms = parseTimestampMs(ts);
  const dt = new Date(ms ?? 0);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftLocalDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

/**
 * Computes active elapsed seconds for a session from absolute timestamps and accumulated pauses.
 * Clamps to >= 0 to stay resilient against backward device clock changes.
 */
export function computeSessionElapsedSeconds(
  session: Pick<FocusSessionRecord, 'started_at' | 'ended_at' | 'paused_total_s' | 'paused_at' | 'status'>,
  nowMs: number = Date.now()
): number {
  const startMs = parseTimestampMs(session.started_at);
  if (startMs === null) return 0;

  const endMsRaw =
    session.status === 'completed' || session.status === 'abandoned'
      ? parseTimestampMs(session.ended_at) ?? nowMs
      : session.status === 'paused'
        ? parseTimestampMs(session.paused_at) ?? nowMs
        : nowMs;

  const wallS = Math.max(0, Math.floor((endMsRaw - startMs) / 1000));
  const pausedS = Math.max(0, Math.floor(session.paused_total_s || 0));
  return Math.max(0, wallS - pausedS);
}

/**
 * Remaining countdown seconds when planned_min is set; returns null for open-ended sessions.
 */
export function computeSessionRemainingSeconds(
  session: Pick<FocusSessionRecord, 'planned_min' | 'started_at' | 'ended_at' | 'paused_total_s' | 'paused_at' | 'status'>,
  nowMs: number = Date.now()
): number | null {
  if (session.planned_min === null || session.planned_min === undefined || session.planned_min <= 0) {
    return null;
  }
  const plannedS = Math.round(session.planned_min * 60);
  const elapsedS = computeSessionElapsedSeconds(session, nowMs);
  return Math.max(0, plannedS - elapsedS);
}

/**
 * Generates a full Pomodoro cycle plan (default: 4 x 25m work / 5m short break, then 15m long break).
 */
export function buildPomodoroCycle(partial?: Partial<PomodoroConfig>): PomodoroPlanStep[] {
  const workMin = Math.max(1, Math.min(180, Math.round(partial?.workMin ?? DEFAULT_POMODORO_CONFIG.workMin)));
  const shortBreakMin = Math.max(1, Math.min(60, Math.round(partial?.shortBreakMin ?? DEFAULT_POMODORO_CONFIG.shortBreakMin)));
  const longBreakMin = Math.max(1, Math.min(90, Math.round(partial?.longBreakMin ?? DEFAULT_POMODORO_CONFIG.longBreakMin)));
  const cycles = Math.max(1, Math.min(12, Math.round(partial?.cyclesBeforeLongBreak ?? DEFAULT_POMODORO_CONFIG.cyclesBeforeLongBreak)));

  const steps: PomodoroPlanStep[] = [];
  for (let i = 1; i <= cycles; i++) {
    steps.push({ cycleIndex: i, phase: 'work', durationMin: workMin });
    if (i < cycles) {
      steps.push({ cycleIndex: i, phase: 'short_break', durationMin: shortBreakMin });
    } else {
      steps.push({ cycleIndex: i, phase: 'long_break', durationMin: longBreakMin });
    }
  }
  return steps;
}

/**
 * Splits a session's active minutes across local calendar days (handles midnight crossings and DST).
 * Uses wall-clock local midnight boundaries and scales active elapsed time proportionally across spanned days.
 */
export function splitSessionAcrossLocalDays(
  session: FocusSessionRecord,
  nowMs: number = Date.now()
): Array<{ dateStr: string; minutes: number }> {
  const startMs = parseTimestampMs(session.started_at);
  if (startMs === null) return [];

  const activeS = computeSessionElapsedSeconds(session, nowMs);
  if (activeS <= 0) return [];
  const totalActiveMin = activeS / 60;

  const endMs =
    session.status === 'completed' || session.status === 'abandoned'
      ? Math.max(startMs, parseTimestampMs(session.ended_at) ?? nowMs)
      : session.status === 'paused'
        ? Math.max(startMs, parseTimestampMs(session.paused_at) ?? nowMs)
        : Math.max(startMs, nowMs);

  const startDay = localDateKeyFromTimestamp(startMs);
  const endDay = localDateKeyFromTimestamp(endMs);
  if (startDay === endDay || endMs <= startMs) {
    return [{ dateStr: startDay, minutes: totalActiveMin }];
  }

  // Walk local midnight boundaries from startMs to endMs (DST-safe via local Date constructor)
  const segments: Array<{ dateStr: string; spanMs: number }> = [];
  let cursorMs = startMs;
  let guard = 0;
  while (cursorMs < endMs && guard < 60) {
    guard += 1;
    const dt = new Date(cursorMs);
    const nextMidnight = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1, 0, 0, 0, 0).getTime();
    const segEnd = Math.min(endMs, nextMidnight > cursorMs ? nextMidnight : endMs);
    segments.push({
      dateStr: localDateKeyFromTimestamp(cursorMs),
      spanMs: Math.max(0, segEnd - cursorMs),
    });
    if (segEnd <= cursorMs) break;
    cursorMs = segEnd;
  }

  const totalSpan = segments.reduce((acc, s) => acc + s.spanMs, 0);
  if (totalSpan <= 0) {
    return [{ dateStr: startDay, minutes: totalActiveMin }];
  }

  return segments
    .filter((s) => s.spanMs > 0)
    .map((s) => ({
      dateStr: s.dateStr,
      minutes: (s.spanMs / totalSpan) * totalActiveMin,
    }));
}

/**
 * Computes current and longest daily streak from a map of YYYY-MM-DD -> minutes.
 * A day counts toward a streak if total minutes >= 1.
 * Current streak stays alive if today has >= 1 min OR yesterday has >= 1 min.
 */
export function computeFocusStreaks(
  dayMinutes: Record<string, number>,
  referenceDateStr: string
): { currentStreak: number; longestStreak: number } {
  const activeDays = Object.entries(dayMinutes)
    .filter(([, mins]) => Math.round(mins) >= 1)
    .map(([d]) => d)
    .sort();

  if (activeDays.length === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  const activeSet = new Set(activeDays);

  // Longest streak across all recorded days
  let longest = 0;
  let run = 0;
  let prevDay: string | null = null;
  for (const day of activeDays) {
    if (prevDay && shiftLocalDateStr(prevDay, 1) === day) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prevDay = day;
  }

  // Current streak ending today (or yesterday if today hasn't started yet)
  let current = 0;
  let cursor = activeSet.has(referenceDateStr)
    ? referenceDateStr
    : activeSet.has(shiftLocalDateStr(referenceDateStr, -1))
      ? shiftLocalDateStr(referenceDateStr, -1)
      : null;

  while (cursor && activeSet.has(cursor)) {
    current += 1;
    cursor = shiftLocalDateStr(cursor, -1);
  }

  return { currentStreak: current, longestStreak: longest };
}

/**
 * Aggregates focus/study sessions into today, 7-day, 30-day, daily bars, streaks, and per-subject goal progress.
 * Abandoned sessions are excluded from completed/active stats.
 */
export function computeFocusStats(
  sessions: FocusSessionRecord[],
  subjects: StudySubjectRecord[],
  referenceDateStr: string,
  nowMs: number = Date.now()
): FocusStatsSummary {
  const dayFocus: Record<string, number> = {};
  const dayStudy: Record<string, number> = {};
  const dayTotal: Record<string, number> = {};

  const weekStart = shiftLocalDateStr(referenceDateStr, -6);
  const monthStart = shiftLocalDateStr(referenceDateStr, -29);

  const subjectMap = new Map<string, StudySubjectRecord>();
  for (const subj of subjects) {
    subjectMap.set(subj.id, subj);
  }

  const subjectAgg = new Map<
    string,
    { subjectId: string | null; name: string; color: string; dailyGoalMin: number | null; todayMin: number; weekMin: number; monthMin: number }
  >();

  for (const subj of subjects) {
    if (!subj.archived) {
      subjectAgg.set(subj.id, {
        subjectId: subj.id,
        name: subj.name,
        color: subj.color,
        dailyGoalMin: subj.daily_goal_min,
        todayMin: 0,
        weekMin: 0,
        monthMin: 0,
      });
    }
  }

  for (const session of sessions) {
    if (session.status === 'abandoned') continue;
    const slices = splitSessionAcrossLocalDays(session, nowMs);
    for (const slice of slices) {
      const { dateStr, minutes } = slice;
      dayTotal[dateStr] = (dayTotal[dateStr] ?? 0) + minutes;
      if (session.kind === 'focus') {
        dayFocus[dateStr] = (dayFocus[dateStr] ?? 0) + minutes;
      } else {
        dayStudy[dateStr] = (dayStudy[dateStr] ?? 0) + minutes;
      }

      if (session.subject_id) {
        const subj = subjectMap.get(session.subject_id);
        const key = session.subject_id;
        if (!subjectAgg.has(key)) {
          subjectAgg.set(key, {
            subjectId: key,
            name: subj?.name ?? 'Deleted Subject',
            color: subj?.color ?? '#6366F1',
            dailyGoalMin: subj?.daily_goal_min ?? null,
            todayMin: 0,
            weekMin: 0,
            monthMin: 0,
          });
        }
        const entry = subjectAgg.get(key)!;
        if (dateStr === referenceDateStr) entry.todayMin += minutes;
        if (dateStr >= weekStart && dateStr <= referenceDateStr) entry.weekMin += minutes;
        if (dateStr >= monthStart && dateStr <= referenceDateStr) entry.monthMin += minutes;
      }
    }
  }

  const buildBars = (days: number): DayFocusBucket[] => {
    const out: DayFocusBucket[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = shiftLocalDateStr(referenceDateStr, -i);
      const focusMin = Math.round(dayFocus[d] ?? 0);
      const studyMin = Math.round(dayStudy[d] ?? 0);
      out.push({
        dateStr: d,
        focusMin,
        studyMin,
        totalMin: Math.round((dayFocus[d] ?? 0) + (dayStudy[d] ?? 0)),
      });
    }
    return out;
  };

  const dailyBars7 = buildBars(7);
  const dailyBars30 = buildBars(30);

  const todayFocusMin = Math.round(dayFocus[referenceDateStr] ?? 0);
  const todayStudyMin = Math.round(dayStudy[referenceDateStr] ?? 0);
  const todayMin = Math.round(dayTotal[referenceDateStr] ?? 0);
  const weekMin = dailyBars7.reduce((acc, b) => acc + b.totalMin, 0);
  const monthMin = dailyBars30.reduce((acc, b) => acc + b.totalMin, 0);

  const { currentStreak, longestStreak } = computeFocusStreaks(dayTotal, referenceDateStr);

  const bySubject: SubjectFocusBucket[] = Array.from(subjectAgg.values()).map((s) => {
    const todayRounded = Math.round(s.todayMin);
    const goalPct =
      s.dailyGoalMin && s.dailyGoalMin > 0
        ? Math.min(100, Math.round((todayRounded / s.dailyGoalMin) * 100))
        : null;
    return {
      subjectId: s.subjectId,
      name: s.name,
      color: s.color,
      dailyGoalMin: s.dailyGoalMin,
      todayMin: todayRounded,
      weekMin: Math.round(s.weekMin),
      monthMin: Math.round(s.monthMin),
      goalPct,
    };
  });

  return {
    todayMin,
    todayFocusMin,
    todayStudyMin,
    weekMin,
    monthMin,
    currentStreak,
    longestStreak,
    dailyBars7,
    dailyBars30,
    bySubject,
  };
}
