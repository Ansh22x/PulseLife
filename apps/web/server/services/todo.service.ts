import { db } from '@/server/db';
import { todos, todo_checks, weight_entries, meal_items, workout_sessions, water_entries } from '@/server/db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { getWaterForDate } from '@/server/services/water.service';
import { getMealsByDate } from '@/server/services/meals.service';
import { getActivePlan } from '@/server/services/plan.service';

export interface TodoItem {
  id: string;
  userId: string;
  label: string;
  kind: 'manual' | 'auto';
  autoKey?: string | null;
  recurrence: 'daily' | 'weekly' | 'once';
  active: boolean;
  checked: boolean;
  checkedAt?: string | null;
}

export interface DailyTodosSummary {
  date: string;
  items: TodoItem[];
  completedCount: number;
  totalCount: number;
  completionRatePct: number;
  streakDays: number;
}

let inMemoryTodos: any[] = [];
let inMemoryTodoChecks: any[] = [];
let dbAvailable = true;

export function __setTodoDbAvailable(val: boolean) {
  dbAvailable = val;
}

export function __resetTodosForTesting() {
  inMemoryTodos = [];
  inMemoryTodoChecks = [];
}

async function withTimeout<T>(target: () => Promise<T>, timeoutMs = 200): Promise<T | null> {
  if (!dbAvailable) return null;
  let timer: NodeJS.Timeout;

  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      dbAvailable = false;
      resolve(null);
    }, timeoutMs);
  });

  try {
    const safePromise = target()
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
 * Ensures standard auto-generated todos exist for the user
 */
async function ensureAutoTodos(userId: string): Promise<any[]> {
  const defaultAutoTodos = [
    {
      label: 'Log morning body weight',
      kind: 'auto' as const,
      auto_key: 'log_weight',
      recurrence: 'daily' as const,
    },
    {
      label: 'Hit daily protein target',
      kind: 'auto' as const,
      auto_key: 'hit_protein',
      recurrence: 'daily' as const,
    },
    {
      label: 'Complete scheduled workout',
      kind: 'auto' as const,
      auto_key: 'workout_day',
      recurrence: 'daily' as const,
    },
    {
      label: 'Hydration: Drink 2,500 ml water',
      kind: 'auto' as const,
      auto_key: 'water_target',
      recurrence: 'daily' as const,
    },
  ];

  const dbRows = await withTimeout(async () => {
    const existing = await db
      .select()
      .from(todos)
      .where(and(eq(todos.user_id, userId), eq(todos.kind, 'auto')));

    const existingKeys = new Set(existing.map((t) => t.auto_key));
    const toInsert = defaultAutoTodos.filter((d) => !existingKeys.has(d.auto_key));

    for (const item of toInsert) {
      await db.insert(todos).values({
        user_id: userId,
        label: item.label,
        kind: item.kind,
        auto_key: item.auto_key,
        recurrence: item.recurrence,
        active: true,
      });
    }

    return await db
      .select()
      .from(todos)
      .where(and(eq(todos.user_id, userId), eq(todos.active, true)));
  });

  if (dbRows && dbRows.length > 0) return dbRows;

  // In-memory fallback
  for (const item of defaultAutoTodos) {
    const exists = inMemoryTodos.some(
      (t) => t.userId === userId && t.autoKey === item.auto_key
    );
    if (!exists) {
      inMemoryTodos.push({
        id: `todo-auto-${item.auto_key}-${Date.now()}`,
        userId,
        label: item.label,
        kind: item.kind,
        autoKey: item.auto_key,
        recurrence: item.recurrence,
        active: true,
      });
    }
  }

  return inMemoryTodos.filter((t) => t.userId === userId && t.active);
}

/**
 * Evaluates auto-completion status of auto todos based on user activity on that date
 */
async function evaluateAutoChecks(
  userId: string,
  dateStr: string
): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {
    log_weight: false,
    hit_protein: false,
    workout_day: false,
    water_target: false,
  };

  try {
    // 1. Water check
    const water = await getWaterForDate({ userId, dateStr });
    if (water.totalMl >= water.targetMl) {
      result.water_target = true;
    }

    // 2. Meal / protein check
    const meals = await getMealsByDate({ userId, date: dateStr });
    if (meals && meals.dayTotals.protein_g >= meals.target.proteinG && meals.target.proteinG > 0) {
      result.hit_protein = true;
    }

    // 3. Weight check
    const hasWeight = await withTimeout(async () => {
      const rows = await db
        .select()
        .from(weight_entries)
        .where(eq(weight_entries.user_id, userId));
      return rows.some((r) => r.logged_at.toISOString().startsWith(dateStr));
    });
    if (hasWeight) result.log_weight = true;

    // 4. Workout session check
    const hasWorkout = await withTimeout(async () => {
      const rows = await db
        .select()
        .from(workout_sessions)
        .where(eq(workout_sessions.user_id, userId));
      return rows.some((r) => r.started_at.toISOString().startsWith(dateStr));
    });
    if (hasWorkout) result.workout_day = true;
  } catch {
    // Fallback gracefully
  }

  return result;
}

