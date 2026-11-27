import * as SQLite from 'expo-sqlite';
import { SupabaseClient } from '@supabase/supabase-js';
import { Goal, Sex } from '@pulselife/domain';

export interface LocalProfile {
  id: string;
  name: string;
  weightKg: number;
  heightCm: number;
  age: number;
  sex: Sex;
  goal: Goal;
  activityFactor: number;
  createdAt: string;
  updatedAt: string;
}

export interface LocalWaterSummary {
  totalMl: number;
  targetMl: number;
  pct: number;
  glasses: number;
}

export interface LocalTodoItem {
  id: string;
  date_str: string;
  title: string;
  kind: 'auto' | 'custom';
  checked: boolean;
}

export interface LocalTodosSummary {
  items: LocalTodoItem[];
  completed: number;
  total: number;
  pct: number;
}

const db = SQLite.openDatabaseSync('pulselife.db');
let initialized = false;

export function ensureSqliteSchema() {
  if (initialized) return;
  db.execSync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS local_profile (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      height_cm REAL NOT NULL,
      age INTEGER NOT NULL,
      sex TEXT NOT NULL,
      goal TEXT NOT NULL,
      activity_factor REAL NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_water_entries (
      id TEXT PRIMARY KEY NOT NULL,
      date_str TEXT NOT NULL,
      amount_ml INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_todos (
      id TEXT PRIMARY KEY NOT NULL,
      date_str TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'custom',
      checked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY NOT NULL,
      entity_type TEXT NOT NULL,
      op TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      synced_at TEXT
    );
  `);
  initialized = true;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getLocalProfile(): LocalProfile | null {
  ensureSqliteSchema();
  const row = db.getFirstSync<{
    id: string;
    name: string;
    weight_kg: number;
    height_cm: number;
    age: number;
    sex: string;
    goal: string;
    activity_factor: number;
    created_at: string;
    updated_at: string;
  }>(`SELECT * FROM local_profile WHERE id = 'local_user' LIMIT 1`);

  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    weightKg: Number(row.weight_kg),
    heightCm: Number(row.height_cm),
    age: Number(row.age),
    sex: (row.sex === 'female' ? 'female' : 'male') as Sex,
    goal: (row.goal === 'maintain' || row.goal === 'gain' ? row.goal : 'lose') as Goal,
    activityFactor: Number(row.activity_factor),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function saveLocalProfile(input: {
  name: string;
  weightKg: number;
  heightCm: number;
  age: number;
  sex: Sex;
  goal: Goal;
  activityFactor: number;
}): LocalProfile {
  ensureSqliteSchema();
  const now = new Date().toISOString();
  const existing = getLocalProfile();
  const createdAt = existing?.createdAt ?? now;
  db.runSync(
    `INSERT OR REPLACE INTO local_profile (id, name, weight_kg, height_cm, age, sex, goal, activity_factor, created_at, updated_at)
     VALUES ('local_user', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.name.trim(),
      input.weightKg,
      input.heightCm,
      input.age,
      input.sex,
      input.goal,
      input.activityFactor,
      createdAt,
      now,
    ]
  );
  return getLocalProfile()!;
}

export function clearLocalProfile() {
  ensureSqliteSchema();
  db.runSync(`DELETE FROM local_profile WHERE id = 'local_user'`);
}

function enqueueSync(entityType: 'water' | 'todo_add' | 'todo_check', op: string, payload: unknown) {
  ensureSqliteSchema();
  const id = makeId('sync');
  db.runSync(
    `INSERT INTO sync_queue (id, entity_type, op, payload_json, created_at, synced_at) VALUES (?, ?, ?, ?, ?, NULL)`,
    [id, entityType, op, JSON.stringify(payload), new Date().toISOString()]
  );
}

export function getWaterSummaryLocal(dateStr: string, targetMl = 2500): LocalWaterSummary {
  ensureSqliteSchema();
  const row = db.getFirstSync<{ total: number | null }>(
    `SELECT COALESCE(SUM(amount_ml), 0) AS total FROM local_water_entries WHERE date_str = ?`,
    [dateStr]
  );
  const totalMl = Math.max(0, Number(row?.total ?? 0));
  const pct = Math.min(100, Math.round((totalMl / targetMl) * 100));
  const glasses = Math.floor(totalMl / 250);
  return { totalMl, targetMl, pct, glasses };
}

export function logWaterLocal(dateStr: string, amountMl: number, targetMl = 2500): LocalWaterSummary {
  ensureSqliteSchema();
  const id = makeId('water');
  const createdAt = new Date().toISOString();
  db.runSync(
    `INSERT INTO local_water_entries (id, date_str, amount_ml, created_at) VALUES (?, ?, ?, ?)`,
    [id, dateStr, amountMl, createdAt]
  );
  enqueueSync('water', 'insert', { id, date_str: dateStr, amount_ml: amountMl, logged_at: createdAt });
  return getWaterSummaryLocal(dateStr, targetMl);
}

const DEFAULT_AUTO_TODOS = [
  'Morning Weigh-in & Trend Sync',
  'Hit Daily Protein Target',
  'Drink 2,500 ml Water',
  'Complete Scheduled Training Session',
];

export function getTodosLocal(dateStr: string): LocalTodosSummary {
  ensureSqliteSchema();
  let rows = db.getAllSync<{
    id: string;
    date_str: string;
    title: string;
    kind: string;
    checked: number;
  }>(`SELECT id, date_str, title, kind, checked FROM local_todos WHERE date_str = ? ORDER BY created_at ASC`, [
    dateStr,
  ]);

  if (rows.length === 0) {
    const now = new Date().toISOString();
    DEFAULT_AUTO_TODOS.forEach((title, idx) => {
      const id = `auto_${dateStr}_${idx}`;
      db.runSync(
        `INSERT OR IGNORE INTO local_todos (id, date_str, title, kind, checked, created_at) VALUES (?, ?, ?, 'auto', 0, ?)`,
        [id, dateStr, title, now]
      );
    });
    rows = db.getAllSync<{
      id: string;
      date_str: string;
      title: string;
      kind: string;
      checked: number;
    }>(`SELECT id, date_str, title, kind, checked FROM local_todos WHERE date_str = ? ORDER BY created_at ASC`, [
      dateStr,
    ]);
  }

  const items: LocalTodoItem[] = rows.map((r) => ({
    id: r.id,
    date_str: r.date_str,
    title: r.title,
    kind: r.kind === 'auto' ? 'auto' : 'custom',
    checked: r.checked === 1,
  }));

  const total = items.length;
  const completed = items.filter((i) => i.checked).length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  return { items, completed, total, pct };
}

export function toggleTodoLocal(id: string, nextChecked: boolean, dateStr: string): LocalTodosSummary {
  ensureSqliteSchema();
  db.runSync(`UPDATE local_todos SET checked = ? WHERE id = ?`, [nextChecked ? 1 : 0, id]);
  enqueueSync('todo_check', 'upsert', { todo_id: id, date_str: dateStr, checked: nextChecked });
  return getTodosLocal(dateStr);
}

export function addTodoLocal(dateStr: string, title: string): LocalTodosSummary {
  ensureSqliteSchema();
  const id = makeId('todo');
  const createdAt = new Date().toISOString();
  db.runSync(
    `INSERT INTO local_todos (id, date_str, title, kind, checked, created_at) VALUES (?, ?, ?, 'custom', 0, ?)`,
    [id, dateStr, title.trim(), createdAt]
  );
  enqueueSync('todo_add', 'insert', { id, date_str: dateStr, title: title.trim() });
  return getTodosLocal(dateStr);
}

export function getPendingSyncCount(): number {
  ensureSqliteSchema();
  const row = db.getFirstSync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM sync_queue WHERE synced_at IS NULL`
  );
  return Number(row?.cnt ?? 0);
}

export async function flushSyncQueue(supabase: SupabaseClient, userId: string): Promise<number> {
  ensureSqliteSchema();
  const pending = db.getAllSync<{
    id: string;
    entity_type: string;
    payload_json: string;
  }>(`SELECT id, entity_type, payload_json FROM sync_queue WHERE synced_at IS NULL ORDER BY created_at ASC`);

  let synced = 0;
  for (const item of pending) {
    try {
      const payload = JSON.parse(item.payload_json);
      if (item.entity_type === 'water') {
        const { error } = await supabase.from('water_entries').insert({
          user_id: userId,
          amount_ml: payload.amount_ml,
          logged_at: payload.logged_at,
        });
        if (error) continue;
      } else if (item.entity_type === 'todo_add') {
        const { error } = await supabase.from('todos').insert({
          user_id: userId,
          title: payload.title,
          kind: 'custom',
        });
        if (error) continue;
      } else if (item.entity_type === 'todo_check') {
        const { error } = await supabase.from('todo_checks').upsert({
          user_id: userId,
          todo_id: payload.todo_id,
          date: payload.date_str,
          checked: payload.checked,
        });
        if (error) continue;
      }

      db.runSync(`UPDATE sync_queue SET synced_at = ? WHERE id = ?`, [new Date().toISOString(), item.id]);
      synced += 1;
    } catch {
      // Leave in sync_queue for next online flush
    }
  }
  return synced;
}
