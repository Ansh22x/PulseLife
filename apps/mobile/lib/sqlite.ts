import * as SQLite from 'expo-sqlite';
import { dayTotals, Goal, itemMacros, MacroBreakdown, Sex } from '@pulselife/domain';
import foodsSeed from './foods-seed.json';
import { getFoodServingsLocal, listDishesV2Local, searchFoodsV2Local } from './sqlite-food-v2';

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
  `);
  // The sync queue was removed (the app is fully offline). Drop the leftover table on old installs.
  db.execSync(`DROP TABLE IF EXISTS sync_queue`);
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
  `);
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

/** Removes the most recent water entry of the day (undo for an accidental tap). */
export function undoLastWaterLocal(dateStr: string, targetMl = 2500): LocalWaterSummary {
  ensureSqliteSchema();
  db.runSync(
    `DELETE FROM local_water_entries WHERE id = (
       SELECT id FROM local_water_entries WHERE date_str = ? ORDER BY created_at DESC, id DESC LIMIT 1)`,
    [dateStr]
  );
  return getWaterSummaryLocal(dateStr, targetMl);
}

export function logWaterLocal(dateStr: string, amountMl: number, targetMl = 2500): LocalWaterSummary {
  ensureSqliteSchema();
  const id = makeId('water');
  const createdAt = new Date().toISOString();
  db.runSync(
    `INSERT INTO local_water_entries (id, date_str, amount_ml, created_at) VALUES (?, ?, ?, ?)`,
    [id, dateStr, amountMl, createdAt]
  );
  return getWaterSummaryLocal(dateStr, targetMl);
}

const DEFAULT_AUTO_TODOS = [
  'Morning Weigh-in & Trend Sync',
  'Hit Daily Protein Target',
  'Drink 2,500 ml Water',
  'Complete Scheduled Training Session',
];

/**
 * Facts the "Auto" checklist items are derived from. Auto items are never stored as checked/unchecked:
 * they are computed from real data every time, so they cannot drift out of sync with what was logged.
 */
export interface AutoTodoContext {
  weighedIn: boolean;
  proteinG: number;
  proteinTargetG: number;
  waterMl: number;
  waterTargetMl: number;
  trained: boolean;
}

function applyAutoContext(items: LocalTodoItem[], ctx?: AutoTodoContext): LocalTodoItem[] {
  if (!ctx) return items;
  return items.map((item) => {
    if (item.kind !== 'auto') return item;
    switch (Number(item.id.split('_').pop())) {
      case 0:
        return { ...item, title: 'Log a weigh-in', checked: ctx.weighedIn };
      case 1:
        return {
          ...item,
          title: `Hit your protein target (${Math.round(ctx.proteinTargetG)} g)`,
          checked: ctx.proteinTargetG > 0 && ctx.proteinG >= ctx.proteinTargetG * 0.9,
        };
      case 2:
        return {
          ...item,
          title: `Drink ${ctx.waterTargetMl} ml of water`,
          checked: ctx.waterTargetMl > 0 && ctx.waterMl >= ctx.waterTargetMl,
        };
      case 3:
        return { ...item, title: 'Complete a training session', checked: ctx.trained };
      default:
        return item;
    }
  });
}

export function getTodosLocal(dateStr: string, ctx?: AutoTodoContext): LocalTodosSummary {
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

  const items: LocalTodoItem[] = applyAutoContext(
    rows.map((r) => ({
      id: r.id,
      date_str: r.date_str,
      title: r.title,
      kind: r.kind === 'auto' ? ('auto' as const) : ('custom' as const),
      checked: r.checked === 1,
    })),
    ctx
  );

  const total = items.length;
  const completed = items.filter((i) => i.checked).length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  return { items, completed, total, pct };
}

export function toggleTodoLocal(
  id: string,
  nextChecked: boolean,
  dateStr: string,
  ctx?: AutoTodoContext
): LocalTodosSummary {
  ensureSqliteSchema();
  // Auto items are derived from logged data and cannot be toggled by hand.
  db.runSync(`UPDATE local_todos SET checked = ? WHERE id = ? AND kind = 'custom'`, [nextChecked ? 1 : 0, id]);
  return getTodosLocal(dateStr, ctx);
}

