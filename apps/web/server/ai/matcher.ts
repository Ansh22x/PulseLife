import seedFoods from '@/test/fixtures/foods.json';
import { db } from '@/server/db';
import { foods } from '@/server/db/schema';
import { AiExtractedItem, MealCandidateItem } from '@pulselife/domain';
import { itemMacros, FoodPer100g } from '@pulselife/domain';

/**
 * Calculates string similarity between AI food name and catalog name
 */
export function calculateSimilarity(
  aiName: string,
  catalogName: string,
  aiState?: 'raw' | 'cooked'
): number {
  const cleanAi = aiName.toLowerCase().trim();
  const cleanCat = catalogName.toLowerCase().trim();

  if (cleanAi === cleanCat) return 1.0;

  const aiTokens = cleanAi.split(/[\s,]+/).filter(Boolean);
  const catTokens = cleanCat.split(/[\s,]+/).filter(Boolean);

  if (aiTokens.length === 0 || catTokens.length === 0) return 0;

  let matchedTokens = 0;
  for (const token of aiTokens) {
    if (catTokens.some((ct) => ct.includes(token) || token.includes(ct))) {
      matchedTokens++;
    }
  }

  let score = (matchedTokens / Math.max(aiTokens.length, catTokens.length)) * 0.85;

  // State match bonus or penalty
  if (aiState) {
    const isCatCooked = cleanCat.includes('cooked') || cleanCat.includes('grilled') || cleanCat.includes('roasted') || cleanCat.includes('boiled');
    const isCatRaw = cleanCat.includes('raw') || cleanCat.includes('fresh');

    if (aiState === 'cooked' && isCatCooked) {
      score += 0.15;
    } else if (aiState === 'raw' && isCatRaw) {
      score += 0.15;
    } else if (aiState === 'cooked' && isCatRaw) {
      score -= 0.1;
    } else if (aiState === 'raw' && isCatCooked) {
      score -= 0.1;
    }
  }

  return Math.max(0, Math.min(1.0, Math.round(score * 100) / 100));
}

/**
 * Matches an extracted AI item against catalog foods.
 * Flags `needs_manual: true` if similarity < 0.5.
 */
export async function matchFoodItem(item: AiExtractedItem): Promise<MealCandidateItem> {
  const candidateId = `cand-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  let bestMatch: any = null;
  let bestScore = 0;

  // Search seed foods fixture
  for (const f of seedFoods) {
    const score = calculateSimilarity(item.name, f.name, item.state);
    if (score > bestScore) {
      bestScore = score;
      bestMatch = f;
    }
  }

  // If score < 0.7, also query database if available
  if (bestScore < 0.7) {
    try {
      const rows = await db.select().from(foods).limit(50);
      for (const row of rows) {
        const score = calculateSimilarity(item.name, row.name, item.state);
        if (score > bestScore) {
          bestScore = score;
          bestMatch = {
            id: row.id,
            name: row.name,
            brand: row.brand,
            per_100g_kcal: Number(row.per_100g_kcal),
            per_100g_protein: Number(row.per_100g_protein),
            per_100g_carb: Number(row.per_100g_carb),
            per_100g_fat: Number(row.per_100g_fat),
            serving_g: row.serving_g ? Number(row.serving_g) : null,
            source: row.source,
          };
        }
      }
    } catch {
      // Offline fallback
    }
  }

  const needsManual = bestScore < 0.5 || !bestMatch;
  const initialGrams = item.estimated_grams;

  let per100g: FoodPer100g | null = null;
  let computedMacros = null;

  if (bestMatch && !needsManual) {
    per100g = {
      per_100g_kcal: Number(bestMatch.per_100g_kcal),
      per_100g_protein: Number(bestMatch.per_100g_protein),
      per_100g_carb: Number(bestMatch.per_100g_carb),
      per_100g_fat: Number(bestMatch.per_100g_fat),
    };
    computedMacros = itemMacros(initialGrams, per100g);
  }

  return {
    id: candidateId,
    ai_name: item.name,
    estimated_grams: initialGrams,
    confidence: item.confidence,
    state: item.state,
    assumptions: item.assumptions || [],
    matched_food_id: bestMatch && !needsManual ? bestMatch.id : null,
    matched_food_name: bestMatch && !needsManual ? bestMatch.name : null,
    matched_food_brand: bestMatch && !needsManual ? (bestMatch.brand || null) : null,
    per_100g: per100g,
    similarity: bestScore,
    needs_manual: needsManual,
    user_confirmed: item.confidence >= 0.7, // Hard gate: items below 0.7 require user confirmation
    grams: initialGrams,
    computed_macros: computedMacros,
  };
}
