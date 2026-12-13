import type {
  FocusKind,
  FocusSessionRecord,
  FocusStatsSummary,
  FocusStatus,
  StudySubjectRecord,
} from '@pulselife/domain';

let domainOverride: typeof import('@pulselife/domain') | null = null;

export function setFocusDomainForTest(mod: typeof import('@pulselife/domain') | null) {
  domainOverride = mod;
}

function getDomain(): typeof import('@pulselife/domain') {
  if (domainOverride) return domainOverride;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@pulselife/domain');
}

function todayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface SqliteDbLike {
  execSync(sql: string): void;
  runSync(sql: string, params?: unknown[]): unknown;
  getFirstSync<T>(sql: string, params?: unknown[]): T | null;
  getAllSync<T>(sql: string, params?: unknown[]): T[];
}

export interface FocusSettingsRecord {
  workMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  cyclesBeforeLongBreak: number;
  keepAwake: boolean;
  endSound: boolean;
  allowStarredCalls: boolean;
  allowRepeatCallers: boolean;
  iosScreenTimeFlag: boolean;
}

let dbOverride: SqliteDbLike | null = null;
let defaultDb: SqliteDbLike | null = null;
let focusInitialized = false;

export function setFocusDbForTest(db: SqliteDbLike | null) {
  dbOverride = db;
  focusInitialized = false;
}

function getDb(): SqliteDbLike {
  if (dbOverride) return dbOverride;
  if (!defaultDb) {
    // Lazy require keeps this module directly testable under node:sqlite.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SQLite = require('expo-sqlite') as typeof import('expo-sqlite');
    defaultDb = SQLite.openDatabaseSync('pulselife.db') as unknown as SqliteDbLike;
  }
  return defaultDb;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function ensureFocusSchema() {
  if (focusInitialized) return;
  const db = getDb();
  db.execSync(`
    CREATE TABLE IF NOT EXISTS study_subjects (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      daily_goal_min INTEGER,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS focus_sessions (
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

    CREATE TABLE IF NOT EXISTS focus_settings (
      id TEXT PRIMARY KEY NOT NULL,
      work_min INTEGER NOT NULL DEFAULT 25,
      short_break_min INTEGER NOT NULL DEFAULT 5,
      long_break_min INTEGER NOT NULL DEFAULT 15,
      cycles_before_long_break INTEGER NOT NULL DEFAULT 4,
      keep_awake INTEGER NOT NULL DEFAULT 1,
      end_sound INTEGER NOT NULL DEFAULT 1,
      allow_starred_calls INTEGER NOT NULL DEFAULT 1,
      allow_repeat_callers INTEGER NOT NULL DEFAULT 1,
      ios_screen_time_flag INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_focus_sessions_started ON focus_sessions(started_at);
  `);

  const cols = db.getAllSync<{ name: string }>(`PRAGMA table_info(focus_sessions)`);
  if (!cols.some((c) => c.name === 'paused_at')) {
    db.execSync(`ALTER TABLE focus_sessions ADD COLUMN paused_at TEXT`);
  }

  const { DEFAULT_POMODORO_CONFIG } = getDomain();
  db.runSync(
    `INSERT OR IGNORE INTO focus_settings
      (id, work_min, short_break_min, long_break_min, cycles_before_long_break, keep_awake, end_sound, allow_starred_calls, allow_repeat_callers, ios_screen_time_flag)
     VALUES ('default', ?, ?, ?, ?, 1, 1, 1, 1, 0)`,
    [
      DEFAULT_POMODORO_CONFIG.workMin,
      DEFAULT_POMODORO_CONFIG.shortBreakMin,
      DEFAULT_POMODORO_CONFIG.longBreakMin,
      DEFAULT_POMODORO_CONFIG.cyclesBeforeLongBreak,
    ]
  );

  focusInitialized = true;
}

// ── Study Subjects ──

interface SubjectRow {
  id: string;
  name: string;
  color: string;
  daily_goal_min: number | null;
  archived: number;
  created_at: string;
}

function mapSubject(row: SubjectRow): StudySubjectRecord {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    daily_goal_min: row.daily_goal_min,
    archived: row.archived === 1,
    created_at: row.created_at,
  };
}

export function listStudySubjectsLocal(includeArchived = false): StudySubjectRecord[] {
  ensureFocusSchema();
  const db = getDb();
  const rows = includeArchived
    ? db.getAllSync<SubjectRow>(`SELECT * FROM study_subjects ORDER BY archived ASC, created_at ASC`)
    : db.getAllSync<SubjectRow>(`SELECT * FROM study_subjects WHERE archived = 0 ORDER BY created_at ASC`);
  return rows.map(mapSubject);
}

