import * as SQLite from 'expo-sqlite';
import {
  buildDeterministicSplit,
  e1rm,
  ema,
  ExerciseItem,
  GeneratedPlanResult,
  Goal,
  nextTargetRate,
  PlannedDay,
  weeklyRateByDate,
} from '@pulselife/domain';
import exercisesSeed from './exercises-seed.json';

const db = SQLite.openDatabaseSync('pulselife.db');
let fitnessSchemaReady = false;

export function ensureFitnessSchema() {
  if (fitnessSchemaReady) return;
  db.execSync(`
    CREATE TABLE IF NOT EXISTS local_exercises (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      muscle_group TEXT NOT NULL,
      is_compound INTEGER NOT NULL DEFAULT 0,
      equipment TEXT NOT NULL,
      pattern TEXT
    );
    CREATE TABLE IF NOT EXISTS local_workout_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      notes TEXT
    );
    CREATE TABLE IF NOT EXISTS local_workout_sets (
      id TEXT PRIMARY KEY NOT NULL,
      session_id TEXT NOT NULL,
      exercise_id TEXT NOT NULL,
      exercise_name TEXT NOT NULL,
      set_index INTEGER NOT NULL,
      weight_kg REAL NOT NULL,
      reps INTEGER NOT NULL,
      rpe REAL,
      rest_s INTEGER,
      e1rm_kg REAL NOT NULL,
      completed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_plans (
      id TEXT PRIMARY KEY NOT NULL,
      split TEXT NOT NULL,
      days_per_week INTEGER NOT NULL,
      goal TEXT NOT NULL,
      days_json TEXT NOT NULL,
      weekly_volume_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_weight_entries (
      id TEXT PRIMARY KEY NOT NULL,
      logged_at TEXT NOT NULL,
      kg REAL NOT NULL,
      note TEXT
    );
  `);
  // Migration: exercises gained a movement `pattern` (used by the plan generator).
  const exCols = db.getAllSync<{ name: string }>(`PRAGMA table_info(local_exercises)`);
  if (!exCols.some((c) => c.name === 'pattern')) {
    db.execSync(`ALTER TABLE local_exercises ADD COLUMN pattern TEXT`);
  }
  // Earlier builds injected 14 fake demo weigh-ins (id wt_seed_*) into every install. Remove them.
  db.runSync(`DELETE FROM local_weight_entries WHERE id LIKE 'wt_seed_%'`);
  fitnessSchemaReady = true;
}

/** Deletes all workout, plan and weight data. Used by "Reset". */
export function clearFitnessDataLocal() {
  ensureFitnessSchema();
  db.execSync(`
    DELETE FROM local_workout_sets;
    DELETE FROM local_workout_sessions;
    DELETE FROM local_plans;
    DELETE FROM local_weight_entries;
  `);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// ── EXERCISES & WORKOUT SESSIONS (M6) ──

let exercisesSeeded = false;
export function getExercisesLocal(): ExerciseItem[] {
  ensureFitnessSchema();
  if (!exercisesSeeded) {
    // Upsert the bundled catalog every launch (once per process) so new exercises, renames and pattern
    // tags in app updates reach existing installs. Logged sets keep their own copy of the exercise name.
    db.withTransactionSync(() => {
      for (const ex of exercisesSeed as any[]) {
        db.runSync(
          `INSERT INTO local_exercises (id, name, muscle_group, is_compound, equipment, pattern) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, muscle_group = excluded.muscle_group,
             is_compound = excluded.is_compound, equipment = excluded.equipment, pattern = excluded.pattern`,
          [ex.id, ex.name, ex.muscle_group, ex.is_compound ? 1 : 0, ex.equipment, ex.pattern ?? null]
        );
      }
    });
    exercisesSeeded = true;
  }
  const rows = db.getAllSync<{
    id: string;
    name: string;
    muscle_group: string;
    is_compound: number;
    equipment: string;
    pattern: string | null;
  }>(`SELECT * FROM local_exercises ORDER BY is_compound DESC, name ASC`);

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    muscle_group: r.muscle_group,
    is_compound: r.is_compound === 1,
    equipment: r.equipment,
    pattern: r.pattern ?? undefined,
  }));
}

