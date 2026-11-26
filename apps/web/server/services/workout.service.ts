import { db } from '@/server/db';
import { exercises, workout_sessions, workout_sets } from '@/server/db/schema';
import { eq, and, desc, asc, isNull } from 'drizzle-orm';
import { e1rm } from '@pulselife/domain';
import seedExercises from '@/test/fixtures/exercises.json';

export interface ExerciseItem {
  id: string;
  name: string;
  muscle_group: string;
  equipment: string;
  pattern: string;
  is_compound: boolean;
  is_custom: boolean;
  user_id?: string | null;
}

export interface WorkoutSetRecord {
  id: string;
  sessionId: string;
  exerciseId: string;
  setIndex: number;
  weightKg: number;
  reps: number;
  rpe: number | null;
  restS: number | null;
  completedAt: string;
  e1rmKg: number;
}

export interface WorkoutSessionRecord {
  id: string;
  userId: string;
  startedAt: string;
  endedAt: string | null;
  planDayId: string | null;
  notes: string | null;
  sets?: WorkoutSetRecord[];
}

export interface ExerciseGhostSet {
  setIndex: number;
  weightKg: number;
  reps: number;
  rpe: number | null;
}

export interface ExerciseHistoryResponse {
  exercise: ExerciseItem;
  ghostSets: ExerciseGhostSet[];
  allTimePrE1rm: number;
  e1rmSeries: Array<{
    date: string;
    weightKg: number;
    reps: number;
    e1rmKg: number;
  }>;
  recentSessionsCount: number;
}

let inMemorySessions: WorkoutSessionRecord[] = [];
let inMemorySets: WorkoutSetRecord[] = [];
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

export function __resetWorkoutForTesting() {
  inMemorySessions = [];
  inMemorySets = [];
}

/**
 * Query exercises with optional search query and muscle group filter
 */
export async function getExercises(params?: {
  query?: string;
  muscleGroup?: string;
  userId?: string;
}): Promise<ExerciseItem[]> {
  const { query, muscleGroup } = params || {};
  let list = [...seedExercises];

  try {
    const rows = await withTimeout(db.select().from(exercises));
    if (rows && rows.length > 0) {
      list = rows.map((r) => ({
        id: r.id,
        name: r.name,
        muscle_group: r.muscle_group,
        equipment: r.equipment,
        pattern: r.pattern,
        is_compound: r.is_compound,
        is_custom: r.is_custom,
        user_id: r.user_id,
      }));
    }
  } catch {
    // In-memory fallback
  }

  if (muscleGroup && muscleGroup !== 'all') {
    list = list.filter((e) => e.muscle_group.toLowerCase() === muscleGroup.toLowerCase());
  }

  if (query && query.trim()) {
    const q = query.trim().toLowerCase();
    list = list.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.equipment.toLowerCase().includes(q) ||
        e.muscle_group.toLowerCase().includes(q)
    );
  }

  return list;
}

export async function getExerciseById(id: string): Promise<ExerciseItem | null> {
  const all = await getExercises();
  return all.find((e) => e.id === id) || null;
}

/**
 * Start a new workout session
 */
