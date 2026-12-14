import type { isEmergencyAllowActive as IsEmergencyFn } from '@pulselife/domain';

export interface AppBlockDbLike {
  execSync(sql: string): void;
  runSync(sql: string, params?: unknown[]): unknown;
  getFirstSync<T>(sql: string, params?: unknown[]): T | null;
  getAllSync<T>(sql: string, params?: unknown[]): T[];
}

export interface BlockedAppRecord {
  packageName: string;
  appName: string;
  addedAt: string;
}

export interface AppBlockSettingsRecord {
  blockDuringSessions: boolean;
  manualBlockUntil: string | null;
  activeEmergencyPkg: string | null;
  activeEmergencyUntil: string | null;
}

export interface BlockedAttemptRecord {
  id: string;
  sessionId: string | null;
  packageName: string;
  appName: string;
  attemptedAt: string;
}

export interface BlockedAttemptSummary {
  totalCount: number;
  byApp: Array<{ packageName: string; appName: string; count: number }>;
}

let dbOverride: AppBlockDbLike | null = null;
let defaultDb: AppBlockDbLike | null = null;
let domainOverride: typeof import('@pulselife/domain') | null = null;
let schemaReady = false;

export function setAppBlockDbForTest(db: AppBlockDbLike | null) {
  dbOverride = db;
  schemaReady = false;
}

export function setAppBlockDomainForTest(mod: typeof import('@pulselife/domain') | null) {
  domainOverride = mod;
}

function getDomain(): typeof import('@pulselife/domain') {
  if (domainOverride) return domainOverride;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@pulselife/domain');
}

function getDb(): AppBlockDbLike {
  if (dbOverride) return dbOverride;
  if (!defaultDb) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SQLite = require('expo-sqlite') as typeof import('expo-sqlite');
    defaultDb = SQLite.openDatabaseSync('pulselife.db') as unknown as AppBlockDbLike;
  }
  return defaultDb;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function ensureAppBlockSchema(): void {
  if (schemaReady) return;
  const db = getDb();
  db.execSync(`
    CREATE TABLE IF NOT EXISTS app_block_list (
      package_name TEXT PRIMARY KEY NOT NULL,
      app_name TEXT NOT NULL,
      added_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_block_settings (
      id TEXT PRIMARY KEY NOT NULL,
      block_during_sessions INTEGER NOT NULL DEFAULT 1,
      manual_block_until TEXT,
      active_emergency_pkg TEXT,
      active_emergency_until TEXT
    );
    INSERT OR IGNORE INTO app_block_settings (id, block_during_sessions) VALUES ('default', 1);
    CREATE TABLE IF NOT EXISTS app_block_attempts (
      id TEXT PRIMARY KEY NOT NULL,
      session_id TEXT,
      package_name TEXT NOT NULL,
      app_name TEXT NOT NULL,
      attempted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_block_attempts_session ON app_block_attempts(session_id, attempted_at);
  `);
  schemaReady = true;
}

export function clearAppBlockDataLocal(): void {
  ensureAppBlockSchema();
  getDb().execSync(`
    DELETE FROM app_block_attempts;
    DELETE FROM app_block_list;
    UPDATE app_block_settings
      SET block_during_sessions = 1,
          manual_block_until = NULL,
          active_emergency_pkg = NULL,
          active_emergency_until = NULL
      WHERE id = 'default';
  `);
}

export function listBlockedAppsLocal(): BlockedAppRecord[] {
  ensureAppBlockSchema();
  const rows = getDb().getAllSync<{
    package_name: string;
    app_name: string;
    added_at: string;
  }>(`SELECT package_name, app_name, added_at FROM app_block_list ORDER BY app_name ASC`);
  return rows.map((r) => ({
    packageName: r.package_name,
    appName: r.app_name,
    addedAt: r.added_at,
  }));
}

export function addBlockedAppLocal(packageName: string, appName: string): boolean {
  ensureAppBlockSchema();
  const { isNeverBlockPackage } = getDomain();
  const pkg = packageName.trim();
  if (!pkg || isNeverBlockPackage(pkg)) return false;
  getDb().runSync(
    `INSERT INTO app_block_list (package_name, app_name, added_at) VALUES (?, ?, ?)
     ON CONFLICT(package_name) DO UPDATE SET app_name = excluded.app_name`,
    [pkg, appName.trim() || pkg, new Date().toISOString()]
  );
  return true;
}

export function removeBlockedAppLocal(packageName: string): void {
  ensureAppBlockSchema();
  getDb().runSync(`DELETE FROM app_block_list WHERE package_name = ?`, [packageName.trim()]);
}

export function getAppBlockSettingsLocal(): AppBlockSettingsRecord {
  ensureAppBlockSchema();
  const row = getDb().getFirstSync<{
    block_during_sessions: number;
    manual_block_until: string | null;
    active_emergency_pkg: string | null;
    active_emergency_until: string | null;
  }>(`SELECT * FROM app_block_settings WHERE id = 'default'`);
  if (!row) {
    return {
      blockDuringSessions: true,
      manualBlockUntil: null,
      activeEmergencyPkg: null,
      activeEmergencyUntil: null,
    };
  }
  return {
    blockDuringSessions: row.block_during_sessions === 1,
    manualBlockUntil: row.manual_block_until,
    activeEmergencyPkg: row.active_emergency_pkg,
    activeEmergencyUntil: row.active_emergency_until,
  };
}