export interface LocalWorkoutSet {
  id: string;
  session_id: string;
  exercise_id: string;
  exercise_name: string;
  set_index: number;
  weight_kg: number;
  reps: number;
  rpe: number | null;
  rest_s: number | null;
  e1rm_kg: number;
  completed_at: string;
}

export interface LocalWorkoutSession {
  id: string;
  started_at: string;
  ended_at: string | null;
  sets: LocalWorkoutSet[];
}

export function getActiveSessionLocal(): LocalWorkoutSession | null {
  ensureFitnessSchema();
  const sess = db.getFirstSync<{ id: string; started_at: string; ended_at: string | null }>(
    `SELECT id, started_at, ended_at FROM local_workout_sessions WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1`
  );
  if (!sess) return null;
  const sets = db.getAllSync<LocalWorkoutSet>(
    `SELECT * FROM local_workout_sets WHERE session_id = ? ORDER BY completed_at ASC`,
    [sess.id]
  );
  // A session left open for over 12 hours was forgotten, not still running: close it at its last set
  // (or drop it if nothing was logged) so it cannot swallow tomorrow's workout.
  if (Date.now() - new Date(sess.started_at).getTime() > STALE_SESSION_MS) {
    if (sets.length === 0) {
      db.runSync(`DELETE FROM local_workout_sessions WHERE id = ?`, [sess.id]);
    } else {
      db.runSync(`UPDATE local_workout_sessions SET ended_at = ? WHERE id = ?`, [
        sets[sets.length - 1].completed_at,
        sess.id,
      ]);
    }
    return null;
  }
  return { ...sess, sets };
}

const STALE_SESSION_MS = 12 * 60 * 60 * 1000;

/** Deletes one logged set and renumbers the remaining sets of that exercise in the session. */
export function deleteSetLocal(setId: string): LocalWorkoutSession | null {
  ensureFitnessSchema();
  const row = db.getFirstSync<{ session_id: string; exercise_id: string }>(
    `SELECT session_id, exercise_id FROM local_workout_sets WHERE id = ?`,
    [setId]
  );
  if (!row) return getActiveSessionLocal();
  db.runSync(`DELETE FROM local_workout_sets WHERE id = ?`, [setId]);
  const remaining = db.getAllSync<{ id: string }>(
    `SELECT id FROM local_workout_sets WHERE session_id = ? AND exercise_id = ? ORDER BY completed_at ASC, id ASC`,
    [row.session_id, row.exercise_id]
  );
  remaining.forEach((r, i) => db.runSync(`UPDATE local_workout_sets SET set_index = ? WHERE id = ?`, [i + 1, r.id]));
  return getActiveSessionLocal();
}

/** Did the user log a weigh-in on this local date (YYYY-MM-DD)? */
export function hasWeighInOn(dateStr: string): boolean {
  ensureFitnessSchema();
  return !!db.getFirstSync(`SELECT 1 AS x FROM local_weight_entries WHERE logged_at = ? LIMIT 1`, [dateStr]);
}

/** Was at least one set logged on this local date? (Local-day range converted to UTC for the ISO timestamps.) */
export function hasWorkoutOn(dateStr: string): boolean {
  ensureFitnessSchema();
  const [y, m, d] = dateStr.split('-').map(Number);
  const start = new Date(y, m - 1, d).toISOString();
  const end = new Date(y, m - 1, d + 1).toISOString();
  return !!db.getFirstSync(
    `SELECT 1 AS x FROM local_workout_sets WHERE completed_at >= ? AND completed_at < ? LIMIT 1`,
    [start, end]
  );
}

export function startSessionLocal(): LocalWorkoutSession {
  ensureFitnessSchema();
  const existing = getActiveSessionLocal();
  if (existing) return existing;
  const id = makeId('ws');
  const startedAt = new Date().toISOString();
  db.runSync(`INSERT INTO local_workout_sessions (id, started_at, ended_at, notes) VALUES (?, ?, NULL, NULL)`, [
    id,
    startedAt,
  ]);
  return { id, started_at: startedAt, ended_at: null, sets: [] };
}

