import type { SqliteDbLike } from './sqlite-focus';

export type RegionPackId =
  | 'south_asian'
  | 'east_asian'
  | 'mediterranean'
  | 'middle_eastern'
  | 'latin_american'
  | 'us_western';

export interface RegionPackInfo {
  id: RegionPackId;
  label: string;
  description: string;
  enabled: boolean;
}

export const REGION_PACK_META: Array<{ id: RegionPackId; label: string; description: string }> = [
  { id: 'south_asian', label: 'South Asian', description: 'Lentils, basmati, flatbreads, paneer, spices (~340 foods)' },
  { id: 'east_asian', label: 'East Asian', description: 'Tofu, noodles, rice, edamame, seafood (~340 foods)' },
  { id: 'mediterranean', label: 'Mediterranean', description: 'Olive oil, feta, hummus, lamb, legumes (~340 foods)' },
  { id: 'middle_eastern', label: 'Middle Eastern', description: 'Tahini, bulgur, pita, dates, chickpeas (~340 foods)' },
  { id: 'latin_american', label: 'Latin American', description: 'Black beans, tortilla, plantain, avocado (~340 foods)' },
  { id: 'us_western', label: 'US / Western', description: 'Oats, poultry, dairy, breads, berries (~340 foods)' },
];

export interface FoodServingMeasure {
  id: string;
  food_id: string;
  label: string;
  grams: number;
}

export interface FoodV2Item {
  id: string;
  name: string;
  brand: string;
  barcode: string | null;
  pack_id: string;
  category: string;
  aliases: string;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  serving_g: number;
  source: string;
  source_id: string;
  confidence: string;
  is_favorite?: boolean;
  has_override?: boolean;
}

export interface DishV2Item {
  id: string;
  name: string;
  pack_id: string;
  aliases: string;
  total_grams: number;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  serving_g: number;
  is_estimate: boolean;
  source: string;
  ingredients: Array<{ food_id: string; food_name: string; grams: number }>;
}

export interface UserMealRecord {
  id: string;
  name: string;
  total_grams: number;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  created_at: string;
  ingredients: Array<{
    id: string;
    food_id: string | null;
    food_name: string;
    grams: number;
    per_100g_kcal: number;
    per_100g_protein: number;
    per_100g_carb: number;
    per_100g_fat: number;
  }>;
}

let userDbOverride: SqliteDbLike | null = null;
let libDbOverride: SqliteDbLike | null = null;
let defaultUserDb: SqliteDbLike | null = null;
let defaultLibDb: SqliteDbLike | null = null;
let userV2Initialized = false;
let libAssetPrepared = false;
let ftsAvailable: boolean | null = null;

export function setFoodV2DbsForTest(userDb: SqliteDbLike | null, libDb: SqliteDbLike | null) {
  userDbOverride = userDb;
  libDbOverride = libDb;
  userV2Initialized = false;
  libAssetPrepared = libDb !== null;
  ftsAvailable = null;
}

function getUserDb(): SqliteDbLike {
  if (userDbOverride) return userDbOverride;
  if (!defaultUserDb) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SQLite = require('expo-sqlite') as typeof import('expo-sqlite');
    defaultUserDb = SQLite.openDatabaseSync('pulselife.db') as unknown as SqliteDbLike;
  }
  return defaultUserDb;
}

function getLibDb(): SqliteDbLike | null {
  if (libDbOverride) return libDbOverride;
  if (defaultLibDb) return defaultLibDb;
  if (!libAssetPrepared) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SQLite = require('expo-sqlite') as typeof import('expo-sqlite');
    defaultLibDb = SQLite.openDatabaseSync('food-library.db') as unknown as SqliteDbLike;
    return defaultLibDb;
  } catch {
    return null;
  }
}

/**
 * Copies the bundled food-library.db asset into Expo SQLite's directory on first launch.
 * Safe to call repeatedly; no-ops in Node tests or if already prepared.
 */
