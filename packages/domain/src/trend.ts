/**
 * Pure Deterministic Body Weight Trend & Lifting Estimation Module
 * ZERO dependencies on database or AI. Pure in, pure out.
 */

/**
 * Exponential Moving Average (EMA)
 * S_0 = Y_0
 * S_t = alpha * Y_t + (1 - alpha) * S_{t-1}
 */
export function ema(series: number[], alpha = 0.1): number[] {
  if (series.length === 0) return [];
  if (alpha <= 0 || alpha > 1) {
    throw new Error('Alpha must be in range (0, 1]');
  }

  const result: number[] = [Math.round(series[0] * 100) / 100];
  for (let i = 1; i < series.length; i++) {
    const val = alpha * series[i] + (1 - alpha) * result[i - 1];
    result.push(Math.round(val * 100) / 100);
  }
  return result;
}

/**
 * Weekly Rate of Change from 7-day EMA series
 * (ema[t] - ema[t-7]) / 7 per day or directly ema[t] - ema[t-7]
 */
export function weeklyRate(emaSeries: number[]): number {
  if (emaSeries.length < 8) {
    if (emaSeries.length < 2) return 0;
    // Normalized rate if fewer than 7 days
    const delta = emaSeries[emaSeries.length - 1] - emaSeries[0];
    const days = emaSeries.length - 1;
    return Math.round(((delta / days) * 7) * 100) / 100;
  }
  const current = emaSeries[emaSeries.length - 1];
  const weekAgo = emaSeries[emaSeries.length - 8];
  return Math.round((current - weekAgo) * 100) / 100;
}

/**
 * Date-aware weekly rate of change (kg/week).
 * Unlike weeklyRate(), this does not assume one entry per day: it compares the latest point with the
 * most recent point that is at least 7 days older (or the first point if the history is shorter) and
 * scales by the real number of days between them. Returns 0 when the span is under 3 days, because a
 * rate extrapolated from a couple of days is mostly noise.
 * Dates are 'YYYY-MM-DD'.
 */
export function weeklyRateByDate(points: Array<{ date: string; value: number }>): number {
  if (points.length < 2) return 0;
  const toDay = (d: string) => {
    const [y, m, day] = d.slice(0, 10).split('-').map(Number);
    return Date.UTC(y, (m || 1) - 1, day || 1) / 86400000;
  };
  const sorted = [...points].sort((a, b) => toDay(a.date) - toDay(b.date));
  const last = sorted[sorted.length - 1];
  const lastDay = toDay(last.date);
  let base = sorted[0];
  for (const p of sorted) {
    if (toDay(p.date) <= lastDay - 7) base = p;
  }
  const days = lastDay - toDay(base.date);
  if (days < 3) return 0;
  return Math.round(((last.value - base.value) / days) * 7 * 100) / 100;
}

/**
 * Estimated 1-Rep Max (e1RM) using Epley Formula:
 * e1RM = weightKg * (1 + reps / 30)
 */
export function e1rm(weightKg: number, reps: number): number {
  if (weightKg <= 0 || reps <= 0) return 0;
  if (reps === 1) return weightKg;
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

/**
 * Adaptive Target Rate Adjustment
 * Adjust ±125 kcal after 2 weeks off by >0.25%/wk from target rate
 */
export function nextTargetRate(
  currentRatePct: number,
  targetRatePct: number,
  weeksOffTrack: number
): { adjusted: boolean; adjustmentKcal: number } {
  if (weeksOffTrack < 2) {
    return { adjusted: false, adjustmentKcal: 0 };
  }

  const diff = currentRatePct - targetRatePct;
  if (Math.abs(diff) > 0.25) {
    // If losing too slow (or gaining too fast when trying to lose), reduce calories
    // If losing too fast, increase calories
    const adjustment = diff > 0 ? -125 : 125;
    return { adjusted: true, adjustmentKcal: adjustment };
  }

  return { adjusted: false, adjustmentKcal: 0 };
}
