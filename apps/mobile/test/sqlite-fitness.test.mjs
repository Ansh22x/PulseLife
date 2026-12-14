import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import Module, { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const domainWorkout = {
  ...require('../../../packages/domain/src/workout.ts'),
  ...require('../../../packages/domain/src/planner.ts'),
  ...require('../../../packages/domain/src/trend.ts'),
};

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'expo-sqlite') {
    return { openDatabaseSync: () => { throw new Error('use setFitnessDbForTest in Node tests'); } };
  }
  if (request === '@pulselife/domain') {
    return domainWorkout;
  }
  return originalLoad.call(this, request, parent, isMain);
};

const {
  createCustomExerciseLocal,
  createRoutineLocal,
  deleteRoutineLocal,
  duplicateRoutineLocal,
  ensureFitnessSchema,
  finishSessionLocal,
  getActiveSessionLocal,
  getExercisesLocal,
  getPinnedRoutineLocal,
  getRoutineLocal,
  listRoutinesLocal,
  logSetLocal,
  pinRoutineLocal,
  renameRoutineLocal,
  setExercisesSeedForTest,
  setFitnessDbForTest,
  setFitnessDomainForTest,
  startSessionFromRoutineLocal,
  startSessionLocal,
  updateRoutineLocal,
} = require('../lib/sqlite-fitness.ts');

setFitnessDomainForTest(domainWorkout);
setExercisesSeedForTest(require('../lib/exercises-seed.json'));

function createTestDb() {
  const raw = new DatabaseSync(':memory:');
  return {
    raw,
    execSync(sql) {
      raw.exec(sql);
    },
    runSync(sql, params = []) {
      const stmt = raw.prepare(sql);
      return stmt.run(...params);
    },
    getFirstSync(sql, params = []) {
      const stmt = raw.prepare(sql);
      return stmt.get(...params) ?? null;
    },
    getAllSync(sql, params = []) {
      const stmt = raw.prepare(sql);
      return stmt.all(...params);
    },
    withTransactionSync(fn) {
      raw.exec('BEGIN');
      try {
        fn();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

test('Phase 2 migration: legacy local_exercises & local_workout_sessions gain new columns and custom exercises survive catalog upsert', () => {
  const db = createTestDb();
  db.execSync(`
    CREATE TABLE local_exercises (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      muscle_group TEXT NOT NULL,
      is_compound INTEGER NOT NULL DEFAULT 0,
      equipment TEXT NOT NULL
    );
    CREATE TABLE local_workout_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      notes TEXT
    );
  `);
  setFitnessDbForTest(db);
  ensureFitnessSchema();

  const list = getExercisesLocal();
  assert.ok(list.length >= 145, `Expected ~150+ exercises, got ${list.length}`);

  const custom = createCustomExerciseLocal({
    name: 'Zercher Squat',
    muscleGroup: 'legs',
    equipment: 'barbell',
  });
  assert.ok(custom.id.startsWith('custom_'));
  assert.equal(custom.is_custom, true);

  // Force re-seed check on fresh DB wrapper
  setFitnessDbForTest(db);
  const reloaded = getExercisesLocal();
  const foundCustom = reloaded.find((e) => e.id === custom.id);
  assert.ok(foundCustom);
  assert.equal(foundCustom.name, 'Zercher Squat');
});

test('Phase 2 routines: save from session, edit, rename, duplicate, pin, start, delete without affecting history', () => {
  const db = createTestDb();
  setFitnessDbForTest(db);
  ensureFitnessSchema();

  const sess = startSessionLocal();
  logSetLocal({
    sessionId: sess.id,
    exerciseId: '20000000-0000-0000-0000-000000000001',
    exerciseName: 'Barbell Bench Press',
    weightKg: 80,
    reps: 8,
  });
  logSetLocal({
    sessionId: sess.id,
    exerciseId: '20000000-0000-0000-0000-000000000001',
    exerciseName: 'Barbell Bench Press',
    weightKg: 85,
    reps: 6,
  });
  const finished = finishSessionLocal(sess.id);
  assert.equal(finished.completedSets, 2);

  const derived = domainWorkout.deriveRoutineFromSession(
    [
      { exercise_id: '20000000-0000-0000-0000-000000000001', exercise_name: 'Barbell Bench Press', weight_kg: 80, reps: 8 },
      { exercise_id: '20000000-0000-0000-0000-000000000001', exercise_name: 'Barbell Bench Press', weight_kg: 85, reps: 6 },
    ],
    { '20000000-0000-0000-0000-000000000001': 'chest' }
  );
  const routine = createRoutineLocal({
    name: derived.defaultName,
    exercises: derived.exercises,
    pinned: true,
  });
  assert.equal(routine.name, 'Chest day');
  assert.equal(routine.pinned, true);
  assert.equal(getPinnedRoutineLocal()?.id, routine.id);

  const renamed = renameRoutineLocal(routine.id, 'Push A');
  assert.equal(renamed?.name, 'Push A');

  const updated = updateRoutineLocal(routine.id, {
    exercises: [
      ...derived.exercises,
      {
        exerciseId: 'deleted_or_missing_id',
        exerciseName: 'Old Cable Fly',
        targetSets: 3,
        repMin: 12,
        repMax: 15,
        suggestedWeightKg: 15,
      },
    ],
  });
  assert.equal(updated?.exercises.length, 2);

  const copy = duplicateRoutineLocal(routine.id);
  assert.ok(copy);
  assert.equal(copy.pinned, false);
  assert.equal(listRoutinesLocal().length, 2);

  const started = startSessionFromRoutineLocal(routine.id);
  assert.equal(started.routine_id, routine.id);
  assert.ok(getRoutineLocal(routine.id)?.last_used_at);
  assert.equal(getActiveSessionLocal()?.id, started.id);
  finishSessionLocal(started.id);

  pinRoutineLocal(copy.id);
  assert.equal(getPinnedRoutineLocal()?.id, copy.id);

  deleteRoutineLocal(routine.id);
  assert.equal(getRoutineLocal(routine.id), null);

  // Workout history (sets) from original session is untouched
  const totalSets = db.getFirstSync('SELECT COUNT(*) AS c FROM local_workout_sets').c;
  assert.equal(totalSets, 2);
});