export async function initFoodLibraryAsset(): Promise<boolean> {
  if (libAssetPrepared) return true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Asset } = require('expo-asset') as typeof import('expo-asset');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system/legacy') as typeof import('expo-file-system/legacy');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const asset = Asset.fromModule(require('../assets/food-library.db'));
    await asset.downloadAsync();
    if (!asset.localUri) return false;

    const sqliteDir = `${FileSystem.documentDirectory}SQLite`;
    const dirInfo = await FileSystem.getInfoAsync(sqliteDir);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(sqliteDir, { intermediates: true });
    }
    const targetPath = `${sqliteDir}/food-library.db`;
    const targetInfo = await FileSystem.getInfoAsync(targetPath);
    if (!targetInfo.exists) {
      await FileSystem.copyAsync({ from: asset.localUri, to: targetPath });
    }
    libAssetPrepared = true;
    // Build FTS5 table lazily inside Expo SQLite if supported
    const lib = getLibDb();
    if (lib) {
      try {
        const hasFts = lib.getFirstSync<{ name: string }>(
          `SELECT name FROM sqlite_master WHERE type='table' AND name='foods_fts'`
        );
        if (!hasFts) {
          lib.execSync(`
            CREATE VIRTUAL TABLE IF NOT EXISTS foods_fts USING fts5(id UNINDEXED, name, aliases, category, pack_id UNINDEXED);
            INSERT INTO foods_fts (id, name, aliases, category, pack_id)
            SELECT id, name, aliases, category, pack_id FROM foods;
          `);
        }
        ftsAvailable = true;
      } catch {
        ftsAvailable = false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function ensureFoodV2UserSchema() {
  if (userV2Initialized) return;
  const db = getUserDb();
  db.execSync(`
    CREATE TABLE IF NOT EXISTS food_packs_enabled (
      pack_id TEXT PRIMARY KEY NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS food_favorites (
      food_id TEXT PRIMARY KEY NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS food_recents (
      food_id TEXT PRIMARY KEY NOT NULL,
      last_used_at TEXT NOT NULL,
      use_count INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS food_overrides (
      food_id TEXT PRIMARY KEY NOT NULL,
      per_100g_kcal REAL NOT NULL,
      per_100g_protein REAL NOT NULL,
      per_100g_carb REAL NOT NULL,
      per_100g_fat REAL NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_meals (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      total_grams REAL NOT NULL,
      per_100g_kcal REAL NOT NULL,
      per_100g_protein REAL NOT NULL,
      per_100g_carb REAL NOT NULL,
      per_100g_fat REAL NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_meal_ingredients (
      id TEXT PRIMARY KEY NOT NULL,
      meal_id TEXT NOT NULL,
      food_id TEXT,
      food_name TEXT NOT NULL,
      grams REAL NOT NULL,
      per_100g_kcal REAL NOT NULL,
      per_100g_protein REAL NOT NULL,
      per_100g_carb REAL NOT NULL,
      per_100g_fat REAL NOT NULL
    );
  `);

  // Default: enable South Asian & US/Western packs out of the box; others selectable at onboarding/settings
  for (const meta of REGION_PACK_META) {
    db.runSync(
      `INSERT OR IGNORE INTO food_packs_enabled (pack_id, enabled) VALUES (?, ?)`,
      [meta.id, meta.id === 'us_western' || meta.id === 'south_asian' ? 1 : 0]
    );
  }
  userV2Initialized = true;
}

// ── Region Packs ──

export function listRegionPacksLocal(): RegionPackInfo[] {
  ensureFoodV2UserSchema();
  const db = getUserDb();
  const rows = db.getAllSync<{ pack_id: string; enabled: number }>(`SELECT * FROM food_packs_enabled`);
  const map = new Map(rows.map((r) => [r.pack_id, r.enabled === 1]));
  return REGION_PACK_META.map((m) => ({
    ...m,
    enabled: map.get(m.id) ?? false,
  }));
}

export function setRegionPackEnabledLocal(packId: RegionPackId, enabled: boolean): RegionPackInfo[] {
  ensureFoodV2UserSchema();
  const db = getUserDb();
  db.runSync(
    `INSERT OR REPLACE INTO food_packs_enabled (pack_id, enabled) VALUES (?, ?)`,
    [packId, enabled ? 1 : 0]
  );
  return listRegionPacksLocal();
}

function getEnabledPackList(): string[] {
  ensureFoodV2UserSchema();
  const packs = listRegionPacksLocal().filter((p) => p.enabled).map((p) => p.id);
  return ['core', ...packs];
}

// ── Overrides, Favorites, Recents ──

function getOverrideMap(): Map<string, { kcal: number; protein: number; carb: number; fat: number }> {
  ensureFoodV2UserSchema();
  const rows = getUserDb().getAllSync<{
    food_id: string;
    per_100g_kcal: number;
    per_100g_protein: number;
    per_100g_carb: number;
    per_100g_fat: number;
  }>(`SELECT * FROM food_overrides`);
  return new Map(
    rows.map((r) => [
      r.food_id,
      {
        kcal: r.per_100g_kcal,
        protein: r.per_100g_protein,
        carb: r.per_100g_carb,
        fat: r.per_100g_fat,
      },
    ])
  );
}

function getFavoriteSet(): Set<string> {
  ensureFoodV2UserSchema();
  const rows = getUserDb().getAllSync<{ food_id: string }>(`SELECT food_id FROM food_favorites`);
  return new Set(rows.map((r) => r.food_id));
}

function applyDecorations(
  items: FoodV2Item[],
  overrides: Map<string, { kcal: number; protein: number; carb: number; fat: number }>,
  favs: Set<string>
): FoodV2Item[] {
  return items.map((item) => {
    const ov = overrides.get(item.id);
    return {
      ...item,
      per_100g_kcal: ov ? ov.kcal : item.per_100g_kcal,
      per_100g_protein: ov ? ov.protein : item.per_100g_protein,
      per_100g_carb: ov ? ov.carb : item.per_100g_carb,
      per_100g_fat: ov ? ov.fat : item.per_100g_fat,
      has_override: Boolean(ov),
      is_favorite: favs.has(item.id),
    };
  });
}

export function toggleFavoriteFoodLocal(foodId: string): boolean {
  ensureFoodV2UserSchema();
  const db = getUserDb();
  const existing = db.getFirstSync<{ food_id: string }>(
    `SELECT food_id FROM food_favorites WHERE food_id = ?`,
    [foodId]
  );
  if (existing) {
    db.runSync(`DELETE FROM food_favorites WHERE food_id = ?`, [foodId]);
    return false;
  }
  db.runSync(`INSERT INTO food_favorites (food_id, created_at) VALUES (?, ?)`, [
    foodId,
    new Date().toISOString(),
  ]);
  return true;
}

export function recordRecentFoodLocal(foodId: string): void {
  ensureFoodV2UserSchema();
  const db = getUserDb();
  db.runSync(
    `INSERT INTO food_recents (food_id, last_used_at, use_count)
     VALUES (?, ?, 1)
     ON CONFLICT(food_id) DO UPDATE SET last_used_at = excluded.last_used_at, use_count = food_recents.use_count + 1`,
    [foodId, new Date().toISOString()]
  );
}

export function saveFoodOverrideLocal(
  foodId: string,
  macros: { kcal: number; protein: number; carb: number; fat: number }
): void {
  ensureFoodV2UserSchema();
  getUserDb().runSync(
    `INSERT OR REPLACE INTO food_overrides (food_id, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [foodId, macros.kcal, macros.protein, macros.carb, macros.fat, new Date().toISOString()]
  );
}

// ── Household Measures ──

export function getFoodServingsLocal(foodId: string): FoodServingMeasure[] {
  const lib = getLibDb();
  if (!lib) return [];
  try {
    return lib.getAllSync<FoodServingMeasure>(
      `SELECT id, food_id, label, grams FROM servings WHERE food_id = ?`,
      [foodId]
    );
  } catch {
    return [];
  }
}

// ── Fuzzy / Typo-tolerant scoring helper ──

function levenshtein1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let diffs = 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  return diffs + (a.length - i) + (b.length - j) <= 1;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWordPrefix(haystack: string, token: string): boolean {
  const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(token)}`, 'i');
  return re.test(haystack);
}

function scoreFoodMatch(item: FoodV2Item, tokens: string[]): number {
  if (tokens.length === 0) return 1;
  const name = item.name.toLowerCase();
  const aliases = (item.aliases || '').toLowerCase();
  let score = 0;
  for (const t of tokens) {
    const exactWordRe = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(t)}(?:$|[^a-z0-9])`, 'i');
    const prefixRe = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(t)}`, 'i');
    if (exactWordRe.test(aliases)) score += 6;
    else if (prefixRe.test(aliases)) score += 4;
    if (exactWordRe.test(name)) score += 5;
    else if (prefixRe.test(name)) score += 3;
  }
  if (item.source === 'custom') score += 2;
  return score;
}