export function addTodoLocal(dateStr: string, title: string, ctx?: AutoTodoContext): LocalTodosSummary {
  ensureSqliteSchema();
  const id = makeId('todo');
  const createdAt = new Date().toISOString();
  db.runSync(
    `INSERT INTO local_todos (id, date_str, title, kind, checked, created_at) VALUES (?, ?, ?, 'custom', 0, ?)`,
    [id, dateStr, title.trim(), createdAt]
  );
  return getTodosLocal(dateStr, ctx);
}

let foodsSeeded = false;
function ensureFoodsSeeded() {
  ensureSqliteSchema();
  if (foodsSeeded) return;
  // Upsert the bundled catalog on every launch (once per process) so corrections and additions in app
  // updates reach existing installs. User-created foods have source 'custom' / ids 'custom_*' and are never touched.
  db.withTransactionSync(() => {
    for (const f of foodsSeed as any[]) {
      db.runSync(
        `INSERT INTO local_foods (id, name, brand, barcode, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, serving_g, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, brand = excluded.brand, barcode = excluded.barcode,
           per_100g_kcal = excluded.per_100g_kcal, per_100g_protein = excluded.per_100g_protein,
           per_100g_carb = excluded.per_100g_carb, per_100g_fat = excluded.per_100g_fat,
           serving_g = excluded.serving_g, source = excluded.source`,
        [
          f.id,
          f.name,
          f.brand || 'Generic',
          f.barcode || null,
          Number(f.per_100g_kcal),
          Number(f.per_100g_protein),
          Number(f.per_100g_carb),
          Number(f.per_100g_fat),
          Number(f.serving_g || 100),
          f.source || 'reference',
        ]
      );
    }
  });
  foodsSeeded = true;
}

/** Every word of the query must appear in the name or brand ("chicken cooked" finds "Chicken breast, cooked"). */
export function searchFoodsLocal(query: string): LocalFood[] {
  ensureFoodsSeeded();
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  const where = tokens.map(() => `(LOWER(name) LIKE ? OR LOWER(brand) LIKE ?)`).join(' AND ');
  const params: string[] = [];
  tokens.forEach((t) => params.push(`%${t}%`, `%${t}%`));
  const first = tokens[0] ?? '';
  return db.getAllSync<LocalFood>(
    `SELECT * FROM local_foods ${where ? `WHERE ${where}` : ''}
     ORDER BY (source = 'custom') DESC, (LOWER(name) LIKE ?) DESC, name ASC LIMIT 80`,
    [...params, `${first}%`]
  );
}

export interface CustomFoodInput {
  name: string;
  barcode?: string | null;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  serving_g?: number;
}

