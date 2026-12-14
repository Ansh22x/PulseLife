import {
  computeFocusStreaks,
  computeSessionElapsedSeconds,
  localDateKeyFromTimestamp,
  splitSessionAcrossLocalDays,
} from './focus.ts';
import type { FocusSessionRecord, StudySubjectRecord } from './focus.ts';

export interface HourBucket {
  hour: number; // 0..23
  totalMin: number;
}

export interface WeekdayRow {
  weekday: number; // 0=Mon..6=Sun
  label: string;
  totalMin: number;
  hours: number[]; // length 24
}

export interface GoldenWindow {
  startHour: number; // 0..23
  endHour: number; // exclusive hour 1..24 (wraps 24->0)
  totalMin: number;
}

export interface PeakStudyAnalytics {
  daysWindow: 30 | 90;
  activeDaysCount: number;
  hasEnoughData: boolean; // >= 7 active days
  hourBuckets: HourBucket[];
  heatmap: WeekdayRow[];
  bestHour: { hour: number; totalMin: number } | null;
  bestWeekday: { weekday: number; label: string; totalMin: number } | null;
  goldenWindow: GoldenWindow | null;
}

export interface PersonalRecordsSummary {
  longestSession: { sessionId: string; minutes: number; dateStr: string; label: string } | null;
  bestDay: { dateStr: string; minutes: number } | null;
  bestWeek: { weekStartStr: string; minutes: number } | null;
  longestStreak: number;
  bestFocusScore: { sessionId: string; score: number; dateStr: string } | null;
  mostStudiedSubject: { subjectId: string; name: string; color: string; minutes: number } | null;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function jsDayToMonZero(jsDay: number): number {
  return (jsDay + 6) % 7;
}

function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function weekStartMonday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const offset = jsDayToMonZero(dt.getDay());
  dt.setDate(dt.getDate() - offset);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export interface HourSlice {
  dateStr: string;
  weekday: number; // 0=Mon..6=Sun
  hour: number; // 0..23
  minutes: number;
}

/**
 * Splits a session's active minutes into local hour-of-day and weekday buckets.
 * Handles hour boundaries, midnight crossings, and DST transitions safely.
 */
export function splitSessionAcrossLocalHours(
  session: FocusSessionRecord,
  nowMs: number = Date.now()
): HourSlice[] {
  const startMs = Date.parse(session.started_at);
  if (!Number.isFinite(startMs)) return [];
  const activeS = computeSessionElapsedSeconds(session, nowMs);
  if (activeS <= 0) return [];
  const totalActiveMin = activeS / 60;

  const endMs =
    session.status === 'completed' || session.status === 'abandoned'
      ? Math.max(startMs, Date.parse(session.ended_at ?? '') || nowMs)
      : session.status === 'paused'
        ? Math.max(startMs, Date.parse(session.paused_at ?? '') || nowMs)
        : Math.max(startMs, nowMs);

  if (endMs <= startMs) {
    const dt = new Date(startMs);
    return [
      {
        dateStr: localDateKeyFromTimestamp(startMs),
        weekday: jsDayToMonZero(dt.getDay()),
        hour: dt.getHours(),
        minutes: totalActiveMin,
      },
    ];
  }

  const segments: Array<{ dateStr: string; weekday: number; hour: number; spanMs: number }> = [];
  let cursorMs = startMs;
  let guard = 0;
  while (cursorMs < endMs && guard < 24 * 14) {
    guard += 1;
    const dt = new Date(cursorMs);
    const nextHourMs = new Date(
      dt.getFullYear(),
      dt.getMonth(),
      dt.getDate(),
      dt.getHours() + 1,
      0,
      0,
      0
    ).getTime();
    const segEnd = Math.min(endMs, nextHourMs > cursorMs ? nextHourMs : endMs);
    segments.push({
      dateStr: localDateKeyFromTimestamp(cursorMs),
      weekday: jsDayToMonZero(dt.getDay()),
      hour: dt.getHours(),
      spanMs: Math.max(0, segEnd - cursorMs),
    });
    if (segEnd <= cursorMs) break;
    cursorMs = segEnd;
  }

  const totalSpan = segments.reduce((a, b) => a + b.spanMs, 0);
  if (totalSpan <= 0) return [];

  return segments
    .filter((s) => s.spanMs > 0)
    .map((s) => ({
      dateStr: s.dateStr,
      weekday: s.weekday,
      hour: s.hour,
      minutes: (s.spanMs / totalSpan) * totalActiveMin,
    }));
}

export function computePeakStudyAnalytics(
  sessions: FocusSessionRecord[],
  referenceDateStr: string,
  daysWindow: 30 | 90 = 30,
  nowMs: number = Date.now()
): PeakStudyAnalytics {
  const windowStart = shiftDateStr(referenceDateStr, -(daysWindow - 1));
  const hourTotals = new Array<number>(24).fill(0);
  const weekdayTotals = new Array<number>(7).fill(0);
  const matrix: number[][] = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const activeDayMinutes: Record<string, number> = {};

  for (const s of sessions) {
    if (s.status === 'abandoned') continue;
    const slices = splitSessionAcrossLocalHours(s, nowMs);
    for (const sl of slices) {
      if (sl.dateStr < windowStart || sl.dateStr > referenceDateStr) continue;
      hourTotals[sl.hour] += sl.minutes;
      weekdayTotals[sl.weekday] += sl.minutes;
      matrix[sl.weekday][sl.hour] += sl.minutes;
      activeDayMinutes[sl.dateStr] = (activeDayMinutes[sl.dateStr] ?? 0) + sl.minutes;
    }
  }

  const activeDaysCount = Object.values(activeDayMinutes).filter((m) => Math.round(m) >= 1).length;
  const hasEnoughData = activeDaysCount >= 7;

  const hourBuckets: HourBucket[] = hourTotals.map((m, hour) => ({
    hour,
    totalMin: Math.round(m),
  }));

  const heatmap: WeekdayRow[] = WEEKDAY_LABELS.map((label, weekday) => ({
    weekday,
    label,
    totalMin: Math.round(weekdayTotals[weekday]),
    hours: matrix[weekday].map((m) => Math.round(m)),
  }));

  let bestHour: { hour: number; totalMin: number } | null = null;
  for (const b of hourBuckets) {
    if (b.totalMin > 0 && (!bestHour || b.totalMin > bestHour.totalMin)) {
      bestHour = { hour: b.hour, totalMin: b.totalMin };
    }
  }

  let bestWeekday: { weekday: number; label: string; totalMin: number } | null = null;
  for (const w of heatmap) {
    if (w.totalMin > 0 && (!bestWeekday || w.totalMin > bestWeekday.totalMin)) {
      bestWeekday = { weekday: w.weekday, label: w.label, totalMin: w.totalMin };
    }
  }

  // Best 3 consecutive hours (or 2-3h window)
  let goldenWindow: GoldenWindow | null = null;
  for (let h = 0; h < 24; h++) {
    const sum = Math.round(
      hourTotals[h] + hourTotals[(h + 1) % 24] + hourTotals[(h + 2) % 24]
    );
    if (sum > 0 && (!goldenWindow || sum > goldenWindow.totalMin)) {
      goldenWindow = {
        startHour: h,
        endHour: (h + 3) % 24,
        totalMin: sum,
      };
    }
  }

  return {
    daysWindow,
    activeDaysCount,
    hasEnoughData,
    hourBuckets,
    heatmap,
    bestHour,
    bestWeekday,
    goldenWindow,
  };
}

export function computePersonalRecords(
  sessions: FocusSessionRecord[],
  subjects: StudySubjectRecord[],
  focusScoresBySessionId: Record<string, number> = {},
  nowMs: number = Date.now()
): PersonalRecordsSummary {
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const dayTotals: Record<string, number> = {};
  const weekTotals: Record<string, number> = {};
  const subjectTotals: Record<string, number> = {};

  let longestSession: PersonalRecordsSummary['longestSession'] = null;
  let bestFocusScore: PersonalRecordsSummary['bestFocusScore'] = null;

  for (const s of sessions) {
    if (s.status === 'abandoned') continue;
    const mins = Math.round(computeSessionElapsedSeconds(s, nowMs) / 60);
    if (mins <= 0) continue;

    const dateStr = localDateKeyFromTimestamp(s.started_at);
    const subj = s.subject_id ? subjectMap.get(s.subject_id) : null;
    const label = subj ? subj.name : s.kind === 'study' ? 'Study' : 'Focus';

    if (!longestSession || mins > longestSession.minutes) {
      longestSession = { sessionId: s.id, minutes: mins, dateStr, label };
    }

    const score = focusScoresBySessionId[s.id];
    if (typeof score === 'number' && Number.isFinite(score) && mins >= 5) {
      if (!bestFocusScore || score > bestFocusScore.score) {
        bestFocusScore = { sessionId: s.id, score: Math.round(score), dateStr };
      }
    }

    const slices = splitSessionAcrossLocalDays(s, nowMs);
    for (const sl of slices) {
      dayTotals[sl.dateStr] = (dayTotals[sl.dateStr] ?? 0) + sl.minutes;
      const wk = weekStartMonday(sl.dateStr);
      weekTotals[wk] = (weekTotals[wk] ?? 0) + sl.minutes;
      if (s.subject_id) {
        subjectTotals[s.subject_id] = (subjectTotals[s.subject_id] ?? 0) + sl.minutes;
      }
    }
  }

  let bestDay: PersonalRecordsSummary['bestDay'] = null;
  for (const [dateStr, m] of Object.entries(dayTotals)) {
    const minutes = Math.round(m);
    if (minutes > 0 && (!bestDay || minutes > bestDay.minutes)) {
      bestDay = { dateStr, minutes };
    }
  }

  let bestWeek: PersonalRecordsSummary['bestWeek'] = null;
  for (const [weekStartStr, m] of Object.entries(weekTotals)) {
    const minutes = Math.round(m);
    if (minutes > 0 && (!bestWeek || minutes > bestWeek.minutes)) {
      bestWeek = { weekStartStr, minutes };
    }
  }

  const todayStr = localDateKeyFromTimestamp(nowMs);
  const { longestStreak } = computeFocusStreaks(dayTotals, todayStr);

  let mostStudiedSubject: PersonalRecordsSummary['mostStudiedSubject'] = null;
  for (const [subjectId, m] of Object.entries(subjectTotals)) {
    const minutes = Math.round(m);
    const subj = subjectMap.get(subjectId);
    if (minutes > 0 && (!mostStudiedSubject || minutes > mostStudiedSubject.minutes)) {
      mostStudiedSubject = {
        subjectId,
        name: subj?.name ?? 'Subject',
        color: subj?.color ?? '#4F46E5',
        minutes,
      };
    }
  }

  return {
    longestSession,
    bestDay,
    bestWeek,
    longestStreak,
    bestFocusScore,
    mostStudiedSubject,
  };
}
