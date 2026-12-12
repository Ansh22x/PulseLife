import {
  calorieFloor,
  Goal,
  MacroBreakdown,
  macroSplit,
  mifflinStJeor,
  Sex,
  targetKcal,
  tdee,
} from '@pulselife/domain';

/** Plausible human ranges. Anything outside is almost certainly a typo (e.g. 1.75 instead of 175 cm). */
export const LIMITS = {
  weightKg: { min: 30, max: 300 },
  heightCm: { min: 100, max: 250 },
  age: { min: 13, max: 100 },
} as const;

/** Accepts "78.5" and "78,5" (some Android keyboards/locales emit a decimal comma). */
export function parseDecimal(input: string): number {
  const n = Number(String(input).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

/** Returns a human-readable error, or null if the biometrics are valid. */
export function validateBiometrics(weightKg: number, heightCm: number, age: number): string | null {
  if (!Number.isFinite(weightKg) || weightKg < LIMITS.weightKg.min || weightKg > LIMITS.weightKg.max) {
    return `Weight must be between ${LIMITS.weightKg.min} and ${LIMITS.weightKg.max} kg.`;
  }
  if (!Number.isFinite(heightCm) || heightCm < LIMITS.heightCm.min || heightCm > LIMITS.heightCm.max) {
    return `Height must be between ${LIMITS.heightCm.min} and ${LIMITS.heightCm.max} cm.`;
  }
  if (!Number.isFinite(age) || !Number.isInteger(age) || age < LIMITS.age.min || age > LIMITS.age.max) {
    return `Age must be a whole number between ${LIMITS.age.min} and ${LIMITS.age.max}.`;
  }
  return null;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export interface TargetInputs {
  weightKg: number;
  heightCm: number;
  age: number;
  sex: Sex;
  goal: Goal;
  activityFactor: number;
}

export interface ComputedTargets {
  bmr: number;
  tdee: number;
  /** Final daily kcal target, including any applied adaptive adjustment. */
  target: number;
  /** Target before the adaptive adjustment. */
  baseTarget: number;
  macros: MacroBreakdown;
}

/**
 * Single, crash-proof place that turns a profile into calorie/macro targets.
 * Inputs are clamped to plausible ranges so a bad value can never throw during render,
 * and the adaptive kcal adjustment is re-clamped to the same safety floor as the base target.
 */
export function computeTargets(p: TargetInputs, kcalAdjustment = 0): ComputedTargets {
  const w = clamp(p.weightKg, LIMITS.weightKg.min, LIMITS.weightKg.max);
  const h = clamp(p.heightCm, LIMITS.heightCm.min, LIMITS.heightCm.max);
  const a = clamp(Math.round(p.age), LIMITS.age.min, LIMITS.age.max);
  const act = Math.max(1.0, p.activityFactor || 1.2);

  const bmr = mifflinStJeor(w, h, a, p.sex);
  const tdeeVal = tdee(bmr, act);
  const baseTarget = targetKcal(tdeeVal, p.goal, bmr, p.sex);
  const target = Math.round(Math.max(baseTarget + (kcalAdjustment || 0), calorieFloor(bmr, p.sex)));
  const macros = macroSplit(target, w, p.goal);
  return { bmr, tdee: tdeeVal, target, baseTarget, macros };
}

/** Daily water target: ~35 ml per kg of body weight, rounded to a 250 ml glass, clamped to 1.5-4.5 L. */
export function waterTargetMl(weightKg: number): number {
  const w = clamp(Number.isFinite(weightKg) ? weightKg : 70, LIMITS.weightKg.min, LIMITS.weightKg.max);
  return clamp(Math.round((w * 35) / 250) * 250, 1500, 4500);
}