export function logSetLocal(params: {
  sessionId: string;
  exerciseId: string;
  exerciseName: string;
  weightKg: number;
  reps: number;
  rpe?: number | null;
  restS?: number | null;
}): LocalWorkoutSession {
  ensureFitnessSchema();
  const countRow = db.getFirstSync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM local_workout_sets WHERE session_id = ? AND exercise_id = ?`,
    [params.sessionId, params.exerciseId]
  );
  const setIndex = Number(countRow?.cnt ?? 0) + 1;
  const computedE1rm = e1rm(params.weightKg, params.reps);
  const id = makeId('wset');
  db.runSync(
    `INSERT INTO local_workout_sets (id, session_id, exercise_id, exercise_name, set_index, weight_kg, reps, rpe, rest_s, e1rm_kg, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.sessionId,
      params.exerciseId,
      params.exerciseName,
      setIndex,
      params.weightKg,
      params.reps,
      params.rpe ?? null,
      params.restS ?? null,
      computedE1rm,
      new Date().toISOString(),
    ]
  );
  return getActiveSessionLocal()!;
}

export function finishSessionLocal(sessionId: string): {
  totalVolumeKg: number;
  completedSets: number;
  durationMin: number;
} {
  ensureFitnessSchema();
  const sess = db.getFirstSync<{ started_at: string }>(
    `SELECT started_at FROM local_workout_sessions WHERE id = ?`,
    [sessionId]
  );
  const sets = db.getAllSync<LocalWorkoutSet>(
    `SELECT * FROM local_workout_sets WHERE session_id = ?`,
    [sessionId]
  );
  const endedAt = new Date().toISOString();
  if (sets.length === 0) {
    // Don't keep empty sessions around: they pollute history and the "next workout" rotation.
    db.runSync(`DELETE FROM local_workout_sessions WHERE id = ?`, [sessionId]);
  } else {
    db.runSync(`UPDATE local_workout_sessions SET ended_at = ? WHERE id = ? AND ended_at IS NULL`, [endedAt, sessionId]);
  }

  const totalVolumeKg = Math.round(sets.reduce((acc, s) => acc + s.weight_kg * s.reps, 0));
  const durationMin = sess
    ? Math.max(1, Math.round((Date.now() - new Date(sess.started_at).getTime()) / 60000))
    : 1;

  return { totalVolumeKg, completedSets: sets.length, durationMin };
}

export function getExerciseHistoryLocal(
  exerciseId: string,
  excludeSessionId?: string | null
): {
  ghostSets: Array<{ set_index: number; weight_kg: number; reps: number; e1rm_kg: number }>;
  bestE1rmKg: number;
  history: LocalWorkoutSet[];
} {
  ensureFitnessSchema();
  const rows = db.getAllSync<LocalWorkoutSet>(
    `SELECT * FROM local_workout_sets WHERE exercise_id = ? ORDER BY completed_at DESC LIMIT 60`,
    [exerciseId]
  );
  const bestE1rmKg = rows.reduce((max, r) => (r.e1rm_kg > max ? r.e1rm_kg : max), 0);
  // "Ghost" values must come from the previous session, not the one being logged right now.
  const previousRows = excludeSessionId ? rows.filter((r) => r.session_id !== excludeSessionId) : rows;
  const lastSessionId = previousRows[0]?.session_id;
  const ghostSets = lastSessionId
    ? previousRows
        .filter((r) => r.session_id === lastSessionId)
        .sort((a, b) => a.set_index - b.set_index)
        .map((r) => ({
          set_index: r.set_index,
          weight_kg: r.weight_kg,
          reps: r.reps,
          e1rm_kg: r.e1rm_kg,
        }))
    : [];
  return { ghostSets, bestE1rmKg, history: rows.slice(0, 20) };
}

// ── TRAINING PLANS (M7) ──

export interface LocalPlanRecord extends GeneratedPlanResult {
  id: string;
  is_active: boolean;
  created_at: string;
}