export async function startWorkoutSession(params: {
  userId: string;
  planDayId?: string | null;
  notes?: string | null;
}): Promise<WorkoutSessionRecord> {
  const { userId, planDayId, notes } = params;
  const newId = `sess-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date().toISOString();

  const record: WorkoutSessionRecord = {
    id: newId,
    userId,
    startedAt: now,
    endedAt: null,
    planDayId: planDayId || null,
    notes: notes || null,
    sets: [],
  };

  inMemorySessions.push(record);

  try {
    const inserted = await withTimeout(
      db
        .insert(workout_sessions)
        .values({
          id: newId,
          user_id: userId,
          started_at: new Date(now),
          ended_at: null,
          plan_day_id: planDayId || null,
          notes: notes || null,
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
 * Get active (open) session for user
 */
export async function getActiveSession(userId: string): Promise<WorkoutSessionRecord | null> {
  const active = inMemorySessions.find((s) => s.userId === userId && s.endedAt === null);
  if (active) {
    active.sets = inMemorySets.filter((s) => s.sessionId === active.id);
    return active;
  }

  try {
    const rows = await withTimeout(
      db
        .select()
        .from(workout_sessions)
        .where(and(eq(workout_sessions.user_id, userId), isNull(workout_sessions.ended_at)))
        .orderBy(desc(workout_sessions.started_at))
        .limit(1)
    );

    if (rows && rows.length > 0) {
      const sess = rows[0];
      const setsRows = await withTimeout(
        db
          .select()
          .from(workout_sets)
          .where(eq(workout_sets.session_id, sess.id))
          .orderBy(asc(workout_sets.set_index))
      );

      return {
        id: sess.id,
        userId: sess.user_id,
        startedAt: sess.started_at.toISOString(),
        endedAt: null,
        planDayId: sess.plan_day_id,
        notes: sess.notes,
        sets: (setsRows || []).map((s) => ({
          id: s.id,
          sessionId: s.session_id,
          exerciseId: s.exercise_id,
          setIndex: s.set_index,
          weightKg: Number(s.weight_kg),
          reps: s.reps,
          rpe: s.rpe ? Number(s.rpe) : null,
          restS: s.rest_s,
          completedAt: s.completed_at.toISOString(),
          e1rmKg: e1rm(Number(s.weight_kg), s.reps),
        })),
      };
    }
  } catch {
    // In-memory fallback
  }

  return null;
}

/**
 * Log a completed workout set
 */
export async function logWorkoutSet(params: {
  userId: string;
  sessionId: string;
  exerciseId: string;
  weightKg: number;
  reps: number;
  rpe?: number | null;
  restS?: number | null;
}): Promise<WorkoutSetRecord> {
  const { sessionId, exerciseId, weightKg, reps, rpe, restS } = params;

  if (weightKg <= 0 || reps <= 0) {
    throw new Error('Weight and reps must be strictly positive');
  }

  // Calculate next set index
  const existingSets = inMemorySets.filter(
    (s) => s.sessionId === sessionId && s.exerciseId === exerciseId
  );
  const nextIndex = existingSets.length + 1;

  const newId = `set-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date().toISOString();
  const calculatedE1rm = e1rm(weightKg, reps);

  const setRecord: WorkoutSetRecord = {
    id: newId,
    sessionId,
    exerciseId,
    setIndex: nextIndex,
    weightKg: Math.round(weightKg * 100) / 100,
    reps,
    rpe: rpe !== undefined && rpe !== null ? Math.round(rpe * 10) / 10 : null,
    restS: restS || null,
    completedAt: now,
    e1rmKg: calculatedE1rm,
  };

  inMemorySets.push(setRecord);

  try {
    const inserted = await withTimeout(
      db
        .insert(workout_sets)
        .values({
          id: newId,
          session_id: sessionId,
          exercise_id: exerciseId,
          set_index: nextIndex,
          weight_kg: weightKg.toString(),
          reps,
          rpe: rpe ? rpe.toString() : null,
          rest_s: restS || null,
          completed_at: new Date(now),
        })
        .returning()
    );

    if (inserted && inserted[0]) {
      setRecord.id = inserted[0].id;
    }
  } catch {
    // In-memory fallback
  }

  return setRecord;
}

/**
 * Finish a workout session
 */
