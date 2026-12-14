#!/usr/bin/env node
/**
 * PulseLife Food Library v2 Build Pipeline & Strict Quality Gate (Phase 0)
 *
 * - Uses official public-domain USDA FoodData Central SR Legacy CSVs (cached in .cache/fdc).
 * - Regional packs are explicitly curated (no arbitrary bucketing, no candy/junk snacks).
 * - Aliases are word-boundary curated (no "roti" -> rotisserie, no "dahi" -> yogurt candy).
 * - Dishes reference explicit USDA fdcIds (no fuzzy matching, no curatedFoods[0] fallback).
 * - No suffix padding: 1 row per distinct dish.
 * - Strict quality gates: unresolved ingredients, deny-list check, >=3 ingredients, cooked_yield_g,
 *   <=330 kcal/100g cooked dish cap, per-serving plausibility bounds, 12% energy consistency, < 8 MB.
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
import { CURATED_DISHES } from './food-data/curated-dishes.mjs';
import { INDIAN_CUSTOM_FOODS, INDIAN_USDA_ENRICHMENTS } from './food-data/indian-foods.mjs';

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

const JUNK_DENY_RE =
  /\b(candies|candy|confectioner|cookie|cookies|cracker|crackers|frosting|icing|pie crust|salad dressing|potato chips|babyfood|infant formula|sea cucumber|whitefish, eggs|onion rings|milk chocolate|caramel|chewing gum|soda|carbonated|gelatin dessert)\b/i;

const DISH_INGREDIENT_DENY_RE =
  /\b(oil|dressing|candy|candies|confectioner|soup|pie|crust|coating|sea cucumber|whitefish|onion rings)\b/i;

// Word-boundary curated pack inclusion patterns (genuinely relevant foods only)
const PACK_RULES = {
  south_asian: [
    /\blentils\b/i, /\bchickpeas\b/i, /\bmung beans\b/i, /\bpigeon peas\b/i,
    /\bbasmati\b/i, /\bclarified butter\b/i, /\bghee\b/i, /\bcurd\b/i,
    /\byogurt, plain\b/i, /\bqueso fresco\b/i, /\bqueso blanco\b/i,
    /\bcumin\b/i, /\bturmeric\b/i, /\bcoriander\b/i, /\bcardamom\b/i,
    /\bginger root\b/i, /\bgarlic, raw\b/i, /\bmango\b/i, /\bokra\b/i,
    /\beggplant\b/i, /\bcauliflower\b/i, /\bspinach\b/i, /\bmustard\b/i,
    /\bbread, pita\b/i, /\bwhole wheat\b/i, /\btamarind\b/i, /\bcoconut\b/i,
    /\bgoat\b/i, /\bcashew\b/i, /\bpistachio\b/i,
  ],
  east_asian: [
    /\btofu\b/i, /\bsoy sauce\b/i, /\bedamame\b/i, /\bmiso\b/i, /\bseaweed\b/i,
    /\bnoodles, japanese\b/i, /\bnoodles, egg\b/i, /\bpak-choi\b/i,
    /\bshiitake\b/i, /\bsesame\b/i, /\bscallions\b/i, /\bwaterchestnuts\b/i,
    /\bbamboo shoots\b/i, /\bbean sprouts\b/i, /\blychees\b/i, /\bdaikon\b/i,
    /\bduck, domesticated\b/i, /\bshrimp\b/i, /\bsquid\b/i, /\bmackerel\b/i,
    /\btea, brewed\b/i,
  ],
  mediterranean: [
    /\bolives\b/i, /\boil, olive\b/i, /\bcheese, feta\b/i, /\bcheese, mozzarella\b/i,
    /\bcheese, parmesan\b/i, /\bcheese, ricotta\b/i, /\bsardine\b/i,
    /\banchovy\b/i, /\bartichokes\b/i, /\bfigs\b/i, /\boregano\b/i,
    /\bbasil\b/i, /\brosemary\b/i, /\bthyme\b/i, /\bzucchini\b/i,
    /\bcapers\b/i, /\bspaghetti\b/i, /\bpasta\b/i, /\bcouscous\b/i,
    /\blamb, domestic\b/i,
  ],
  middle_eastern: [
    /\btahini\b/i, /\bhummus\b/i, /\bbulgur\b/i, /\bfalafel\b/i, /\bpomegranate\b/i,
    /\bdates\b/i, /\bwalnuts\b/i, /\balmonds\b/i, /\bparsley\b/i, /\bspearmint\b/i,
    /\bfava\b/i, /\bbroadbeans\b/i, /\bapricots\b/i, /\braisins\b/i, /\bhoney\b/i,
    /\bbarley\b/i,
  ],
  latin_american: [
    /\bbeans, black\b/i, /\bbeans, pinto\b/i, /\bbeans, kidney\b/i, /\btortillas\b/i,
    /\bcornmeal\b/i, /\bhominy\b/i, /\bplantains\b/i, /\bavocados\b/i,
    /\bcilantro\b/i, /\blimes\b/i, /\bpapayas\b/i, /\bguavas\b/i,
    /\bpineapple\b/i, /\bcassava\b/i, /\bchayote\b/i, /\bqueso\b/i,
    /\bpeppers, jalapeno\b/i, /\bsalsa\b/i,
  ],
  us_western: [
    /\bcereals, oats\b/i, /\bcheese, cheddar\b/i, /\bturkey, whole\b/i,
    /\bbacon\b/i, /\bpeanut butter\b/i, /\bblueberries\b/i, /\bstrawberries\b/i,
    /\bcranberries\b/i, /\bapples, raw\b/i, /\bsweet potato\b/i, /\bbroccoli\b/i,
    /\basparagus\b/i, /\bbison\b/i, /\bsalmon, atlantic\b/i, /\bground, 90% lean\b/i,
    /\bchicken, broilers or fryers, breast\b/i, /\bbread, whole-wheat\b/i,
    /\bbutter, without salt\b/i, /\byogurt, greek\b/i,
  ],
};

// Curated word-boundary alias rules (never attach "roti" to rotisserie, or "dahi" to candy)
const ALIAS_RULES = [
  [/^(?:bread, pita|tortillas, ready-to-bake.*whole wheat)/i, 'roti chapati flatbread'],
  [/^lentils, mature seeds/i, 'dal dhal lentils'],
  [/^yogurt, (?:plain|greek)/i, 'dahi curd yogurt'],
  [/clarified butter \(ghee\)|butter oil/i, 'ghee clarified butter'],
  [/^rice, white,/i, 'chawal bhaat rice'],
  [/^chickpeas \(garbanzo/i, 'chana chole chickpeas'],
  [/^cheese, (?:fresh, queso fresco|white, queso blanco)/i, 'paneer fresh cheese'],
  [/^egg, whole,/i, 'anda egg eggs'],
  [/^chicken, broilers or fryers, breast/i, 'murgh chicken breast'],
  [/^potatoes,/i, 'aloo potato potatoes'],
  [/^onions, raw$/i, 'pyaz onion onions'],
  [/^tomatoes, red, ripe/i, 'tamatar tomato tomatoes'],
  [/^spinach,/i, 'palak spinach'],
  [/^tofu,/i, 'bean curd tofu'],
  [/^cereals, oats,/i, 'oatmeal rolled oats'],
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
  if (dishes.length === 0) throw new Error('dishes table is empty');

  const idSet = new Set();
  const nameSet = new Set();
  const foodById = new Map();
  const packCounts = { core: 0 };
  for (const p of REGION_PACKS) packCounts[p] = 0;

  for (const f of foods) {
    if (idSet.has(f.id)) throw new Error(`Duplicate food id: ${f.id}`);
    idSet.add(f.id);
    foodById.set(f.id, f);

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
      if (diff > 0.12) {
        throw new Error(
          `Energy check failed (>12%) on ${f.id} (${f.name}): kcal=${f.per_100g_kcal}, expected=${expected.toFixed(1)}`
        );
      }
    }

    if (packCounts[f.pack_id] !== undefined) {
      packCounts[f.pack_id] += 1;
    }
  }

  // Verify dishes: unique names, >=3 ingredients, cooked_yield_g, <=330 kcal/100g, plausibility, 12% kcal
  const dishNameSet = new Set();
  const dishDefById = new Map(CURATED_DISHES.map((d) => [d.id, d]));

  for (const d of dishes) {
    const normDish = String(d.name).trim().toLowerCase();
    if (dishNameSet.has(normDish)) throw new Error(`Duplicate dish name: ${d.name}`);
    dishNameSet.add(normDish);

    if (d.total_grams <= 0 || d.serving_g <= 0) {
      throw new Error(`Dish ${d.name} missing stated cooked yield`);
    }
    if (d.per_100g_kcal > 330) {
      throw new Error(`Cooked dish ${d.name} exceeds 330 kcal/100g: ${d.per_100g_kcal}`);
    }
    const dExpected = 4 * d.per_100g_protein + 4 * d.per_100g_carb + 9 * d.per_100g_fat;
    if (d.per_100g_kcal >= 40) {
      const diff = Math.abs(d.per_100g_kcal - dExpected) / Math.max(d.per_100g_kcal, 1);
      if (diff > 0.12) {
        throw new Error(`Dish energy check (>12%) failed on ${d.name}: kcal=${d.per_100g_kcal}, expected=${dExpected.toFixed(1)}`);
      }
    }

    const ings = db.prepare(`SELECT * FROM dish_ingredients WHERE dish_id = ?`).all(d.id);
    if (ings.length < 3) {
      throw new Error(`Dish ${d.name} has ${ings.length} ingredients (< 3)`);
    }
    for (const ing of ings) {
      if (!foodById.has(ing.food_id)) {
        throw new Error(`Dish ${d.name} has unresolved ingredient ${ing.food_id}`);
      }
    }

    const def = dishDefById.get(d.id);
    if (def?.plausibility) {
      const servingKcal = (d.per_100g_kcal * d.serving_g) / 100;
      if (servingKcal < def.plausibility.minKcal || servingKcal > def.plausibility.maxKcal) {
        throw new Error(
          `Dish ${d.name} serving kcal ${servingKcal.toFixed(1)} outside plausibility [${def.plausibility.minKcal}, ${def.plausibility.maxKcal}]`
        );
      }
    }
  }

  if (packCounts.core < 1000) {
    throw new Error(`Core pack count ${packCounts.core} < 1000`);
  }
  for (const p of REGION_PACKS) {
    if (packCounts[p] < 20) {
      throw new Error(`Curated region pack ${p} count ${packCounts[p]} < 20`);
    }
  }
  if (dishes.length < 120) {
    throw new Error(`Dishes count ${dishes.length} < 120`);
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

  // Collect required dish FDC IDs so they are always included even if name > 90 chars
  const requiredFdcIds = new Set();
  for (const dish of CURATED_DISHES) {
    for (const ing of dish.ingredients) {
      requiredFdcIds.add(ing.fdcId);
    }
  }

  const allByFdc = new Map();
  const seenNames = new Set();

  readCsvRows(path.join(csvDir, 'food.csv'), (r) => {
    const desc = (r.description || '').trim();
    if (!desc) return;
    const isRequired = requiredFdcIds.has(r.fdc_id);
    if (!isRequired && (desc.length > 90 || JUNK_DENY_RE.test(desc))) return;
    const norm = desc.toLowerCase();
    if (seenNames.has(norm)) return;

    const nut = nutrientsByFdc.get(r.fdc_id);
    if (!nut || nut.kcal === null || nut.protein === null || nut.carb === null || nut.fat === null) return;
    const kcal = Math.round(nut.kcal * 10) / 10;
    const protein = Math.round(nut.protein * 10) / 10;
    const carb = Math.round(nut.carb * 10) / 10;
    const fat = Math.round(nut.fat * 10) / 10;
    if (kcal > 950 || protein + carb + fat > 105) return;

    // Enforce strict 12% energy gate during ingestion (alcohol excepted)
    const expected = 4 * protein + 4 * carb + 9 * fat;
    if (nut.alcohol === 0 && kcal >= 40) {
      const diff = Math.abs(kcal - expected) / Math.max(kcal, 1);
      if (diff > 0.12) return;
    }

    seenNames.add(norm);
    const enrich = INDIAN_USDA_ENRICHMENTS[r.fdc_id];
    const cat = enrich?.category || categories.get(r.food_category_id) || 'General';
    const portions = [...(enrich?.servings || []), ...(portionsByFdc.get(r.fdc_id) || [])];
    const defaultServing = portions[0]?.grams ?? 100;

    let aliases = enrich?.aliases || '';
    for (const [re, al] of ALIAS_RULES) {
      if (re.test(desc)) {
        aliases = aliases ? `${aliases}, ${al}` : al;
      }
    }

    allByFdc.set(r.fdc_id, {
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
      portions: portions.slice(0, 5),
      source: 'usda_fdc',
      source_id: r.fdc_id,
      confidence: 'high',
    });
  });

  // Add curated Indian foods (USDA Branded medians + computed staples)
  const curatedFoods = [];
  const usedIds = new Set();

  for (const ind of INDIAN_CUSTOM_FOODS) {
    const rec = {
      id: ind.id,
      fdcId: ind.id,
      name: ind.name,
      brand: ind.brand,
      category: ind.category,
      aliases: ind.aliases,
      kcal: ind.per_100g_kcal,
      protein: ind.per_100g_protein,
      carb: ind.per_100g_carb,
      fat: ind.per_100g_fat,
      serving_g: ind.serving_g,
      portions: ind.servings || [],
      source: ind.source,
      source_id: ind.source_id,
      confidence: ind.confidence,
    };
    allByFdc.set(ind.id, rec);
    curatedFoods.push({ ...rec, pack_id: ind.pack_id });
    usedIds.add(ind.id);
  }

  // Explicitly assign genuinely relevant foods to regional packs (no arbitrary bucketing)
  for (const pack of REGION_PACKS) {
    const rules = PACK_RULES[pack];
    for (const f of allByFdc.values()) {
      if (usedIds.has(f.fdcId)) continue;
      if (rules.some((re) => re.test(f.name))) {
        curatedFoods.push({ ...f, pack_id: pack });
        usedIds.add(f.fdcId);
      }
    }
  }

  // Ensure every required dish ingredient is present (assign to core if not already in a pack)
  for (const fdcId of requiredFdcIds) {
    const f = allByFdc.get(fdcId);
    if (!f) {
      throw new Error(`Required dish ingredient fdcId=${fdcId} not found or failed quality gate`);
    }
    if (!usedIds.has(fdcId)) {
      curatedFoods.push({ ...f, pack_id: 'core' });
      usedIds.add(fdcId);
    }
  }

  // Fill core pack with up to 1,650 clean whole/everyday foods
  let coreCount = curatedFoods.filter((x) => x.pack_id === 'core').length;
  for (const f of allByFdc.values()) {
    if (coreCount >= 1650) break;
    if (usedIds.has(f.fdcId)) continue;
    curatedFoods.push({ ...f, pack_id: 'core' });
    usedIds.add(f.fdcId);
    coreCount++;
  }

  // Build curated dishes strictly by explicit fdcId (NO fuzzy matching, NO suffix padding)
  const dishes = [];
  for (const def of CURATED_DISHES) {
    if (!def.ingredients || def.ingredients.length < 3) {
      throw new Error(`Dish ${def.name} must have at least 3 ingredients`);
    }
    if (!def.cooked_yield_g || def.cooked_yield_g <= 0) {
      throw new Error(`Dish ${def.name} must have a positive cooked_yield_g`);
    }

    const resolvedIngredients = def.ingredients.map((ing) => {
      const food = allByFdc.get(ing.fdcId);
      if (!food) {
        throw new Error(`Unresolved ingredient fdcId=${ing.fdcId} in dish "${def.name}"`);
      }
      if (!ing.allowDenyList && DISH_INGREDIENT_DENY_RE.test(food.name)) {
        throw new Error(
          `Deny-listed ingredient "${food.name}" (${ing.fdcId}) in dish "${def.name}" without allowDenyList`
        );
      }
      return { food, grams: ing.grams };
    });

    const totKcal = resolvedIngredients.reduce((a, b) => a + (b.food.kcal * b.grams) / 100, 0);
    const totP = resolvedIngredients.reduce((a, b) => a + (b.food.protein * b.grams) / 100, 0);
    const totC = resolvedIngredients.reduce((a, b) => a + (b.food.carb * b.grams) / 100, 0);
    const totF = resolvedIngredients.reduce((a, b) => a + (b.food.fat * b.grams) / 100, 0);
    const yieldG = def.cooked_yield_g;

    dishes.push({
      id: def.id,
      name: def.name,
      pack_id: def.pack_id,
      aliases: def.aliases,
      total_grams: yieldG,
      per_100g_kcal: Math.round((totKcal / yieldG) * 1000) / 10,
      per_100g_protein: Math.round((totP / yieldG) * 1000) / 10,
      per_100g_carb: Math.round((totC / yieldG) * 1000) / 10,
      per_100g_fat: Math.round((totF / yieldG) * 1000) / 10,
      serving_g: yieldG,
      ingredients: resolvedIngredients,
    });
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

  const insertFood = db.prepare(
    `INSERT INTO foods (id, name, brand, barcode, pack_id, category, aliases, per_100g_kcal, per_100g_protein, per_100g_carb, per_100g_fat, serving_g, source, source_id, confidence)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertServing = db.prepare(
    `INSERT INTO servings (id, food_id, label, grams) VALUES (?, ?, ?, ?)`
  );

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
      f.source || 'usda_fdc',
      f.source_id || f.fdcId,
      f.confidence || 'high'
    );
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