export function searchFoodsV2Local(query: string, limit = 40, categoryFilter?: string): FoodV2Item[] {
  ensureFoodV2UserSchema();
  const q = query.trim().toLowerCase();
  const tokens = q.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  const enabledPacks = getEnabledPackList();
  const overrides = getOverrideMap();
  const favs = getFavoriteSet();
  const userDb = getUserDb();
  const libDb = getLibDb();

  const results: FoodV2Item[] = [];
  const seenIds = new Set<string>();

  // 1. User's custom & seed foods from local_foods
  try {
    const localRows = userDb.getAllSync<{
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
    }>(`SELECT * FROM local_foods`);

    for (const r of localRows) {
      const hay = `${r.name} ${r.brand}`.toLowerCase();
      if (tokens.length === 0 || tokens.every((t) => matchesWordPrefix(hay, t))) {
        seenIds.add(r.id);
        results.push({
          ...r,
          pack_id: 'core',
          category: r.source === 'custom' ? 'Custom' : 'Local',
          aliases: '',
          source_id: r.id,
          confidence: r.source === 'custom' ? 'custom' : 'curated',
        });
      }
    }
  } catch {
    // ignore if local_foods not created yet in isolated unit test
  }

  // 2. Food Library v2 (FTS5 prefix first, then indexed LIKE + word-boundary filter + typo tolerance)
  if (libDb) {
    const placeholders = enabledPacks.map(() => '?').join(', ');
    let libRows: FoodV2Item[] = [];

    if (tokens.length > 0 && ftsAvailable !== false) {
      try {
        const ftsQuery = tokens.map((t) => `${t}*`).join(' AND ');
        libRows = libDb.getAllSync<FoodV2Item>(
          `SELECT f.* FROM foods f
           JOIN foods_fts fts ON f.id = fts.id
           WHERE foods_fts MATCH ? AND f.pack_id IN (${placeholders})
           LIMIT ?`,
          [ftsQuery, ...enabledPacks, limit * 3]
        );
        ftsAvailable = true;
      } catch {
        ftsAvailable = false;
      }
    }

    if (libRows.length === 0) {
      if (tokens.length === 0) {
        libRows = libDb.getAllSync<FoodV2Item>(
          `SELECT * FROM foods WHERE pack_id IN (${placeholders}) LIMIT ?`,
          [...enabledPacks, limit]
        );
      } else {
        const likeClauses = tokens.map(() => `(LOWER(name) LIKE ? OR LOWER(aliases) LIKE ?)`).join(' AND ');
        const likeParams = tokens.flatMap((t) => [`%${t}%`, `%${t}%`]);
        const rawRows = libDb.getAllSync<FoodV2Item>(
          `SELECT * FROM foods WHERE pack_id IN (${placeholders}) AND ${likeClauses} LIMIT ?`,
          [...enabledPacks, ...likeParams, limit * 4]
        );
        // Word-boundary / prefix filter: never match "roti" inside "rotisserie".
        libRows = rawRows.filter((c) => {
          const hay = `${c.name} ${c.aliases}`;
          return tokens.every((t) => matchesWordPrefix(hay, t));
        });

        // Typo-tolerant fallback if word-boundary match returned < 5 results
        if (libRows.length < 5 && tokens[0].length >= 4) {
          const candidates = libDb.getAllSync<FoodV2Item>(
            `SELECT * FROM foods WHERE pack_id IN (${placeholders}) AND LOWER(name) LIKE ? LIMIT 120`,
            [...enabledPacks, `${tokens[0].slice(0, 2)}%`]
          );
          for (const c of candidates) {
            const words = `${c.name} ${c.aliases}`.toLowerCase().split(/[^a-z0-9]+/);
            const matched = tokens.every((t) =>
              words.some((w) => matchesWordPrefix(w, t) || levenshtein1(t, w))
            );
            if (matched && !libRows.some((x) => x.id === c.id)) {
              libRows.push(c);
            }
            if (libRows.length >= limit) break;
          }
        }
      }
    }

    for (const r of libRows) {
      if (!seenIds.has(r.id)) {
        seenIds.add(r.id);
        results.push(r);
      }
    }
  }

  const filtered =
    categoryFilter && categoryFilter !== 'All'
      ? results.filter((r) => r.category.toLowerCase() === categoryFilter.toLowerCase())
      : results;

  const ranked =
    tokens.length > 0
      ? filtered.sort((a, b) => scoreFoodMatch(b, tokens) - scoreFoodMatch(a, tokens))
      : filtered;

  return applyDecorations(ranked.slice(0, limit), overrides, favs);
}

