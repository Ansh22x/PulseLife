// Drives the REAL useAwayDetection hook + REAL sqlite-focus layer with fake React / AppState / clock / native bits.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import * as nodeModule from 'node:module';
import * as hooks from './away-detection.hooks.mjs';
import test from 'node:test';

const { createRequire, register } = nodeModule;

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../lib');
const domain = {
  ...require('../../../packages/domain/src/focus.ts'),
  ...require('../../../packages/domain/src/focus-away.ts'),
};

// ── fakes (shared with the module hooks through globalThis.__fakes) ──
const appStateListeners = new Set();
const AppState = {
  addEventListener(_evt, fn) {
    appStateListeners.add(fn);
    return { remove: () => appStateListeners.delete(fn) };
  },
};
const emit = (state) => [...appStateListeners].forEach((fn) => fn(state));

const native = { interactive: true };
const nudges = { scheduled: [], cancelled: [] };
let nudgeSeq = 0;
const notifications = {
  scheduleAwayNudgeNotification: async (seconds, label) => {
    const id = `nudge_${++nudgeSeq}`;
    nudges.scheduled.push({ id, seconds, label });
    return id;
  },
  cancelScheduledNotification: async (id) => {
    if (id) nudges.cancelled.push(id);
  },
};
const cleanups = [];
globalThis.__fakes = { AppState, native, notifications, cleanups, domain };
if (typeof nodeModule.registerHooks === 'function') {
  nodeModule.registerHooks(hooks);
} else {
  register('./away-detection.hooks.mjs', import.meta.url, { data: Object.keys(domain) });
}

const F = await import('../lib/sqlite-focus.ts');
F.setFocusDomainForTest(domain);
const { useAwayDetection, suppressAwayDetectionFor } = await import('../lib/useAwayDetection.ts');

// ── fake clock ──
const realNow = Date.now;
let clock = Date.parse('2026-03-01T10:00:00Z');
Date.now = () => clock;
test.after(() => {
  Date.now = realNow;
});
const advance = (s) => {
  clock += s * 1000;
};
const flush = () => new Promise((r) => setImmediate(r));

function createTestDb() {
  const raw = new DatabaseSync(':memory:');
  return {
    raw,
    execSync: (sql) => raw.exec(sql),
    runSync: (sql, p = []) => raw.prepare(sql).run(...p),
    getFirstSync: (sql, p = []) => raw.prepare(sql).get(...p) ?? null,
    getAllSync: (sql, p = []) => raw.prepare(sql).all(...p),
  };
}

function setup(settingsPatch = {}) {
  appStateListeners.clear();
  cleanups.length = 0;
  nudges.scheduled.length = 0;
  nudges.cancelled.length = 0;
  native.interactive = true;
  F.setFocusDbForTest(createTestDb());
  F.ensureFocusSchema();
  const settings = F.saveFocusSettingsLocal(settingsPatch);
  const session = F.startFocusSessionLocal({ kind: 'study', subjectId: null, plannedMin: 25, nowMs: clock });
  const calls = { changed: [], returns: [], abandons: [], dbChanged: 0 };
  const args = {
    session,
    settings,
    onSessionChanged: (s) => {
      calls.changed.push(s);
      args.session = s;
    },
    onReturn: (i) => calls.returns.push(i),
    onAutoAbandon: (i) => calls.abandons.push(i),
    onChanged: () => calls.dbChanged++,
  };
  useAwayDetection(args);
  return { args, calls, session };
}

test('gentle: leaving the app is recorded, a nudge is scheduled and cancelled on return, onReturn fires', async () => {
  const { args, calls, session } = setup({ awayMode: 'gentle', awayNudgeS: 30 });
  emit('background');
  assert.ok(F.getOpenInterruptionLocal(session.id), 'open row written immediately');
  assert.equal(F.getOpenInterruptionLocal(session.id).cause, 'left_app');
  await flush();
  assert.equal(nudges.scheduled.length, 1);
  assert.equal(nudges.scheduled[0].seconds, 30);
  assert.equal(nudges.scheduled[0].label, 'study');
  assert.equal(args.session.status, 'active', 'gentle never pauses the timer');
  advance(90);
  emit('active');
  assert.equal(F.getOpenInterruptionLocal(session.id), null);
  assert.deepEqual(nudges.cancelled, [nudges.scheduled[0].id]);
  assert.equal(calls.returns.length, 1);
  assert.equal(calls.returns[0].awayS, 90);
  assert.equal(calls.returns[0].counted, true);
  const sum = F.getInterruptionSummaryLocal(session.id, args.settings, clock);
  assert.equal(sum.count, 1);
  assert.equal(sum.totalAwayS, 90);
});

test('a very short absence (inside the grace period) is deleted and never reported', async () => {
  const { args, calls, session } = setup({ awayMode: 'gentle', awayGraceS: 5 });
  emit('background');
  await flush();
  advance(3);
  emit('active');
  assert.equal(calls.returns.length, 0);
  assert.equal(F.listInterruptionsLocal(session.id).length, 0, 'row removed');
  assert.equal(nudges.cancelled.length, 1);
});

