import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LIB_DB_PATH = path.resolve(__dirname, '../assets/food-library.db');
const require = createRequire(import.meta.url);

const {
  copyMealsBetweenDatesLocal,
  ensureFoodV2UserSchema,
  getFoodByIdV2Local,
  getFoodServingsLocal,
  listDishesV2Local,
  listFavoriteFoodsV2Local,
  listRecentFoodsV2Local,
  listRegionPacksLocal,
  listUserMealsLocal,
  recordRecentFoodLocal,
  saveFoodOverrideLocal,
  saveUserMealLocal,
  searchFoodsV2Local,
  setFoodV2DbsForTest,
  setRegionPackEnabledLocal,
  toggleFavoriteFoodLocal,
} = require('../lib/sqlite-food-v2.ts');

function wrapDb(raw) {
  return {
    execSync(sql) {
      raw.exec(sql);
    },
    runSync(sql, params = []) {
      return raw.prepare(sql).run(...params);
    },
    getFirstSync(sql, params = []) {
      return raw.prepare(sql).get(...params) ?? null;
    },
    getAllSync(sql, params = []) {
      return raw.prepare(sql).all(...params);
    },
  };
}

test('Food Library v2 search, aliases, typo tolerance, servings, and region packs', () => {
  const userRaw = new DatabaseSync(':memory:');
  userRaw.exec(`
    CREATE TABLE local_foods (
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
    CREATE TABLE local_meal_items (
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
      fat_g REAL NOT NULL
    );
    INSERT INTO local_foods VALUES ('custom_1', 'My Protein Shake', 'Custom', '999888', 120, 24, 3, 1, 300, 'custom');
  `);

  const libRaw = new DatabaseSync(LIB_DB_PATH, { readOnly: true });
  setFoodV2DbsForTest(wrapDb(userRaw), wrapDb(libRaw));
  ensureFoodV2UserSchema();

  // Custom food always appears in search
  const customHits = searchFoodsV2Local('Protein Shake');
  assert.ok(customHits.some((f) => f.id === 'custom_1'));

  // Enable South Asian pack and search by alias ("roti" / "dal")
  setRegionPackEnabledLocal('south_asian', true);
  assert.ok(listRegionPacksLocal().find((p) => p.id === 'south_asian').enabled);

  const dalHits = searchFoodsV2Local('dal');
  assert.ok(dalHits.length > 0, 'alias "dal" should match lentils in Food Library v2');

  // Typo tolerance ("chiken" -> chicken)
  const typoHits = searchFoodsV2Local('chiken');
  assert.ok(typoHits.length > 0, 'typo-tolerant search should still find chicken');

  // Household servings exist for USDA foods
  const firstWithServing = searchFoodsV2Local('egg').find((f) => f.source === 'usda_fdc');
  assert.ok(firstWithServing);
  const servings = getFoodServingsLocal(firstWithServing.id);
  assert.ok(Array.isArray(servings));

  // Dishes are marked is_estimate = true and include ingredients
  const dishes = listDishesV2Local('Dal');
  assert.ok(dishes.length > 0);
  assert.equal(dishes[0].is_estimate, true);
  assert.ok(dishes[0].ingredients.length > 0);
});

test('Favorites, recents, local overrides, My Meals, and copy between dates', () => {
  const userRaw = new DatabaseSync(':memory:');
  userRaw.exec(`
    CREATE TABLE local_foods (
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
    CREATE TABLE local_meal_items (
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
      fat_g REAL NOT NULL
    );
  `);
  const libRaw = new DatabaseSync(LIB_DB_PATH, { readOnly: true });
  setFoodV2DbsForTest(wrapDb(userRaw), wrapDb(libRaw));
  ensureFoodV2UserSchema();

  const sample = searchFoodsV2Local('oats')[0];
  assert.ok(sample);

  assert.equal(toggleFavoriteFoodLocal(sample.id), true);
  assert.equal(listFavoriteFoodsV2Local().length, 1);

  recordRecentFoodLocal(sample.id);
  assert.equal(listRecentFoodsV2Local().length, 1);

  saveFoodOverrideLocal(sample.id, { kcal: 390, protein: 14, carb: 68, fat: 7 });
  const overridden = getFoodByIdV2Local(sample.id);
  assert.equal(overridden.per_100g_kcal, 390);
  assert.equal(overridden.has_override, true);

  const savedMeal = saveUserMealLocal({
    name: 'Morning Oats',
    items: [{
      food_id: sample.id,
      name: sample.name,
      grams: 80,
      per_100g_kcal: 390,
      per_100g_protein: 14,
      per_100g_carb: 68,
      per_100g_fat: 7,
    }],
  });
  assert.ok(savedMeal);
  assert.equal(listUserMealsLocal().length, 1);

  userRaw.prepare(
    `INSERT INTO local_meal_items VALUES ('m1', '2026-12-12', 'breakfast', ?, ?, 80, 390, 14, 68, 7, 312, 11.2, 54.4, 5.6)`
  ).run(sample.id, sample.name);

  const copied = copyMealsBetweenDatesLocal('2026-12-12', '2026-12-13', 'breakfast');
  assert.equal(copied, 1);

  // Removing or changing the source food must NOT alter existing diary history (macros are stored on the row)
  userRaw.prepare(`DELETE FROM local_foods WHERE id = ?`).run(sample.id);
  const row = userRaw.prepare(`SELECT kcal, protein_g FROM local_meal_items WHERE date_str = '2026-12-13'`).get();
  assert.equal(row.kcal, 312);
  assert.equal(row.protein_g, 11.2);
});

