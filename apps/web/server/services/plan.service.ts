import { db } from '@/server/db';
import { plans, plan_days, plan_exercises, exercises } from '@/server/db/schema';
import { eq, and, desc, asc } from 'drizzle-orm';
import {
  generateWorkoutSplit,
  PlanGenerationInput,
  GeneratedPlanResult,
  PlannedDay,
  PlannedExercise,
} from '@/server/ai/planner';
import { getExercises, ExerciseItem } from '@/server/services/workout.service';

export interface PlanRecord {
  id: string;
  userId: string;
  goal: string;
  daysPerWeek: number;
  split: string;
  active: boolean;
  generatedBy: string;
  createdAt: string;
  days: Array<{
    id: string;
    dayIndex: number;
    label: string;
    exercises: Array<{
      id: string;
      exerciseId: string;
      name: string;
      muscleGroup: string;
      equipment: string;
      isCompound: boolean;
      orderIndex: number;
      targetSets: number;
      repLow: number;
      repHigh: number;
    }>;
  }>;
  weeklyVolume: Record<string, number>;
}

// In-memory fallback storage for offline resilience
let inMemoryPlans: any[] = [];
let inMemoryPlanDays: any[] = [];
let inMemoryPlanExercises: any[] = [];
let dbAvailable = true;

export function __setDbAvailable(val: boolean) {
  dbAvailable = val;
}

export function __resetPlansForTesting() {
  inMemoryPlans = [];
  inMemoryPlanDays = [];
  inMemoryPlanExercises = [];
}

async function withTimeout<T>(
  target: Promise<T> | (() => Promise<T>),
  timeoutMs = 200
): Promise<T | null> {
  if (!dbAvailable) return null;
  let timer: NodeJS.Timeout;

  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      dbAvailable = false;
      resolve(null);
    }, timeoutMs);
  });

  try {
    const promise = typeof target === 'function' ? target() : target;
    const safePromise = promise
      .then((res) => {
        clearTimeout(timer);
        return res;
      })
      .catch(() => {
        clearTimeout(timer);
        dbAvailable = false;
        return null;
      });

    return await Promise.race([safePromise, timeoutPromise]);
  } catch {
    dbAvailable = false;
    return null;
  }
}

/**
 * Generates an evidence-based workout split using AI/deterministic rules,
 * validates all exercises against DB, and saves to plans tables.
 */
export async function createAndSaveWorkoutPlan(
  userId: string,
  input: PlanGenerationInput
): Promise<PlanRecord> {
  const generated: GeneratedPlanResult = await generateWorkoutSplit(input);
  const planId = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();

  // Try DB write
  const dbResult = await withTimeout(async () => {
    // Deactivate prior plans
    await db
      .update(plans)
      .set({ active: false })
      .where(eq(plans.user_id, userId));

    // Insert new plan
    const [insertedPlan] = await db
      .insert(plans)
      .values({
        user_id: userId,
        goal: input.goal,
        days_per_week: generated.days_per_week,
        split: generated.split,
        active: true,
        generated_by: 'ai_planner',
      })
      .returning();

    for (const day of generated.days) {
      const [insertedDay] = await db
        .insert(plan_days)
        .values({
          plan_id: insertedPlan.id,
          day_index: day.day_index,
          label: day.label,
        })
        .returning();

      for (const ex of day.exercises) {
        await db.insert(plan_exercises).values({
          plan_day_id: insertedDay.id,
          exercise_id: ex.exercise_id,
          order_index: ex.order_index,
          target_sets: ex.target_sets,
          rep_low: ex.rep_low,
          rep_high: ex.rep_high,
        });
      }
    }

    return insertedPlan.id;
  });

  // Fallback in-memory
  // Deactivate prior user plans
  inMemoryPlans.forEach((p) => {
    if (p.userId === userId) p.active = false;
  });

  const savedDays = generated.days.map((d, dIdx) => {
    const dayId = `pday-${Date.now()}-${dIdx}`;
    const savedExercises = d.exercises.map((e, eIdx) => {
      const pExId = `pex-${Date.now()}-${dIdx}-${eIdx}`;
      const record = {
        id: pExId,
        exerciseId: e.exercise_id,
        name: e.name || 'Exercise',
        muscleGroup: e.muscle_group || 'chest',
        equipment: e.equipment || 'barbell',
        isCompound: e.is_compound || false,
        orderIndex: e.order_index,
        targetSets: e.target_sets,
        repLow: e.rep_low,
        repHigh: e.rep_high,
      };
      inMemoryPlanExercises.push({
        ...record,
        planDayId: dayId,
      });
      return record;
    });

    const dayRecord = {
      id: dayId,
      dayIndex: d.day_index,
      label: d.label,
      exercises: savedExercises,
    };
    inMemoryPlanDays.push({
      ...dayRecord,
      planId: dbResult || planId,
    });
    return dayRecord;
  });

  const fullPlan: PlanRecord = {
    id: dbResult || planId,
    userId,
    goal: input.goal,
    daysPerWeek: generated.days_per_week,
    split: generated.split,
    active: true,
    generatedBy: 'ai_planner',
    createdAt: now,
    days: savedDays,
    weeklyVolume: generated.weekly_volume,
  };

  inMemoryPlans.unshift(fullPlan);
  return fullPlan;
}

