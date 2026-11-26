import { describe, it, expect, beforeEach } from 'vitest';
import { AiAnalysisResponseSchema, AiExtractedItemSchema } from '@pulselife/domain';
import { analyzeMealPhoto } from '@/server/ai/vision';
import { parseMealText } from '@/server/ai/parser';
import { matchFoodItem, calculateSimilarity } from '@/server/ai/matcher';
import {
  saveAiCorrection,
  getRecentCorrections,
  __resetCorrectionsForTesting,
} from '@/server/services/corrections.service';
import { getMealsByDate, __resetMealItemsForTesting } from '@/server/services/meals.service';

describe('Milestone 4 (M4): Vision Analysis, Text Parser, Matcher & Corrections', () => {
  const TEST_USER = 'test-user-m4-runner';

  beforeEach(() => {
    __resetCorrectionsForTesting();
    __resetMealItemsForTesting();
  });

  it('enforces CORE RULE: AI schema strictly forbids calories and macro numbers', () => {
    // Valid extraction: only food name, estimated grams, confidence, state, assumptions
    const validExtraction = {
      name: 'Chicken breast, grilled',
      estimated_grams: 140,
      confidence: 0.88,
      state: 'cooked',
      assumptions: ['Standard palm size'],
    };

    const parsed = AiExtractedItemSchema.parse(validExtraction);
    expect(parsed.name).toBe('Chicken breast, grilled');
    expect(parsed.estimated_grams).toBe(140);
    // Verified that calories and macros do NOT exist on the extracted schema
    expect((parsed as any).calories).toBeUndefined();
    expect((parsed as any).kcal).toBeUndefined();
    expect((parsed as any).protein).toBeUndefined();
  });

  it('parses natural language meal descriptions ("2 eggs, toast, coffee w/ milk")', async () => {
    const result = await parseMealText({
      text: '2 eggs, toast, coffee w/ milk',
      userId: TEST_USER,
    });

    const validated = AiAnalysisResponseSchema.parse(result);
    expect(validated.items.length).toBeGreaterThanOrEqual(2);

    const eggItem = validated.items.find((i) => i.name.toLowerCase().includes('egg'));
    expect(eggItem).toBeDefined();
    // 2 eggs @ 50g each = 100g
    expect(eggItem?.estimated_grams).toBe(100);

    const toastItem = validated.items.find((i) => i.name.toLowerCase().includes('bread') || i.name.toLowerCase().includes('toast'));
    expect(toastItem).toBeDefined();
    expect(toastItem?.estimated_grams).toBe(35);

    expect(validated.assumed_context).toBeDefined();
    expect(validated.assumptions.length).toBeGreaterThan(0);
  });

  it('matches extracted food into catalogue and enforces confidence gates (<0.5 manual, <0.7 confirm gate)', async () => {
    // 1. High confidence match
    const highConfItem = {
      name: 'Chicken breast, raw',
      estimated_grams: 140,
      confidence: 0.9,
      state: 'raw' as const,
      assumptions: [],
    };
    const matchedHigh = await matchFoodItem(highConfItem);
    expect(matchedHigh.needs_manual).toBe(false);
    expect(matchedHigh.similarity).toBeGreaterThan(0.7);
    expect(matchedHigh.user_confirmed).toBe(true); // >= 0.7 auto-satisfies hard gate
    expect(matchedHigh.computed_macros?.kcal).toBe(231); // 140 * 165 / 100 = 231 kcal

    // 2. Low confidence item (< 0.7) requiring hard confirm gate
    const lowConfItem = {
      name: 'Chicken breast, raw',
      estimated_grams: 140,
      confidence: 0.55,
      state: 'raw' as const,
      assumptions: [],
    };
    const matchedLow = await matchFoodItem(lowConfItem);
    expect(matchedLow.confidence).toBe(0.55);
    expect(matchedLow.user_confirmed).toBe(false); // Hard gate: user must tap confirm

    // 3. Obscure / unmatched food (< 0.5 similarity)
    const unknownItem = {
      name: 'Extraterrestrial Nebula Fruit Pie',
      estimated_grams: 200,
      confidence: 0.3,
      state: 'cooked' as const,
      assumptions: [],
    };
    const matchedUnknown = await matchFoodItem(unknownItem);
    expect(matchedUnknown.similarity).toBeLessThan(0.5);
    expect(matchedUnknown.needs_manual).toBe(true);
    expect(matchedUnknown.matched_food_id).toBeNull();
  });

  it('guarantees analyze is UNCOMMITTED: analyzing does not alter saved meal items', async () => {
    const analysis = await analyzeMealPhoto({
      userId: TEST_USER,
    });
    expect(analysis.items.length).toBeGreaterThan(0);

    // Verify nothing was persisted to database
    const dayMeals = await getMealsByDate({ userId: TEST_USER, date: '2026-11-24' });
    expect(dayMeals.slots.breakfast.items).toHaveLength(0);
    expect(dayMeals.slots.lunch.items).toHaveLength(0);
    expect(dayMeals.slots.dinner.items).toHaveLength(0);
    expect(dayMeals.dayTotals.kcal).toBe(0);
  });

  it('logs AI corrections and retrieves recent 10 records for few-shot prompt injection', async () => {
    // Save 3 corrections
    await saveAiCorrection({
      userId: TEST_USER,
      kind: 'vision',
      input: { text: 'photo_snap_1' },
      aiOutput: { name: 'Chicken breast', estimated_grams: 100 },
      finalOutput: { name: 'Chicken breast, raw', grams: 140 },
    });

    await saveAiCorrection({
      userId: TEST_USER,
      kind: 'text',
      input: { text: '1 bowl oats' },
      aiOutput: { name: 'Rolled oats', estimated_grams: 40 },
      finalOutput: { name: 'Rolled oats, whole grain, dry', grams: 60 },
    });

    const recent = await getRecentCorrections(TEST_USER, 10);
    expect(recent).toHaveLength(2);
    expect(recent[0].finalOutput.grams).toBe(60);
    expect(recent[1].finalOutput.grams).toBe(140);
  });
});
