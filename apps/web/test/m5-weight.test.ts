import { describe, it, expect, beforeEach } from 'vitest';
import {
  logWeightEntry,
  getWeightTrend,
  adjustTargetCalories,
  undoTargetAdjustment,
  deleteWeightEntry,
  __resetWeightForTesting,
} from '@/server/services/weight.service';
import { ema, weeklyRate, nextTargetRate } from '@pulselife/domain';

describe('Milestone 5 (M5): Weight Entries, Trend (EMA Â±0.4kg), Weekly Rate & Auto-Adjust', () => {
  const TEST_USER = 'test-user-m5-weight-runner';

  beforeEach(() => {
    __resetWeightForTesting();
  });

  it('computes pure deterministic EMA and Â±0.4kg error bands', () => {
    const rawWeights = [82.0, 81.8, 81.9, 81.5, 81.6, 81.2, 81.0, 80.9];
    const computedEma = ema(rawWeights, 0.1);

    expect(computedEma[0]).toBe(82.0);
    // S_1 = 0.1 * 81.8 + 0.9 * 82.0 = 8.18 + 73.8 = 81.98
    expect(computedEma[1]).toBe(81.98);

    // Verify Â±0.4kg bands around each EMA point
    const bands = computedEma.map((val) => ({
      low: Math.round((val - 0.4) * 100) / 100,
      high: Math.round((val + 0.4) * 100) / 100,
    }));

    expect(bands[0].low).toBe(81.6);
    expect(bands[0].high).toBe(82.4);
    expect(bands[1].low).toBe(81.58);
    expect(bands[1].high).toBe(82.38);
  });

  it('calculates weekly rate of change from EMA series', () => {
    // 8 days of steady loss: 82.0 down to ~81.0 (approx -1.0 kg/wk)
    const dailyEma = [82.0, 81.85, 81.7, 81.55, 81.4, 81.25, 81.1, 80.95];
    const rate = weeklyRate(dailyEma);
    // current (80.95) - 7 days ago (82.0) = -1.05 kg/week
    expect(rate).toBe(-1.05);
  });

  it('logs multiple weight entries across dates and computes current trend', async () => {
    // Log 3 entries
    const e1 = await logWeightEntry({
      userId: TEST_USER,
      kg: 82.5,
      loggedAt: '2026-11-10T08:00:00Z',
      note: 'Morning weigh-in',
    });
    const e2 = await logWeightEntry({
      userId: TEST_USER,
      kg: 82.2,
      loggedAt: '2026-11-17T08:00:00Z',
    });
    const e3 = await logWeightEntry({
      userId: TEST_USER,
      kg: 81.9,
      loggedAt: '2026-11-24T08:00:00Z',
      note: 'Fasted',
    });

    expect(e1.kg).toBe(82.5);
    expect(e3.kg).toBe(81.9);

    const trend = await getWeightTrend(TEST_USER);
    expect(trend.rawSeries).toHaveLength(3);
    expect(trend.currentWeight).toBe(81.9);
    expect(trend.emaSeries).toHaveLength(3);
    expect(trend.bands).toHaveLength(3);
  });

  it('triggers auto-adjust (-125 kcal) when weight loss stalls for 2 weeks (>0.25%/wk off track)', async () => {
    // Target is -0.6%/wk (~ -0.5 kg/wk).
    // Simulate stall: 14 days with zero loss (82.0kg flat)
    const baseDate = new Date('2026-11-10T08:00:00Z').getTime();
    for (let day = 0; day <= 14; day++) {
      await logWeightEntry({
        userId: TEST_USER,
        kg: 82.0 + (day % 2 === 0 ? 0.1 : -0.1), // noisy stall ~ 82.0 kg
        loggedAt: new Date(baseDate + day * 86400000).toISOString(),
      });
    }

    const trend = await getWeightTrend(TEST_USER);
    expect(trend.rawSeries.length).toBeGreaterThanOrEqual(14);
    // Rate is near 0 kg/wk, deviating by > 0.25%/wk from target -0.6%/wk
    expect(trend.adjustment.recommended).toBe(true);
    expect(trend.adjustment.adjustmentKcal).toBe(-125);
  });

  it('applies target adjustment and allows 1-click undo', async () => {
    // Apply -125 kcal adjustment
    const adjusted = await adjustTargetCalories({
      userId: TEST_USER,
      deltaKcal: -125,
    });

    const baseKcal = adjusted.previousTarget?.kcal || 2485;
    expect(adjusted.newKcal).toBe(baseKcal - 125);
    expect(adjusted.macros.protein_g).toBeGreaterThan(0);

    // Undo the adjustment
    const undone = await undoTargetAdjustment(TEST_USER);
    expect(undone.restoredKcal).toBe(baseKcal);
  });

  it('deletes a weight entry and recomputes the trend', async () => {
    const entry = await logWeightEntry({
      userId: TEST_USER,
      kg: 85.0,
      loggedAt: '2026-11-20T08:00:00Z',
    });

    let trend = await getWeightTrend(TEST_USER);
    expect(trend.rawSeries).toContain(85.0);

    const deleteResult = await deleteWeightEntry({
      userId: TEST_USER,
      entryId: entry.id,
    });
    expect(deleteResult.success).toBe(true);

    trend = await getWeightTrend(TEST_USER);
    expect(trend.entries.some((e) => e.id === entry.id)).toBe(false);
  });

  it('rejects invalid non-positive weight entries', async () => {
    await expect(
      logWeightEntry({
        userId: TEST_USER,
        kg: 0,
      })
    ).rejects.toThrow('Weight must be strictly positive');

    await expect(
      logWeightEntry({
        userId: TEST_USER,
        kg: -75,
      })
    ).rejects.toThrow('Weight must be strictly positive');
  });
});
