import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import Module, { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const domainFocus = require('../../../packages/domain/src/focus.ts');

// Shim expo-sqlite and @pulselife/domain so sqlite-focus.ts loads directly under Node 22 strip-types.
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'expo-sqlite') {
    return { openDatabaseSync: () => { throw new Error('use setFocusDbForTest in Node tests'); } };
  }
  if (request === '@pulselife/domain') {
    return domainFocus;
  }
  return originalLoad.call(this, request, parent, isMain);
};
const {
  addManualFocusSessionLocal,
  clearFocusDataLocal,
  createStudySubjectLocal,
  deleteFocusSessionLocal,
  ensureFocusSchema,
  finishFocusSessionLocal,
  getActiveOrPausedFocusSessionLocal,
  getFocusSettingsLocal,
  getFocusStatsLocal,
  listFocusSessionsLocal,
  listStudySubjectsLocal,
  pauseFocusSessionLocal,
  resumeFocusSessionLocal,
  saveFocusSettingsLocal,
  setFocusDbForTest,
  setFocusDomainForTest,
  startFocusSessionLocal,
  updateFocusSessionLocal,
  updateStudySubjectLocal,
} = require('../lib/sqlite-focus.ts');

setFocusDomainForTest(domainFocus);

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
  };
}

test('idempotent migration from legacy focus_sessions schema without paused_at', () => {
  const db = createTestDb();
  // Simulate pre-existing table before paused_at column was added
  db.execSync(`
    CREATE TABLE focus_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL,
      subject_id TEXT,
      planned_min INTEGER,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      paused_total_s INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      note TEXT
    );
  `);
  setFocusDbForTest(db);
  ensureFocusSchema();
  // Calling twice must remain idempotent
  setFocusDbForTest(db);
  ensureFocusSchema();

  const cols = db.getAllSync(`PRAGMA table_info(focus_sessions)`).map((c) => c.name);
  assert.ok(cols.includes('paused_at'), 'paused_at column must be migrated');
});

test('session lifecycle: start, pause, resume, kill-and-reconcile, complete', () => {
  const db = createTestDb();
  setFocusDbForTest(db);
  ensureFocusSchema();

  const subj = createStudySubjectLocal({ name: 'Physics', color: '#0EA5E9', dailyGoalMin: 60 });
  assert.equal(listStudySubjectsLocal().length, 1);

  const t0 = Date.parse('2026-12-13T09:00:00.000Z');
  const started = startFocusSessionLocal({
    kind: 'study',
    subjectId: subj.id,
    plannedMin: 30,
    nowMs: t0,
  });
  assert.equal(started.status, 'active');

  // Pause after 5m, resume after 2m pause
  const paused = pauseFocusSessionLocal(started.id, t0 + 5 * 60 * 1000);
  assert.equal(paused.status, 'paused');

  const resumed = resumeFocusSessionLocal(started.id, t0 + 7 * 60 * 1000);
  assert.equal(resumed.status, 'active');
  assert.equal(resumed.paused_total_s, 120);

  // Simulate app kill & relaunch by resetting the module's schema flag against the same DB
  setFocusDbForTest(db);
  const recovered = getActiveOrPausedFocusSessionLocal();
  assert.ok(recovered, 'active session must survive app kill');
  assert.equal(recovered.id, started.id);
  assert.equal(recovered.paused_total_s, 120);

  // Finish at t0 + 32m (30m active + 2m paused)
  const completed = finishFocusSessionLocal(recovered.id, 'completed', t0 + 32 * 60 * 1000);
  assert.equal(completed.status, 'completed');
  assert.equal(getActiveOrPausedFocusSessionLocal(), null);

  const stats = getFocusStatsLocal('2026-12-13', t0 + 32 * 60 * 1000);
  assert.equal(stats.todayStudyMin, 30);
  assert.equal(stats.bySubject[0].goalPct, 50);
});

test('manual session add, edit, delete, subject archive, and settings persistence', () => {
  const db = createTestDb();
  setFocusDbForTest(db);
  ensureFocusSchema();

  const subj = createStudySubjectLocal({ name: 'Biology', color: '#10B981', dailyGoalMin: 45 });
  const manual = addManualFocusSessionLocal({
    kind: 'study',
    subjectId: subj.id,
    startedAtIso: '2026-12-13T10:00:00.000Z',
    durationMin: 20,
    note: 'Chapter 4',
  });
  assert.equal(listFocusSessionsLocal().length, 1);

  const edited = updateFocusSessionLocal(manual.id, { durationMin: 40, note: 'Chapter 4+5' });
  assert.equal(edited.planned_min, 40);
  assert.equal(edited.note, 'Chapter 4+5');

  deleteFocusSessionLocal(manual.id);
  assert.equal(listFocusSessionsLocal().length, 0);

  updateStudySubjectLocal(subj.id, { archived: true });
  assert.equal(listStudySubjectsLocal(false).length, 0);
  assert.equal(listStudySubjectsLocal(true).length, 1);

  const savedSettings = saveFocusSettingsLocal({ workMin: 50, keepAwake: false });
  assert.equal(savedSettings.workMin, 50);
  assert.equal(savedSettings.keepAwake, false);
  assert.equal(getFocusSettingsLocal().workMin, 50);
});
