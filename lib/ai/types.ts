import { z } from 'zod';
import { MacroBreakdown, FoodPer100g } from '@/lib/calc/nutrition';

/**
 * Raw item schema returned by vision or text model.
 * STRICT ENFORCEMENT: Model must NEVER return calories or macro totals.
 */
export const AiExtractedItemSchema = z.object({
  name: z.string().min(1, 'Food name is required'),
  estimated_grams: z.number().positive('Estimated grams must be positive'),
  confidence: z.number().min(0).max(1, 'Confidence must be between 0 and 1'),
  state: z.enum(['raw', 'cooked']).default('cooked'),
  bounding_box: z
    .tuple([z.number(), z.number(), z.number(), z.number()])
    .optional(),
  assumptions: z.array(z.string()).default([]),
});

export type AiExtractedItem = z.infer<typeof AiExtractedItemSchema>;

export const AiAnalysisResponseSchema = z.object({
  items: z.array(AiExtractedItemSchema).max(6, 'Max 6 items per meal snap'),
  assumed_context: z.string().describe('Plate size, visible oil/sauce, stacking, and visual cues'),
  assumptions: z.array(z.string()).default([]),
});

export type AiAnalysisResponse = z.infer<typeof AiAnalysisResponseSchema>;

/**
 * Candidate item combined with deterministic food matching
 */
export interface MealCandidateItem {
  id: string; // temp unique id
  ai_name: string;
  estimated_grams: number;
  confidence: number;
  state: 'raw' | 'cooked';
  assumptions: string[];
  matched_food_id: string | null;
  matched_food_name: string | null;
  matched_food_brand: string | null;
  per_100g: FoodPer100g | null;
  similarity: number;
  needs_manual: boolean;
  user_confirmed: boolean; // required for confidence < 0.7
  grams: number; // default to estimated_grams, adjustable by user
  computed_macros: MacroBreakdown | null;
}

export interface MealAnalysisResult {
  candidates: MealCandidateItem[];
  assumed_context: string;
  assumptions: string[];
  uncommitted: true;
}
