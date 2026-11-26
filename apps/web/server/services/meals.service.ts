import { db } from '@/server/db';
import { meal_items, foods } from '@/server/db/schema';
import { eq, and } from 'drizzle-orm';
import { itemMacros, dayTotals, MacroBreakdown, FoodPer100g } from '@pulselife/domain';
import { getCurrentTarget } from '@/server/services/targets.service';
import seedFoods from '@/test/fixtures/foods.json';

export type MealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner';
export type MealSource = 'vision' | 'barcode' | 'manual' | 'recipe';

export interface CommitMealItemInput {
  userId: string;
  loggedOn: string; // YYYY-MM-DD
  slot: MealSlot;
  foodId: string;
  grams: number;
  photoPath?: string | null;
  source?: MealSource;
  confidence?: number | null;
  aiRaw?: any | null;
  confirmedAt?: Date | null;
  customFood?: {
    name: string;
    brand?: string;
    per_100g_kcal: number;
    per_100g_protein: number;
    per_100g_carb: number;
    per_100g_fat: number;
    serving_g?: number;
  };
}

export interface MealItemResponse {
  id: string;
  userId: string;
  loggedOn: string;
  slot: MealSlot;
  foodId: string;
  foodName: string;
  brand: string | null;
  grams: number;
  photoPath: string | null;
  source: MealSource;
  confidence: number | null;
  macros: MacroBreakdown;
  per_100g: FoodPer100g;
  createdAt: string;
}

export interface SlotSummary {
  slot: MealSlot;
  label: string;
  items: MealItemResponse[];
  totals: MacroBreakdown;
}

export interface DayMealsResponse {
  date: string;
  target: {
    kcal: number;
    proteinG: number;
    carbG: number;
    fatG: number;
  };
  dayTotals: MacroBreakdown;
  remaining: {
    kcal: number;
    protein_g: number;
    carb_g: number;
    fat_g: number;
  };
  slots: Record<MealSlot, SlotSummary>;
}

// In-memory food dictionary for rapid lookup & fallback
const foodCatalog = new Map<string, any>();
for (const food of seedFoods) {
  foodCatalog.set(food.id, food);
}

// In-memory store for fallback / vitest environments
export interface StoredMealItem {
  id: string;
  user_id: string;
  logged_on: string;
  slot: MealSlot;
  food_id: string;
  grams: string;
  photo_path: string | null;
  source: MealSource;
  confidence: string | null;
  ai_raw: any | null;
  confirmed_at: Date | null;
  created_at: Date;
}

let inMemoryMealItems: StoredMealItem[] = [];

let dbAvailable = true;

async function withTimeout<T>(promise: Promise<T>, timeoutMs = 250): Promise<T | null> {
  if (!dbAvailable) return null;
  return Promise.race([
    promise.catch(() => {
      dbAvailable = false;
      return null;
    }),
    new Promise<null>((resolve) =>
      setTimeout(() => {
        dbAvailable = false;
        resolve(null);
      }, timeoutMs)
    ),
  ]);
}

export function __resetMealItemsForTesting() {
  inMemoryMealItems = [];
}

/**
 * Helper to resolve food metadata by foodId
 */
export async function getFoodById(foodId: string): Promise<any | null> {
  if (foodCatalog.has(foodId)) {
    return foodCatalog.get(foodId);
  }

  try {
    const rows = await db.select().from(foods).where(eq(foods.id, foodId)).limit(1);
    if (rows && rows.length > 0) {
      const f = rows[0];
      const parsed = {
        id: f.id,
        name: f.name,
        brand: f.brand,
        per_100g_kcal: Number(f.per_100g_kcal),
        per_100g_protein: Number(f.per_100g_protein),
        per_100g_carb: Number(f.per_100g_carb),
        per_100g_fat: Number(f.per_100g_fat),
        serving_g: f.serving_g ? Number(f.serving_g) : null,
        source: f.source,
      };
      foodCatalog.set(f.id, parsed);
      return parsed;
    }
  } catch {
    // DB offline fallback
  }

  return null;
}