export function createStudySubjectLocal(input: {
  name: string;
  color: string;
  dailyGoalMin?: number | null;
}): StudySubjectRecord {
  ensureFocusSchema();
  const db = getDb();
  const id = makeId('subj');
  const nowIso = new Date().toISOString();
  const goal =
    input.dailyGoalMin !== undefined && input.dailyGoalMin !== null && input.dailyGoalMin > 0
      ? Math.round(input.dailyGoalMin)
      : null;
  db.runSync(
    `INSERT INTO study_subjects (id, name, color, daily_goal_min, archived, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
    [id, input.name.trim(), input.color, goal, nowIso]
  );
  return {
    id,
    name: input.name.trim(),
    color: input.color,
    daily_goal_min: goal,
    archived: false,
    created_at: nowIso,
  };
}

export function updateStudySubjectLocal(
  id: string,
  patch: { name?: string; color?: string; dailyGoalMin?: number | null; archived?: boolean }
): StudySubjectRecord | null {
  ensureFocusSchema();
  const db = getDb();
  const existing = db.getFirstSync<SubjectRow>(`SELECT * FROM study_subjects WHERE id = ?`, [id]);
  if (!existing) return null;

  const name = patch.name !== undefined ? patch.name.trim() : existing.name;
  const color = patch.color !== undefined ? patch.color : existing.color;
  const dailyGoalMin =
    patch.dailyGoalMin !== undefined
      ? patch.dailyGoalMin && patch.dailyGoalMin > 0
        ? Math.round(patch.dailyGoalMin)
        : null
      : existing.daily_goal_min;
  const archived = patch.archived !== undefined ? (patch.archived ? 1 : 0) : existing.archived;

  db.runSync(
    `UPDATE study_subjects SET name = ?, color = ?, daily_goal_min = ?, archived = ? WHERE id = ?`,
    [name, color, dailyGoalMin, archived, id]
  );

  return mapSubject({
    ...existing,
    name,
    color,
    daily_goal_min: dailyGoalMin,
    archived,
  });
}

// ── Focus & Study Sessions ──

interface SessionRow {
  id: string;
  kind: FocusKind;
  subject_id: string | null;
  planned_min: number | null;
  started_at: string;
  ended_at: string | null;
  paused_total_s: number;
  paused_at: string | null;
  status: FocusStatus;
  note: string | null;
}

function mapSession(row: SessionRow): FocusSessionRecord {
  return {
    id: row.id,
    kind: row.kind,
    subject_id: row.subject_id,
    planned_min: row.planned_min,
    started_at: row.started_at,
    ended_at: row.ended_at,
    paused_total_s: row.paused_total_s ?? 0,
    paused_at: row.paused_at ?? null,
    status: row.status,
    note: row.note ?? null,
  };
}

export function getActiveOrPausedFocusSessionLocal(): FocusSessionRecord | null {
  ensureFocusSchema();
  const db = getDb();
  const row = db.getFirstSync<SessionRow>(
    `SELECT * FROM focus_sessions WHERE status IN ('active', 'paused') ORDER BY started_at DESC LIMIT 1`
  );
  return row ? mapSession(row) : null;
}

export function startFocusSessionLocal(input: {
  kind: FocusKind;
  subjectId?: string | null;
  plannedMin?: number | null;
  note?: string | null;
  nowMs?: number;
}): FocusSessionRecord {
  ensureFocusSchema();
  const db = getDb();
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Safety: close any stray active/paused session as abandoned before starting a new one
  db.runSync(
    `UPDATE focus_sessions SET status = 'abandoned', ended_at = COALESCE(ended_at, ?) WHERE status IN ('active', 'paused')`,
    [nowIso]
  );

  const id = makeId('foc');
  const planned =
    input.plannedMin !== undefined && input.plannedMin !== null && input.plannedMin > 0
      ? Math.round(input.plannedMin)
      : null;

  db.runSync(
    `INSERT INTO focus_sessions (id, kind, subject_id, planned_min, started_at, ended_at, paused_total_s, paused_at, status, note)
     VALUES (?, ?, ?, ?, ?, NULL, 0, NULL, 'active', ?)`,
    [id, input.kind, input.subjectId ?? null, planned, nowIso, input.note ?? null]
  );

  return {
    id,
    kind: input.kind,
    subject_id: input.subjectId ?? null,
    planned_min: planned,
    started_at: nowIso,
    ended_at: null,
    paused_total_s: 0,
    paused_at: null,
    status: 'active',
    note: input.note ?? null,
  };
}

export function pauseFocusSessionLocal(id: string, nowMs: number = Date.now()): FocusSessionRecord | null {
  ensureFocusSchema();
  const db = getDb();
  const row = db.getFirstSync<SessionRow>(`SELECT * FROM focus_sessions WHERE id = ?`, [id]);
  if (!row || row.status !== 'active') return row ? mapSession(row) : null;

  const pausedAt = new Date(nowMs).toISOString();
  db.runSync(`UPDATE focus_sessions SET status = 'paused', paused_at = ? WHERE id = ?`, [pausedAt, id]);
  return mapSession({ ...row, status: 'paused', paused_at: pausedAt });
}

export function resumeFocusSessionLocal(id: string, nowMs: number = Date.now()): FocusSessionRecord | null {
  ensureFocusSchema();
  const db = getDb();
  const row = db.getFirstSync<SessionRow>(`SELECT * FROM focus_sessions WHERE id = ?`, [id]);
  if (!row || row.status !== 'paused') return row ? mapSession(row) : null;

  const pausedAtMs = row.paused_at ? Date.parse(row.paused_at) : nowMs;
  const deltaS = Number.isFinite(pausedAtMs) ? Math.max(0, Math.floor((nowMs - pausedAtMs) / 1000)) : 0;
  const nextPausedTotal = (row.paused_total_s ?? 0) + deltaS;

  db.runSync(
    `UPDATE focus_sessions SET status = 'active', paused_total_s = ?, paused_at = NULL WHERE id = ?`,
    [nextPausedTotal, id]
  );
  return mapSession({ ...row, status: 'active', paused_total_s: nextPausedTotal, paused_at: null });
}

export function finishFocusSessionLocal(
  id: string,
  outcome: 'completed' | 'abandoned' = 'completed',
  nowMs: number = Date.now()
): FocusSessionRecord | null {
  ensureFocusSchema();
  const db = getDb();
  const row = db.getFirstSync<SessionRow>(`SELECT * FROM focus_sessions WHERE id = ?`, [id]);
  if (!row) return null;

  let nextPausedTotal = row.paused_total_s ?? 0;
  if (row.status === 'paused' && row.paused_at) {
    const pausedAtMs = Date.parse(row.paused_at);
    if (Number.isFinite(pausedAtMs)) {
      nextPausedTotal += Math.max(0, Math.floor((nowMs - pausedAtMs) / 1000));
    }
  }
  const endedAt = new Date(nowMs).toISOString();

  db.runSync(
    `UPDATE focus_sessions SET status = ?, ended_at = ?, paused_total_s = ?, paused_at = NULL WHERE id = ?`,
    [outcome, endedAt, nextPausedTotal, id]
  );

  return mapSession({
    ...row,
    status: outcome,
    ended_at: endedAt,
    paused_total_s: nextPausedTotal,
    paused_at: null,
  });
}

export function listFocusSessionsLocal(limit = 100): FocusSessionRecord[] {
  ensureFocusSchema();
  const db = getDb();
  const rows = db.getAllSync<SessionRow>(
    `SELECT * FROM focus_sessions ORDER BY started_at DESC LIMIT ?`,
    [limit]
  );
  return rows.map(mapSession);
}

export function addManualFocusSessionLocal(input: {
  kind: FocusKind;
  subjectId?: string | null;
  startedAtIso: string;
  durationMin: number;
  note?: string | null;
}): FocusSessionRecord {
  ensureFocusSchema();
  const db = getDb();
  const id = makeId('foc');
  const startMs = Date.parse(input.startedAtIso);
  const safeStartMs = Number.isFinite(startMs) ? startMs : Date.now();
  const mins = Math.max(1, Math.min(720, Math.round(input.durationMin)));
  const startIso = new Date(safeStartMs).toISOString();
  const endIso = new Date(safeStartMs + mins * 60 * 1000).toISOString();

  db.runSync(
    `INSERT INTO focus_sessions (id, kind, subject_id, planned_min, started_at, ended_at, paused_total_s, paused_at, status, note)
     VALUES (?, ?, ?, ?, ?, ?, 0, NULL, 'completed', ?)`,
    [id, input.kind, input.subjectId ?? null, mins, startIso, endIso, input.note ?? null]
  );

  return {
    id,
    kind: input.kind,
    subject_id: input.subjectId ?? null,
    planned_min: mins,
    started_at: startIso,
    ended_at: endIso,
    paused_total_s: 0,
    paused_at: null,
    status: 'completed',
    note: input.note ?? null,
  };
}

export function updateFocusSessionLocal(
  id: string,
  patch: { subjectId?: string | null; durationMin?: number; note?: string | null }
): FocusSessionRecord | null {
  ensureFocusSchema();
  const db = getDb();
  const existing = db.getFirstSync<SessionRow>(`SELECT * FROM focus_sessions WHERE id = ?`, [id]);
  if (!existing) return null;

  const subjectId = patch.subjectId !== undefined ? patch.subjectId : existing.subject_id;
  const note = patch.note !== undefined ? patch.note : existing.note;
  let endedAt = existing.ended_at;
  let plannedMin = existing.planned_min;

  if (patch.durationMin !== undefined && patch.durationMin > 0) {
    const startMs = Date.parse(existing.started_at);
    const mins = Math.max(1, Math.min(720, Math.round(patch.durationMin)));
    plannedMin = mins;
    if (Number.isFinite(startMs)) {
      endedAt = new Date(startMs + (mins * 60 + (existing.paused_total_s ?? 0)) * 1000).toISOString();
    }
  }

  db.runSync(
    `UPDATE focus_sessions SET subject_id = ?, planned_min = ?, ended_at = ?, note = ? WHERE id = ?`,
    [subjectId, plannedMin, endedAt, note, id]
  );

  return mapSession({ ...existing, subject_id: subjectId, planned_min: plannedMin, ended_at: endedAt, note });
}

export function deleteFocusSessionLocal(id: string): void {
  ensureFocusSchema();
  const db = getDb();
  db.runSync(`DELETE FROM focus_sessions WHERE id = ?`, [id]);
}

export function getFocusStatsLocal(
  referenceDateStr: string = todayDateStr(),
  nowMs: number = Date.now()
): FocusStatsSummary {
  ensureFocusSchema();
  const sessions = listFocusSessionsLocal(500);
  const subjects = listStudySubjectsLocal(true);
  return getDomain().computeFocusStats(sessions, subjects, referenceDateStr, nowMs);
}

// ── Focus Settings ──

interface SettingsRow {
  work_min: number;
  short_break_min: number;
  long_break_min: number;
  cycles_before_long_break: number;
  keep_awake: number;
  end_sound: number;
  allow_starred_calls: number;
  allow_repeat_callers: number;
  ios_screen_time_flag: number;
}

export function getFocusSettingsLocal(): FocusSettingsRecord {
  ensureFocusSchema();
  const { DEFAULT_POMODORO_CONFIG } = getDomain();
  const db = getDb();
  const row = db.getFirstSync<SettingsRow>(`SELECT * FROM focus_settings WHERE id = 'default'`);
  if (!row) {
    return {
      ...DEFAULT_POMODORO_CONFIG,
      keepAwake: true,
      endSound: true,
      allowStarredCalls: true,
      allowRepeatCallers: true,
      iosScreenTimeFlag: false,
    };
  }
  return {
    workMin: row.work_min,
    shortBreakMin: row.short_break_min,
    longBreakMin: row.long_break_min,
    cyclesBeforeLongBreak: row.cycles_before_long_break,
    keepAwake: row.keep_awake === 1,
    endSound: row.end_sound === 1,
    allowStarredCalls: row.allow_starred_calls === 1,
    allowRepeatCallers: row.allow_repeat_callers === 1,
    iosScreenTimeFlag: row.ios_screen_time_flag === 1,
  };
}

export function clearFocusDataLocal(): void {
  ensureFocusSchema();
  const db = getDb();
  db.execSync(`
    DELETE FROM focus_sessions;
    DELETE FROM study_subjects;
  `);
}

export function saveFocusSettingsLocal(patch: Partial<FocusSettingsRecord>): FocusSettingsRecord {
  ensureFocusSchema();
  const current = getFocusSettingsLocal();
  const next: FocusSettingsRecord = {
    workMin: Math.max(1, Math.min(180, Math.round(patch.workMin ?? current.workMin))),
    shortBreakMin: Math.max(1, Math.min(60, Math.round(patch.shortBreakMin ?? current.shortBreakMin))),
    longBreakMin: Math.max(1, Math.min(90, Math.round(patch.longBreakMin ?? current.longBreakMin))),
    cyclesBeforeLongBreak: Math.max(1, Math.min(12, Math.round(patch.cyclesBeforeLongBreak ?? current.cyclesBeforeLongBreak))),
    keepAwake: patch.keepAwake ?? current.keepAwake,
    endSound: patch.endSound ?? current.endSound,
    allowStarredCalls: patch.allowStarredCalls ?? current.allowStarredCalls,
    allowRepeatCallers: patch.allowRepeatCallers ?? current.allowRepeatCallers,
    iosScreenTimeFlag: patch.iosScreenTimeFlag ?? current.iosScreenTimeFlag,
  };

  const db = getDb();
  db.runSync(
    `UPDATE focus_settings
     SET work_min = ?, short_break_min = ?, long_break_min = ?, cycles_before_long_break = ?,
         keep_awake = ?, end_sound = ?, allow_starred_calls = ?, allow_repeat_callers = ?, ios_screen_time_flag = ?
     WHERE id = 'default'`,
    [
      next.workMin,
      next.shortBreakMin,
      next.longBreakMin,
      next.cyclesBeforeLongBreak,
      next.keepAwake ? 1 : 0,
      next.endSound ? 1 : 0,
      next.allowStarredCalls ? 1 : 0,
      next.allowRepeatCallers ? 1 : 0,
      next.iosScreenTimeFlag ? 1 : 0,
    ]
  );

  return next;
}
