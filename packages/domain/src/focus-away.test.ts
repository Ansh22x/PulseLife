import { describe, it, expect } from 'vitest';
import {
  awaySeconds,
  classifyLeaveCause,
  computeFocusScore,
  DEFAULT_AWAY_OPTIONS,
  formatAwayDuration,
  InterruptionRecord,
  isCountedInterruption,
  shouldAutoAbandon,
  summarizeInterruptions,
} from './focus-away';

const T0 = Date.parse('2026-03-01T10:00:00.000Z');
const iso = (offsetS: number) => new Date(T0 + offsetS * 1000).toISOString();
const rec = (over: Partial<InterruptionRecord> & { leftS: number; backS: number | null }): InterruptionRecord => ({
  id: 'i' + Math.random(),
  session_id: 's1',
  left_at: iso(over.leftS),
  returned_at: over.backS === null ? null : iso(over.backS),
  cause: 'left_app',
  excused: false,
  auto_paused: false,
  ...over,
});

describe('awaySeconds', () => {
  it('measures a closed absence', () => expect(awaySeconds(rec({ leftS: 0, backS: 130 }), T0)).toBe(130));
  it('runs an open absence until now', () => expect(awaySeconds(rec({ leftS: 10, backS: null }), T0 + 70_000)).toBe(60));
  it('never goes negative (clock moved backwards)', () => expect(awaySeconds(rec({ leftS: 100, backS: 50 }), T0)).toBe(0));
  it('tolerates garbage timestamps', () =>
    expect(awaySeconds({ left_at: 'nope', returned_at: null }, T0)).toBeGreaterThanOrEqual(0));
});

describe('classifyLeaveCause', () => {
  it('maps the platform answer', () => {
    expect(classifyLeaveCause(true)).toBe('left_app');
    expect(classifyLeaveCause(false)).toBe('screen_off');
    expect(classifyLeaveCause(null)).toBe('unknown');
    expect(classifyLeaveCause(undefined)).toBe('unknown');
  });
});

describe('isCountedInterruption', () => {
  it('ignores absences inside the grace period', () => {
    expect(isCountedInterruption(rec({ leftS: 0, backS: 4 }), DEFAULT_AWAY_OPTIONS, T0)).toBe(false);
    expect(isCountedInterruption(rec({ leftS: 0, backS: 5 }), DEFAULT_AWAY_OPTIONS, T0)).toBe(true);
  });
  it('never counts excused absences', () => {
    expect(isCountedInterruption(rec({ leftS: 0, backS: 300, excused: true }), DEFAULT_AWAY_OPTIONS, T0)).toBe(false);
  });
  it('screen-off only counts when enabled', () => {
    const r = rec({ leftS: 0, backS: 60, cause: 'screen_off' });
    expect(isCountedInterruption(r, DEFAULT_AWAY_OPTIONS, T0)).toBe(false);
    expect(isCountedInterruption(r, { graceS: 5, countScreenOff: true }, T0)).toBe(true);
  });
  it('unknown cause counts like leaving the app', () => {
    expect(isCountedInterruption(rec({ leftS: 0, backS: 60, cause: 'unknown' }), DEFAULT_AWAY_OPTIONS, T0)).toBe(true);
  });
});

describe('summarizeInterruptions', () => {
  it('handles an empty list', () => {
    const s = summarizeInterruptions([], DEFAULT_AWAY_OPTIONS, T0);
    expect(s).toMatchObject({ count: 0, totalAwayS: 0, longestAwayS: 0 });
  });
  it('splits counted / excused / ignored and splits time inside vs outside elapsed', () => {
    const s = summarizeInterruptions(
      [
        rec({ leftS: 0, backS: 60 }), // counted, gentle (inside elapsed)
        rec({ leftS: 100, backS: 220, auto_paused: true }), // counted, strict (outside elapsed)
        rec({ leftS: 300, backS: 302 }), // grace: ignored
        rec({ leftS: 400, backS: 500, cause: 'screen_off' }), // screen off: ignored
        rec({ leftS: 600, backS: 700, excused: true }), // excused
      ],
      DEFAULT_AWAY_OPTIONS,
      T0
    );
    expect(s.count).toBe(2);
    expect(s.totalAwayS).toBe(180);
    expect(s.longestAwayS).toBe(120);
    expect(s.awayInsideElapsedS).toBe(60);
    expect(s.awayOutsideElapsedS).toBe(120);
    expect(s.ignoredCount).toBe(2);
    expect(s.excusedCount).toBe(1);
  });
  it('includes a still-open absence up to now', () => {
    const s = summarizeInterruptions([rec({ leftS: 0, backS: null })], DEFAULT_AWAY_OPTIONS, T0 + 90_000);
    expect(s.count).toBe(1);
    expect(s.totalAwayS).toBe(90);
  });
  it('works across midnight', () => {
    const left = Date.parse('2026-03-01T23:58:00.000Z');
    const back = Date.parse('2026-03-02T00:03:00.000Z');
    const s = summarizeInterruptions(
      [{ ...rec({ leftS: 0, backS: 1 }), left_at: new Date(left).toISOString(), returned_at: new Date(back).toISOString() }],
      DEFAULT_AWAY_OPTIONS,
      back
    );
    expect(s.totalAwayS).toBe(300);
  });
});

describe('computeFocusScore', () => {
  const none = summarizeInterruptions([], DEFAULT_AWAY_OPTIONS, T0);
  it('is 100 with no data or no distractions', () => {
    expect(computeFocusScore(0, none)).toBe(100);
    expect(computeFocusScore(1500, none)).toBe(100);
  });
  it('gentle: away time inside elapsed lowers the score', () => {
    const s = summarizeInterruptions([rec({ leftS: 0, backS: 300 })], DEFAULT_AWAY_OPTIONS, T0);
    expect(computeFocusScore(1500, s)).toBe(80); // (1500-300)/1500
  });
  it('strict: away time outside elapsed is added to the denominator', () => {
    const s = summarizeInterruptions([rec({ leftS: 0, backS: 500, auto_paused: true })], DEFAULT_AWAY_OPTIONS, T0);
    expect(computeFocusScore(1500, s)).toBe(75); // 1500/(1500+500)
  });
  it('is clamped to 0..100', () => {
    const s = summarizeInterruptions([rec({ leftS: 0, backS: 9999 })], DEFAULT_AWAY_OPTIONS, T0);
    expect(computeFocusScore(100, s)).toBe(0);
  });
});

describe('shouldAutoAbandon / formatAwayDuration', () => {
  it('abandons at the threshold only when enabled', () => {
    expect(shouldAutoAbandon(599, 10)).toBe(false);
    expect(shouldAutoAbandon(600, 10)).toBe(true);
    expect(shouldAutoAbandon(9999, 0)).toBe(false);
  });
  it('formats durations', () => {
    expect(formatAwayDuration(45)).toBe('45s');
    expect(formatAwayDuration(130)).toBe('2m 10s');
    expect(formatAwayDuration(120)).toBe('2m');
    expect(formatAwayDuration(3900)).toBe('1h 05m');
  });
});
