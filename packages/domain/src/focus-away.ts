// Away detection: pure logic for "the user left the app during a focus/study session".
// No React, no database. Timestamps are ISO strings; "now" is always passed in so everything is deterministic.

export type AwayMode = 'off' | 'gentle' | 'strict';

/**
 * Why the app left the foreground.
 * - left_app:   screen was on (home button, app switch, a call screen, another app...)
 * - screen_off: the screen was locked/off (Android only; iOS cannot tell the difference)
 * - unknown:    the platform could not tell (treated like left_app)
 */
export type InterruptionCause = 'left_app' | 'screen_off' | 'unknown';

export interface InterruptionRecord {
  id: string;
  session_id: string;
  left_at: string;
  /** null while the user is still away. */
  returned_at: string | null;
  cause: InterruptionCause;
  /** User said "that was a call / it was fine": never counted. */
  excused: boolean;
  /** Strict mode paused the session timer for this absence (so the time is not part of elapsed). */
  auto_paused: boolean;
}

export interface AwayOptions {
  /** Absences shorter than this are ignored (default 5 s). */
  graceS: number;
  /** Count a locked/off screen as a distraction (default false). */
  countScreenOff: boolean;
}

export interface AwaySummary {
  /** Absences that count as distractions. */
  count: number;
  /** Total seconds away across counted absences. */
  totalAwayS: number;
  longestAwayS: number;
  excusedCount: number;
  /** Absences ignored by the grace period or because the screen was off. */
  ignoredCount: number;
  /** Counted away seconds that ARE included in the session's elapsed time (gentle mode). */
  awayInsideElapsedS: number;
  /** Counted away seconds that are NOT included in elapsed time (strict mode paused the timer). */
  awayOutsideElapsedS: number;
}

export const DEFAULT_AWAY_OPTIONS: AwayOptions = { graceS: 5, countScreenOff: false };

function ms(iso: string): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

/** Seconds spent away. An open absence (not yet returned) runs until `nowMs`. Never negative. */
export function awaySeconds(rec: Pick<InterruptionRecord, 'left_at' | 'returned_at'>, nowMs: number): number {
  const start = ms(rec.left_at);
  const end = rec.returned_at ? ms(rec.returned_at) : nowMs;
  return Math.max(0, Math.round((end - start) / 1000));
}

/** Decide the cause from the platform's "is the screen on?" answer. null/undefined => unknown. */
export function classifyLeaveCause(screenInteractive: boolean | null | undefined): InterruptionCause {
  if (screenInteractive === true) return 'left_app';
  if (screenInteractive === false) return 'screen_off';
  return 'unknown';
}

/** Does this absence count as a distraction? */
export function isCountedInterruption(rec: InterruptionRecord, opts: AwayOptions, nowMs: number): boolean {
  if (rec.excused) return false;
  if (rec.cause === 'screen_off' && !opts.countScreenOff) return false;
  return awaySeconds(rec, nowMs) >= Math.max(0, opts.graceS);
}

export function summarizeInterruptions(
  records: InterruptionRecord[],
  opts: AwayOptions,
  nowMs: number
): AwaySummary {
  const out: AwaySummary = {
    count: 0,
    totalAwayS: 0,
    longestAwayS: 0,
    excusedCount: 0,
    ignoredCount: 0,
    awayInsideElapsedS: 0,
    awayOutsideElapsedS: 0,
  };
  for (const r of records) {
    const secs = awaySeconds(r, nowMs);
    if (r.excused) {
      out.excusedCount += 1;
      continue;
    }
    if (!isCountedInterruption(r, opts, nowMs)) {
      out.ignoredCount += 1;
      continue;
    }
    out.count += 1;
    out.totalAwayS += secs;
    out.longestAwayS = Math.max(out.longestAwayS, secs);
    if (r.auto_paused) out.awayOutsideElapsedS += secs;
    else out.awayInsideElapsedS += secs;
  }
  return out;
}

/**
 * Focus score 0-100 = time actually focused / total time of the session including time away.
 * - elapsedS is the session's elapsed time (pauses excluded).
 * - Away time while the timer kept running (gentle) is inside elapsedS and is subtracted.
 * - Away time while strict mode paused the timer is outside elapsedS and is added to the denominator.
 * A session with no time yet scores 100.
 */
export function computeFocusScore(elapsedS: number, summary: AwaySummary): number {
  const elapsed = Math.max(0, elapsedS);
  const total = elapsed + summary.awayOutsideElapsedS;
  if (total <= 0) return 100;
  const focused = Math.max(0, elapsed - summary.awayInsideElapsedS);
  return Math.max(0, Math.min(100, Math.round((focused / total) * 100)));
}

/** Strict mode: end the session as abandoned once one absence reaches this many minutes. */
export function shouldAutoAbandon(awayS: number, abandonAfterMin: number): boolean {
  return abandonAfterMin > 0 && awayS >= abandonAfterMin * 60;
}

/** Human-readable away time: "45s", "2m 10s", "1h 05m". */
export function formatAwayDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem === 0 ? `${m}m` : `${m}m ${String(rem).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}