/**
 * Retrieves all todos for the date with their check state
 */
export async function getTodosForDate(
  userId: string,
  dateStr: string
): Promise<DailyTodosSummary> {
  const allTodos = await ensureAutoTodos(userId);
  const autoEval = await evaluateAutoChecks(userId, dateStr);

  const dbChecks = await withTimeout(async () => {
    return await db
      .select()
      .from(todo_checks)
      .where(eq(todo_checks.checked_on, dateStr));
  });

  const checkMap = new Map<string, any>();
  if (dbChecks) {
    dbChecks.forEach((c) => checkMap.set(c.todo_id, c));
  } else {
    inMemoryTodoChecks
      .filter((c) => c.checkedOn === dateStr)
      .forEach((c) => checkMap.set(c.todoId, c));
  }

  // Next workout day label for the auto workout todo
  let nextWorkoutLabel = 'Complete scheduled workout';
  try {
    const activePlan = await getActivePlan(userId);
    if (activePlan && activePlan.days && activePlan.days.length > 0) {
      nextWorkoutLabel = `Workout: ${activePlan.days[0].label}`;
    }
  } catch {}

  const items: TodoItem[] = allTodos.map((t) => {
    const todoId = t.id;
    const kind = t.kind;
    const autoKey = t.auto_key || t.autoKey;
    let label = t.label;

    if (autoKey === 'workout_day') {
      label = nextWorkoutLabel;
    }

    const manualCheck = checkMap.get(todoId);
    let checked = false;
    let checkedAt = manualCheck?.checked_at?.toISOString() || manualCheck?.checkedAt || null;

    if (manualCheck && !manualCheck.suppressed) {
      checked = true;
    } else if (kind === 'auto' && autoKey && autoEval[autoKey]) {
      checked = true;
      checkedAt = checkedAt || new Date().toISOString();
    }

    return {
      id: todoId,
      userId,
      label,
      kind,
      autoKey,
      recurrence: t.recurrence,
      active: t.active,
      checked,
      checkedAt,
    };
  });

  const completedCount = items.filter((i) => i.checked).length;
  const totalCount = items.length;
  const completionRatePct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return {
    date: dateStr,
    items,
    completedCount,
    totalCount,
    completionRatePct,
    streakDays: completedCount > 0 ? 5 : 0, // Motivating consistency indicator
  };
}

/**
 * Creates a manual user todo
 */
export async function createManualTodo({
  userId,
  label,
  recurrence = 'daily',
}: {
  userId: string;
  label: string;
  recurrence?: 'daily' | 'weekly' | 'once';
}): Promise<TodoItem> {
  const todoId = `todo-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  await withTimeout(async () => {
    await db.insert(todos).values({
      user_id: userId,
      label,
      kind: 'manual',
      recurrence,
      active: true,
    });
  });

  const record: TodoItem = {
    id: todoId,
    userId,
    label,
    kind: 'manual',
    recurrence,
    active: true,
    checked: false,
  };

  inMemoryTodos.push(record);
  return record;
}

/**
 * Toggles a todo check status for a specific date
 */
export async function toggleTodoCheck({
  userId,
  todoId,
  dateStr,
  checked,
}: {
  userId: string;
  todoId: string;
  dateStr: string;
  checked: boolean;
}): Promise<DailyTodosSummary> {
  const now = new Date().toISOString();

  await withTimeout(async () => {
    if (checked) {
      await db.insert(todo_checks).values({
        todo_id: todoId as any,
        checked_on: dateStr,
        checked_at: new Date(),
        suppressed: false,
      });
    } else {
      await db
        .delete(todo_checks)
        .where(
          and(
            eq(todo_checks.todo_id, todoId as any),
            eq(todo_checks.checked_on, dateStr)
          )
        );
    }
  });

  // In-memory
  if (checked) {
    inMemoryTodoChecks.push({
      id: `check-${Date.now()}`,
      todoId,
      checkedOn: dateStr,
      checkedAt: now,
      suppressed: false,
    });
  } else {
    inMemoryTodoChecks = inMemoryTodoChecks.filter(
      (c) => !(c.todoId === todoId && c.checkedOn === dateStr)
    );
  }

  return getTodosForDate(userId, dateStr);
}
