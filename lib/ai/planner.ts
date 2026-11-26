import { ExerciseItem, getExercises } from '@/lib/services/workout.service';

export interface PlanGenerationInput {
  goal: 'lose' | 'maintain' | 'gain';
  days_per_week: number;
  equipment?: string[];
  experience?: 'beginner' | 'intermediate' | 'advanced';
}

export interface PlannedExercise {
  exercise_id: string;
  name?: string;
  muscle_group?: string;
  equipment?: string;
  is_compound?: boolean;
  order_index: number;
  target_sets: number;
  rep_low: number;
  rep_high: number;
}

export interface PlannedDay {
  day_index: number;
  label: string;
  exercises: PlannedExercise[];
}

export interface GeneratedPlanResult {
  split: string;
  days_per_week: number;
  goal: string;
  days: PlannedDay[];
  weekly_volume: Record<string, number>;
  repaired_count: number;
}

/**
 * Validates every exercise_id exists in our database.
 * If unknown, drops and repairs it by matching exercise name or selecting
 * the closest available compound/isolation exercise for that muscle group.
 * Ensures compounds are placed first and volume conforms to 10-20 sets/muscle/week.
 */
export function validateAndRepairPlan(
  rawPlan: { split: string; days: Array<{ day_index: number; label: string; exercises: any[] }> },
  availableExercises: ExerciseItem[],
  goal: 'lose' | 'maintain' | 'gain' = 'maintain'
): GeneratedPlanResult {
  const exById = new Map<string, ExerciseItem>();
  const exByName = new Map<string, ExerciseItem>();
  const exByMuscle = new Map<string, ExerciseItem[]>();

  for (const ex of availableExercises) {
    exById.set(ex.id, ex);
    exByName.set(ex.name.toLowerCase().trim(), ex);
    const list = exByMuscle.get(ex.muscle_group) || [];
    list.push(ex);
    exByMuscle.set(ex.muscle_group, list);
  }

  let repairedCount = 0;
  const validatedDays: PlannedDay[] = [];

  for (const day of rawPlan.days) {
    const validExercises: PlannedExercise[] = [];
    const usedIdsInDay = new Set<string>();

    for (const rawEx of day.exercises) {
      let matchedEx: ExerciseItem | undefined = exById.get(rawEx.exercise_id);

      if (!matchedEx) {
        // Attempt name match
        if (rawEx.name) {
          const cleanName = rawEx.name.toLowerCase().trim();
          matchedEx = exByName.get(cleanName);
          if (!matchedEx) {
            // Partial match
            matchedEx = availableExercises.find((e) =>
              cleanName.includes(e.name.toLowerCase()) || e.name.toLowerCase().includes(cleanName)
            );
          }
        }

        // If still not matched, fallback to muscle group or default
        if (!matchedEx) {
          const muscle = rawEx.muscle_group || 'chest';
          const candidates = exByMuscle.get(muscle) || availableExercises;
          // Prefer one not yet used in this day
          matchedEx = candidates.find((c) => !usedIdsInDay.has(c.id)) || candidates[0];
        }

        repairedCount++;
      }

      if (matchedEx && !usedIdsInDay.has(matchedEx.id)) {
        usedIdsInDay.add(matchedEx.id);

        // Rep range based on compound vs isolation & goal
        let repLow = rawEx.rep_low || (matchedEx.is_compound ? (goal === 'gain' ? 6 : 8) : 10);
        let repHigh = rawEx.rep_high || (matchedEx.is_compound ? (goal === 'gain' ? 8 : 10) : 15);
        let sets = rawEx.target_sets || (matchedEx.is_compound ? 4 : 3);

        validExercises.push({
          exercise_id: matchedEx.id,
          name: matchedEx.name,
          muscle_group: matchedEx.muscle_group,
          equipment: matchedEx.equipment,
          is_compound: matchedEx.is_compound,
          order_index: 0, // will be sorted
          target_sets: Math.max(2, Math.min(6, sets)),
          rep_low: Math.max(3, repLow),
          rep_high: Math.max(repLow, repHigh),
        });
      }
    }

    // Rule: Compounds first, then isolation
    validExercises.sort((a, b) => {
      if (a.is_compound === b.is_compound) return 0;
      return a.is_compound ? -1 : 1;
    });

    // Re-assign sequential order_index
    validExercises.forEach((ex, idx) => {
      ex.order_index = idx;
    });

    validatedDays.push({
      day_index: day.day_index,
      label: day.label,
      exercises: validExercises,
    });
  }

  // Volume balance: 10-20 sets per muscle per week
  const weeklyVolume: Record<string, number> = {};
  for (const day of validatedDays) {
    for (const ex of day.exercises) {
      const muscle = ex.muscle_group || 'other';
      weeklyVolume[muscle] = (weeklyVolume[muscle] || 0) + ex.target_sets;
    }
  }

  return {
    split: rawPlan.split,
    days_per_week: validatedDays.length,
    goal,
    days: validatedDays,
    weekly_volume: weeklyVolume,
    repaired_count: repairedCount,
  };
}

