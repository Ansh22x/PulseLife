import { describe, it, expect } from 'vitest';
import { computeUserTargets } from '@/lib/services/targets.service';
import { itemMacros } from '@/lib/calc/nutrition';

describe('M1 API & Service Integration Test', () => {
  it('triggers deterministic target calculation for a male user wanting to lose weight', () => {
    // 82kg, 182cm, birth date 1996-05-15 (age ~30), activityFactor 1.4, goal: lose
    const target = computeUserTargets({
      userId: 'user-m1-test',
      weightKg: 82,
      heightCm: 182,
      birthDate: '1996-05-15',
      sex: 'male',
      activityFactor: 1.4,
      goal: 'lose',
    });

    // BMR: 10*82 + 6.25*182 - 5*30 + 5 = 820 + 1137.5 - 150 + 5 = 1812.5
    expect(target.bmr).toBe(1812.5);
    // TDEE: 1812.5 * 1.4 = 2537.5 -> 2538
    expect(target.tdee).toBe(2538);
    // Lose deficit: 2538 * 0.20 = 507.6 -> clamped 400-700 -> target = 2538 - 508 = 2030
    expect(target.kcal).toBe(2030);

    // Protein at 2.2 g/kg: 82 * 2.2 = 180.4g
    expect(target.proteinG).toBe(180.4);
    // Fat floor >= 0.8*82 = 65.6g or 25% of 2030/9 = 56.4g -> 65.6g
    expect(target.fatG).toBe(65.6);
    // Macro sum invariant check
    const totalKcal = target.proteinG * 4 + target.fatG * 9 + target.carbG * 4;
    expect(Math.abs(totalKcal - target.kcal)).toBeLessThanOrEqual(5);
  });

  it('triggers deterministic target calculation for a female user wanting to gain muscle', () => {
    // 58kg, 168cm, age 26, activityFactor 1.5, goal: gain
    const target = computeUserTargets({
      userId: 'user-female-gain',
      weightKg: 58,
      heightCm: 168,
      birthDate: '2000-01-01',
      sex: 'female',
      activityFactor: 1.5,
      goal: 'gain',
    });

    // Gain surplus: 12% capped at +400 kcal
    expect(target.kcal).toBeGreaterThan(target.tdee);
    expect(target.kcal - target.tdee).toBeLessThanOrEqual(400);

    // Protein at 1.6 g/kg: 58 * 1.6 = 92.8g
    expect(target.proteinG).toBe(92.8);
  });

  it('verifies 140g chicken breast rule: "AI extracts, code computes"', () => {
    // Verified USDA FoodData Central profile for raw chicken breast
    const usdaChickenBreast = {
      per_100g_kcal: 165,
      per_100g_protein: 31.02,
      per_100g_carb: 0,
      per_100g_fat: 3.57,
    };

    const calculated = itemMacros(140, usdaChickenBreast);
    // Must be exactly 140 * 165 / 100 = 231 kcal
    expect(calculated.kcal).toBe(231);
    expect(calculated.protein_g).toBe(43.4);
    expect(calculated.carb_g).toBe(0);
    expect(calculated.fat_g).toBe(5.0);
  });
});
