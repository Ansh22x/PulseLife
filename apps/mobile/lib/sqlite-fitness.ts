import * as SQLite from 'expo-sqlite';
import {
  buildDeterministicSplit,
  e1rm,
  ema,
  ExerciseItem,
  GeneratedPlanResult,
  Goal,
  nextTargetRate,
  weeklyRate,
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
      equipment TEXT NOT NULL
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
  fitnessSchemaReady = true;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// ── EXERCISES & WORKOUT SESSIONS (M6) ──

let exercisesSeeded = false;
export function getExercisesLocal(): ExerciseItem[] {
  ensureFitnessSchema();
  if (!exercisesSeeded) {
    const cnt = db.getFirstSync<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM local_exercises`);
    if (Number(cnt?.cnt ?? 0) === 0) {
      for (const ex of exercisesSeed as any[]) {
        db.runSync(
          `INSERT OR IGNORE INTO local_exercises (id, name, muscle_group, is_compound, equipment) VALUES (?, ?, ?, ?, ?)`,
          [ex.id, ex.name, ex.muscle_group, ex.is_compound ? 1 : 0, ex.equipment]
        );
      }
    }
    exercisesSeeded = true;
  }
  const rows = db.getAllSync<{
    id: string;
    name: string;
    muscle_group: string;
    is_compound: number;
    equipment: string;
  }>(`SELECT * FROM local_exercises ORDER BY is_compound DESC, name ASC`);

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    muscle_group: r.muscle_group,
    is_compound: r.is_compound === 1,
    equipment: r.equipment,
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
  return { ...sess, sets };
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
  db.runSync(`UPDATE local_workout_sessions SET ended_at = ? WHERE id = ?`, [endedAt, sessionId]);

  const totalVolumeKg = Math.round(sets.reduce((acc, s) => acc + s.weight_kg * s.reps, 0));
  const durationMin = sess
    ? Math.max(1, Math.round((Date.now() - new Date(sess.started_at).getTime()) / 60000))
    : 1;

  return { totalVolumeKg, completedSets: sets.length, durationMin };
}

export function getExerciseHistoryLocal(exerciseId: string): {
  ghostSets: Array<{ set_index: number; weight_kg: number; reps: number; e1rm_kg: number }>;
  bestE1rmKg: number;
  history: LocalWorkoutSet[];
} {
  ensureFitnessSchema();
  const rows = db.getAllSync<LocalWorkoutSet>(
    `SELECT * FROM local_workout_sets WHERE exercise_id = ? ORDER BY completed_at DESC LIMIT 20`,
    [exerciseId]
  );
  const bestE1rmKg = rows.reduce((max, r) => (r.e1rm_kg > max ? r.e1rm_kg : max), 0);
  const lastSessionId = rows[0]?.session_id;
  const ghostSets = lastSessionId
    ? rows
        .filter((r) => r.session_id === lastSessionId)
        .sort((a, b) => a.set_index - b.set_index)
        .map((r) => ({
          set_index: r.set_index,
          weight_kg: r.weight_kg,
          reps: r.reps,
          e1rm_kg: r.e1rm_kg,
        }))
    : [];
  return { ghostSets, bestE1rmKg, history: rows };
}

// ── TRAINING PLANS (M7) ──

export interface LocalPlanRecord extends GeneratedPlanResult {
  id: string;
  is_active: boolean;
  created_at: string;
}

export function getPlansLocal(): LocalPlanRecord[] {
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
    generatePlanLocal({ goal: 'gain', days_per_week: 4, experience: 'intermediate' });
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

export function getActivePlanLocal(): LocalPlanRecord {
  const plans = getPlansLocal();
  return plans.find((p) => p.is_active) ?? plans[0];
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

export function activatePlanLocal(planId: string): LocalPlanRecord[] {
  ensureFitnessSchema();
  db.runSync(`UPDATE local_plans SET is_active = 0`);
  db.runSync(`UPDATE local_plans SET is_active = 1 WHERE id = ?`, [planId]);
  return getPlansLocal();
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

function ensureWeightSeeded() {
  ensureFitnessSchema();
  const cnt = db.getFirstSync<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM local_weight_entries`);
  if (Number(cnt?.cnt ?? 0) === 0) {
    const now = Date.now();
    const samples = [82.8, 82.6, 82.9, 82.5, 82.3, 82.4, 82.1, 82.0, 81.8, 81.9, 81.6, 81.5, 81.3, 81.2];
    samples.forEach((kg, idx) => {
      const daysAgo = samples.length - 1 - idx;
      const loggedAt = new Date(now - daysAgo * 86400000).toISOString().split('T')[0];
      db.runSync(
        `INSERT INTO local_weight_entries (id, logged_at, kg, note) VALUES (?, ?, ?, ?)`,
        [`wt_seed_${idx}`, loggedAt, kg, idx === samples.length - 1 ? 'Today' : 'Morning weigh-in']
      );
    });
  }
}

export function getWeightTrendLocal(goal: Goal = 'lose'): LocalWeightTrend {
  ensureWeightSeeded();
  const rows = db.getAllSync<LocalWeightEntry>(
    `SELECT * FROM local_weight_entries ORDER BY logged_at ASC, id ASC`
  );
  const rawSeries = rows.map((r) => Number(r.kg));
  const emaSeries = ema(rawSeries, 0.1);
  const bands = emaSeries.map((v) => ({
    low: Math.round((v - 0.4) * 100) / 100,
    high: Math.round((v + 0.4) * 100) / 100,
  }));

  const currentWeight = rawSeries[rawSeries.length - 1] ?? 81.2;
  const currentEma = emaSeries[emaSeries.length - 1] ?? 81.5;
  const weeklyRateKg = weeklyRate(emaSeries);
  const weeklyRatePct = Math.round(((weeklyRateKg / Math.max(1, currentWeight)) * 100) * 100) / 100;

  const targetRatePct = goal === 'lose' ? -0.6 : goal === 'gain' ? 0.3 : 0;
  const targetRateKg = goal === 'lose' ? -0.5 : goal === 'gain' ? 0.25 : 0;

  const diffPct = weeklyRatePct - targetRatePct;
  const isOffTrack = Math.abs(diffPct) > 0.25;
  const weeksOffTrack = isOffTrack && rows.length >= 14 ? 2 : isOffTrack && rows.length >= 7 ? 1 : 0;
  const adj = nextTargetRate(weeklyRatePct, targetRatePct, weeksOffTrack);

  return {
    entries: [...rows].reverse(),
    rawSeries,
    emaSeries,
    bands,
    currentWeight,
    currentEma,
    weeklyRateKg,
    weeklyRatePct,
    targetRateKg,
    targetRatePct,
    adjustment: {
      recommended: adj.adjusted,
      adjustmentKcal: adj.adjustmentKcal,
      reason: adj.adjusted
        ? `Rate (${weeklyRateKg > 0 ? '+' : ''}${weeklyRateKg} kg/wk) differs from target by >0.25%/wk over 2 weeks.`
        : 'On track with target progression.',
    },
  };
}

export function logWeightLocal(params: { kg: number; loggedAt: string; note?: string }, goal: Goal = 'lose'): LocalWeightTrend {
  ensureWeightSeeded();
  const id = makeId('wt');
  db.runSync(
    `INSERT INTO local_weight_entries (id, logged_at, kg, note) VALUES (?, ?, ?, ?)`,
    [id, params.loggedAt, Math.round(params.kg * 100) / 100, params.note?.trim() || null]
  );
  return getWeightTrendLocal(goal);
}

export function deleteWeightLocal(id: string, goal: Goal = 'lose'): LocalWeightTrend {
  ensureWeightSeeded();
  db.runSync(`DELETE FROM local_weight_entries WHERE id = ?`, [id]);
  return getWeightTrendLocal(goal);
}