export function getFoodByIdV2Local(foodId: string): FoodV2Item | null {
  ensureFoodV2UserSchema();
  const overrides = getOverrideMap();
  const favs = getFavoriteSet();
  const userDb = getUserDb();
  const libDb = getLibDb();

  try {
    const local = userDb.getFirstSync<FoodV2Item>(
      `SELECT id, name, brand, barcode, 'core' AS pack_id, 'Local' AS category, '' AS aliases,
              per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, serving_g, source, id AS source_id, 'curated' AS confidence
       FROM local_foods WHERE id = ?`,
      [foodId]
    );
    if (local) return applyDecorations([local], overrides, favs)[0];
  } catch {
    // ignore
  }

  if (libDb) {
    const lib = libDb.getFirstSync<FoodV2Item>(`SELECT * FROM foods WHERE id = ?`, [foodId]);
    if (lib) return applyDecorations([lib], overrides, favs)[0];
  }
  return null;
}

export function listFavoriteFoodsV2Local(): FoodV2Item[] {
  ensureFoodV2UserSchema();
  const rows = getUserDb().getAllSync<{ food_id: string }>(
    `SELECT food_id FROM food_favorites ORDER BY created_at DESC`
  );
  return rows.map((r) => getFoodByIdV2Local(r.food_id)).filter((x): x is FoodV2Item => x !== null);
}

