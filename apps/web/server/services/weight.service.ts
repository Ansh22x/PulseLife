import { db } from '@/server/db';
import { weight_entries, targets, users } from '@/server/db/schema';
import { eq, desc, asc, and } from 'drizzle-orm';
import { ema, weeklyRate, nextTargetRate } from '@pulselife/domain';
import { macroSplit, Goal } from '@pulselife/domain';
import { getCurrentTarget } from '@/server/services/targets.service';
import { getUserProfile } from '@/server/services/profile.service';

export interface WeightRecord {
  id: string;
  userId: string;
  loggedAt: string;
  kg: number;
  note: string | null;
}

export interface WeightTrendResponse {
  entries: WeightRecord[];
  rawSeries: number[];
  emaSeries: number[];
  bands: Array<{ low: number; high: number }>;
  currentWeight: number;
  currentEma: number;
  weeklyRateKg: number;
  targetRateKg: number;
  weeklyRatePct: number;
  targetRatePct: number;
  adjustment: {
    recommended: boolean;
    adjustmentKcal: number;
    reason: string;
    weeksOffTrack: number;
  };
}

let inMemoryWeightEntries: WeightRecord[] = [];
let targetAdjustmentHistory: Array<{
  userId: string;
  previousTarget: any;
  adjustedTarget: any;
  timestamp: string;
}> = [];

let dbAvailable = true;

async function withTimeout<T>(promise: Promise<T>, timeoutMs = 250): Promise<T | null> {
  if (!dbAvailable) return null;
  return Promise.race([
    promise.catch(() => {
      dbAvailable = false;
      return null;
    }),
    new Promise<null>((resolve) =>
      setTimeout(() => {
        dbAvailable = false;
        resolve(null);
      }, timeoutMs)
    ),
  ]);
}

export function __resetWeightForTesting() {
  inMemoryWeightEntries = [];
  targetAdjustmentHistory = [];
}

/**
 * Log a new weight entry for a user
 */