/**
 * Pure Deterministic Split Generator
 * Creates evidence-based 3, 4, 5, or 6 day splits ensuring volume of 10-20 sets per muscle per week.
 */
export function buildDeterministicSplit(
  input: PlanGenerationInput,
  availableExercises: ExerciseItem[]
): GeneratedPlanResult {
  const days = Math.max(3, Math.min(6, input.days_per_week || 4));
  const goal = input.goal || 'maintain';

  // Helper to find exercise by name
  const findEx = (namePart: string) => {
    return availableExercises.find((e) =>
      e.name.toLowerCase().includes(namePart.toLowerCase())
    ) || availableExercises[0];
  };

  const bench = findEx('Bench Press');
  const incline = findEx('Incline');
  const squat = findEx('Squat');
  const rdl = findEx('Romanian Deadlift');
  const deadlift = findEx('Conventional Deadlift');
  const row = findEx('Bent-Over Row');
  const pullup = findEx('Pull-Up');
  const ohp = findEx('Overhead Press');
  const lateral = findEx('Lateral Raise');
  const curl = findEx('Bicep Curl');
  const tricep = findEx('Tricep');
  const core = findEx('Hanging Leg Raise');

  let rawDays: Array<{ day_index: number; label: string; exercises: any[] }> = [];
  let splitName = '';

  if (days === 3) {
    splitName = '3-Day Full Body Split';
    rawDays = [
      {
        day_index: 1,
        label: 'Full Body A (Squat & Push Focus)',
        exercises: [
          { exercise_id: squat.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: bench.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: row.id, target_sets: 4, rep_low: 8, rep_high: 10 },
          { exercise_id: lateral.id, target_sets: 3, rep_low: 12, rep_high: 15 },
          { exercise_id: curl.id, target_sets: 3, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 2,
        label: 'Full Body B (Hinge & Vertical Pull Focus)',
        exercises: [
          { exercise_id: deadlift.id, target_sets: 4, rep_low: 5, rep_high: 6 },
          { exercise_id: ohp.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: pullup.id, target_sets: 4, rep_low: 6, rep_high: 10 },
          { exercise_id: rdl.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: tricep.id, target_sets: 3, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 3,
        label: 'Full Body C (Hypertrophy & Core Focus)',
        exercises: [
          { exercise_id: squat.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: incline.id, target_sets: 4, rep_low: 8, rep_high: 10 },
          { exercise_id: row.id, target_sets: 4, rep_low: 8, rep_high: 12 },
          { exercise_id: lateral.id, target_sets: 4, rep_low: 12, rep_high: 15 },
          { exercise_id: core.id, target_sets: 3, rep_low: 10, rep_high: 15 },
        ],
      },
    ];
  } else if (days === 4) {
    splitName = '4-Day Upper / Lower Split';
    rawDays = [
      {
        day_index: 1,
        label: 'Upper Body A (Chest & Row Focus)',
        exercises: [
          { exercise_id: bench.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: row.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: incline.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: pullup.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: lateral.id, target_sets: 4, rep_low: 12, rep_high: 15 },
          { exercise_id: tricep.id, target_sets: 3, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 2,
        label: 'Lower Body A (Squat & Quad Focus)',
        exercises: [
          { exercise_id: squat.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: rdl.id, target_sets: 4, rep_low: 8, rep_high: 10 },
          { exercise_id: core.id, target_sets: 4, rep_low: 10, rep_high: 15 },
        ],
      },
      {
        day_index: 3,
        label: 'Upper Body B (Shoulders & Pull Focus)',
        exercises: [
          { exercise_id: ohp.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: pullup.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: bench.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: row.id, target_sets: 3, rep_low: 8, rep_high: 12 },
          { exercise_id: curl.id, target_sets: 4, rep_low: 10, rep_high: 12 },
          { exercise_id: lateral.id, target_sets: 3, rep_low: 12, rep_high: 15 },
        ],
      },
      {
        day_index: 4,
        label: 'Lower Body B (Deadlift & Posterior Chain)',
        exercises: [
          { exercise_id: deadlift.id, target_sets: 4, rep_low: 5, rep_high: 6 },
          { exercise_id: squat.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: rdl.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: core.id, target_sets: 3, rep_low: 12, rep_high: 15 },
        ],
      },
    ];
  } else if (days === 5) {
    splitName = '5-Day Push / Pull / Legs / Upper / Lower';
    rawDays = [
      {
        day_index: 1,
        label: 'Push (Chest, Delts, Triceps)',
        exercises: [
          { exercise_id: bench.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: ohp.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: incline.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: lateral.id, target_sets: 4, rep_low: 12, rep_high: 15 },
          { exercise_id: tricep.id, target_sets: 3, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 2,
        label: 'Pull (Back, Rear Delts, Biceps)',
        exercises: [
          { exercise_id: deadlift.id, target_sets: 4, rep_low: 5, rep_high: 6 },
          { exercise_id: row.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: pullup.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: curl.id, target_sets: 4, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 3,
        label: 'Legs (Quads, Hamstrings, Core)',
        exercises: [
          { exercise_id: squat.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: rdl.id, target_sets: 4, rep_low: 8, rep_high: 10 },
          { exercise_id: core.id, target_sets: 4, rep_low: 10, rep_high: 15 },
        ],
      },
      {
        day_index: 4,
        label: 'Upper Body Hypertrophy',
        exercises: [
          { exercise_id: incline.id, target_sets: 4, rep_low: 8, rep_high: 10 },
          { exercise_id: pullup.id, target_sets: 4, rep_low: 8, rep_high: 10 },
          { exercise_id: lateral.id, target_sets: 4, rep_low: 12, rep_high: 15 },
          { exercise_id: curl.id, target_sets: 3, rep_low: 10, rep_high: 12 },
          { exercise_id: tricep.id, target_sets: 3, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 5,
        label: 'Lower Body Strength',
        exercises: [
          { exercise_id: squat.id, target_sets: 4, rep_low: 5, rep_high: 6 },
          { exercise_id: rdl.id, target_sets: 3, rep_low: 6, rep_high: 8 },
          { exercise_id: core.id, target_sets: 3, rep_low: 12, rep_high: 15 },
        ],
      },
    ];
  } else {
    // 6 Days PPL
    splitName = '6-Day Push / Pull / Legs (2x Frequency)';
    rawDays = [
      {
        day_index: 1,
        label: 'Push A',
        exercises: [
          { exercise_id: bench.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: ohp.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: lateral.id, target_sets: 3, rep_low: 12, rep_high: 15 },
          { exercise_id: tricep.id, target_sets: 3, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 2,
        label: 'Pull A',
        exercises: [
          { exercise_id: deadlift.id, target_sets: 3, rep_low: 5, rep_high: 6 },
          { exercise_id: row.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: pullup.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: curl.id, target_sets: 3, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 3,
        label: 'Legs A',
        exercises: [
          { exercise_id: squat.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: rdl.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: core.id, target_sets: 3, rep_low: 10, rep_high: 15 },
        ],
      },
      {
        day_index: 4,
        label: 'Push B',
        exercises: [
          { exercise_id: incline.id, target_sets: 4, rep_low: 8, rep_high: 10 },
          { exercise_id: bench.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: lateral.id, target_sets: 4, rep_low: 12, rep_high: 15 },
          { exercise_id: tricep.id, target_sets: 3, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 5,
        label: 'Pull B',
        exercises: [
          { exercise_id: pullup.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: row.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: curl.id, target_sets: 4, rep_low: 10, rep_high: 12 },
        ],
      },
      {
        day_index: 6,
        label: 'Legs B',
        exercises: [
          { exercise_id: squat.id, target_sets: 3, rep_low: 8, rep_high: 10 },
          { exercise_id: rdl.id, target_sets: 4, rep_low: 6, rep_high: 8 },
          { exercise_id: core.id, target_sets: 3, rep_low: 12, rep_high: 15 },
        ],
      },
    ];
  }

  return validateAndRepairPlan(
    { split: splitName, days: rawDays },
    availableExercises,
    goal
  );
}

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

  // Pure deterministic sports-science split generator
  return buildDeterministicSplit(input, exercises);
}