export function listRecentFoodsV2Local(limit = 25): FoodV2Item[] {
  ensureFoodV2UserSchema();
  const rows = getUserDb().getAllSync<{ food_id: string }>(
    `SELECT food_id FROM food_recents ORDER BY last_used_at DESC LIMIT ?`,
    [limit]
  );
  return rows.map((r) => getFoodByIdV2Local(r.food_id)).filter((x): x is FoodV2Item => x !== null);
}

// ── Dishes (pre-built ingredient-computed meals, is_estimate=1) ──

export function listDishesV2Local(query = '', limit = 50): DishV2Item[] {
  const libDb = getLibDb();
  if (!libDb) return [];
  const enabledPacks = getEnabledPackList();
  const placeholders = enabledPacks.map(() => '?').join(', ');
  const q = query.trim().toLowerCase();

  const rows = q
    ? libDb.getAllSync<Omit<DishV2Item, 'is_estimate' | 'ingredients'> & { is_estimate: number }>(
        `SELECT * FROM dishes WHERE pack_id IN (${placeholders}) AND (LOWER(name) LIKE ? OR LOWER(aliases) LIKE ?) LIMIT ?`,
        [...enabledPacks, `%${q}%`, `%${q}%`, limit]
      )
    : libDb.getAllSync<Omit<DishV2Item, 'is_estimate' | 'ingredients'> & { is_estimate: number }>(
        `SELECT * FROM dishes WHERE pack_id IN (${placeholders}) LIMIT ?`,
        [...enabledPacks, limit]
      );

  return rows.map((d) => ({
    ...d,
    is_estimate: d.is_estimate === 1,
    ingredients: libDb.getAllSync<{ food_id: string; food_name: string; grams: number }>(
      `SELECT food_id, food_name, grams FROM dish_ingredients WHERE dish_id = ?`,
      [d.id]
    ),
  }));
}

// ── My Meals (user-saved recipes) ──