test('locked screen (screen off) is recorded but not a distraction, and sends no nudge', async () => {
  const { args, calls, session } = setup({ awayMode: 'gentle' });
  native.interactive = false;
  emit('background');
  await flush();
  assert.equal(F.getOpenInterruptionLocal(session.id).cause, 'screen_off');
  assert.equal(nudges.scheduled.length, 0);
  advance(120);
  emit('active');
  assert.equal(calls.returns.length, 0);
  assert.equal(F.getInterruptionSummaryLocal(session.id, args.settings, clock).count, 0);
});

test('locked screen counts when the setting is on', async () => {
  const { calls } = setup({ awayMode: 'gentle', awayCountScreenOff: true });
  native.interactive = false;
  emit('background');
  await flush();
  assert.equal(nudges.scheduled.length, 1);
  advance(60);
  emit('active');
  assert.equal(calls.returns.length, 1);
});

test('unknown screen state (iOS / no native module) is treated as leaving the app', async () => {
  const { calls, session } = setup({ awayMode: 'gentle' });
  native.interactive = null;
  emit('background');
  assert.equal(F.getOpenInterruptionLocal(session.id).cause, 'unknown');
  await flush();
  advance(20);
  emit('active');
  assert.equal(calls.returns.length, 1);
});

test('strict: timer is paused while away and resumed on return', async () => {
  const { args, calls, session } = setup({ awayMode: 'strict', awayAbandonMin: 10 });
  advance(100); // 100 s of real focus first
  emit('background');
  assert.equal(calls.changed.at(-1).status, 'paused', 'paused immediately');
  assert.equal(F.getOpenInterruptionLocal(session.id).auto_paused, true);
  advance(60);
  emit('active');
  assert.equal(args.session.status, 'active', 'resumed');
  assert.equal(args.session.paused_total_s, 60, 'the 60 s away is not counted as study time');
  assert.equal(calls.returns.length, 1);
  assert.equal(calls.abandons.length, 0);
});

test('strict: an absence over the limit abandons the session instead of resuming', async () => {
  const { args, calls } = setup({ awayMode: 'strict', awayAbandonMin: 1 });
  emit('background');
  advance(90);
  emit('active');
  assert.equal(calls.abandons.length, 1);
  assert.equal(calls.returns.length, 0);
  assert.equal(args.session.status, 'paused', 'not resumed; the screen finishes it as abandoned');
});

test('strict with abandon disabled (0) never abandons', async () => {
  const { args, calls } = setup({ awayMode: 'strict', awayAbandonMin: 0 });
  emit('background');
  advance(3600);
  emit('active');
  assert.equal(calls.abandons.length, 0);
  assert.equal(args.session.status, 'active');
});

test('strict: a locked screen does not pause the timer unless counted', async () => {
  const { args, calls } = setup({ awayMode: 'strict' });
  native.interactive = false;
  emit('background');
  assert.equal(calls.changed.length, 0, 'no pause');
  advance(30);
  emit('active');
  assert.equal(args.session.status, 'active');
});

test('deliberate trips to system settings are not counted (suppression)', async () => {
  const { session } = setup({ awayMode: 'gentle' });
  suppressAwayDetectionFor(60_000);
  emit('background');
  assert.equal(F.listInterruptionsLocal(session.id).length, 0);
  advance(30);
  emit('active'); // also clears the suppression
  emit('background');
  assert.ok(F.getOpenInterruptionLocal(session.id), 'normal tracking resumes afterwards');
});

test('ignored when off, when the session is paused, and for iOS "inactive"', async () => {
  let ctx = setup({ awayMode: 'off' });
  emit('background');
  assert.equal(F.listInterruptionsLocal(ctx.session.id).length, 0, 'off');

  ctx = setup({ awayMode: 'gentle' });
  ctx.args.session = F.pauseFocusSessionLocal(ctx.session.id, clock);
  emit('background');
  assert.equal(F.listInterruptionsLocal(ctx.session.id).length, 0, 'paused session is not "away"');

  ctx = setup({ awayMode: 'gentle' });
  emit('inactive');
  assert.equal(F.listInterruptionsLocal(ctx.session.id).length, 0, 'inactive is not leaving');
});

test('repeated background events do not create duplicates; return with nothing open is a no-op', async () => {
  const { calls, session } = setup({ awayMode: 'gentle' });
  emit('active');
  assert.equal(calls.returns.length, 0);
  emit('background');
  emit('background');
  assert.equal(F.listInterruptionsLocal(session.id).length, 1);
});

test('unsubscribing cancels a pending nudge and stops listening', async () => {
  const { session } = setup({ awayMode: 'gentle' });
  emit('background');
  await flush();
  cleanups.forEach((c) => c());
  assert.equal(appStateListeners.size, 0);
  assert.deepEqual(nudges.cancelled, [nudges.scheduled[0].id]);
  emit('background');
  assert.equal(F.listInterruptionsLocal(session.id).length, 1, 'nothing new recorded');
});
