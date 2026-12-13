import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import Module, { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const domainFocus = { ...require('../../../packages/domain/src/focus.ts'), ...require('../../../packages/domain/src/focus-away.ts') };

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
  beginInterruptionLocal,
  clearFocusDataLocal,
  closeStaleInterruptionsLocal,
  deleteInterruptionLocal,
  endOpenInterruptionLocal,
  getInterruptionCountsLocal,
  getInterruptionSummaryLocal,
  getOpenInterruptionLocal,
  listInterruptionsLocal,
  setInterruptionExcusedLocal,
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

// ── Away detection ──

function freshDb() {
  const db = createTestDb();
  setFocusDbForTest(db);
  ensureFocusSchema();
  return db;
}

test('migration: legacy focus_settings without away columns gains them and keeps existing values', () => {
  const db = createTestDb();
  db.execSync(`
    CREATE TABLE focus_settings (
      id TEXT PRIMARY KEY NOT NULL, work_min INTEGER NOT NULL DEFAULT 25, short_break_min INTEGER NOT NULL DEFAULT 5,
      long_break_min INTEGER NOT NULL DEFAULT 15, cycles_before_long_break INTEGER NOT NULL DEFAULT 4,
      keep_awake INTEGER NOT NULL DEFAULT 1, end_sound INTEGER NOT NULL DEFAULT 1,
      allow_starred_calls INTEGER NOT NULL DEFAULT 1, allow_repeat_callers INTEGER NOT NULL DEFAULT 1,
      ios_screen_time_flag INTEGER NOT NULL DEFAULT 0);
    INSERT INTO focus_settings (id, work_min) VALUES ('default', 50);
  `);
  setFocusDbForTest(db);
  ensureFocusSchema();
  ensureFocusSchema(); // idempotent
  const s = getFocusSettingsLocal();
  assert.equal(s.workMin, 50, 'existing value kept');
  assert.equal(s.awayMode, 'gentle');
  assert.equal(s.awayGraceS, 5);
  assert.equal(s.awayNudgeS, 20);
  assert.equal(s.awayAbandonMin, 10);
  assert.equal(s.awayCountScreenOff, false);
  const cols = db.getAllSync('PRAGMA table_info(focus_settings)').map((c) => c.name);
  assert.equal(cols.filter((c) => c === 'away_mode').length, 1);
});

test('away settings round-trip, clamp, and reject unknown modes', () => {
  freshDb();
  let s = saveFocusSettingsLocal({ awayMode: 'strict', awayGraceS: 9999, awayNudgeS: 1, awayAbandonMin: -3, awayCountScreenOff: true });
  assert.equal(s.awayMode, 'strict');
  assert.equal(s.awayGraceS, 120);
  assert.equal(s.awayNudgeS, 5);
  assert.equal(s.awayAbandonMin, 0);
  assert.equal(getFocusSettingsLocal().awayCountScreenOff, true);
  s = saveFocusSettingsLocal({ awayMode: 'banana' });
  assert.equal(s.awayMode, 'gentle');
  s = saveFocusSettingsLocal({ awayMode: 'off' });
  assert.equal(getFocusSettingsLocal().awayMode, 'off');
});

test('interruption lifecycle: begin -> open -> end, never two open at once', () => {
  freshDb();
  const sess = startFocusSessionLocal({ kind: 'study', subjectId: null, plannedMin: 25 });
  assert.equal(getOpenInterruptionLocal(sess.id), null);
  const t0 = Date.parse('2026-03-01T10:00:00Z');
  const a = beginInterruptionLocal({ sessionId: sess.id, cause: 'left_app', nowMs: t0 });
  assert.equal(getOpenInterruptionLocal(sess.id).id, a.id);
  const b = beginInterruptionLocal({ sessionId: sess.id, cause: 'screen_off', nowMs: t0 + 30_000 });
  const all = listInterruptionsLocal(sess.id);
  assert.equal(all.filter((r) => r.returned_at === null).length, 1, 'only one open');
  assert.equal(all.find((r) => r.id === a.id).returned_at, new Date(t0 + 30_000).toISOString(), 'older one closed');
  const ended = endOpenInterruptionLocal(sess.id, t0 + 90_000);
  assert.equal(ended.id, b.id);
  assert.equal(endOpenInterruptionLocal(sess.id), null, 'nothing left to end');
});

test('summary applies grace, screen-off and excuse rules from settings', () => {
  freshDb();
  const sess = startFocusSessionLocal({ kind: 'focus', subjectId: null, plannedMin: 25 });
  const t0 = Date.parse('2026-03-01T10:00:00Z');
  const mk = (cause, startS, lenS, autoPaused = false) => {
    beginInterruptionLocal({ sessionId: sess.id, cause, autoPaused, nowMs: t0 + startS * 1000 });
    return endOpenInterruptionLocal(sess.id, t0 + (startS + lenS) * 1000);
  };
  mk('left_app', 0, 60);
  const excusedOne = mk('left_app', 100, 120);
  mk('left_app', 300, 3); // inside default 5 s grace
  mk('screen_off', 400, 200); // not counted by default
  setInterruptionExcusedLocal(excusedOne.id, true);
  const settings = getFocusSettingsLocal();
  const sum = getInterruptionSummaryLocal(sess.id, settings, t0 + 1000_000);
  assert.equal(sum.count, 1);
  assert.equal(sum.totalAwayS, 60);
  assert.equal(sum.excusedCount, 1);
  assert.equal(sum.ignoredCount, 2);
  const withScreen = getInterruptionSummaryLocal(sess.id, { ...settings, awayCountScreenOff: true }, t0 + 1000_000);
  assert.equal(withScreen.count, 2);
  assert.equal(getInterruptionCountsLocal([sess.id], settings, t0 + 1000_000)[sess.id], 1);
  setInterruptionExcusedLocal(excusedOne.id, false);
  assert.equal(getInterruptionSummaryLocal(sess.id, settings, t0 + 1000_000).count, 2, 'un-excusing counts it again');
});

test('app killed while away: stale open absence is closed at relaunch and marked unknown', () => {
  freshDb();
  const sess = startFocusSessionLocal({ kind: 'focus', subjectId: null, plannedMin: 25 });
  const t0 = Date.parse('2026-03-01T10:00:00Z');
  beginInterruptionLocal({ sessionId: sess.id, cause: 'left_app', nowMs: t0 });
  assert.equal(closeStaleInterruptionsLocal(sess.id, t0 + 600_000), 1);
  const [rec] = listInterruptionsLocal(sess.id);
  assert.equal(rec.cause, 'unknown');
  assert.equal(rec.returned_at, new Date(t0 + 600_000).toISOString());
  assert.equal(closeStaleInterruptionsLocal(sess.id), 0, 'idempotent');
});

test('finishing a session while away closes the absence at the end time', () => {
  freshDb();
  const sess = startFocusSessionLocal({ kind: 'focus', subjectId: null, plannedMin: 25 });
  const t0 = Date.now();
  beginInterruptionLocal({ sessionId: sess.id, cause: 'left_app', nowMs: t0 });
  finishFocusSessionLocal(sess.id, 'abandoned', t0 + 120_000);
  assert.equal(getOpenInterruptionLocal(sess.id), null);
  assert.equal(listInterruptionsLocal(sess.id)[0].returned_at, new Date(t0 + 120_000).toISOString());
});

test('deleting a session or clearing data removes its interruptions', () => {
  const db = freshDb();
  const a = startFocusSessionLocal({ kind: 'focus', subjectId: null, plannedMin: 25 });
  beginInterruptionLocal({ sessionId: a.id, cause: 'left_app' });
  endOpenInterruptionLocal(a.id);
  finishFocusSessionLocal(a.id, 'completed');
  deleteFocusSessionLocal(a.id);
  assert.equal(db.getFirstSync('SELECT COUNT(*) AS c FROM focus_interruptions').c, 0);
  const b = startFocusSessionLocal({ kind: 'focus', subjectId: null, plannedMin: 25 });
  beginInterruptionLocal({ sessionId: b.id, cause: 'left_app' });
  clearFocusDataLocal();
  assert.equal(db.getFirstSync('SELECT COUNT(*) AS c FROM focus_interruptions').c, 0);
  const c = startFocusSessionLocal({ kind: 'focus', subjectId: null, plannedMin: 25 });
  const r = beginInterruptionLocal({ sessionId: c.id, cause: 'left_app' });
  deleteInterruptionLocal(r.id);
  assert.equal(listInterruptionsLocal(c.id).length, 0);
});