/**
 * Retrieves the user's currently active plan
 */
export async function getActivePlan(userId: string): Promise<PlanRecord | null> {
  const dbPlan = await withTimeout(async () => {
    const [found] = await db
      .select()
      .from(plans)
      .where(and(eq(plans.user_id, userId), eq(plans.active, true)))
      .orderBy(desc(plans.created_at))
      .limit(1);

    if (!found) return null;

    const days = await db
      .select()
      .from(plan_days)
      .where(eq(plan_days.plan_id, found.id))
      .orderBy(asc(plan_days.day_index));

    const allExercises = await getExercises();
    const exMap = new Map(allExercises.map((e) => [e.id, e]));

    const structuredDays = [];
    const weeklyVolume: Record<string, number> = {};

    for (const d of days) {
      const pExercises = await db
        .select()
        .from(plan_exercises)
        .where(eq(plan_exercises.plan_day_id, d.id))
        .orderBy(asc(plan_exercises.order_index));

      const exList = pExercises.map((pe) => {
        const detail = exMap.get(pe.exercise_id);
        const muscle = detail?.muscle_group || 'other';
        weeklyVolume[muscle] = (weeklyVolume[muscle] || 0) + pe.target_sets;

        return {
          id: pe.id,
          exerciseId: pe.exercise_id,
          name: detail?.name || 'Exercise',
          muscleGroup: muscle,
          equipment: detail?.equipment || 'barbell',
          isCompound: detail?.is_compound || false,
          orderIndex: pe.order_index,
          targetSets: pe.target_sets,
          repLow: pe.rep_low,
          repHigh: pe.rep_high,
        };
      });

      structuredDays.push({
        id: d.id,
        dayIndex: d.day_index,
        label: d.label,
        exercises: exList,
      });
    }

    return {
      id: found.id,
      userId: found.user_id,
      goal: found.goal,
      daysPerWeek: found.days_per_week,
      split: found.split,
      active: found.active,
      generatedBy: found.generated_by,
      createdAt: found.created_at.toISOString(),
      days: structuredDays,
      weeklyVolume,
    };
  });

  if (dbPlan) return dbPlan;

  // Fallback in-memory
  const mem = inMemoryPlans.find((p) => p.userId === userId && p.active);
  if (mem) return mem;

  // If none exists, auto-generate default 4-day Upper/Lower for seamless dev experience
  return await createAndSaveWorkoutPlan(userId, {
    goal: 'maintain',
    days_per_week: 4,
  });
}

/**
 * Activates a specific plan and deactivates all others for this user
 */
export async function activatePlan(userId: string, planId: string): Promise<PlanRecord | null> {
  await withTimeout(async () => {
    await db
      .update(plans)
      .set({ active: false })
      .where(eq(plans.user_id, userId));

    await db
      .update(plans)
      .set({ active: true })
      .where(and(eq(plans.id, planId as any), eq(plans.user_id, userId)));
  });

  // In-memory update
  inMemoryPlans.forEach((p) => {
    if (p.userId === userId) {
      p.active = p.id === planId;
    }
  });

  return getActivePlan(userId);
}

/**
 * Retrieves all plans for user
 */
export async function getUserPlans(userId: string): Promise<PlanRecord[]> {
  const dbList = await withTimeout(async () => {
    const rows = await db
      .select()
      .from(plans)
      .where(eq(plans.user_id, userId))
      .orderBy(desc(plans.created_at));
    return rows;
  });

  if (dbList && dbList.length > 0) {
    const results: PlanRecord[] = [];
    for (const r of dbList) {
      if (r.active) {
        const full = await getActivePlan(userId);
        if (full) results.push(full);
      } else {
        results.push({
          id: r.id,
          userId: r.user_id,
          goal: r.goal,
          daysPerWeek: r.days_per_week,
          split: r.split,
          active: r.active,
          generatedBy: r.generated_by,
          createdAt: r.created_at.toISOString(),
          days: [],
          weeklyVolume: {},
        });
      }
    }
    return results;
  }

  const mem = inMemoryPlans.filter((p) => p.userId === userId);
  if (mem.length > 0) return mem;

  const defaultPlan = await getActivePlan(userId);
  return defaultPlan ? [defaultPlan] : [];
}