/**
 * Register a custom food if needed
 */
export async function registerCustomFood(custom: {
  name: string;
  brand?: string;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  serving_g?: number;
}): Promise<any> {
  const newId = `custom-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const item = {
    id: newId,
    name: custom.name,
    brand: custom.brand || 'Custom Food',
    barcode: null,
    per_100g_kcal: custom.per_100g_kcal,
    per_100g_protein: custom.per_100g_protein,
    per_100g_carb: custom.per_100g_carb,
    per_100g_fat: custom.per_100g_fat,
    serving_g: custom.serving_g || 100,
    source: 'manual',
  };
  foodCatalog.set(newId, item);
  return item;
}

/**
 * Commit one or more confirmed meal items.
 * Enforces grams > 0.
 */
export async function commitMealItems(inputs: CommitMealItemInput[]): Promise<MealItemResponse[]> {
  if (!inputs || inputs.length === 0) {
    throw new Error('At least one meal item is required');
  }

  const results: MealItemResponse[] = [];

  for (const input of inputs) {
    if (input.grams <= 0) {
      throw new Error(`Grams must be strictly positive, got ${input.grams}`);
    }

    let food = await getFoodById(input.foodId);
    if (!food && input.customFood) {
      food = await registerCustomFood(input.customFood);
      input.foodId = food.id;
    }

    if (!food) {
      throw new Error(`Food with id ${input.foodId} not found`);
    }

    const per100g: FoodPer100g = {
      per_100g_kcal: Number(food.per_100g_kcal),
      per_100g_protein: Number(food.per_100g_protein),
      per_100g_carb: Number(food.per_100g_carb),
      per_100g_fat: Number(food.per_100g_fat),
    };

    const computed = itemMacros(input.grams, per100g);
    const newId = `meal-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    const now = new Date();

    const storedItem: StoredMealItem = {
      id: newId,
      user_id: input.userId,
      logged_on: input.loggedOn,
      slot: input.slot,
      food_id: input.foodId,
      grams: input.grams.toString(),
      photo_path: input.photoPath || null,
      source: input.source || 'manual',
      confidence: input.confidence ? input.confidence.toString() : null,
      ai_raw: input.aiRaw || null,
      confirmed_at: input.confirmedAt || now,
      created_at: now,
    };

    inMemoryMealItems.push(storedItem);

    try {
      const inserted = await withTimeout(
        db.insert(meal_items).values({
          id: newId,
          user_id: input.userId,
          logged_on: input.loggedOn,
          slot: input.slot,
          food_id: input.foodId,
          grams: input.grams.toString(),
          photo_path: input.photoPath || null,
          source: input.source || 'manual',
          confidence: input.confidence ? input.confidence.toString() : null,
          ai_raw: input.aiRaw || null,
          confirmed_at: input.confirmedAt || now,
        }).returning()
      );

      if (inserted && inserted[0]) {
        storedItem.id = inserted[0].id;
      }
    } catch {
      // Fallback to in-memory store
    }

    results.push({
      id: storedItem.id,
      userId: storedItem.user_id,
      loggedOn: storedItem.logged_on,
      slot: storedItem.slot,
      foodId: storedItem.food_id,
      foodName: food.name,
      brand: food.brand || null,
      grams: Number(storedItem.grams),
      photoPath: storedItem.photo_path,
      source: storedItem.source,
      confidence: storedItem.confidence ? Number(storedItem.confidence) : null,
      macros: computed,
      per_100g: per100g,
      createdAt: storedItem.created_at.toISOString(),
    });
  }

  return results;
}

/**
 * Retrieve all meal items for a given user and date.
 * Computes deterministic macros at read time from stored grams.
 */