export function getPlansLocal(defaultGoal: Goal = 'maintain'): LocalPlanRecord[] {
  ensureFitnessSchema();
  let rows = db.getAllSync<{
    id: string;
    split: string;
    days_per_week: number;
    goal: string;
    days_json: string;
    weekly_volume_json: string;
    is_active: number;
    created_at: string;
  }>(`SELECT * FROM local_plans ORDER BY created_at DESC`);

  if (rows.length === 0) {
    generatePlanLocal({ goal: defaultGoal, days_per_week: 4, experience: 'intermediate' });
    rows = db.getAllSync(`SELECT * FROM local_plans ORDER BY created_at DESC`);
  }

  return rows.map((r) => ({
    id: r.id,
    split: r.split,
    days_per_week: r.days_per_week,
    goal: r.goal,
    days: JSON.parse(r.days_json),
    weekly_volume: JSON.parse(r.weekly_volume_json),
    repaired_count: 0,
    is_active: r.is_active === 1,
    created_at: r.created_at,
  }));
}

export function getActivePlanLocal(defaultGoal: Goal = 'maintain'): LocalPlanRecord {
  const plans = getPlansLocal(defaultGoal);
  return plans.find((p) => p.is_active) ?? plans[0];
}

/**
 * Which day of the active plan is next? Rotates through the plan's days by the number of
 * completed (non-empty) sessions, so Today no longer always shows day 1.
 */
export function getNextPlanDayLocal(plan: LocalPlanRecord): { index: number; day: PlannedDay | undefined } {
  ensureFitnessSchema();
  const row = db.getFirstSync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM local_workout_sessions s
     WHERE s.ended_at IS NOT NULL AND EXISTS (SELECT 1 FROM local_workout_sets w WHERE w.session_id = s.id)`
  );
  const n = plan.days.length;
  const index = n > 0 ? Number(row?.cnt ?? 0) % n : 0;
  return { index, day: plan.days[index] };
}

export function generatePlanLocal(input: {
  goal: 'lose' | 'maintain' | 'gain';
  days_per_week: number;
  experience: 'beginner' | 'intermediate' | 'advanced';
}): LocalPlanRecord {
  ensureFitnessSchema();
  const exercises = getExercisesLocal();
  const generated = buildDeterministicSplit(input, exercises);
  const id = makeId('plan');
  const createdAt = new Date().toISOString();

  db.runSync(`UPDATE local_plans SET is_active = 0`);
  db.runSync(
    `INSERT INTO local_plans (id, split, days_per_week, goal, days_json, weekly_volume_json, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    [
      id,
      generated.split,
      generated.days_per_week,
      generated.goal,
      JSON.stringify(generated.days),
      JSON.stringify(generated.weekly_volume),
      createdAt,
    ]
  );
  return getActivePlanLocal();
}

export function activatePlanLocal(planId: string, defaultGoal: Goal = 'maintain'): LocalPlanRecord[] {
  ensureFitnessSchema();
  db.runSync(`UPDATE local_plans SET is_active = 0`);
  db.runSync(`UPDATE local_plans SET is_active = 1 WHERE id = ?`, [planId]);
  return getPlansLocal(defaultGoal);
}

// ── WEIGHT & TREND (M5) ──

export interface LocalWeightEntry {
  id: string;
  logged_at: string;
  kg: number;
  note: string | null;
}

export interface LocalWeightTrend {
  entries: LocalWeightEntry[];
  rawSeries: number[];
  emaSeries: number[];
  bands: Array<{ low: number; high: number }>;
  /** false until the user has logged at least one weigh-in. */
  hasData: boolean;
  /** Days between the first and last weigh-in. */
  daysTracked: number;
  currentWeight: number;
  currentEma: number;
  weeklyRateKg: number;
  weeklyRatePct: number;
  targetRateKg: number;
  targetRatePct: number;
  adjustment: {
    recommended: boolean;
    adjustmentKcal: number;
    reason: string;
  };
}

const dayNumber = (d: string) => {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, day || 1) / 86400000;
};

/**
 * @param fallbackKg shown as current weight/EMA until the first weigh-in is logged
 *                   (pass the profile weight; no fake demo data is ever generated).
 */
