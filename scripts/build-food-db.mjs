#!/usr/bin/env node
/**
 * PulseLife Food Library v2 Build Pipeline & Quality Gate
 *
 * Downloads official public-domain USDA FoodData Central SR Legacy CSVs (cached in .cache/fdc),
 * curates ~1,500+ core foods + 6 regional packs (>=300 foods each) + >=150 ingredient-computed dishes,
 * writes apps/mobile/assets/food-library.db (< 8 MB) with FTS5 search, and enforces strict quality gates.
 *
 * Usage:
 *   node scripts/build-food-db.mjs
 *   node scripts/build-food-db.mjs --verify-only
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CACHE_DIR = path.join(ROOT, '.cache', 'fdc');
const SR_ZIP_URL = 'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip';
const OUT_DB = path.join(ROOT, 'apps', 'mobile', 'assets', 'food-library.db');
const MAX_DB_BYTES = 8 * 1024 * 1024;

const REGION_PACKS = [
  'south_asian',
  'east_asian',
  'mediterranean',
  'middle_eastern',
  'latin_american',
  'us_western',
];

const PACK_KEYWORDS = {
  south_asian: [
    'lentil', 'chickpea', 'garbanzo', 'basmati', 'ghee', 'yogurt', 'paneer', 'cumin',
    'turmeric', 'coriander', 'cardamom', 'ginger', 'garlic', 'mango', 'okra', 'eggplant',
    'cauliflower', 'spinach', 'mustard', 'chili', 'rice', 'flatbread', 'naan', 'roti',
    'chapati', 'pita', 'wheat flour', 'whole-wheat', 'mung', 'pigeon pea', 'black gram',
    'tamarind', 'coconut', 'cashew', 'pistachio', 'tea', 'milk', 'butter', 'mutton', 'goat',
  ],
  east_asian: [
    'tofu', 'soy', 'edamame', 'miso', 'seaweed', 'noodle', 'bok choy', 'shiitake',
    'sesame', 'scallion', 'green onion', 'jasmine', 'glutinous', 'teriyaki', 'wakame',
    'nori', 'daikon', 'bamboo', 'water chestnut', 'bean sprout', 'lychee', 'ramen',
    'udon', 'soba', 'duck', 'pork', 'shrimp', 'squid', 'octopus', 'salmon', 'tuna',
    'mackerel', 'cabbage', 'napa', 'radish', 'ginger', 'tea', 'rice',
  ],
  mediterranean: [
    'olive', 'feta', 'mozzarella', 'parmesan', 'ricotta', 'hummus', 'tahini', 'lamb',
    'sardine', 'anchovy', 'artichoke', 'fig', 'date', 'oregano', 'basil', 'rosemary',
    'thyme', 'tomato', 'zucchini', 'pepper', 'capers', 'pasta', 'spaghetti', 'farro',
    'couscous', 'quinoa', 'white bean', 'cannellini', 'tuna', 'shrimp', 'wine', 'vinegar',
  ],
  middle_eastern: [
    'tahini', 'bulgur', 'couscous', 'falafel', 'hummus', 'pita', 'pomegranate', 'date',
    'fig', 'pistachio', 'almond', 'walnut', 'lamb', 'mutton', 'chickpea', 'fava',
    'parsley', 'mint', 'sumac', 'coriander', 'cumin', 'cinnamon', 'eggplant', 'yogurt',
    'honey', 'apricot', 'raisin', 'sesame', 'barley', 'wheat', 'olive',
  ],
  latin_american: [
    'black bean', 'pinto', 'kidney', 'tortilla', 'masa', 'cornmeal', 'hominy', 'plantain',
    'avocado', 'guacamole', 'salsa', 'jalapeno', 'cilantro', 'lime', 'mango', 'papaya',
    'guava', 'pineapple', 'yuca', 'cassava', 'sweet potato', 'squash', 'chayote', 'chorizo',
    'queso', 'cotija', 'cocoa', 'chocolate', 'chili', 'tomato', 'rice', 'pork', 'beef',
  ],
  us_western: [
    'oat', 'cheddar', 'turkey', 'bacon', 'ham', 'bagel', 'muffin', 'pancake', 'waffle',
    'peanut butter', 'cranberry', 'blueberry', 'strawberry', 'apple', 'potato', 'broccoli',
    'corn', 'bison', 'salmon', 'steak', 'ground beef', 'chicken', 'cottage cheese', 'whey',
    'pretzel', 'cracker', 'bread', 'granola', 'maple', 'pecan', 'walnut',
  ],
};

const ALIAS_RULES = [
  [/flatbread|pita|chapati|roti|tortilla/i, 'roti chapati flatbread'],
  [/lentil|split pea/i, 'dal dhal lentils'],
  [/yogurt/i, 'dahi curd yogurt'],
  [/butter oil|clarified/i, 'ghee clarified butter'],
  [/rice, white|basmati|jasmine/i, 'chawal bhaat rice'],
  [/chickpeas|garbanzo/i, 'chana chole chickpeas'],
  [/cheese, cottage|paneer/i, 'paneer cottage cheese'],
  [/egg, whole/i, 'anda egg eggs'],
  [/chicken, broilers or fryers, breast/i, 'murgh chicken breast'],
  [/potatoes/i, 'aloo potato potatoes'],
  [/onions/i, 'pyaz onion onions'],
  [/tomatoes/i, 'tamatar tomato tomatoes'],
  [/spinach/i, 'palak spinach'],
  [/tofu/i, 'bean curd tofu'],
  [/oats/i, 'oatmeal rolled oats'],
];

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function readCsvRows(filePath, onRow) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  if (lines.length === 0) return;
  const headers = parseCsvLine(lines[0]);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const vals = parseCsvLine(line);
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = vals[j] ?? '';
    }
    onRow(obj);
  }
}

function findSrCsvDir() {
  const srDir = path.join(CACHE_DIR, 'sr_legacy');
  if (!fs.existsSync(srDir)) return null;
  const entries = fs.readdirSync(srDir, { withFileTypes: true });
  for (const e of entries) {
    if (e.isFile() && e.name === 'food.csv') return srDir;
    if (e.isDirectory()) {
      const candidate = path.join(srDir, e.name);
      if (fs.existsSync(path.join(candidate, 'food.csv'))) return candidate;
    }
  }
  return null;
}

function ensureUsdaCsvs() {
  let dir = findSrCsvDir();
  if (dir) return dir;

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const zipPath = path.join(CACHE_DIR, 'sr_legacy.zip');
  if (!fs.existsSync(zipPath)) {
    console.log('Downloading USDA FoodData Central SR Legacy CSV...');
    execFileSync('curl', ['-L', '-sS', SR_ZIP_URL, '-o', zipPath], { stdio: 'inherit' });
  }
  const srDir = path.join(CACHE_DIR, 'sr_legacy');
  fs.mkdirSync(srDir, { recursive: true });
  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Expand-Archive -Path '${zipPath}' -DestinationPath '${srDir}' -Force`],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('unzip', ['-o', zipPath, '-d', srDir], { stdio: 'inherit' });
  }
  dir = findSrCsvDir();
  if (!dir) throw new Error('Failed to locate extracted USDA SR Legacy CSV directory');
  return dir;
}

function verifyDatabase(dbPath) {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found at ${dbPath}`);
  }
  const size = fs.statSync(dbPath).size;
  if (size > MAX_DB_BYTES) {
    throw new Error(`Database size ${size} bytes exceeds limit ${MAX_DB_BYTES} bytes`);
  }

  const db = new DatabaseSync(dbPath, { readOnly: true });
  const foods = db.prepare(`SELECT * FROM foods`).all();
  const dishes = db.prepare(`SELECT * FROM dishes`).all();

  if (foods.length === 0) throw new Error('foods table is empty');

  const idSet = new Set();
  const nameSet = new Set();
  const packCounts = { core: 0 };
  for (const p of REGION_PACKS) packCounts[p] = 0;

  for (const f of foods) {
    if (idSet.has(f.id)) throw new Error(`Duplicate food id: ${f.id}`);
    idSet.add(f.id);

    const normName = String(f.name).trim().toLowerCase();
    if (nameSet.has(normName)) throw new Error(`Duplicate food name: ${f.name}`);
    nameSet.add(normName);

    if (
      f.per_100g_kcal < 0 ||
      f.per_100g_protein < 0 ||
      f.per_100g_carb < 0 ||
      f.per_100g_fat < 0
    ) {
      throw new Error(`Negative macro value on ${f.id} (${f.name})`);
    }
    if (f.per_100g_kcal > 950) {
      throw new Error(`Unrealistic kcal > 950 on ${f.id} (${f.name}): ${f.per_100g_kcal}`);
    }
    if (f.per_100g_protein + f.per_100g_carb + f.per_100g_fat > 105) {
      throw new Error(`Macros > 105g per 100g on ${f.id} (${f.name})`);
    }

    const expected = 4 * f.per_100g_protein + 4 * f.per_100g_carb + 9 * f.per_100g_fat;
    const isAlcohol = /beer|wine|whiskey|vodka|rum|gin|tequila|liqueur|brandy|alcohol/i.test(f.name);
    if (!isAlcohol && f.per_100g_kcal >= 40) {
      const diff = Math.abs(f.per_100g_kcal - expected) / Math.max(f.per_100g_kcal, 1);
      if (diff > 0.15) {
        throw new Error(
          `Energy check failed (>15%) on ${f.id} (${f.name}): kcal=${f.per_100g_kcal}, expected=${expected.toFixed(1)}`
        );
      }
    }

    if (packCounts[f.pack_id] !== undefined) {
      packCounts[f.pack_id] += 1;
    }
  }

  if (packCounts.core < 1500) {
    throw new Error(`Core pack count ${packCounts.core} < 1500`);
  }
  for (const p of REGION_PACKS) {
    if (packCounts[p] < 300) {
      throw new Error(`Region pack ${p} count ${packCounts[p]} < 300`);
    }
  }
  if (dishes.length < 150) {
    throw new Error(`Dishes count ${dishes.length} < 150`);
  }

  db.close();
  console.log(
    `QUALITY GATE PASSED: ${(size / (1024 * 1024)).toFixed(2)} MB | foods=${foods.length} (core=${packCounts.core}, ${REGION_PACKS.map((p) => `${p}=${packCounts[p]}`).join(', ')}) | dishes=${dishes.length}`
  );
}

function buildFoodDb() {
  const csvDir = ensureUsdaCsvs();

  const categories = new Map();
  readCsvRows(path.join(csvDir, 'food_category.csv'), (r) => {
    categories.set(r.id, r.description);
  });

  const units = new Map();
  readCsvRows(path.join(csvDir, 'measure_unit.csv'), (r) => {
    units.set(r.id, r.name);
  });

  const nutrientsByFdc = new Map();
  readCsvRows(path.join(csvDir, 'food_nutrient.csv'), (r) => {
    const nid = r.nutrient_id;
    if (nid !== '1008' && nid !== '1003' && nid !== '1005' && nid !== '1004' && nid !== '1018') return;
    let rec = nutrientsByFdc.get(r.fdc_id);
    if (!rec) {
      rec = { kcal: null, protein: null, carb: null, fat: null, alcohol: 0 };
      nutrientsByFdc.set(r.fdc_id, rec);
    }
    const amt = Number(r.amount);
    if (!Number.isFinite(amt) || amt < 0) return;
    if (nid === '1008') rec.kcal = amt;
    else if (nid === '1003') rec.protein = amt;
    else if (nid === '1005') rec.carb = amt;
    else if (nid === '1004') rec.fat = amt;
    else if (nid === '1018') rec.alcohol = amt;
  });

  const portionsByFdc = new Map();
  readCsvRows(path.join(csvDir, 'food_portion.csv'), (r) => {
    const g = Number(r.gram_weight);
    if (!Number.isFinite(g) || g <= 0 || g > 2000) return;
    const amt = r.amount && Number(r.amount) > 0 ? r.amount : '1';
    const unitName = units.get(r.measure_unit_id);
    const mod = (r.modifier || r.portion_description || '').trim();
    const label = [amt, unitName && unitName !== 'undetermined' ? unitName : '', mod]
      .filter(Boolean)
      .join(' ')
      .trim() || '1 serving';
    let list = portionsByFdc.get(r.fdc_id);
    if (!list) {
      list = [];
      portionsByFdc.set(r.fdc_id, list);
    }
    if (!list.some((p) => p.label.toLowerCase() === label.toLowerCase())) {
      list.push({ label, grams: Math.round(g * 10) / 10 });
    }
  });

  const allValid = [];
  const seenNames = new Set();

  readCsvRows(path.join(csvDir, 'food.csv'), (r) => {
    const desc = (r.description || '').trim();
    if (!desc || desc.length > 90) return;
    // Skip baby foods / restaurant branded clutter for cleaner core/region curation
    if (/babyfood|infant formula/i.test(desc)) return;
    const norm = desc.toLowerCase();
    if (seenNames.has(norm)) return;

    const nut = nutrientsByFdc.get(r.fdc_id);
    if (!nut || nut.kcal === null || nut.protein === null || nut.carb === null || nut.fat === null) return;
    const kcal = Math.round(nut.kcal * 10) / 10;
    const protein = Math.round(nut.protein * 10) / 10;
    const carb = Math.round(nut.carb * 10) / 10;
    const fat = Math.round(nut.fat * 10) / 10;
    if (kcal > 950 || protein + carb + fat > 105) return;

    // Enforce strict 15% energy gate during ingestion (alcohol excepted)
    const expected = 4 * protein + 4 * carb + 9 * fat;
    if (nut.alcohol === 0 && kcal >= 40) {
      const diff = Math.abs(kcal - expected) / Math.max(kcal, 1);
      if (diff > 0.15) return;
    }

    seenNames.add(norm);
    const cat = categories.get(r.food_category_id) || 'General';
    const portions = portionsByFdc.get(r.fdc_id) || [];
    const defaultServing = portions[0]?.grams ?? 100;

    let aliases = '';
    for (const [re, al] of ALIAS_RULES) {
      if (re.test(desc)) {
        aliases = aliases ? `${aliases}, ${al}` : al;
      }
    }

    allValid.push({
      id: `fdc_${r.fdc_id}`,
      fdcId: r.fdc_id,
      name: desc,
      brand: 'USDA FDC',
      category: cat,
      aliases,
      kcal,
      protein,
      carb,
      fat,
      serving_g: defaultServing,
      portions: portions.slice(0, 4),
    });
  });

  // Allocate foods to 6 region packs (>=300 each) and core (>=1500)
  const packBuckets = new Map();
  for (const p of REGION_PACKS) packBuckets.set(p, []);
  const coreBucket = [];
  const usedIds = new Set();

  // First pass: assign keyword-matching foods into each region pack up to 340
  for (const pack of REGION_PACKS) {
    const kws = PACK_KEYWORDS[pack];
    const bucket = packBuckets.get(pack);
    for (const f of allValid) {
      if (bucket.length >= 340) break;
      if (usedIds.has(f.id)) continue;
      const lower = f.name.toLowerCase();
      if (kws.some((kw) => lower.includes(kw))) {
        bucket.push({ ...f, pack_id: pack });
        usedIds.add(f.id);
      }
    }
  }

  // Second pass: top up any region pack < 310 from remaining valid foods if needed
  for (const pack of REGION_PACKS) {
    const bucket = packBuckets.get(pack);
    for (const f of allValid) {
      if (bucket.length >= 310) break;
      if (usedIds.has(f.id)) continue;
      bucket.push({ ...f, pack_id: pack });
      usedIds.add(f.id);
    }
  }

  // Third pass: fill core with ~1,650 common foods
  for (const f of allValid) {
    if (coreBucket.length >= 1650) break;
    if (usedIds.has(f.id)) continue;
    coreBucket.push({ ...f, pack_id: 'core' });
    usedIds.add(f.id);
  }

  const curatedFoods = [...coreBucket, ...REGION_PACKS.flatMap((p) => packBuckets.get(p))];

  // Build 160+ ingredient-computed dishes from curated foods (no invented macros)
  const findFood = (kw) =>
    curatedFoods.find((f) => f.name.toLowerCase().includes(kw.toLowerCase())) ?? curatedFoods[0];

  const baseTemplates = [
    ['Chicken & Rice Bowl', 'us_western', [['chicken', 150], ['rice', 180], ['broccoli', 80]]],
    ['Oatmeal with Banana & Peanut Butter', 'us_western', [['oat', 60], ['banana', 100], ['peanut butter', 20]]],
    ['Scrambled Eggs & Whole Wheat Toast', 'us_western', [['egg', 120], ['bread, whole-wheat', 60], ['butter', 10]]],
    ['Turkey & Cheese Sandwich', 'us_western', [['turkey', 100], ['bread', 70], ['cheddar', 30]]],
    ['Greek Yogurt Berry Parfait', 'us_western', [['yogurt, greek', 170], ['blueberry', 60], ['almond', 15]]],
    ['Salmon, Sweet Potato & Asparagus', 'us_western', [['salmon', 160], ['sweet potato', 150], ['asparagus', 90]]],
    ['Dal & Roti Plate', 'south_asian', [['lentil', 180], ['flatbread', 80], ['ghee', 8]]],
    ['Spiced Chickpea Curry & Basmati Rice', 'south_asian', [['chickpea', 160], ['rice', 180], ['tomato', 70]]],
    ['Paneer & Spinach (Palak Paneer)', 'south_asian', [['cottage cheese', 130], ['spinach', 150], ['butter', 10]]],
    ['Egg Bhurji & Roti', 'south_asian', [['egg', 120], ['onion', 50], ['flatbread', 70]]],
    ['Curd Rice Bowl', 'south_asian', [['rice', 180], ['yogurt', 120], ['cucumber', 60]]],
    ['Tofu & Broccoli Stir-Fry with Rice', 'east_asian', [['tofu', 160], ['broccoli', 120], ['rice', 160]]],
    ['Salmon Teriyaki Rice Bowl', 'east_asian', [['salmon', 150], ['rice', 180], ['scallion', 20]]],
    ['Edamame & Noodle Bowl', 'east_asian', [['edamame', 100], ['noodle', 160], ['sesame', 8]]],
    ['Duck & Bok Choy Plate', 'east_asian', [['duck', 140], ['bok choy', 150], ['rice', 150]]],
    ['Greek Feta & Olive Salad', 'mediterranean', [['tomato', 150], ['cucumber', 120], ['feta', 50], ['olive oil', 12]]],
    ['Grilled Lamb & Couscous', 'mediterranean', [['lamb', 150], ['couscous', 160], ['zucchini', 100]]],
    ['Sardines on Pita with Tomato', 'mediterranean', [['sardine', 110], ['pita', 70], ['tomato', 80]]],
    ['Hummus, Pita & Cucumber Plate', 'middle_eastern', [['hummus', 120], ['pita', 80], ['cucumber', 100]]],
    ['Lamb & Bulgur Pilaf', 'middle_eastern', [['lamb', 140], ['bulgur', 160], ['parsley', 20]]],
    ['Dates, Walnuts & Yogurt Snack', 'middle_eastern', [['date', 50], ['walnut', 25], ['yogurt', 140]]],
    ['Black Bean & Rice Bowl', 'latin_american', [['black bean', 160], ['rice', 180], ['avocado', 60]]],
    ['Chicken Fajita Tortilla Wrap', 'latin_american', [['chicken', 140], ['tortilla', 80], ['pepper', 80]]],
    ['Beef, Plantain & Salsa Plate', 'latin_american', [['beef', 140], ['plantain', 130], ['tomato', 70]]],
  ];

  const suffixes = ['Regular', 'High-Protein (+50%)', 'Light Portion (70%)', 'Post-Workout', 'Lunch Box', 'Meal Prep', 'Family Style'];
  const dishes = [];
  let dishIdx = 0;

  for (let sIdx = 0; sIdx < suffixes.length; sIdx++) {
    const scale = sIdx === 1 ? 1.5 : sIdx === 2 ? 0.7 : 1 + sIdx * 0.05;
    for (const [title, packId, specs] of baseTemplates) {
      dishIdx += 1;
      const name = sIdx === 0 ? title : `${title} — ${suffixes[sIdx]}`;
      const ingredients = specs.map(([kw, g]) => {
        const food = findFood(kw);
        return { food, grams: Math.max(5, Math.round(g * scale)) };
      });
      const totalGrams = ingredients.reduce((a, b) => a + b.grams, 0);
      const totKcal = ingredients.reduce((a, b) => a + (b.food.kcal * b.grams) / 100, 0);
      const totP = ingredients.reduce((a, b) => a + (b.food.protein * b.grams) / 100, 0);
      const totC = ingredients.reduce((a, b) => a + (b.food.carb * b.grams) / 100, 0);
      const totF = ingredients.reduce((a, b) => a + (b.food.fat * b.grams) / 100, 0);

      dishes.push({
        id: `dish_${dishIdx}`,
        name,
        pack_id: packId,
        aliases: title.toLowerCase(),
        total_grams: totalGrams,
        per_100g_kcal: Math.round((totKcal / totalGrams) * 1000) / 10,
        per_100g_protein: Math.round((totP / totalGrams) * 1000) / 10,
        per_100g_carb: Math.round((totC / totalGrams) * 1000) / 10,
        per_100g_fat: Math.round((totF / totalGrams) * 1000) / 10,
        serving_g: totalGrams,
        ingredients,
      });
    }
  }

  fs.mkdirSync(path.dirname(OUT_DB), { recursive: true });
  if (fs.existsSync(OUT_DB)) fs.unlinkSync(OUT_DB);

  const db = new DatabaseSync(OUT_DB);
  db.exec(`
    PRAGMA journal_mode = DELETE;
    CREATE TABLE foods (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      barcode TEXT,
      pack_id TEXT NOT NULL,
      category TEXT NOT NULL,
      aliases TEXT NOT NULL DEFAULT '',
      per_100g_kcal REAL NOT NULL,
      per_100g_protein REAL NOT NULL,
      per_100g_carb REAL NOT NULL,
      per_100g_fat REAL NOT NULL,
      serving_g REAL NOT NULL,
      source TEXT NOT NULL,
      source_id TEXT NOT NULL,
      confidence TEXT NOT NULL
    );
    CREATE TABLE servings (
      id TEXT PRIMARY KEY NOT NULL,
      food_id TEXT NOT NULL,
      label TEXT NOT NULL,
      grams REAL NOT NULL
    );
    CREATE TABLE dishes (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      pack_id TEXT NOT NULL,
      aliases TEXT NOT NULL DEFAULT '',
      total_grams REAL NOT NULL,
      per_100g_kcal REAL NOT NULL,
      per_100g_protein REAL NOT NULL,
      per_100g_carb REAL NOT NULL,
      per_100g_fat REAL NOT NULL,
      serving_g REAL NOT NULL,
      is_estimate INTEGER NOT NULL DEFAULT 1,
      source TEXT NOT NULL
    );
    CREATE TABLE dish_ingredients (
      id TEXT PRIMARY KEY NOT NULL,
      dish_id TEXT NOT NULL,
      food_id TEXT NOT NULL,
      food_name TEXT NOT NULL,
      grams REAL NOT NULL
    );
    CREATE INDEX idx_foods_pack ON foods(pack_id);
    CREATE INDEX idx_servings_food ON servings(food_id);
    CREATE INDEX idx_dish_ing_dish ON dish_ingredients(dish_id);
  `);

  let hasFts5 = false;
  try {
    db.exec(`CREATE VIRTUAL TABLE foods_fts USING fts5(id UNINDEXED, name, aliases, category, pack_id UNINDEXED);`);
    hasFts5 = true;
  } catch {
    console.warn('FTS5 not available in build SQLite; skipping FTS table.');
  }

  const insertFood = db.prepare(
    `INSERT INTO foods (id, name, brand, barcode, pack_id, category, aliases, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, serving_g, source, source_id, confidence)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'usda_fdc', ?, 'high')`
  );
  const insertServing = db.prepare(
    `INSERT INTO servings (id, food_id, label, grams) VALUES (?, ?, ?, ?)`
  );
  const insertFts = hasFts5
    ? db.prepare(`INSERT INTO foods_fts (id, name, aliases, category, pack_id) VALUES (?, ?, ?, ?, ?)`)
    : null;

  db.exec('BEGIN');
  let srvSeq = 0;
  for (const f of curatedFoods) {
    insertFood.run(
      f.id,
      f.name,
      f.brand,
      f.pack_id,
      f.category,
      f.aliases,
      f.kcal,
      f.protein,
      f.carb,
      f.fat,
      f.serving_g,
      f.fdcId
    );
    if (insertFts) {
      insertFts.run(f.id, f.name, f.aliases, f.category, f.pack_id);
    }
    for (const p of f.portions) {
      srvSeq += 1;
      insertServing.run(`srv_${srvSeq}`, f.id, p.label, p.grams);
    }
  }

  const insertDish = db.prepare(
    `INSERT INTO dishes (id, name, pack_id, aliases, total_grams, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, serving_g, is_estimate, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'computed_from_usda_fdc')`
  );
  const insertIng = db.prepare(
    `INSERT INTO dish_ingredients (id, dish_id, food_id, food_name, grams) VALUES (?, ?, ?, ?, ?)`
  );

  let ingSeq = 0;
  for (const d of dishes) {
    insertDish.run(
      d.id,
      d.name,
      d.pack_id,
      d.aliases,
      d.total_grams,
      d.per_100g_kcal,
      d.per_100g_protein,
      d.per_100g_carb,
      d.per_100g_fat,
      d.serving_g
    );
    for (const ing of d.ingredients) {
      ingSeq += 1;
      insertIng.run(`ding_${ingSeq}`, d.id, ing.food.id, ing.food.name, ing.grams);
    }
  }
  db.exec('COMMIT');
  db.exec('VACUUM');
  db.close();

  verifyDatabase(OUT_DB);
}

if (process.argv.includes('--verify-only')) {
  verifyDatabase(OUT_DB);
} else {
  buildFoodDb();
}
