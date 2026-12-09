/**
 * Pure Deterministic Nutrition Calculation Module
 * ZERO dependencies on database or AI. Pure in, pure out.
 */

export type Sex = 'male' | 'female';
export type Goal = 'lose' | 'maintain' | 'gain';

export interface FoodPer100g {
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
}

export interface MacroBreakdown {
  kcal: number;
  protein_g: number;
  carb_g: number;
  fat_g: number;
}

/**
 * Mifflin-St Jeor Equation for Basal Metabolic Rate (BMR)
 * BMR = 10 * weight(kg) + 6.25 * height(cm) - 5 * age(y) + s
 * where s is +5 for males and -161 for females.
 */
export function mifflinStJeor(kg: number, cm: number, age: number, sex: Sex): number {
  if (kg <= 0 || cm <= 0 || age <= 0) {
    throw new Error('Weight, height, and age must be strictly positive');
  }
  const s = sex === 'male' ? 5 : -161;
  return Math.round((10 * kg + 6.25 * cm - 5 * age + s) * 10) / 10;
}

/**
 * Total Daily Energy Expenditure (TDEE)
 */
export function tdee(bmr: number, activityFactor: number): number {
  if (bmr <= 0 || activityFactor < 1.0) {
    throw new Error('Invalid BMR or activity factor');
  }
  return Math.round(bmr * activityFactor);
}

/**
 * Target Daily Calories based on Goal and Safety Floor Rules:
 * - lose: tdee * 0.80, with deficit clamped between 400 and 700 kcal
 * - gain: tdee * 1.12, capped at +400 kcal surplus
 * - maintain: tdee
 * - floor: max(bmr * 1.1, sex === 'male' ? 1500 : 1200)
 */
export function targetKcal(tdeeVal: number, goal: Goal, bmrVal: number, sex: Sex): number {
  let target = tdeeVal;

  if (goal === 'lose') {
    const rawDeficit = tdeeVal * 0.20;
    const clampedDeficit = Math.min(Math.max(rawDeficit, 400), 700);
    target = tdeeVal - clampedDeficit;
  } else if (goal === 'gain') {
    const rawSurplus = tdeeVal * 0.12;
    const cappedSurplus = Math.min(rawSurplus, 400);
    target = tdeeVal + cappedSurplus;
  }

  return Math.round(Math.max(target, calorieFloor(bmrVal, sex)));
}

/**
 * Safety floor for daily calories: max(bmr * 1.1, 1500 male / 1200 female).
 * Exported so manual adjustments (e.g. adaptive +/-125 kcal) can be re-clamped to the same floor.
 */
export function calorieFloor(bmrVal: number, sex: Sex): number {
  const minGenderFloor = sex === 'male' ? 1500 : 1200;
  return Math.max(bmrVal * 1.1, minGenderFloor);
}

/**
 * Macro Split calculation:
 * - Protein: 2.2 g/kg for lose, 1.8 g/kg for maintain, 1.6 g/kg for gain
 * - Fat: Floor of 0.8 g/kg or 25% of total calories, whichever is higher
 * - Carbs: Remaining calories / 4
 * Invariant: Sum of macro kcal matches total kcal within 5 kcal. If the protein + fat floors alone
 * exceed the budget they are scaled down proportionally (carbs = 0) instead of throwing.
 */
export function macroSplit(kcal: number, kg: number, goal: Goal): MacroBreakdown {
  if (kcal <= 0 || kg <= 0) {
    throw new Error('Calories and weight must be positive');
  }

  const proteinPerKg = goal === 'lose' ? 2.2 : goal === 'maintain' ? 1.8 : 1.6;
  let proteinGrams = Math.round(proteinPerKg * kg * 10) / 10;

  // Fat floor: at least 0.8g/kg or 25% of energy
  const minFatGramsFromWeight = 0.8 * kg;
  const fatGramsFromEnergy = (kcal * 0.25) / 9;
  let fatGrams = Math.round(Math.max(minFatGramsFromWeight, fatGramsFromEnergy) * 10) / 10;

  // Heavier, short or older users on a deficit can have a per-kg protein + fat floor that
  // exceeds the whole calorie budget. Never throw (this runs during render on every screen):
  // scale protein and fat down proportionally so carbs bottom out at 0 and the total still fits.
  const proteinFatKcal = proteinGrams * 4 + fatGrams * 9;
  if (proteinFatKcal > kcal) {
    const scale = kcal / proteinFatKcal;
    proteinGrams = Math.floor(proteinGrams * scale * 10) / 10;
    fatGrams = Math.floor(fatGrams * scale * 10) / 10;
  }

  const remainingKcal = kcal - (proteinGrams * 4 + fatGrams * 9);
  const carbGrams = Math.max(0, Math.round((remainingKcal / 4) * 10) / 10);

  return {
    kcal,
    protein_g: proteinGrams,
    carb_g: carbGrams,
    fat_g: fatGrams,
  };
}

/**
 * Deterministic Item Nutrition from Grams:
 * grams * per_100g / 100
 */
export function itemMacros(grams: number, food: FoodPer100g): MacroBreakdown {
  if (grams <= 0) {
    return { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 };
  }
  const factor = grams / 100;
  return {
    kcal: Math.round(food.per_100g_kcal * factor * 10) / 10,
    protein_g: Math.round(food.per_100g_protein * factor * 10) / 10,
    carb_g: Math.round(food.per_100g_carb * factor * 10) / 10,
    fat_g: Math.round(food.per_100g_fat * factor * 10) / 10,
  };
}

/**
 * Daily Totals by summing all item macros
 */
export function dayTotals(items: MacroBreakdown[]): MacroBreakdown {
  return items.reduce(
    (acc, item) => ({
      kcal: Math.round((acc.kcal + item.kcal) * 10) / 10,
      protein_g: Math.round((acc.protein_g + item.protein_g) * 10) / 10,
      carb_g: Math.round((acc.carb_g + item.carb_g) * 10) / 10,
      fat_g: Math.round((acc.fat_g + item.fat_g) * 10) / 10,
    }),
    { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 }
  );
}