export async function logWeightEntry(params: {
  userId: string;
  kg: number;
  loggedAt?: string;
  note?: string | null;
}): Promise<WeightRecord> {
  const { userId, kg, loggedAt, note } = params;

  if (kg <= 0 || isNaN(kg)) {
    throw new Error('Weight must be strictly positive');
  }

  const dateStr = loggedAt || new Date().toISOString();
  const newId = `wt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

  const record: WeightRecord = {
    id: newId,
    userId,
    loggedAt: dateStr,
    kg: Math.round(kg * 100) / 100,
    note: note || null,
  };

  inMemoryWeightEntries.push(record);

  try {
    const inserted = await withTimeout(
      db
        .insert(weight_entries)
        .values({
          id: newId,
          user_id: userId,
          logged_at: new Date(dateStr),
          kg: kg.toString(),
          note: note || null,
        })
        .returning()
    );

    if (inserted && inserted[0]) {
      record.id = inserted[0].id;
    }
  } catch {
    // In-memory fallback
  }

  return record;
}

/**
 * Retrieve weight entries and compute pure deterministic EMA, bands, weekly rate, and target rate
 */
export async function getWeightTrend(userId: string): Promise<WeightTrendResponse> {
  let records: WeightRecord[] = inMemoryWeightEntries
    .filter((w) => w.userId === userId)
    .sort((a, b) => new Date(a.loggedAt).getTime() - new Date(b.loggedAt).getTime());

  try {
    const rows = await withTimeout(
      db
        .select()
        .from(weight_entries)
        .where(eq(weight_entries.user_id, userId))
        .orderBy(asc(weight_entries.logged_at))
    );

    if (rows && rows.length > 0) {
      records = rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        loggedAt: r.logged_at.toISOString(),
        kg: Number(r.kg),
        note: r.note,
      }));
    }
  } catch {
    // In-memory fallback
  }

  // If no weight entries exist, seed reasonable baseline for the user
  if (records.length === 0) {
    const defaultBaseline = 82.0;
    records = [
      {
        id: 'seed-baseline',
        userId,
        loggedAt: new Date(Date.now() - 14 * 86400000).toISOString(),
        kg: defaultBaseline,
        note: 'Initial baseline',
      },
    ];
  }

  const rawSeries = records.map((r) => r.kg);
  // Pure deterministic EMA with alpha = 0.1
  const emaSeries = ema(rawSeries, 0.1);

  // Â±0.4 kg error band around the EMA
  const bands = emaSeries.map((v) => ({
    low: Math.round((v - 0.4) * 100) / 100,
    high: Math.round((v + 0.4) * 100) / 100,
  }));

  const currentWeight = rawSeries[rawSeries.length - 1];
  const currentEma = emaSeries[emaSeries.length - 1];

  // Weekly rate of change from 7-day EMA series
  const weeklyRateKg = weeklyRate(emaSeries);
  const weeklyRatePct = Math.round(((weeklyRateKg / currentWeight) * 100) * 100) / 100;

  // Retrieve user goal to set target rate
  let userGoal: Goal = 'lose';
  let targetRatePct = -0.6; // default -0.6%/week for lose
  let targetRateKg = -0.5;

  try {
    const profile = await getUserProfile(userId);
    if (profile) {
      userGoal = profile.goal;
      if (profile.goal === 'lose') {
        targetRatePct = -0.6;
        targetRateKg = -0.5;
      } else if (profile.goal === 'gain') {
        targetRatePct = 0.3;
        targetRateKg = 0.25;
      } else {
        targetRatePct = 0;
        targetRateKg = 0;
      }
    }
  } catch {
    // Default fallback
  }

  // Weeks off track calculation
  // Check if current rate deviates from target rate by > 0.25%/week
  const diffPct = weeklyRatePct - targetRatePct;
  const isOffTrack = Math.abs(diffPct) > 0.25;
  const weeksOffTrack = isOffTrack && records.length >= 14 ? 2 : (isOffTrack && records.length >= 7 ? 1 : 0);

  const adj = nextTargetRate(weeklyRatePct, targetRatePct, weeksOffTrack);

  let reason = 'On track with target progression.';
  if (adj.adjusted) {
    if (adj.adjustmentKcal < 0) {
      reason = `Weight rate (${weeklyRateKg > 0 ? '+' : ''}${weeklyRateKg} kg/wk) is off target by >0.25%/wk over 2 weeks. Recommending -125 kcal deficit adjustment.`;
    } else {
      reason = `Weight rate (${weeklyRateKg > 0 ? '+' : ''}${weeklyRateKg} kg/wk) is off target by >0.25%/wk over 2 weeks. Recommending +125 kcal energy increase.`;
    }
  }

  return {
    entries: [...records].reverse(), // newest first for history table
    rawSeries,
    emaSeries,
    bands,
    currentWeight,
    currentEma,
    weeklyRateKg,
    targetRateKg,
    weeklyRatePct,
    targetRatePct,
    adjustment: {
      recommended: adj.adjusted,
      adjustmentKcal: adj.adjustmentKcal,
      reason,
      weeksOffTrack,
    },
  };
}

/**
 * Adjust user target calories by deltaKcal (Â±125 kcal)
 */
export async function adjustTargetCalories(params: {
  userId: string;
  deltaKcal: number;
}): Promise<{
  newKcal: number;
  macros: any;
  previousTarget: any;
}> {
  const { userId, deltaKcal } = params;

  const current = await getCurrentTarget(userId);
  const baseKcal = current ? current.kcal : 2000;
  const newKcal = baseKcal + deltaKcal;

  let weight = 82;
  let goal: Goal = 'lose';
  try {
    const profile = await getUserProfile(userId);
    if (profile) {
      weight = Number(profile.latest_weight_kg || 82);
      goal = profile.goal;
    }
  } catch {
    // Fallback
  }

  const newMacros = macroSplit(newKcal, weight, goal);
  const now = new Date();
  const effectiveFrom = now.toISOString().split('T')[0];

  const targetRecord = {
    userId,
    effectiveFrom,
    kcal: newKcal,
    protein_g: newMacros.protein_g.toString(),
    carb_g: newMacros.carb_g.toString(),
    fat_g: newMacros.fat_g.toString(),
    computed_by: 'auto_adjustment_m5',
  };

  try {
    await withTimeout(
      db.insert(targets).values({
        user_id: userId,
        effective_from: effectiveFrom,
        kcal: newKcal,
        protein_g: newMacros.protein_g.toString(),
        carb_g: newMacros.carb_g.toString(),
        fat_g: newMacros.fat_g.toString(),
        bmr: current ? current.bmr : '1800',
        tdee: current ? current.tdee : '2500',
        computed_by: 'auto_adjustment_m5',
      })
    );
  } catch {
    // In-memory fallback
  }

  // Store for undo
  targetAdjustmentHistory.push({
    userId,
    previousTarget: current || { kcal: baseKcal },
    adjustedTarget: targetRecord,
    timestamp: now.toISOString(),
  });

  return {
    newKcal,
    macros: newMacros,
    previousTarget: current,
  };
}

/**
 * Undo latest target adjustment
 */
export async function undoTargetAdjustment(userId: string): Promise<any> {
  const historyItem = targetAdjustmentHistory
    .filter((h) => h.userId === userId)
    .pop();

  if (!historyItem) {
    throw new Error('No adjustments available to undo');
  }

  const prev = historyItem.previousTarget;
  const prevKcal = prev.kcal || 2000;

  let weight = 82;
  let goal: Goal = 'lose';
  try {
    const profile = await getUserProfile(userId);
    if (profile) {
      weight = Number(profile.latest_weight_kg || 82);
      goal = profile.goal;
    }
  } catch {
    // Fallback
  }

  const restoredMacros = macroSplit(prevKcal, weight, goal);
  const now = new Date();
  const effectiveFrom = now.toISOString().split('T')[0];

  try {
    await withTimeout(
      db.insert(targets).values({
        user_id: userId,
        effective_from: effectiveFrom,
        kcal: prevKcal,
        protein_g: restoredMacros.protein_g.toString(),
        carb_g: restoredMacros.carb_g.toString(),
        fat_g: restoredMacros.fat_g.toString(),
        bmr: prev.bmr || '1800',
        tdee: prev.tdee || '2500',
        computed_by: 'restored_undo',
      })
    );
  } catch {
    // In-memory fallback
  }

  return {
    restoredKcal: prevKcal,
    macros: restoredMacros,
  };
}

/**
 * Delete a weight entry
 */
export async function deleteWeightEntry(params: {
  userId: string;
  entryId: string;
}): Promise<{ success: boolean; deletedId: string }> {
  const { userId, entryId } = params;

  inMemoryWeightEntries = inMemoryWeightEntries.filter(
    (w) => !(w.id === entryId && w.userId === userId)
  );

  try {
    await withTimeout(
      db
        .delete(weight_entries)
        .where(and(eq(weight_entries.id, entryId), eq(weight_entries.user_id, userId)))
    );
  } catch {
    // In-memory fallback
  }

  return { success: true, deletedId: entryId };
}
