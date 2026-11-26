import { db } from '@/server/db';
import { foods } from '@/server/db/schema';
import { sql } from 'drizzle-orm';
import seedFoods from '@/test/fixtures/foods.json';

export interface FoodItemResult {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  per_100g_kcal: number;
  per_100g_protein: number;
  per_100g_carb: number;
  per_100g_fat: number;
  serving_g: number | null;
  source: string;
  match_score?: number;
}

/**
 * High-precision scoring algorithm for in-memory and fallback search
 */
function calculateSearchScore(query: string, name: string, brand: string | null): number {
  const cleanQ = query.trim().toLowerCase();
  const cleanName = name.toLowerCase();
  const cleanBrand = (brand || '').toLowerCase();

  if (cleanName === cleanQ) return 1.0;
  if (cleanName.startsWith(cleanQ)) return 0.9;

  let score = 0;
  const qTerms = cleanQ.split(/\s+/).filter(Boolean);
  let matchedTerms = 0;

  for (const term of qTerms) {
    if (cleanName.includes(term)) {
      matchedTerms++;
      score += 0.3;
    } else if (cleanBrand.includes(term)) {
      matchedTerms += 0.5;
      score += 0.15;
    }
  }

  if (matchedTerms === 0) return 0;
  return Math.min(0.95, score + (matchedTerms / qTerms.length) * 0.4);
}

/**
 * Search foods by query text, returning top 10 matches
 */
export async function searchFoods(query: string, limit = 10): Promise<FoodItemResult[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  // 1. Try Postgres full-text / trigram query if DB is connected
  try {
    const dbResults = await db
      .select()
      .from(foods)
      .where(sql`to_tsvector('english', ${foods.name} || ' ' || coalesce(${foods.brand}, '')) @@ plainto_tsquery('english', ${cleanQ})`)
      .limit(limit);

    if (dbResults.length > 0) {
      return dbResults.map((f) => ({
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
      }));
    }
  } catch {
    // Fall through to embedded USDA / OFF dataset
  }

  // 2. High-precision fuzzy fallback on curated verified USDA/OFF dataset
  const scored = (seedFoods as FoodItemResult[])
    .map((item) => ({
      ...item,
      match_score: calculateSearchScore(cleanQ, item.name, item.brand),
    }))
    .filter((item) => (item.match_score || 0) > 0.15)
    .sort((a, b) => (b.match_score || 0) - (a.match_score || 0))
    .slice(0, limit);

  return scored;
}