export function saveUserMealLocal(input: {
  name: string;
  items: Array<{
    food_id: string | null;
    name: string;
    grams: number;
    per_100g_kcal: number;
    per_100g_protein: number;
    per_100g_carb: number;
    per_100g_fat: number;
  }>;
}): UserMealRecord | null {
  ensureFoodV2UserSchema();
  if (input.items.length === 0) return null;
  const db = getUserDb();
  const id = `meal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = new Date().toISOString();

  const totalGrams = Math.max(1, input.items.reduce((a, b) => a + b.grams, 0));
  const totKcal = input.items.reduce((a, b) => a + (b.per_100g_kcal * b.grams) / 100, 0);
  const totP = input.items.reduce((a, b) => a + (b.per_100g_protein * b.grams) / 100, 0);
  const totC = input.items.reduce((a, b) => a + (b.per_100g_carb * b.grams) / 100, 0);
  const totF = input.items.reduce((a, b) => a + (b.per_100g_fat * b.grams) / 100, 0);

  const p100K = Math.round((totKcal / totalGrams) * 1000) / 10;
  const p100P = Math.round((totP / totalGrams) * 1000) / 10;
  const p100C = Math.round((totC / totalGrams) * 1000) / 10;
  const p100F = Math.round((totF / totalGrams) * 1000) / 10;

  db.runSync(
    `INSERT INTO user_meals (id, name, total_grams, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.name.trim(), totalGrams, p100K, p100P, p100C, p100F, createdAt]
  );

  const ingredients = input.items.map((it, idx) => {
    const ingId = `${id}_ing_${idx}`;
    db.runSync(
      `INSERT INTO user_meal_ingredients (id, meal_id, food_id, food_name, grams, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [ingId, id, it.food_id, it.name, it.grams, it.per_100g_kcal, it.per_100g_protein, it.per_100g_carb, it.per_100g_fat]
    );
    return {
      id: ingId,
      food_id: it.food_id,
      food_name: it.name,
      grams: it.grams,
      per_100g_kcal: it.per_100g_kcal,
      per_100g_protein: it.per_100g_protein,
      per_100g_carb: it.per_100g_carb,
      per_100g_fat: it.per_100g_fat,
    };
  });

  return {
    id,
    name: input.name.trim(),
    total_grams: totalGrams,
    per_100g_kcal: p100K,
    per_100g_protein: p100P,
    per_100g_carb: p100C,
    per_100g_fat: p100F,
    created_at: createdAt,
    ingredients,
  };
}

export function listUserMealsLocal(): UserMealRecord[] {
  ensureFoodV2UserSchema();
  const db = getUserDb();
  const rows = db.getAllSync<Omit<UserMealRecord, 'ingredients'>>(
    `SELECT * FROM user_meals ORDER BY created_at DESC`
  );
  return rows.map((m) => ({
    ...m,
    ingredients: db.getAllSync<UserMealRecord['ingredients'][number]>(
      `SELECT id, food_id, food_name, grams, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat
       FROM user_meal_ingredients WHERE meal_id = ?`,
      [m.id]
    ),
  }));
}

export function deleteUserMealLocal(mealId: string): void {
  ensureFoodV2UserSchema();
  const db = getUserDb();
  db.runSync(`DELETE FROM user_meal_ingredients WHERE meal_id = ?`, [mealId]);
  db.runSync(`DELETE FROM user_meals WHERE id = ?`, [mealId]);
}

export function copyMealsBetweenDatesLocal(
  fromDateStr: string,
  toDateStr: string,
  slotFilter?: string
): number {
  const db = getUserDb();
  const rows = slotFilter
    ? db.getAllSync<{
        slot: string;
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
      }>(`SELECT * FROM local_meal_items WHERE date_str = ? AND slot = ?`, [fromDateStr, slotFilter])
    : db.getAllSync<{
        slot: string;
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
      }>(`SELECT * FROM local_meal_items WHERE date_str = ?`, [fromDateStr]);

  let copied = 0;
  for (const r of rows) {
    const newId = `meal_cp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    db.runSync(
      `INSERT INTO local_meal_items
       (id, date_str, slot, food_id, name, grams, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, kcal, protein_g, carb_g, fat_g)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId,
        toDateStr,
        r.slot,
        r.food_id,
        r.name,
        r.grams,
        r.per_100g_kcal,
        r.per_100g_protein,
        r.per_100g_carb,
        r.per_100g_fat,
        r.kcal,
        r.protein_g,
        r.carb_g,
        r.fat_g,
      ]
    );
    copied += 1;
  }
  return copied;
}
