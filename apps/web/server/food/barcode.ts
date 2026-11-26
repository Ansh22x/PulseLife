import { db } from '@/server/db';
import { foods } from '@/server/db/schema';
import { eq } from 'drizzle-orm';
import seedFoods from '@/test/fixtures/foods.json';
import { FoodItemResult } from './search';

export async function lookupBarcode(code: string): Promise<FoodItemResult | null> {
  const cleanCode = code.trim();
  if (!cleanCode) return null;

  // 1. Check database first
  try {
    const dbHit = await db.select().from(foods).where(eq(foods.barcode, cleanCode)).limit(1);
    if (dbHit.length > 0) {
      const f = dbHit[0];
      return {
        id: f.id,
        name: f.name,
        brand: f.brand,
        barcode: f.barcode,
        per_100g_kcal: parseFloat(f.per_100g_kcal),
        per_100g_protein: parseFloat(f.per_100g_protein),
        per_100g_carb: parseFloat(f.per_100g_carb),
        per_100g_fat: parseFloat(f.per_100g_fat),
        serving_g: f.serving_g ? parseFloat(f.serving_g) : null,
        source: f.source,
      };
    }
  } catch {
    // Continue to fixture & external lookup
  }

  // 2. Check local seed fixture
  const fixtureHit = (seedFoods as FoodItemResult[]).find((f) => f.barcode === cleanCode);
  if (fixtureHit) {
    return fixtureHit;
  }

  // 3. Open Food Facts Live API Fallback
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanCode)}.json`, {
      headers: {
        'User-Agent': 'PulseLifeFitnessApp/1.0 (contact@pulselife.local)',
      },
      signal: AbortSignal.timeout(2500),
      next: { revalidate: 86400 }, // Cache 24 hours
    });

    if (!res.ok) return null;
    const data = await res.json();

    if (data.status === 1 && data.product) {
      const p = data.product;
      const nutriments = p.nutriments || {};

      const kcal = nutriments['energy-kcal_100g'] ?? nutriments['energy-kcal_value'] ?? 0;
      const protein = nutriments['proteins_100g'] ?? 0;
      const carbs = nutriments['carbohydrates_100g'] ?? 0;
      const fat = nutriments['fat_100g'] ?? 0;
      const serving = p.serving_quantity ? parseFloat(p.serving_quantity) : null;

      const newFoodItem: FoodItemResult = {
        id: `off-${cleanCode}`,
        name: p.product_name || p.product_name_en || 'Unknown Product',
        brand: p.brands || null,
        barcode: cleanCode,
        per_100g_kcal: Math.round(Number(kcal) * 10) / 10,
        per_100g_protein: Math.round(Number(protein) * 10) / 10,
        per_100g_carb: Math.round(Number(carbs) * 10) / 10,
        per_100g_fat: Math.round(Number(fat) * 10) / 10,
        serving_g: serving,
        source: 'open_food_facts',
      };

      // Ingest into local DB asynchronously
      try {
        await db.insert(foods).values({
          name: newFoodItem.name,
          brand: newFoodItem.brand,
          barcode: cleanCode,
          per_100g_kcal: newFoodItem.per_100g_kcal.toString(),
          per_100g_protein: newFoodItem.per_100g_protein.toString(),
          per_100g_carb: newFoodItem.per_100g_carb.toString(),
          per_100g_fat: newFoodItem.per_100g_fat.toString(),
          serving_g: newFoodItem.serving_g ? newFoodItem.serving_g.toString() : null,
          source: 'open_food_facts',
        });
      } catch {
        // Ignore if DB is in mock mode or duplicate conflict
      }

      return newFoodItem;
    }
  } catch {
    // If external network is unreachable, return null
  }

  return null;
}
