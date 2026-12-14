import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import Module, { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const domainBlock = require('../../../packages/domain/src/app-block.ts');

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'expo-sqlite') {
    return { openDatabaseSync: () => { throw new Error('use setAppBlockDbForTest in Node tests'); } };
  }
  if (request === '@pulselife/domain') {
    return domainBlock;
  }
  return originalLoad.call(this, request, parent, isMain);
};

const {
  addBlockedAppLocal,
  clearAppBlockDataLocal,
  ensureAppBlockSchema,
  getAppBlockSettingsLocal,
  getBlockedAttemptSummaryLocal,
  grantEmergencyAccessLocal,
  isAppBlockingActiveNow,
  isPackageEmergencyAllowedNow,
  listBlockedAppsLocal,
  recordBlockedAttemptLocal,
  removeBlockedAppLocal,
  setAppBlockDbForTest,
  setAppBlockDomainForTest,
  setBlockDuringSessionsLocal,
  startManualBlockLocal,
  stopManualBlockLocal,
} = require('../lib/sqlite-appblock.ts');

setAppBlockDomainForTest(domainBlock);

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

test('App block list persistence & never-block list enforcement', () => {
  const db = createTestDb();
  setAppBlockDbForTest(db);
  ensureAppBlockSchema();

  // Never-block packages are rejected
  assert.equal(addBlockedAppLocal('ai.pulselife.app', 'PulseLife'), false);
  assert.equal(addBlockedAppLocal('com.android.settings', 'Settings'), false);
  assert.equal(addBlockedAppLocal('com.android.systemui', 'SystemUI'), false);
  assert.equal(addBlockedAppLocal('com.google.android.dialer', 'Phone'), false);

  // Normal apps persist
  assert.equal(addBlockedAppLocal('com.instagram.android', 'Instagram'), true);
  assert.equal(addBlockedAppLocal('com.google.android.youtube', 'YouTube'), true);
  assert.equal(listBlockedAppsLocal().length, 2);

  removeBlockedAppLocal('com.google.android.youtube');
  assert.equal(listBlockedAppsLocal().length, 1);

  clearAppBlockDataLocal();
  assert.equal(listBlockedAppsLocal().length, 0);
});

test('Session coupling, mid-session lock, manual timed block, emergency access & attempt counting', () => {
  const db = createTestDb();
  setAppBlockDbForTest(db);
  ensureAppBlockSchema();

  addBlockedAppLocal('com.instagram.android', 'Instagram');

  // Inactive when no session & no manual block
  assert.equal(isAppBlockingActiveNow(false, 1_700_000_000_000).active, false);
  // Active during session
  assert.equal(isAppBlockingActiveNow(true, 1_700_000_000_000).active, true);

  // Cannot disable blockDuringSessions while session is active
  const locked = setBlockDuringSessionsLocal(false, true);
  assert.equal(locked.blockDuringSessions, true);

  // Can disable when no session is active
  const unlocked = setBlockDuringSessionsLocal(false, false);
  assert.equal(unlocked.blockDuringSessions, false);
  assert.equal(isAppBlockingActiveNow(true, 1_700_000_000_000).active, false);

  // Manual timed block activates for N minutes
  startManualBlockLocal(15, 1_700_000_000_000);
  const manualState = isAppBlockingActiveNow(false, 1_700_000_060_000);
  assert.equal(manualState.active, true);
  assert.equal(manualState.manualRemainingS, 14 * 60);
  stopManualBlockLocal(false);
  assert.equal(isAppBlockingActiveNow(false, 1_700_000_060_000).active, false);

  // Emergency access allows one app for 5 minutes
  grantEmergencyAccessLocal('com.instagram.android', 1_700_000_000_000);
  assert.equal(isPackageEmergencyAllowedNow('com.instagram.android', 1_700_000_100_000), true);
  assert.equal(isPackageEmergencyAllowedNow('com.google.android.youtube', 1_700_000_100_000), false);
  assert.equal(isPackageEmergencyAllowedNow('com.instagram.android', 1_700_000_400_000), false);
  assert.equal(getAppBlockSettingsLocal().activeEmergencyPkg, 'com.instagram.android');

  // Attempt counting per session and overall
  recordBlockedAttemptLocal({ sessionId: 's1', packageName: 'com.instagram.android', appName: 'Instagram' });
  recordBlockedAttemptLocal({ sessionId: 's1', packageName: 'com.instagram.android', appName: 'Instagram' });
  recordBlockedAttemptLocal({ sessionId: 's2', packageName: 'com.google.android.youtube', appName: 'YouTube' });

  const s1Sum = getBlockedAttemptSummaryLocal('s1');
  assert.equal(s1Sum.totalCount, 2);
  assert.equal(s1Sum.byApp[0].count, 2);

  const allSum = getBlockedAttemptSummaryLocal();
  assert.equal(allSum.totalCount, 3);
});
