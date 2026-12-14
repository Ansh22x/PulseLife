import { describe, expect, it } from 'vitest';
import { FocusSessionRecord, StudySubjectRecord } from './focus';
import {
  computePeakStudyAnalytics,
  computePersonalRecords,
  splitSessionAcrossLocalHours,
} from './study-analytics';

describe('Study Analytics — Peak Hours & Personal Records', () => {
  it('splits a session crossing hour and midnight boundaries proportionally', () => {
    const start = new Date(2026, 11, 10, 23, 30, 0, 0);
    const end = new Date(2026, 11, 11, 1, 0, 0, 0);
    const s: FocusSessionRecord = {
      id: 'h1',
      kind: 'study',
      subject_id: 'sub1',
      planned_min: 90,
      started_at: start.toISOString(),
      ended_at: end.toISOString(),
      paused_total_s: 0,
      status: 'completed',
      note: null,
    };

    const slices = splitSessionAcrossLocalHours(s, end.getTime());
    expect(slices).toHaveLength(2);
    expect(slices[0]).toMatchObject({ dateStr: '2026-12-10', hour: 23 });
    expect(Math.round(slices[0].minutes)).toBe(30);
    expect(slices[1]).toMatchObject({ dateStr: '2026-12-11', hour: 0 });
    expect(Math.round(slices[1].minutes)).toBe(60);
  });

  it('requires 7 active days before marking hasEnoughData true and finds best hour & golden window', () => {
    const sessions: FocusSessionRecord[] = [];
    // Create 7 days of study at 19:00-20:30
    for (let d = 4; d <= 10; d++) {
      const start = new Date(2026, 11, d, 19, 0, 0, 0);
      const end = new Date(2026, 11, d, 20, 30, 0, 0);
      sessions.push({
        id: `s_${d}`,
        kind: 'study',
        subject_id: 'math',
        planned_min: 90,
        started_at: start.toISOString(),
        ended_at: end.toISOString(),
        paused_total_s: 0,
        status: 'completed',
        note: null,
      });
    }

    const fewDays = computePeakStudyAnalytics(sessions.slice(0, 3), '2026-12-10', 30);
    expect(fewDays.activeDaysCount).toBe(3);
    expect(fewDays.hasEnoughData).toBe(false);

    const enough = computePeakStudyAnalytics(sessions, '2026-12-10', 30);
    expect(enough.activeDaysCount).toBe(7);
    expect(enough.hasEnoughData).toBe(true);
    expect(enough.bestHour?.hour).toBe(19);
    expect(enough.goldenWindow?.startHour).toBe(18); // 18-21 or 19-22 both contain 19 & 20
  });

  it('computes personal records accurately', () => {
    const subjects: StudySubjectRecord[] = [
      { id: 'bio', name: 'Biology', color: '#10B981', daily_goal_min: 60, archived: false, created_at: '2026-12-01T00:00:00Z' },
    ];
    const s1Start = new Date(2026, 11, 9, 10, 0, 0, 0);
    const s1End = new Date(2026, 11, 9, 11, 30, 0, 0);
    const s2Start = new Date(2026, 11, 10, 14, 0, 0, 0);
    const s2End = new Date(2026, 11, 10, 14, 45, 0, 0);

    const sessions: FocusSessionRecord[] = [
      { id: 's1', kind: 'study', subject_id: 'bio', planned_min: 90, started_at: s1Start.toISOString(), ended_at: s1End.toISOString(), paused_total_s: 0, status: 'completed', note: null },
      { id: 's2', kind: 'study', subject_id: 'bio', planned_min: 45, started_at: s2Start.toISOString(), ended_at: s2End.toISOString(), paused_total_s: 0, status: 'completed', note: null },
    ];

    const prs = computePersonalRecords(sessions, subjects, { s1: 92, s2: 98 }, s2End.getTime());
    expect(prs.longestSession).toMatchObject({ sessionId: 's1', minutes: 90, label: 'Biology' });
    expect(prs.bestDay).toMatchObject({ dateStr: '2026-12-09', minutes: 90 });
    expect(prs.bestWeek?.minutes).toBe(135);
    expect(prs.longestStreak).toBe(2);
    expect(prs.bestFocusScore).toMatchObject({ sessionId: 's2', score: 98 });
    expect(prs.mostStudiedSubject).toMatchObject({ subjectId: 'bio', minutes: 135 });
  });
});
