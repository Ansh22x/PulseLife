import { getExercises } from '@/server/services/workout.service';
import {
  PlanGenerationInput,
  GeneratedPlanResult,
  validateAndRepairPlan,
  buildDeterministicSplit,
} from '@pulselife/domain';

export * from '@pulselife/domain';

/**
 * AI Workout Plan Generator
 * Attempts Gemini 2.5 Flash invocation with JSON schema,
 * falls back cleanly to deterministic planner,
 * and always runs validation & drop-and-repair against database exercises.
 */
export async function generateWorkoutSplit(
  input: PlanGenerationInput
): Promise<GeneratedPlanResult> {
  const exercises = await getExercises();
  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey) {
    try {
      const exerciseCatalog = exercises.map((e) => ({
        id: e.id,
        name: e.name,
        muscle_group: e.muscle_group,
        is_compound: e.is_compound,
        equipment: e.equipment,
      }));

      const systemPrompt = `You are an elite exercise scientist and strength coach.
Generate a structured workout split as JSON.
CRITICAL RULES:
1. ONLY return exercise_ids from the provided catalog.
2. Volume MUST be 10–20 sets per muscle group per week.
3. Compound exercises MUST come first in every day.
4. Structure days according to the user's requested days_per_week.
Catalog: ${JSON.stringify(exerciseCatalog)}`;

      const userPrompt = `Create a ${input.days_per_week}-day split for goal: ${input.goal}, experience: ${input.experience || 'intermediate'}.`;

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
              },
            ],
            generationConfig: {
              temperature: 0,
              responseMimeType: 'application/json',
            },
          }),
        }
      );

      if (res.ok) {
        const json = await res.json();
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && Array.isArray(parsed.days)) {
            return validateAndRepairPlan(parsed, exercises, input.goal);
          }
        }
      }
    } catch {
      // Fallback below
    }
  }

  return buildDeterministicSplit(input, exercises);
}