export function setBlockDuringSessionsLocal(
  enabled: boolean,
  hasActiveSession: boolean
): AppBlockSettingsRecord {
  ensureAppBlockSchema();
  // Friction: during an active session the block cannot be switched off from inside the app.
  if (hasActiveSession && !enabled) {
    return getAppBlockSettingsLocal();
  }
  getDb().runSync(
    `UPDATE app_block_settings SET block_during_sessions = ? WHERE id = 'default'`,
    [enabled ? 1 : 0]
  );
  return getAppBlockSettingsLocal();
}

export function startManualBlockLocal(minutes: number, nowMs: number = Date.now()): AppBlockSettingsRecord {
  ensureAppBlockSchema();
  const mins = Math.max(1, Math.min(480, Math.round(minutes)));
  const untilIso = new Date(nowMs + mins * 60 * 1000).toISOString();
  getDb().runSync(
    `UPDATE app_block_settings SET manual_block_until = ? WHERE id = 'default'`,
    [untilIso]
  );
  return getAppBlockSettingsLocal();
}

export function stopManualBlockLocal(hasActiveSession: boolean): AppBlockSettingsRecord {
  ensureAppBlockSchema();
  if (hasActiveSession) return getAppBlockSettingsLocal();
  getDb().runSync(`UPDATE app_block_settings SET manual_block_until = NULL WHERE id = 'default'`, []);
  return getAppBlockSettingsLocal();
}

export function grantEmergencyAccessLocal(
  packageName: string,
  nowMs: number = Date.now()
): AppBlockSettingsRecord {
  ensureAppBlockSchema();
  const { EMERGENCY_ALLOW_MINUTES } = getDomain();
  const untilIso = new Date(nowMs + EMERGENCY_ALLOW_MINUTES * 60 * 1000).toISOString();
  getDb().runSync(
    `UPDATE app_block_settings SET active_emergency_pkg = ?, active_emergency_until = ? WHERE id = 'default'`,
    [packageName.trim(), untilIso]
  );
  return getAppBlockSettingsLocal();
}

export function isAppBlockingActiveNow(
  hasActiveSession: boolean,
  nowMs: number = Date.now()
): { active: boolean; blockedPackages: string[]; manualRemainingS: number } {
  ensureAppBlockSchema();
  const st = getAppBlockSettingsLocal();
  const apps = listBlockedAppsLocal();
  const { filterBlockablePackages } = getDomain();
  const blockedPackages = filterBlockablePackages(apps.map((a) => a.packageName));
  if (blockedPackages.length === 0) {
    return { active: false, blockedPackages: [], manualRemainingS: 0 };
  }
  const manualUntilMs = st.manualBlockUntil ? Date.parse(st.manualBlockUntil) : NaN;
  const manualRemainingS =
    Number.isFinite(manualUntilMs) && manualUntilMs > nowMs
      ? Math.ceil((manualUntilMs - nowMs) / 1000)
      : 0;
  const sessionActive = hasActiveSession && st.blockDuringSessions;
  return {
    active: sessionActive || manualRemainingS > 0,
    blockedPackages,
    manualRemainingS,
  };
}

export function isPackageEmergencyAllowedNow(
  packageName: string,
  nowMs: number = Date.now()
): boolean {
  const st = getAppBlockSettingsLocal();
  const fn: typeof IsEmergencyFn = getDomain().isEmergencyAllowActive;
  return fn(st.activeEmergencyPkg, st.activeEmergencyUntil, packageName, nowMs);
}

export function recordBlockedAttemptLocal(params: {
  sessionId?: string | null;
  packageName: string;
  appName?: string;
  attemptedAtIso?: string;
}): BlockedAttemptRecord {
  ensureAppBlockSchema();
  const id = makeId('blk');
  const attemptedAt = params.attemptedAtIso ?? new Date().toISOString();
  const appName = (params.appName ?? '').trim() || params.packageName;
  getDb().runSync(
    `INSERT INTO app_block_attempts (id, session_id, package_name, app_name, attempted_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, params.sessionId ?? null, params.packageName, appName, attemptedAt]
  );
  return {
    id,
    sessionId: params.sessionId ?? null,
    packageName: params.packageName,
    appName,
    attemptedAt,
  };
}

export function getBlockedAttemptSummaryLocal(sessionId?: string | null): BlockedAttemptSummary {
  ensureAppBlockSchema();
  const rows = sessionId
    ? getDb().getAllSync<{ package_name: string; app_name: string; cnt: number }>(
        `SELECT package_name, MAX(app_name) AS app_name, COUNT(*) AS cnt
         FROM app_block_attempts
         WHERE session_id = ?
         GROUP BY package_name
         ORDER BY cnt DESC`,
        [sessionId]
      )
    : getDb().getAllSync<{ package_name: string; app_name: string; cnt: number }>(
        `SELECT package_name, MAX(app_name) AS app_name, COUNT(*) AS cnt
         FROM app_block_attempts
         GROUP BY package_name
         ORDER BY cnt DESC`
      );
  const byApp = rows.map((r) => ({
    packageName: r.package_name,
    appName: r.app_name,
    count: Number(r.cnt) || 0,
  }));
  const totalCount = byApp.reduce((acc, item) => acc + item.count, 0);
  return { totalCount, byApp };
}