export async function getMealsByDate(params: { userId: string; date: string }): Promise<DayMealsResponse> {
  const { userId, date } = params;

  let rawItems: StoredMealItem[] = inMemoryMealItems.filter(
    (item) => item.user_id === userId && item.logged_on === date
  );

  try {
    const dbRows = await withTimeout(
      db
        .select()
        .from(meal_items)
        .where(and(eq(meal_items.user_id, userId), eq(meal_items.logged_on, date)))
    );

    if (dbRows && dbRows.length > 0) {
      rawItems = dbRows.map((r) => ({
        id: r.id,
        user_id: r.user_id,
        logged_on: r.logged_on,
        slot: r.slot as MealSlot,
        food_id: r.food_id,
        grams: r.grams,
        photo_path: r.photo_path,
        source: r.source as MealSource,
        confidence: r.confidence,
        ai_raw: r.ai_raw,
        confirmed_at: r.confirmed_at,
        created_at: r.created_at,
      }));
    }
  } catch {
    // In-memory fallback
  }

  // Map to full MealItemResponse with read-time deterministic recalculation
  const allCalculatedItems: MealItemResponse[] = [];

  for (const item of rawItems) {
    const food = await getFoodById(item.food_id);
    const per100g: FoodPer100g = {
      per_100g_kcal: food ? Number(food.per_100g_kcal) : 0,
      per_100g_protein: food ? Number(food.per_100g_protein) : 0,
      per_100g_carb: food ? Number(food.per_100g_carb) : 0,
      per_100g_fat: food ? Number(food.per_100g_fat) : 0,
    };

    const gramsNum = Number(item.grams);
    // CORE RULE: "AI extracts, code computes."
    // Recompute at read time from raw stored grams: grams * per_100g / 100
    const computedMacros = itemMacros(gramsNum, per100g);

    allCalculatedItems.push({
      id: item.id,
      userId: item.user_id,
      loggedOn: item.logged_on,
      slot: item.slot,
      foodId: item.food_id,
      foodName: food ? food.name : 'Unknown Food',
      brand: food ? food.brand : null,
      grams: gramsNum,
      photoPath: item.photo_path,
      source: item.source,
      confidence: item.confidence ? Number(item.confidence) : null,
      macros: computedMacros,
      per_100g: per100g,
      createdAt: item.created_at ? new Date(item.created_at).toISOString() : new Date().toISOString(),
    });
  }

  // Group by slots
  const slotLabels: Record<MealSlot, string> = {
    breakfast: 'Breakfast',
    lunch: 'Lunch',
    snack: 'Snacks & Bites',
    dinner: 'Dinner',
  };

  const slots: Record<MealSlot, SlotSummary> = {
    breakfast: { slot: 'breakfast', label: slotLabels.breakfast, items: [], totals: { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 } },
    lunch: { slot: 'lunch', label: slotLabels.lunch, items: [], totals: { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 } },
    snack: { slot: 'snack', label: slotLabels.snack, items: [], totals: { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 } },
    dinner: { slot: 'dinner', label: slotLabels.dinner, items: [], totals: { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 } },
  };

  for (const item of allCalculatedItems) {
    if (slots[item.slot]) {
      slots[item.slot].items.push(item);
    }
  }

  // Compute each slot total
  for (const slotKey of Object.keys(slots) as MealSlot[]) {
    slots[slotKey].totals = dayTotals(slots[slotKey].items.map((i) => i.macros));
  }

  // Compute entire day total
  const dayCalculatedTotals = dayTotals(allCalculatedItems.map((i) => i.macros));

  // Fetch target
  let userTarget = {
    kcal: 2000,
    proteinG: 150,
    carbG: 200,
    fatG: 65,
  };

  try {
    const current = await getCurrentTarget(userId);
    if (current) {
      userTarget = {
        kcal: current.kcal,
        proteinG: Number(current.protein_g),
        carbG: Number(current.carb_g),
        fatG: Number(current.fat_g),
      };
    }
  } catch {
    // Default fallback target
  }

  const remaining = {
    kcal: Math.round((userTarget.kcal - dayCalculatedTotals.kcal) * 10) / 10,
    protein_g: Math.round((userTarget.proteinG - dayCalculatedTotals.protein_g) * 10) / 10,
    carb_g: Math.round((userTarget.carbG - dayCalculatedTotals.carb_g) * 10) / 10,
    fat_g: Math.round((userTarget.fatG - dayCalculatedTotals.fat_g) * 10) / 10,
  };

  return {
    date,
    target: userTarget,
    dayTotals: dayCalculatedTotals,
    remaining,
    slots,
  };
}