test('Phase 0 audit: word-boundary aliases, no rotisserie/candy pollution, and 5 dishes within range', () => {
  const userRaw = new DatabaseSync(':memory:');
  userRaw.exec(`
    CREATE TABLE local_foods (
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
  `);
  const libRaw = new DatabaseSync(LIB_DB_PATH, { readOnly: true });
  setFoodV2DbsForTest(wrapDb(userRaw), wrapDb(libRaw));
  ensureFoodV2UserSchema();
  setRegionPackEnabledLocal('south_asian', true);

  // "roti" must not return rotisserie items
  const rotiHits = searchFoodsV2Local('roti');
  assert.ok(rotiHits.length > 0, 'roti should match flatbread items');
  assert.ok(
    rotiHits.every((f) => !/rotisserie/i.test(f.name)),
    'roti search must not return rotisserie items'
  );

  // "dal" returns lentil/dal items first
  const dalHits = searchFoodsV2Local('dal');
  assert.ok(dalHits.length > 0);
  assert.match(dalHits[0].name, /lentil|pigeon pea|mung|mungo|chickpea|kidney bean/i);

  // "curd" / "dahi" must not return candy coating
  for (const term of ['curd', 'dahi']) {
    const hits = searchFoodsV2Local(term);
    assert.ok(hits.every((f) => !/candies|confectioner/i.test(f.name)));
  }

  // No suffix-padded dishes
  const allDishes = libRaw.prepare(`SELECT * FROM dishes`).all();
  assert.ok(allDishes.length >= 120);
  assert.ok(allDishes.every((d) => !/Family Style|Lunch Box|Post-Workout/i.test(d.name)));

  // Five audited dishes are all within plausible calorie ranges
  const expectedRanges = {
    'Spiced Chickpea Curry & Basmati Rice': [360, 620],
    'Curd Rice Bowl': [260, 460],
    'Paneer & Spinach (Palak Paneer)': [260, 460],
    'Egg Bhurji & Roti': [280, 480],
    'Dal & Roti Plate': [300, 500],
  };
  for (const [name, [minK, maxK]] of Object.entries(expectedRanges)) {
    const d = allDishes.find((x) => x.name === name);
    assert.ok(d, `Missing dish: ${name}`);
    const kcal = Math.round((d.per_100g_kcal * d.serving_g) / 100);
    assert.ok(kcal >= minK && kcal <= maxK, `${name} kcal=${kcal} outside [${minK}, ${maxK}]`);
  }
});

test('Phase 1 Indian foods: aliases (dal, dahi, chawal, paneer, soya), category filter, and 120+ dishes', () => {
  const userRaw = new DatabaseSync(':memory:');
  userRaw.exec(`
    CREATE TABLE local_foods (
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
  `);
  const libRaw = new DatabaseSync(LIB_DB_PATH, { readOnly: true });
  setFoodV2DbsForTest(wrapDb(userRaw), wrapDb(libRaw));
  ensureFoodV2UserSchema();

  for (const term of ['dal', 'dahi', 'chawal', 'paneer', 'soya']) {
    const hits = searchFoodsV2Local(term);
    assert.ok(hits.length > 0, `Expected results for alias "${term}"`);
  }

  const paneerHits = searchFoodsV2Local('paneer');
  assert.equal(paneerHits[0].id, 'ind_paneer_raw');
  assert.equal(paneerHits[0].per_100g_kcal, 321);

  const dalCat = searchFoodsV2Local('', 20, 'Dal');
  assert.ok(dalCat.length > 0 && dalCat.every((f) => f.category === 'Dal'));

  const allDishes = libRaw.prepare(`SELECT * FROM dishes`).all();
  assert.ok(allDishes.length >= 120, `Expected >= 120 distinct dishes, got ${allDishes.length}`);
});
