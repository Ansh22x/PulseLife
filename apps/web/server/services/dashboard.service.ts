import { getMealsByDate } from '@/server/services/meals.service';
import { getWaterForDate, DailyWaterSummary } from '@/server/services/water.service';
import { getTodosForDate, DailyTodosSummary } from '@/server/services/todo.service';
import { getActivePlan } from '@/server/services/plan.service';
import { getWeightTrend } from '@/server/services/weight.service';

export interface DashboardResponse {
  date: string;
  targets: {
    kcal: number;
    proteinG: number;
    carbG: number;
    fatG: number;
  };
  calories: {
    target: number;
    consumed: number;
    remaining: number;
    pct: number;
  };
  macros: {
    protein: { consumed: number; target: number; pct: number };
    carb: { consumed: number; target: number; pct: number };
    fat: { consumed: number; target: number; pct: number };
  };
  water: DailyWaterSummary;
  todos: DailyTodosSummary;
  nextWorkout: {
    planId: string;
    planDayId: string;
    split: string;
    dayLabel: string;
    exerciseCount: number;
    exercises: Array<{
      id: string;
      name: string;
      muscleGroup: string;
      isCompound: boolean;
      targetSets: number;
      repLow: number;
      repHigh: number;
    }>;
  } | null;
  weightTrend: {
    latestScaleWeight: number;
    emaWeight: number;
    weeklyRate: number;
    targetRate: number;
  };
}

/**
 * Aggregates all user health, nutrition, workout, hydration, and task metrics into a unified dashboard
 */
export async function getDashboardData({
  userId,
  dateStr,
}: {
  userId: string;
  dateStr?: string;
}): Promise<DashboardResponse> {
  const targetDate = dateStr || new Date().toISOString().split('T')[0];

  // 1. Fetch deterministic day meals & targets
  const dayMeals = await getMealsByDate({ userId, date: targetDate });
  const targetKcal = dayMeals.target.kcal || 2485;
  const consumedKcal = dayMeals.dayTotals.kcal || 0;
  const remainingKcal = Math.max(0, targetKcal - consumedKcal);
  const calPct = Math.min(100, Math.round((consumedKcal / targetKcal) * 100));

  const proteinConsumed = dayMeals.dayTotals.protein_g || 0;
  const proteinTarget = dayMeals.target.proteinG || 180;
  const carbConsumed = dayMeals.dayTotals.carb_g || 0;
  const carbTarget = dayMeals.target.carbG || 250;
  const fatConsumed = dayMeals.dayTotals.fat_g || 0;
  const fatTarget = dayMeals.target.fatG || 65;

  // 2. Water summary
  const water = await getWaterForDate({ userId, dateStr: targetDate });

  // 3. Daily Todos
  const todos = await getTodosForDate(userId, targetDate);

  // 4. Next Workout from Active Plan
  let nextWorkout = null;
  try {
    const activePlan = await getActivePlan(userId);
    if (activePlan && activePlan.days && activePlan.days.length > 0) {
      const firstDay = activePlan.days[0];
      nextWorkout = {
        planId: activePlan.id,
        planDayId: firstDay.id,
        split: activePlan.split,
        dayLabel: firstDay.label,
        exerciseCount: firstDay.exercises.length,
        exercises: firstDay.exercises.map((e) => ({
          id: e.exerciseId,
          name: e.name,
          muscleGroup: e.muscleGroup,
          isCompound: e.isCompound,
          targetSets: e.targetSets,
          repLow: e.repLow,
          repHigh: e.repHigh,
        })),
      };
    }
  } catch {}

  // 5. Weight Trend
  let weightSummary = {
    latestScaleWeight: 82.0,
    emaWeight: 82.0,
    weeklyRate: -0.25,
    targetRate: -0.4,
  };
  try {
    const trend = await getWeightTrend(userId);
    weightSummary = {
      latestScaleWeight: trend.currentWeight,
      emaWeight: trend.currentEma,
      weeklyRate: trend.weeklyRateKg,
      targetRate: trend.targetRateKg,
    };
  } catch {}

  return {
    date: targetDate,
    targets: {
      kcal: targetKcal,
      proteinG: proteinTarget,
      carbG: carbTarget,
      fatG: fatTarget,
    },
    calories: {
      target: targetKcal,
      consumed: consumedKcal,
      remaining: remainingKcal,
      pct: calPct,
    },
    macros: {
      protein: {
        consumed: proteinConsumed,
        target: proteinTarget,
        pct: Math.min(100, Math.round((proteinConsumed / proteinTarget) * 100)),
      },
      carb: {
        consumed: carbConsumed,
        target: carbTarget,
        pct: Math.min(100, Math.round((carbConsumed / carbTarget) * 100)),
      },
      fat: {
        consumed: fatConsumed,
        target: fatTarget,
        pct: Math.min(100, Math.round((fatConsumed / fatTarget) * 100)),
      },
    },
    water,
    todos,
    nextWorkout,
    weightTrend: weightSummary,
  };
}