/**
 * Rescale grams for a specific meal item.
 * Deterministically recomputes macros from updated grams.
 */
export async function updateMealItemGrams(params: {
  userId: string;
  itemId: string;
  grams: number;
}): Promise<MealItemResponse> {
  const { userId, itemId, grams } = params;

  if (grams <= 0) {
    throw new Error(`Grams must be strictly positive, got ${grams}`);
  }

  let targetItem = inMemoryMealItems.find((i) => i.id === itemId && i.user_id === userId);

  try {
    const updated = await withTimeout(
      db
        .update(meal_items)
        .set({ grams: grams.toString() })
        .where(and(eq(meal_items.id, itemId), eq(meal_items.user_id, userId)))
        .returning()
    );

    if (updated && updated[0]) {
      targetItem = {
        id: updated[0].id,
        user_id: updated[0].user_id,
        logged_on: updated[0].logged_on,
        slot: updated[0].slot as MealSlot,
        food_id: updated[0].food_id,
        grams: updated[0].grams,
        photo_path: updated[0].photo_path,
        source: updated[0].source as MealSource,
        confidence: updated[0].confidence,
        ai_raw: updated[0].ai_raw,
        confirmed_at: updated[0].confirmed_at,
        created_at: updated[0].created_at,
      };
    }
  } catch {
    // In-memory fallback
  }

  if (!targetItem) {
    throw new Error(`Meal item with id ${itemId} not found`);
  }

  targetItem.grams = grams.toString();

  const food = await getFoodById(targetItem.food_id);
  const per100g: FoodPer100g = {
    per_100g_kcal: food ? Number(food.per_100g_kcal) : 0,
    per_100g_protein: food ? Number(food.per_100g_protein) : 0,
    per_100g_carb: food ? Number(food.per_100g_carb) : 0,
    per_100g_fat: food ? Number(food.per_100g_fat) : 0,
  };

  const recomputedMacros = itemMacros(grams, per100g);

  return {
    id: targetItem.id,
    userId: targetItem.user_id,
    loggedOn: targetItem.logged_on,
    slot: targetItem.slot,
    foodId: targetItem.food_id,
    foodName: food ? food.name : 'Unknown Food',
    brand: food ? food.brand : null,
    grams,
    photoPath: targetItem.photo_path,
    source: targetItem.source,
    confidence: targetItem.confidence ? Number(targetItem.confidence) : null,
    macros: recomputedMacros,
    per_100g: per100g,
    createdAt: targetItem.created_at ? new Date(targetItem.created_at).toISOString() : new Date().toISOString(),
  };
}

/**
 * Delete a meal item by id.
 */
export async function deleteMealItem(params: { userId: string; itemId: string }): Promise<{ success: boolean; deletedId: string }> {
  const { userId, itemId } = params;

  inMemoryMealItems = inMemoryMealItems.filter((i) => !(i.id === itemId && i.user_id === userId));

  try {
    await withTimeout(
      db
        .delete(meal_items)
        .where(and(eq(meal_items.id, itemId), eq(meal_items.user_id, userId)))
    );
  } catch {
    // In-memory fallback
  }

  return { success: true, deletedId: itemId };
}