export async function finishWorkoutSession(params: {
  userId: string;
  sessionId: string;
  notes?: string | null;
}): Promise<{
  session: WorkoutSessionRecord;
  totalVolumeKg: number;
  totalSets: number;
  durationMinutes: number;
}> {
  const { sessionId, notes } = params;
  const target = inMemorySessions.find((s) => s.id === sessionId);
  const now = new Date().toISOString();

  if (target) {
    target.endedAt = now;
    if (notes) target.notes = notes;
  }

  try {
    await withTimeout(
      db
        .update(workout_sessions)
        .set({
          ended_at: new Date(now),
          ...(notes ? { notes } : {}),
        })
        .where(eq(workout_sessions.id, sessionId))
    );
  } catch {
    // In-memory fallback
  }

  const sessionSets = inMemorySets.filter((s) => s.sessionId === sessionId);
  const totalVolumeKg = sessionSets.reduce((sum, s) => sum + s.weightKg * s.reps, 0);
  const startTime = target ? new Date(target.startedAt).getTime() : Date.now();
  const endTime = new Date(now).getTime();
  const durationMinutes = Math.max(1, Math.round((endTime - startTime) / 60000));

  return {
    session: target || {
      id: sessionId,
      userId: params.userId,
      startedAt: now,
      endedAt: now,
      planDayId: null,
      notes: notes || null,
    },
    totalVolumeKg: Math.round(totalVolumeKg),
    totalSets: sessionSets.length,
    durationMinutes,
  };
}

/**
 * Retrieve exercise history: Ghost values from last session + e1RM progression series
 */
export async function getExerciseHistory(params: {
  userId: string;
  exerciseId: string;
}): Promise<ExerciseHistoryResponse> {
  const { userId, exerciseId } = params;
  const exercise = (await getExerciseById(exerciseId)) || {
    id: exerciseId,
    name: 'Exercise',
    muscle_group: 'chest',
    equipment: 'barbell',
    pattern: 'push',
    is_compound: true,
    is_custom: false,
  };

  // Find all sets for this exercise across all user sessions
  const userSessionIds = new Set(
    inMemorySessions.filter((s) => s.userId === userId).map((s) => s.id)
  );

  const matchedSets = inMemorySets
    .filter((s) => s.exerciseId === exerciseId && userSessionIds.has(s.sessionId))
    .sort((a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime());

  // Group sets by session
  const setsBySession = new Map<string, WorkoutSetRecord[]>();
  for (const s of matchedSets) {
    const list = setsBySession.get(s.sessionId) || [];
    list.push(s);
    setsBySession.set(s.sessionId, list);
  }

  // Ghost sets from the most recent previous session
  let ghostSets: ExerciseGhostSet[] = [];
  const sessionKeys = Array.from(setsBySession.keys());
  if (sessionKeys.length > 0) {
    const lastSessionSets = setsBySession.get(sessionKeys[sessionKeys.length - 1]) || [];
    ghostSets = lastSessionSets.map((s) => ({
      setIndex: s.setIndex,
      weightKg: s.weightKg,
      reps: s.reps,
      rpe: s.rpe,
    }));
  } else {
    // Standard baseline ghost suggestions if user has never logged this exercise
    const defaultWeight = exercise.is_compound ? 60 : 15;
    ghostSets = [
      { setIndex: 1, weightKg: defaultWeight, reps: 10, rpe: 7.0 },
      { setIndex: 2, weightKg: defaultWeight, reps: 8, rpe: 8.0 },
      { setIndex: 3, weightKg: defaultWeight, reps: 8, rpe: 8.5 },
    ];
  }

  // e1RM progression series
  const e1rmSeries: Array<{
    date: string;
    weightKg: number;
    reps: number;
    e1rmKg: number;
  }> = [];

  let peakPr = 0;
  for (const s of matchedSets) {
    const e = e1rm(s.weightKg, s.reps);
    if (e > peakPr) peakPr = e;
    e1rmSeries.push({
      date: s.completedAt.split('T')[0],
      weightKg: s.weightKg,
      reps: s.reps,
      e1rmKg: e,
    });
  }

  return {
    exercise,
    ghostSets,
    allTimePrE1rm: peakPr > 0 ? peakPr : e1rm(ghostSets[0].weightKg, ghostSets[0].reps),
    e1rmSeries,
    recentSessionsCount: sessionKeys.length,
  };
}