/** Saves a user-defined food so it can be searched, scanned and reused offline. Idempotent for identical entries. */
export function saveCustomFoodLocal(input: CustomFoodInput): LocalFood {
  ensureFoodsSeeded();
  const name = input.name.trim();
  const barcode = input.barcode ? input.barcode.replace(/\D/g, '') || null : null;
  const existing = db.getFirstSync<LocalFood>(
    `SELECT * FROM local_foods WHERE source = 'custom' AND LOWER(name) = ? AND per_100g_kcal = ? AND per_100g_protein = ?
       AND per_100g_carb = ? AND per_100g_fat = ? LIMIT 1`,
    [name.toLowerCase(), input.per_100g_kcal, input.per_100g_protein, input.per_100g_carb, input.per_100g_fat]
  );
  if (existing) {
    if (barcode && !existing.barcode) {
      db.runSync(`UPDATE local_foods SET barcode = ? WHERE id = ?`, [barcode, existing.id]);
      return { ...existing, barcode };
    }
    return existing;
  }
  const food: LocalFood = {
    id: makeId('custom'),
    name,
    brand: 'My foods',
    barcode,
    per_100g_kcal: input.per_100g_kcal,
    per_100g_protein: input.per_100g_protein,
    per_100g_carb: input.per_100g_carb,
    per_100g_fat: input.per_100g_fat,
    serving_g: Math.max(1, input.serving_g ?? 100),
    source: 'custom',
  };
  db.runSync(
    `INSERT INTO local_foods (id, name, brand, barcode, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, serving_g, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [food.id, food.name, food.brand, food.barcode, food.per_100g_kcal, food.per_100g_protein, food.per_100g_carb, food.per_100g_fat, food.serving_g, food.source]
  );
  return food;
}

/** Only user-created foods can be deleted; logged diary entries keep their own copy of the macros. */
export function deleteCustomFoodLocal(id: string) {
  ensureFoodsSeeded();
  db.runSync(`DELETE FROM local_foods WHERE id = ? AND source = 'custom'`, [id]);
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
  'the', 'with', 'and', 'some', 'of', 'a', 'an', 'plain', 'big', 'small', 'large', 'medium', 'cup', 'cups',
  'grams', 'gram', 'bowl', 'plate', 'piece', 'pieces', 'slice', 'slices', 'glass', 'glasses', 'serving', 'servings',
]);

/** "eggs" -> "egg", "tomatoes" -> "tomato", "bananas" -> "banana" (good enough for matching names). */
function stem(word: string): string {
  return word.length > 3 ? word.replace(/(?:es|s)$/, '') : word;
}

const HOUSEHOLD_MEASURE_GRAMS: Record<string, number> = {
  roti: 35,
  phulka: 35,
  chapati: 35,
  paratha: 60,
  naan: 90,
  idli: 40,
  dosa: 85,
  samosa: 80,
  katori: 150,
  plate: 250,
  ladle: 60,
  glass: 250,
  cup: 160,
  cups: 160,
  tbsp: 14,
  tablespoon: 14,
  tsp: 5,
  teaspoon: 5,
  slice: 30,
  slices: 30,
  bowl: 250,
  piece: 80,
  pieces: 80,
  serving: 100,
};

/**
 * Text-only, offline meal parser: splits "2 roti, 1 katori dal, 1 plate chicken biryani" into parts and
 * matches each to the local food DB + Food Library v2 (aliases, dishes & household measures).
 * Parts with no match are returned in `unmatched` instead of being silently mapped to a random food.
 */
export function analyzeMealTextOffline(query: string): OfflineSnapResult {
  ensureFoodsSeeded();
  const parts = query
    .split(/,|\band\b|\+|&|\n/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);

  const localFoods = db.getAllSync<LocalFood>(`SELECT * FROM local_foods`);
  const candidates: OfflineSnapCandidate[] = [];
  const unmatched: string[] = [];

  parts.forEach((part, idx) => {
    const lower = part.toLowerCase();
    const gramMatch = lower.match(/(\d+(?:\.\d+)?)\s*g(?:rams?)?\b/);
    const measureMatch = gramMatch
      ? null
      : lower.match(
          /^\s*(\d+(?:\.\d+)?)\s+(rotis?|phulkas?|chapatis?|parathas?|naans?|idlis?|dosas?|samosas?|katori|plate|ladle|glass|cups?|tbsp|tablespoon|tsp|teaspoon|slices?|bowl|pieces?|serving)\b/i
        );
    const countMatch =
      gramMatch || measureMatch ? null : lower.match(/^\s*(\d+(?:\.\d+)?)\s+(?!ml\b|kg\b|oz\b|g\b)[a-z]/);
    const words = lower
      .replace(
        /\d+(?:\.\d+)?\s*(?:g(?:rams?)?|ml|kg|oz|rotis?|phulkas?|chapatis?|parathas?|naans?|idlis?|dosas?|samosas?|katori|plate|ladle|glass|cups?|tbsp|tablespoon|tsp|teaspoon|slices?|bowl|pieces?|serving)?\b/g,
        ' '
      )
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2 && !SNAP_STOPWORDS.has(w))
      .map(stem);

    const searchWords =
      words.length > 0
        ? words
        : measureMatch
          ? [stem(measureMatch[2].toLowerCase())]
          : [];

    // Check pre-built dishes first when multi-word or dish-like (e.g. "chicken biryani")
    const dishMatches =
      searchWords.length >= 2
        ? listDishesV2Local(searchWords.join(' '), 5)
        : [];
    const exactDish = dishMatches.find((d) => {
      const hay = `${d.name} ${d.aliases}`.toLowerCase();
      return searchWords.every((w) => new RegExp(`(?:^|[^a-z])${w}`, 'i').test(hay));
    });

    if (exactDish) {
      let grams = exactDish.serving_g;
      let explicit = false;
      if (gramMatch) {
        grams = Math.min(2000, Math.max(10, Number(gramMatch[1])));
        explicit = true;
      } else if (measureMatch || countMatch) {
        const qty = Number((measureMatch || countMatch)![1]) || 1;
        grams = Math.min(2000, Math.max(10, Math.round(qty * exactDish.serving_g)));
        explicit = true;
      }
      candidates.push({
        id: makeId(`cand_${idx}`),
        ai_name: part,
        grams,
        confidence: explicit ? 0.85 : 0.65,
        confirmed: explicit,
        food: {
          id: exactDish.id,
          name: exactDish.name,
          brand: 'Estimated Dish',
          barcode: null,
          per_100g_kcal: exactDish.per_100g_kcal,
          per_100g_protein: exactDish.per_100g_protein,
          per_100g_carb: exactDish.per_100g_carb,
          per_100g_fat: exactDish.per_100g_fat,
          serving_g: exactDish.serving_g,
          source: exactDish.source,
        },
      });
      return;
    }

    const v2Matches: LocalFood[] =
      searchWords.length > 0
        ? searchFoodsV2Local(searchWords.join(' '), 12).map((f) => ({
            id: f.id,
            name: f.name,
            brand: f.brand,
            barcode: f.barcode,
            per_100g_kcal: f.per_100g_kcal,
            per_100g_protein: f.per_100g_protein,
            per_100g_carb: f.per_100g_carb,
            per_100g_fat: f.per_100g_fat,
            serving_g: f.serving_g,
            source: f.source,
          }))
        : [];

    const poolMap = new Map<string, LocalFood>();
    for (const f of v2Matches) poolMap.set(f.id, f);
    for (const f of localFoods) if (!poolMap.has(f.id)) poolMap.set(f.id, f);

    let best: LocalFood | null = v2Matches[0] ?? null;
    let bestScore = best ? searchWords.length : 0;
    for (const f of localFoods) {
      const name = f.name.toLowerCase();
      const score = searchWords.reduce(
        (acc, w) => acc + (new RegExp(`(?:^|[^a-z])${w}`, 'i').test(name) ? 2 : 0),
        0
      );
      if (score > bestScore) {
        best = f;
        bestScore = score;
      }
    }

    if (!best || bestScore === 0) {
      unmatched.push(part);
      return;
    }

    let grams = 120;
    let explicit = false;
    if (gramMatch) {
      grams = Math.min(2000, Math.max(10, Number(gramMatch[1])));
      explicit = true;
    } else if (measureMatch) {
      const qty = Number(measureMatch[1]) || 1;
      const unitKey = stem(measureMatch[2].toLowerCase());
      const srv = getFoodServingsLocal(best.id).find((s) => s.label.toLowerCase().includes(unitKey));
      const unitGrams = srv?.grams ?? HOUSEHOLD_MEASURE_GRAMS[unitKey] ?? best.serving_g ?? 100;
      grams = Math.min(2000, Math.max(10, Math.round(qty * unitGrams)));
      explicit = true;
    } else if (countMatch) {
      grams = Math.min(2000, Math.max(10, Math.round(Number(countMatch[1]) * (best.serving_g || 100))));
      explicit = true;
    }
    const confidence = explicit ? (gramMatch ? 0.92 : 0.82) : 0.62;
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
