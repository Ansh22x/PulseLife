import { describe, expect, it } from 'vitest';
import {
  buildPomodoroCycle,
  computeFocusStats,
  computeFocusStreaks,
  computeSessionElapsedSeconds,
  computeSessionRemainingSeconds,
  FocusSessionRecord,
  splitSessionAcrossLocalDays,
  StudySubjectRecord,
} from './focus';

describe('Focus & Study Domain', () => {
  it('computes elapsed and remaining time from timestamps and pauses, clamping backward clock jumps', () => {
    const start = '2026-12-10T10:00:00.000Z';
    const session: FocusSessionRecord = {
      id: 'f1',
      kind: 'focus',
      subject_id: null,
      planned_min: 25,
      started_at: start,
      ended_at: null,
      paused_total_s: 120, // 2m paused earlier
      paused_at: null,
      status: 'active',
      note: null,
    };

    const now10m = Date.parse(start) + 10 * 60 * 1000;
    expect(computeSessionElapsedSeconds(session, now10m)).toBe(8 * 60);
    expect(computeSessionRemainingSeconds(session, now10m)).toBe(17 * 60);

    // While paused, elapsed freezes at paused_at
    const pausedSession: FocusSessionRecord = {
      ...session,
      status: 'paused',
      paused_at: new Date(Date.parse(start) + 5 * 60 * 1000).toISOString(),
    };
    expect(computeSessionElapsedSeconds(pausedSession, now10m)).toBe(3 * 60);

    // Backward clock jump (now < started_at) must clamp cleanly to 0
    const beforeStart = Date.parse(start) - 60 * 1000;
    expect(computeSessionElapsedSeconds(session, beforeStart)).toBe(0);
  });

  it('builds default 25/5 x4 + 15m pomodoro cycle and supports custom configs', () => {
    const def = buildPomodoroCycle();
    expect(def).toHaveLength(8);
    expect(def[0]).toEqual({ cycleIndex: 1, phase: 'work', durationMin: 25 });
    expect(def[1]).toEqual({ cycleIndex: 1, phase: 'short_break', durationMin: 5 });
    expect(def[7]).toEqual({ cycleIndex: 4, phase: 'long_break', durationMin: 15 });

    const custom = buildPomodoroCycle({ workMin: 50, shortBreakMin: 10, longBreakMin: 30, cyclesBeforeLongBreak: 2 });
    expect(custom).toEqual([
      { cycleIndex: 1, phase: 'work', durationMin: 50 },
      { cycleIndex: 1, phase: 'short_break', durationMin: 10 },
      { cycleIndex: 2, phase: 'work', durationMin: 50 },
      { cycleIndex: 2, phase: 'long_break', durationMin: 30 },
    ]);
  });

  it('splits a session crossing local midnight across both days', () => {
    const day1Start = new Date(2026, 11, 10, 23, 45, 0, 0);
    const day2End = new Date(2026, 11, 11, 0, 15, 0, 0);
    const session: FocusSessionRecord = {
      id: 'cross1',
      kind: 'study',
      subject_id: 'sub1',
      planned_min: 30,
      started_at: day1Start.toISOString(),
      ended_at: day2End.toISOString(),
      paused_total_s: 0,
      status: 'completed',
      note: null,
    };

    const slices = splitSessionAcrossLocalDays(session, day2End.getTime());
    expect(slices).toHaveLength(2);
    expect(slices[0].dateStr).toBe('2026-12-10');
    expect(slices[1].dateStr).toBe('2026-12-11');
    expect(Math.round(slices[0].minutes)).toBe(15);
    expect(Math.round(slices[1].minutes)).toBe(15);
  });

  it('handles empty data and computes current & longest daily streaks', () => {
    expect(computeFocusStreaks({}, '2026-12-10')).toEqual({ currentStreak: 0, longestStreak: 0 });

    const streaks = computeFocusStreaks(
      {
        '2026-12-01': 25,
        '2026-12-02': 30,
        '2026-12-03': 20,
        '2026-12-04': 15, // 4-day historical run
        '2026-12-08': 40,
        '2026-12-09': 20, // active through yesterday
      },
      '2026-12-10'
    );
    expect(streaks.longestStreak).toBe(4);
    expect(streaks.currentStreak).toBe(2);

    // If yesterday had 0 and today has 0, current streak is 0
    const broken = computeFocusStreaks({ '2026-12-07': 30 }, '2026-12-10');
    expect(broken).toEqual({ currentStreak: 0, longestStreak: 1 });
  });

  it('computes today/7d/30d stats, subject goal progress, and excludes abandoned sessions', () => {
    const subjects: StudySubjectRecord[] = [
      { id: 'math', name: 'Math', color: '#4F46E5', daily_goal_min: 60, archived: false, created_at: '2026-12-01T00:00:00.000Z' },
    ];
    const start1 = new Date(2026, 11, 10, 9, 0, 0, 0);
    const end1 = new Date(2026, 11, 10, 9, 45, 0, 0);
    const start2 = new Date(2026, 11, 9, 14, 0, 0, 0);
    const end2 = new Date(2026, 11, 9, 14, 25, 0, 0);
    const abandonedStart = new Date(2026, 11, 10, 11, 0, 0, 0);
    const abandonedEnd = new Date(2026, 11, 10, 11, 20, 0, 0);

    const sessions: FocusSessionRecord[] = [
      {
        id: 's1',
        kind: 'study',
        subject_id: 'math',
        planned_min: 45,
        started_at: start1.toISOString(),
        ended_at: end1.toISOString(),
        paused_total_s: 0,
        status: 'completed',
        note: null,
      },
      {
        id: 's2',
        kind: 'focus',
        subject_id: null,
        planned_min: 25,
        started_at: start2.toISOString(),
        ended_at: end2.toISOString(),
        paused_total_s: 0,
        status: 'completed',
        note: null,
      },
      {
        id: 's3',
        kind: 'study',
        subject_id: 'math',
        planned_min: 20,
        started_at: abandonedStart.toISOString(),
        ended_at: abandonedEnd.toISOString(),
        paused_total_s: 0,
        status: 'abandoned',
        note: null,
      },
    ];

    const stats = computeFocusStats(sessions, subjects, '2026-12-10', end1.getTime());
    expect(stats.todayMin).toBe(45);
    expect(stats.todayStudyMin).toBe(45);
    expect(stats.todayFocusMin).toBe(0);
    expect(stats.weekMin).toBe(70);
    expect(stats.monthMin).toBe(70);
    expect(stats.currentStreak).toBe(2);
    expect(stats.longestStreak).toBe(2);
    expect(stats.bySubject).toHaveLength(1);
    expect(stats.bySubject[0].todayMin).toBe(45);
    expect(stats.bySubject[0].goalPct).toBe(75);
  });
});
