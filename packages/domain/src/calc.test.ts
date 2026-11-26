import { describe, it, expect } from 'vitest';
import {
  mifflinStJeor,
  tdee,
  targetKcal,
  macroSplit,
  itemMacros,
  dayTotals,
} from './nutrition';
import {
  ema,
  weeklyRate,
  e1rm,
  nextTargetRate,
} from './trend';

describe('Deterministic Calc Module - Nutrition', () => {
  it('computes exact Mifflin-St Jeor values for male and female', () => {
    // Male: 80kg, 180cm, 30y -> 10*80 + 6.25*180 - 5*30 + 5 = 800 + 1125 - 150 + 5 = 1780
    expect(mifflinStJeor(80, 180, 30, 'male')).toBe(1780);

    // Female: 60kg, 165cm, 28y -> 10*60 + 6.25*165 - 5*28 - 161 = 600 + 1031.25 - 140 - 161 = 1330.25 -> 1330.3
    expect(mifflinStJeor(60, 165, 28, 'female')).toBe(1330.3);
  });

  it('computes TDEE deterministically', () => {
    const bmr = 1780;
    expect(tdee(bmr, 1.2)).toBe(2136);
    expect(tdee(bmr, 1.55)).toBe(2759);
  });

  it('clamps deficit between 400 and 700 kcal for weight loss', () => {
    const bmr = 1780;
    // High TDEE (3800): 20% deficit is 760 -> clamped to 700 -> target = 3100
    expect(targetKcal(3800, 'lose', bmr, 'male')).toBe(3100);

    // Moderate TDEE (2500): 20% deficit is 500 -> in range -> target = 2000
    expect(targetKcal(2500, 'lose', bmr, 'male')).toBe(2000);

    // Low TDEE (1800): 20% deficit is 360 -> clamped to 400 deficit -> target = 1400, but floor applies
    // Male floor is max(bmr * 1.1 = 1958, 1500) = 1958
    expect(targetKcal(1800, 'lose', bmr, 'male')).toBe(1958);
  });

  it('enforces gender floor clamping (1500 kcal male, 1200 kcal female)', () => {
    const lowBmr = 1100;
    // Even if tdee is 1300 and deficit asks for 900, male floor clamps to 1500
    expect(targetKcal(1300, 'lose', lowBmr, 'male')).toBe(1500);

    // Female floor clamps to 1210 (since 1100 * 1.1 = 1210 > 1200)
    expect(targetKcal(1300, 'lose', lowBmr, 'female')).toBe(1210);
  });

  it('satisfies macro sum invariant within 5 kcal', () => {
    const goals = ['lose', 'maintain', 'gain'] as const;
    const weights = [55, 75, 95];
    const calorieTargets = [1600, 2200, 3100];

    for (const goal of goals) {
      for (const kg of weights) {
        for (const kcal of calorieTargets) {
          const macros = macroSplit(kcal, kg, goal);
          const computedKcal = macros.protein_g * 4 + macros.carb_g * 4 + macros.fat_g * 9;
          expect(Math.abs(computedKcal - kcal)).toBeLessThanOrEqual(5);
        }
      }
    }
  });

  it('strictly computes 140g chicken breast deterministically', () => {
    const chickenBreastPer100g = {
      per_100g_kcal: 165,
      per_100g_protein: 31,
      per_100g_carb: 0,
      per_100g_fat: 3.6,
    };

    const result = itemMacros(140, chickenBreastPer100g);
    // 140 * 165 / 100 = 231 kcal
    expect(result.kcal).toBe(231);
    // 140 * 31 / 100 = 43.4 g protein
    expect(result.protein_g).toBe(43.4);
    // 140 * 0 / 100 = 0 g carb
    expect(result.carb_g).toBe(0);
    // 140 * 3.6 / 100 = 5.04 -> 5.0 g fat
    expect(result.fat_g).toBe(5.0);
  });

  it('aggregates day totals deterministically across multiple items', () => {
    const item1 = { kcal: 231, protein_g: 43.4, carb_g: 0, fat_g: 5.0 };
    const item2 = { kcal: 180, protein_g: 4.0, carb_g: 38.0, fat_g: 1.5 };
    const item3 = { kcal: 120, protein_g: 12.0, carb_g: 8.0, fat_g: 4.0 };

    const totals = dayTotals([item1, item2, item3]);
    expect(totals.kcal).toBe(531);
    expect(totals.protein_g).toBe(59.4);
    expect(totals.carb_g).toBe(46);
    expect(totals.fat_g).toBe(10.5);
  });
});

describe('Deterministic Calc Module - Trend & Performance', () => {
  it('demonstrates monotonic e1RM increases with reps and load', () => {
    const base100 = e1rm(100, 1);
    const rep5 = e1rm(100, 5);
    const rep10 = e1rm(100, 10);
    const heavy110 = e1rm(110, 5);

    expect(base100).toBe(100);
    expect(rep5).toBeGreaterThan(base100);
    expect(rep10).toBeGreaterThan(rep5);
    expect(heavy110).toBeGreaterThan(rep5);
  });

  it('converges EMA towards stable signal over repeated inputs', () => {
    const constantSeries = [80, 80, 80, 80, 80];
    const smoothed = ema(constantSeries, 0.1);
    expect(smoothed[smoothed.length - 1]).toBe(80);
  });

  it('filters noisy daily fluctuations in a 30-day realistic fixture', () => {
    // 30 days where true body mass loses ~1.5kg, but daily water weight swings ±0.8kg
    const noisy30Days: number[] = [];
    for (let day = 0; day < 30; day++) {
      const trueTrend = 85.0 - (day * (1.5 / 30));
      // Periodic water fluctuation
      const noise = Math.sin(day * 1.2) * 0.7;
      noisy30Days.push(Math.round((trueTrend + noise) * 10) / 10);
    }

    const smoothed = ema(noisy30Days, 0.1);
    // Smooth trend should be downward
    expect(smoothed[smoothed.length - 1]).toBeLessThan(smoothed[0]);
    // Smooth trend should show lower variance than raw daily swings
    const rawDelta = Math.abs(noisy30Days[29] - noisy30Days[28]);
    const emaDelta = Math.abs(smoothed[29] - smoothed[28]);
    expect(emaDelta).toBeLessThan(rawDelta + 0.1);
  });

  it('triggers target adjustments only after 2 weeks off track', () => {
    // 1 week off track by 0.4% -> no adjustment
    expect(nextTargetRate(-0.1, -0.6, 1).adjusted).toBe(false);

    // 2 weeks off track by 0.1% -> within 0.25% tolerance -> no adjustment
    expect(nextTargetRate(-0.5, -0.6, 2).adjusted).toBe(false);

    // 2 weeks off track by 0.45% -> triggers ±125 kcal adjustment
    const res = nextTargetRate(-0.1, -0.6, 2);
    expect(res.adjusted).toBe(true);
    expect(res.adjustmentKcal).toBe(-125);
  });
});