export function getWeightTrendLocal(goal: Goal = 'lose', fallbackKg = 0): LocalWeightTrend {
  ensureFitnessSchema();
  const rows = db.getAllSync<LocalWeightEntry>(
    `SELECT * FROM local_weight_entries ORDER BY logged_at ASC, id ASC`
  );

  // One point per calendar day (the last entry of the day wins) so the EMA is a true daily series.
  const perDay = new Map<string, number>();
  for (const r of rows) perDay.set(r.logged_at.slice(0, 10), Number(r.kg));
  const days = [...perDay.keys()].sort();
  const rawSeries = days.map((d) => perDay.get(d) as number);
  const emaSeries = ema(rawSeries, 0.1);
  const bands = emaSeries.map((v) => ({
    low: Math.round((v - 0.4) * 100) / 100,
    high: Math.round((v + 0.4) * 100) / 100,
  }));

  const hasData = rawSeries.length > 0;
  const currentWeight = rawSeries[rawSeries.length - 1] ?? fallbackKg;
  const currentEma = emaSeries[emaSeries.length - 1] ?? fallbackKg;
  const daysTracked = days.length > 1 ? dayNumber(days[days.length - 1]) - dayNumber(days[0]) : 0;

  const weeklyRateKg = weeklyRateByDate(days.map((d, i) => ({ date: d, value: emaSeries[i] })));
  const weeklyRatePct =
    currentWeight > 0 ? Math.round((weeklyRateKg / currentWeight) * 100 * 100) / 100 : 0;

  const targetRatePct = goal === 'lose' ? -0.6 : goal === 'gain' ? 0.3 : 0;
  const targetRateKg = goal === 'lose' ? -0.5 : goal === 'gain' ? 0.25 : 0;

  const diffPct = weeklyRatePct - targetRatePct;
  const isOffTrack = daysTracked >= 7 && Math.abs(diffPct) > 0.25;
  // "Off track for N weeks" is approximated by how many weeks of data we actually have.
  const weeksOffTrack = isOffTrack ? Math.min(2, Math.floor(daysTracked / 7)) : 0;
  const adj = nextTargetRate(weeklyRatePct, targetRatePct, weeksOffTrack);

  let reason: string;
  if (!hasData) {
    reason = 'Log your first weigh-in to start tracking your trend.';
  } else if (daysTracked < 14) {
    reason = `Need 14 days of weigh-ins before adjusting calories (${daysTracked} so far).`;
  } else if (adj.adjusted) {
    reason = `Rate (${weeklyRateKg > 0 ? '+' : ''}${weeklyRateKg} kg/wk) differs from your target by more than 0.25%/wk over 2 weeks.`;
  } else {
    reason = 'On track with target progression.';
  }

  return {
    entries: [...rows].reverse(),
    rawSeries,
    emaSeries,
    bands,
    hasData,
    daysTracked,
    currentWeight,
    currentEma,
    weeklyRateKg,
    weeklyRatePct,
    targetRateKg,
    targetRatePct,
    adjustment: {
      recommended: adj.adjusted,
      adjustmentKcal: adj.adjustmentKcal,
      reason,
    },
  };
}

/** One weigh-in per day: logging again on the same date replaces that day's entry. */
export function logWeightLocal(
  params: { kg: number; loggedAt: string; note?: string },
  goal: Goal = 'lose',
  fallbackKg = 0
): LocalWeightTrend {
  ensureFitnessSchema();
  const kg = Math.round(params.kg * 100) / 100;
  const note = params.note?.trim() || null;
  const existing = db.getFirstSync<{ id: string }>(
    `SELECT id FROM local_weight_entries WHERE logged_at = ? ORDER BY id DESC LIMIT 1`,
    [params.loggedAt]
  );
  if (existing) {
    db.runSync(`UPDATE local_weight_entries SET kg = ?, note = ? WHERE id = ?`, [kg, note, existing.id]);
  } else {
    db.runSync(`INSERT INTO local_weight_entries (id, logged_at, kg, note) VALUES (?, ?, ?, ?)`, [
      makeId('wt'),
      params.loggedAt,
      kg,
      note,
    ]);
  }
  return getWeightTrendLocal(goal, fallbackKg);
}

export function deleteWeightLocal(id: string, goal: Goal = 'lose', fallbackKg = 0): LocalWeightTrend {
  ensureFitnessSchema();
  db.runSync(`DELETE FROM local_weight_entries WHERE id = ?`, [id]);
  return getWeightTrendLocal(goal, fallbackKg);
}
