import type {
  AwayMode,
  AwaySummary,
  FocusKind,
  FocusSessionRecord,
  FocusStatsSummary,
  FocusStatus,
  FriendWeekSummary,
  InterruptionCause,
  InterruptionRecord,
  PeakStudyAnalytics,
  PersonalRecordsSummary,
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
  /** Away detection: what to do when the user leaves the app during a session. */
  awayMode: AwayMode;
  /** Absences shorter than this many seconds are ignored. */
  awayGraceS: number;
  /** Send a nudge notification after this many seconds away. */
  awayNudgeS: number;
  /** Strict mode: abandon the session when one absence reaches this many minutes (0 = never). */
  awayAbandonMin: number;
  /** Count a locked/off screen as a distraction. */
  awayCountScreenOff: boolean;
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

    CREATE TABLE IF NOT EXISTS study_friends (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      week_of TEXT NOT NULL,
      week_min INTEGER NOT NULL,
      streak INTEGER NOT NULL,
      avg_focus_score INTEGER NOT NULL,
      subjects_json TEXT,
      raw_code TEXT NOT NULL,
      imported_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS focus_interruptions (
      id TEXT PRIMARY KEY NOT NULL,
      session_id TEXT NOT NULL,
      left_at TEXT NOT NULL,
      returned_at TEXT,
      cause TEXT NOT NULL,
      excused INTEGER NOT NULL DEFAULT 0,
      auto_paused INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_focus_interruptions_session ON focus_interruptions(session_id);
  `);

  const cols = db.getAllSync<{ name: string }>(`PRAGMA table_info(focus_sessions)`);
  if (!cols.some((c) => c.name === 'paused_at')) {
    db.execSync(`ALTER TABLE focus_sessions ADD COLUMN paused_at TEXT`);
  }

  // Away-detection settings (added after the first release of focus_settings): idempotent column migrations.
  const settingCols = db.getAllSync<{ name: string }>(`PRAGMA table_info(focus_settings)`);
  const addSettingCol = (name: string, ddl: string) => {
    if (!settingCols.some((c) => c.name === name)) db.execSync(`ALTER TABLE focus_settings ADD COLUMN ${name} ${ddl}`);
  };
  addSettingCol('away_mode', `TEXT NOT NULL DEFAULT 'gentle'`);
  addSettingCol('away_grace_s', 'INTEGER NOT NULL DEFAULT 5');
  addSettingCol('away_nudge_s', 'INTEGER NOT NULL DEFAULT 20');
  addSettingCol('away_abandon_min', 'INTEGER NOT NULL DEFAULT 10');
  addSettingCol('away_count_screen_off', 'INTEGER NOT NULL DEFAULT 0');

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
  // An absence that is still open when the session ends stops counting at the end time.
  db.runSync(`UPDATE focus_interruptions SET returned_at = ? WHERE session_id = ? AND returned_at IS NULL`, [endedAt, id]);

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
  db.runSync(`DELETE FROM focus_interruptions WHERE session_id = ?`, [id]);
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
  away_mode: string | null;
  away_grace_s: number | null;
  away_nudge_s: number | null;
  away_abandon_min: number | null;
  away_count_screen_off: number | null;
}

const AWAY_MODES: AwayMode[] = ['off', 'gentle', 'strict'];
const asAwayMode = (v: unknown): AwayMode => (AWAY_MODES.includes(v as AwayMode) ? (v as AwayMode) : 'gentle');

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
      awayMode: 'gentle',
      awayGraceS: 5,
      awayNudgeS: 20,
      awayAbandonMin: 10,
      awayCountScreenOff: false,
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
    awayMode: asAwayMode(row.away_mode),
    awayGraceS: row.away_grace_s ?? 5,
    awayNudgeS: row.away_nudge_s ?? 20,
    awayAbandonMin: row.away_abandon_min ?? 10,
    awayCountScreenOff: row.away_count_screen_off === 1,
  };
}

export function clearFocusDataLocal(): void {
  ensureFocusSchema();
  const db = getDb();
  db.execSync(`
    DELETE FROM focus_interruptions;
    DELETE FROM focus_sessions;
    DELETE FROM study_subjects;
    DELETE FROM study_friends;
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
    awayMode: asAwayMode(patch.awayMode ?? current.awayMode),
    awayGraceS: Math.max(0, Math.min(120, Math.round(patch.awayGraceS ?? current.awayGraceS))),
    awayNudgeS: Math.max(5, Math.min(600, Math.round(patch.awayNudgeS ?? current.awayNudgeS))),
    awayAbandonMin: Math.max(0, Math.min(180, Math.round(patch.awayAbandonMin ?? current.awayAbandonMin))),
    awayCountScreenOff: patch.awayCountScreenOff ?? current.awayCountScreenOff,
  };

  const db = getDb();
  db.runSync(
    `UPDATE focus_settings
     SET work_min = ?, short_break_min = ?, long_break_min = ?, cycles_before_long_break = ?,
         keep_awake = ?, end_sound = ?, allow_starred_calls = ?, allow_repeat_callers = ?, ios_screen_time_flag = ?,
         away_mode = ?, away_grace_s = ?, away_nudge_s = ?, away_abandon_min = ?, away_count_screen_off = ?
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
      next.awayMode,
      next.awayGraceS,
      next.awayNudgeS,
      next.awayAbandonMin,
      next.awayCountScreenOff ? 1 : 0,
    ]
  );

  return next;
}

// ── Away detection: interruptions (the user left the app during a session) ──

interface InterruptionRow {
  id: string;
  session_id: string;
  left_at: string;
  returned_at: string | null;
  cause: string;
  excused: number;
  auto_paused: number;
}

function mapInterruption(r: InterruptionRow): InterruptionRecord {
  const cause: InterruptionCause = r.cause === 'screen_off' || r.cause === 'unknown' ? r.cause : 'left_app';
  return {
    id: r.id,
    session_id: r.session_id,
    left_at: r.left_at,
    returned_at: r.returned_at,
    cause,
    excused: r.excused === 1,
    auto_paused: r.auto_paused === 1,
  };
}

/** The absence that has not ended yet for this session, if any. */
export function getOpenInterruptionLocal(sessionId: string): InterruptionRecord | null {
  ensureFocusSchema();
  const row = getDb().getFirstSync<InterruptionRow>(
    `SELECT * FROM focus_interruptions WHERE session_id = ? AND returned_at IS NULL ORDER BY left_at DESC LIMIT 1`,
    [sessionId]
  );
  return row ? mapInterruption(row) : null;
}

/**
 * Record that the user left the app. Persisted immediately because the OS may kill the process while the
 * user is away. Any older still-open absence for the session is closed first (never two open at once).
 */
export function beginInterruptionLocal(input: {
  sessionId: string;
  cause: InterruptionCause;
  autoPaused?: boolean;
  nowMs?: number;
}): InterruptionRecord {
  ensureFocusSchema();
  const db = getDb();
  const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
  db.runSync(`UPDATE focus_interruptions SET returned_at = ? WHERE session_id = ? AND returned_at IS NULL`, [
    nowIso,
    input.sessionId,
  ]);
  const rec: InterruptionRecord = {
    id: makeId('away'),
    session_id: input.sessionId,
    left_at: nowIso,
    returned_at: null,
    cause: input.cause,
    excused: false,
    auto_paused: Boolean(input.autoPaused),
  };
  db.runSync(
    `INSERT INTO focus_interruptions (id, session_id, left_at, returned_at, cause, excused, auto_paused) VALUES (?, ?, ?, NULL, ?, 0, ?)`,
    [rec.id, rec.session_id, rec.left_at, rec.cause, rec.auto_paused ? 1 : 0]
  );
  return rec;
}

/** The user came back: close the open absence and return it (null if there was none). */
export function endOpenInterruptionLocal(sessionId: string, nowMs: number = Date.now()): InterruptionRecord | null {
  ensureFocusSchema();
  const open = getOpenInterruptionLocal(sessionId);
  if (!open) return null;
  const returnedAt = new Date(nowMs).toISOString();
  getDb().runSync(`UPDATE focus_interruptions SET returned_at = ? WHERE id = ?`, [returnedAt, open.id]);
  return { ...open, returned_at: returnedAt };
}

export function deleteInterruptionLocal(id: string): void {
  ensureFocusSchema();
  getDb().runSync(`DELETE FROM focus_interruptions WHERE id = ?`, [id]);
}

export function setInterruptionExcusedLocal(id: string, excused: boolean): void {
  ensureFocusSchema();
  getDb().runSync(`UPDATE focus_interruptions SET excused = ? WHERE id = ?`, [excused ? 1 : 0, id]);
}

export function listInterruptionsLocal(sessionId: string): InterruptionRecord[] {
  ensureFocusSchema();
  return getDb()
    .getAllSync<InterruptionRow>(`SELECT * FROM focus_interruptions WHERE session_id = ? ORDER BY left_at ASC`, [sessionId])
    .map(mapInterruption);
}

/**
 * After the app was killed while the user was away: close the open absence at relaunch time and mark its
 * cause 'unknown' (we cannot know when they really came back). Returns how many rows were closed.
 */
export function closeStaleInterruptionsLocal(sessionId: string, nowMs: number = Date.now()): number {
  ensureFocusSchema();
  const db = getDb();
  const open = db.getAllSync<{ id: string }>(
    `SELECT id FROM focus_interruptions WHERE session_id = ? AND returned_at IS NULL`,
    [sessionId]
  );
  if (open.length === 0) return 0;
  db.runSync(
    `UPDATE focus_interruptions SET returned_at = ?, cause = 'unknown' WHERE session_id = ? AND returned_at IS NULL`,
    [new Date(nowMs).toISOString(), sessionId]
  );
  return open.length;
}

export function awayOptionsFromSettings(settings: Pick<FocusSettingsRecord, 'awayGraceS' | 'awayCountScreenOff'>) {
  return { graceS: settings.awayGraceS, countScreenOff: settings.awayCountScreenOff };
}

export function getInterruptionSummaryLocal(
  sessionId: string,
  settings: Pick<FocusSettingsRecord, 'awayGraceS' | 'awayCountScreenOff'> = getFocusSettingsLocal(),
  nowMs: number = Date.now()
): AwaySummary {
  const { summarizeInterruptions } = getDomain();
  return summarizeInterruptions(listInterruptionsLocal(sessionId), awayOptionsFromSettings(settings), nowMs);
}

/** Counted distractions per session id (for the history list). */
export function getInterruptionCountsLocal(
  sessionIds: string[],
  settings: Pick<FocusSettingsRecord, 'awayGraceS' | 'awayCountScreenOff'> = getFocusSettingsLocal(),
  nowMs: number = Date.now()
): Record<string, number> {
  ensureFocusSchema();
  const out: Record<string, number> = {};
  if (sessionIds.length === 0) return out;
  const { summarizeInterruptions } = getDomain();
  const placeholders = sessionIds.map(() => '?').join(',');
  const rows = getDb().getAllSync<InterruptionRow>(
    `SELECT * FROM focus_interruptions WHERE session_id IN (${placeholders})`,
    sessionIds
  );
  const bySession = new Map<string, InterruptionRecord[]>();
  for (const r of rows) {
    const list = bySession.get(r.session_id) ?? [];
    list.push(mapInterruption(r));
    bySession.set(r.session_id, list);
  }
  for (const [sid, list] of bySession) {
    const c = summarizeInterruptions(list, awayOptionsFromSettings(settings), nowMs).count;
    if (c > 0) out[sid] = c;
  }
  return out;
}

// ── Phase 3: Study Analytics & Offline Friends ──

function computeFocusScoresMap(
  sessions: FocusSessionRecord[],
  nowMs: number
): Record<string, number> {
  const db = getDb();
  const settings = getFocusSettingsLocal();
  const { computeFocusScore, computeSessionElapsedSeconds, summarizeInterruptions } = getDomain();
  const rows = db.getAllSync<InterruptionRow>(
    `SELECT id, session_id, left_at, returned_at, cause, excused FROM focus_interruptions ORDER BY left_at ASC`
  );
  const bySession = new Map<string, InterruptionRecord[]>();
  for (const r of rows) {
    const list = bySession.get(r.session_id) ?? [];
    list.push(mapInterruption(r));
    bySession.set(r.session_id, list);
  }
  const opts = awayOptionsFromSettings(settings);
  const scores: Record<string, number> = {};
  for (const s of sessions) {
    if (s.status !== 'completed') continue;
    const elapsedS = computeSessionElapsedSeconds(s, nowMs);
    if (elapsedS <= 0) continue;
    const list = bySession.get(s.id) ?? [];
    const summary = summarizeInterruptions(list, opts, nowMs);
    scores[s.id] = computeFocusScore(elapsedS, summary);
  }
  return scores;
}

export function getPeakStudyAnalyticsLocal(
  daysWindow: 30 | 90 = 30,
  referenceDateStr: string = todayDateStr(),
  nowMs: number = Date.now()
): PeakStudyAnalytics {
  ensureFocusSchema();
  const sessions = listFocusSessionsLocal(2000);
  return getDomain().computePeakStudyAnalytics(sessions, referenceDateStr, daysWindow, nowMs);
}

export function getPersonalRecordsLocal(nowMs: number = Date.now()): PersonalRecordsSummary {
  ensureFocusSchema();
  const sessions = listFocusSessionsLocal(2000);
  const subjects = listStudySubjectsLocal(true);
  const scores = computeFocusScoresMap(sessions, nowMs);
  return getDomain().computePersonalRecords(sessions, subjects, scores, nowMs);
}

export function buildMyWeekShareCodeLocal(
  displayName: string,
  includeSubjects: boolean = false,
  referenceDateStr: string = todayDateStr(),
  nowMs: number = Date.now()
): string {
  ensureFocusSchema();
  const { encodeFriendShareCode, localDateKeyFromTimestamp } = getDomain();
  const stats = getFocusStatsLocal(referenceDateStr, nowMs);
  const sessions = listFocusSessionsLocal(500);
  const scores = computeFocusScoresMap(sessions, nowMs);

  const [ry, rm, rd] = referenceDateStr.split('-').map(Number);
  const weekCutoffMs = new Date(ry, rm - 1, rd - 6).getTime();
  const weekScores: number[] = [];
  for (const s of sessions) {
    if (s.status !== 'completed') continue;
    const key = localDateKeyFromTimestamp(s.started_at);
    const [sy, sm, sd] = key.split('-').map(Number);
    if (new Date(sy, sm - 1, sd).getTime() >= weekCutoffMs && scores[s.id] !== undefined) {
      weekScores.push(scores[s.id]);
    }
  }
  const avgFocusScore =
    weekScores.length > 0
      ? Math.round(weekScores.reduce((a, b) => a + b, 0) / weekScores.length)
      : stats.weekMin > 0
        ? 100
        : 0;

  const subjects = includeSubjects
    ? stats.bySubject
        .filter((s) => s.subjectId !== null && s.weekMin > 0)
        .slice(0, 8)
        .map((s) => s.name)
    : undefined;

  return encodeFriendShareCode({
    name: displayName,
    weekOf: referenceDateStr,
    weekMin: stats.weekMin,
    streak: stats.currentStreak,
    avgFocusScore,
    subjects,
  });
}

export interface StudyFriendRecord extends FriendWeekSummary {
  id: string;
  importedAt: string;
}

interface FriendRow {
  id: string;
  name: string;
  week_of: string;
  week_min: number;
  streak: number;
  avg_focus_score: number;
  subjects_json: string | null;
  raw_code: string;
  imported_at: string;
}

function mapFriendRow(r: FriendRow): StudyFriendRecord {
  let subjects: string[] | undefined;
  if (r.subjects_json) {
    try {
      const parsed = JSON.parse(r.subjects_json);
      if (Array.isArray(parsed)) {
        subjects = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      subjects = undefined;
    }
  }
  return {
    id: r.id,
    v: 1,
    name: r.name,
    weekOf: r.week_of,
    weekMin: r.week_min,
    streak: r.streak,
    avgFocusScore: r.avg_focus_score,
    subjects,
    importedAt: r.imported_at,
  };
}

export function importFriendShareCodeLocal(rawCode: string): StudyFriendRecord {
  ensureFocusSchema();
  const parsed = getDomain().parseFriendShareCode(rawCode);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const d = parsed.data;
  const db = getDb();
  const id = `fr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const importedAt = new Date().toISOString();
  const subjectsJson = d.subjects && d.subjects.length > 0 ? JSON.stringify(d.subjects) : null;
  db.runSync(
    `INSERT INTO study_friends (id, name, week_of, week_min, streak, avg_focus_score, subjects_json, raw_code, imported_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, d.name, d.weekOf, d.weekMin, d.streak, d.avgFocusScore, subjectsJson, rawCode.trim(), importedAt]
  );
  return {
    id,
    ...d,
    importedAt,
  };
}

export function listFriendsLocal(): StudyFriendRecord[] {
  ensureFocusSchema();
  const db = getDb();
  const rows = db.getAllSync<FriendRow>(
    `SELECT id, name, week_of, week_min, streak, avg_focus_score, subjects_json, raw_code, imported_at
     FROM study_friends
     ORDER BY week_min DESC, imported_at DESC`
  );
  return rows.map(mapFriendRow);
}

export function deleteFriendLocal(id: string): void {
  ensureFocusSchema();
  const db = getDb();
  db.runSync(`DELETE FROM study_friends WHERE id = ?`, [id]);
}
