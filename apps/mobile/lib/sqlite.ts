import * as SQLite from 'expo-sqlite';
import { SupabaseClient } from '@supabase/supabase-js';
import { dayTotals, Goal, itemMacros, MacroBreakdown, Sex } from '@pulselife/domain';
import foodsSeed from './foods-seed.json';

export type MealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner';

export interface LocalFood {
  id: string;
  name: string;
  brand: string;
  barcode: string | null;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  serving_g: number;
  source: string;
}

export interface LocalMealItem {
  id: string;
  date_str: string;
  slot: MealSlot;
  food_id: string | null;
  name: string;
  grams: number;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  kcal: number;
  protein_g: number;
  carb_g: number;
  fat_g: number;
}

export interface LocalDayMeals {
  slots: Record<MealSlot, { items: LocalMealItem[]; totals: MacroBreakdown }>;
  dayTotals: MacroBreakdown;
}

export interface LocalProfile {
  id: string;
  name: string;
  weightKg: number;
  heightCm: number;
  age: number;
  sex: Sex;
  goal: Goal;
  activityFactor: number;
  /** Adaptive calorie adjustment (kcal/day) applied on top of the computed target. */
  kcalAdjustment: number;
  /** YYYY-MM-DD the adjustment was last applied (drives the 14-day cooldown), or null. */
  kcalAdjustedOn: string | null;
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
      kcal_adjustment REAL NOT NULL DEFAULT 0,
      kcal_adjusted_on TEXT,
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
    CREATE TABLE IF NOT EXISTS local_foods (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      barcode TEXT,
      per_100g_kcal REAL NOT NULL,
      per_100g_protein REAL NOT NULL,
      per_100g_carb REAL NOT NULL,
      per_100g_fat REAL NOT NULL,
      serving_g REAL NOT NULL,
      source TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_meal_items (
      id TEXT PRIMARY KEY NOT NULL,
      date_str TEXT NOT NULL,
      slot TEXT NOT NULL,
      food_id TEXT,
      name TEXT NOT NULL,
      grams REAL NOT NULL,
      per_100g_kcal REAL NOT NULL,
      per_100g_protein REAL NOT NULL,
      per_100g_carb REAL NOT NULL,
      per_100g_fat REAL NOT NULL,
      kcal REAL NOT NULL,
      protein_g REAL NOT NULL,
      carb_g REAL NOT NULL,
      fat_g REAL NOT NULL,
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
  // Migration for installs created before kcal_adjustment existed.
  const cols = db.getAllSync<{ name: string }>(`PRAGMA table_info(local_profile)`);
  if (!cols.some((c) => c.name === 'kcal_adjustment')) {
    db.execSync(`ALTER TABLE local_profile ADD COLUMN kcal_adjustment REAL NOT NULL DEFAULT 0`);
  }
  if (!cols.some((c) => c.name === 'kcal_adjusted_on')) {
    db.execSync(`ALTER TABLE local_profile ADD COLUMN kcal_adjusted_on TEXT`);
  }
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
    kcal_adjustment: number | null;
    kcal_adjusted_on: string | null;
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
    kcalAdjustment: Number(row.kcal_adjustment ?? 0),
    kcalAdjustedOn: row.kcal_adjusted_on ?? null,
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
  /** Omit to keep the currently stored adjustment. */
  kcalAdjustment?: number;
  /** Omit to keep the stored value; pass null to clear it. */
  kcalAdjustedOn?: string | null;
}): LocalProfile {
  ensureSqliteSchema();
  const now = new Date().toISOString();
  const existing = getLocalProfile();
  const createdAt = existing?.createdAt ?? now;
  db.runSync(
    `INSERT OR REPLACE INTO local_profile (id, name, weight_kg, height_cm, age, sex, goal, activity_factor, kcal_adjustment, kcal_adjusted_on, created_at, updated_at)
     VALUES ('local_user', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.name.trim(),
      input.weightKg,
      input.heightCm,
      input.age,
      input.sex,
      input.goal,
      input.activityFactor,
      input.kcalAdjustment ?? existing?.kcalAdjustment ?? 0,
      input.kcalAdjustedOn === undefined ? existing?.kcalAdjustedOn ?? null : input.kcalAdjustedOn,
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

/** Deletes everything the user logged (not the seeded food catalog). Used by "Reset". */
export function clearUserDataLocal() {
  ensureSqliteSchema();
  db.execSync(`
    DELETE FROM local_water_entries;
    DELETE FROM local_todos;
    DELETE FROM local_meal_items;
    DELETE FROM sync_queue;
  `);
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

let foodsSeeded = false;
function ensureFoodsSeeded() {
  ensureSqliteSchema();
  if (foodsSeeded) return;
  const countRow = db.getFirstSync<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM local_foods`);
  if (Number(countRow?.cnt ?? 0) === 0) {
    for (const f of foodsSeed as any[]) {
      db.runSync(
        `INSERT OR IGNORE INTO local_foods (id, name, brand, barcode, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, serving_g, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          f.id,
          f.name,
          f.brand || 'USDA',
          f.barcode || null,
          Number(f.per_100g_kcal),
          Number(f.per_100g_protein),
          Number(f.per_100g_carb),
          Number(f.per_100g_fat),
          Number(f.serving_g || 100),
          f.source || 'usda',
        ]
      );
    }
  }
  foodsSeeded = true;
}

export function searchFoodsLocal(query: string): LocalFood[] {
  ensureFoodsSeeded();
  const q = `%${query.trim()}%`;
  return db.getAllSync<LocalFood>(
    query.trim()
      ? `SELECT * FROM local_foods WHERE name LIKE ? OR brand LIKE ? ORDER BY name ASC LIMIT 30`
      : `SELECT * FROM local_foods ORDER BY name ASC LIMIT 30`,
    query.trim() ? [q, q] : []
  );
}

export function lookupBarcodeLocal(barcode: string): LocalFood | null {
  ensureFoodsSeeded();
  const code = barcode.replace(/\D/g, '');
  if (!code) return null;
  // Scanners disagree on formatting: iOS reports UPC-A as EAN-13 with a leading 0, Android as 12 digits.
  const candidates = new Set<string>([code]);
  if (code.length === 13 && code.startsWith('0')) candidates.add(code.slice(1));
  if (code.length === 12) candidates.add(`0${code}`);
  for (const c of candidates) {
    const hit = db.getFirstSync<LocalFood>(`SELECT * FROM local_foods WHERE barcode = ? LIMIT 1`, [c]);
    if (hit) return hit;
  }
  return null;
}

export function getDayMealsLocal(dateStr: string): LocalDayMeals {
  ensureSqliteSchema();
  const rows = db.getAllSync<LocalMealItem>(
    `SELECT * FROM local_meal_items WHERE date_str = ? ORDER BY created_at ASC`,
    [dateStr]
  );

  const emptyTotals = (): MacroBreakdown => ({ kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 });
  const slots: Record<MealSlot, { items: LocalMealItem[]; totals: MacroBreakdown }> = {
    breakfast: { items: [], totals: emptyTotals() },
    lunch: { items: [], totals: emptyTotals() },
    snack: { items: [], totals: emptyTotals() },
    dinner: { items: [], totals: emptyTotals() },
  };

  for (const r of rows) {
    const s: MealSlot =
      r.slot === 'breakfast' || r.slot === 'lunch' || r.slot === 'snack' || r.slot === 'dinner'
        ? r.slot
        : 'lunch';
    slots[s].items.push(r);
  }

  (['breakfast', 'lunch', 'snack', 'dinner'] as MealSlot[]).forEach((s) => {
    slots[s].totals = dayTotals(slots[s].items);
  });

  return {
    slots,
    dayTotals: dayTotals(rows),
  };
}

export function addMealItemLocal(params: {
  dateStr: string;
  slot: MealSlot;
  foodId?: string | null;
  name: string;
  grams: number;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
}): LocalDayMeals {
  ensureSqliteSchema();
  const g = Math.max(1, params.grams);
  const macros = itemMacros(g, {
    per_100g_kcal: params.per_100g_kcal,
    per_100g_protein: params.per_100g_protein,
    per_100g_carb: params.per_100g_carb,
    per_100g_fat: params.per_100g_fat,
  });
  const id = makeId('meal');
  db.runSync(
    `INSERT INTO local_meal_items (id, date_str, slot, food_id, name, grams, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, kcal, protein_g, carb_g, fat_g, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.dateStr,
      params.slot,
      params.foodId ?? null,
      params.name,
      g,
      params.per_100g_kcal,
      params.per_100g_protein,
      params.per_100g_carb,
      params.per_100g_fat,
      macros.kcal,
      macros.protein_g,
      macros.carb_g,
      macros.fat_g,
      new Date().toISOString(),
    ]
  );
  return getDayMealsLocal(params.dateStr);
}

export function updateMealItemGramsLocal(id: string, nextGrams: number, dateStr: string): LocalDayMeals {
  ensureSqliteSchema();
  const row = db.getFirstSync<LocalMealItem>(`SELECT * FROM local_meal_items WHERE id = ?`, [id]);
  if (!row) return getDayMealsLocal(dateStr);
  const g = Math.max(10, nextGrams);
  const macros = itemMacros(g, {
    per_100g_kcal: row.per_100g_kcal,
    per_100g_protein: row.per_100g_protein,
    per_100g_carb: row.per_100g_carb,
    per_100g_fat: row.per_100g_fat,
  });
  db.runSync(
    `UPDATE local_meal_items SET grams = ?, kcal = ?, protein_g = ?, carb_g = ?, fat_g = ? WHERE id = ?`,
    [g, macros.kcal, macros.protein_g, macros.carb_g, macros.fat_g, id]
  );
  return getDayMealsLocal(dateStr);
}

export function deleteMealItemLocal(id: string, dateStr: string): LocalDayMeals {
  ensureSqliteSchema();
  db.runSync(`DELETE FROM local_meal_items WHERE id = ?`, [id]);
  return getDayMealsLocal(dateStr);
}

export interface OfflineSnapCandidate {
  id: string;
  ai_name: string;
  grams: number;
  confidence: number;
  confirmed: boolean;
  food: LocalFood;
}

export interface OfflineSnapResult {
  candidates: OfflineSnapCandidate[];
  /** Parts of the description that matched nothing in the food database. */
  unmatched: string[];
}

const SNAP_STOPWORDS = new Set([
  'the', 'with', 'and', 'some', 'of', 'a', 'an', 'cooked', 'fresh', 'plain', 'big', 'small', 'large', 'cup', 'cups',
  'grams', 'gram', 'bowl', 'plate', 'piece', 'pieces', 'slice', 'slices',
]);

/**
 * Text-only, offline meal parser: splits "200g chicken breast, rice + broccoli" into parts and
 * matches each to the local food DB by word overlap. It does NOT look at photos.
 * Parts with no match are returned in `unmatched` instead of being silently mapped to a random food.
 */
export function analyzeMealTextOffline(query: string): OfflineSnapResult {
  ensureFoodsSeeded();
  const parts = query
    .split(/,|\band\b|\+|&|\n/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);

  const allFoods = db.getAllSync<LocalFood>(`SELECT * FROM local_foods`);
  const candidates: OfflineSnapCandidate[] = [];
  const unmatched: string[] = [];

  parts.forEach((part, idx) => {
    const lower = part.toLowerCase();
    const gramMatch = lower.match(/(\d+(?:\.\d+)?)\s*g(?:rams?)?\b/);
    const grams = gramMatch ? Math.min(2000, Math.max(10, Number(gramMatch[1]))) : 120;
    const words = lower
      .replace(/\d+(?:\.\d+)?\s*g(?:rams?)?\b/g, ' ')
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2 && !SNAP_STOPWORDS.has(w));

    let best: LocalFood | null = null;
    let bestScore = 0;
    for (const f of allFoods) {
      const name = f.name.toLowerCase();
      const score = words.reduce((acc, w) => acc + (name.includes(w) ? 1 : 0), 0);
      if (score > bestScore || (score === bestScore && score > 0 && best && f.name.length < best.name.length)) {
        best = f;
        bestScore = score;
      }
    }

    if (!best || bestScore === 0) {
      unmatched.push(part);
      return;
    }
    // Confidence gate: explicit grams + every word matched = high; otherwise ask the user to confirm.
    const coverage = words.length ? bestScore / words.length : 0;
    const confidence = gramMatch && coverage >= 0.5 ? 0.92 : 0.62;
    candidates.push({
      id: makeId(`cand_${idx}`),
      ai_name: part,
      grams,
      confidence,
      confirmed: confidence >= 0.7,
      food: best,
    });
  });

  return { candidates, unmatched };
}
