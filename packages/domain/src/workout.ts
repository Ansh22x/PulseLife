/**
 * Pure Deterministic Workout & Lifting Calculations
 * ZERO imports from database or AI. Pure in, pure out.
 */

export interface PlateCalculationResult {
  targetWeightKg: number;
  barWeightKg: number;
  weightPerSide: number;
  platesPerSide: number[];
  actualTotalKg: number;
  remainderKg: number;
}

const STANDARD_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25];

/**
 * Deterministic Barbell Plate Calculator
 * Calculates the exact plates to load per side using a greedy algorithm.
 */
export function calculatePlates(
  targetWeightKg: number,
  barWeightKg = 20,
  availablePlates: number[] = STANDARD_PLATES_KG
): PlateCalculationResult {
  if (targetWeightKg <= barWeightKg) {
    return {
      targetWeightKg,
      barWeightKg,
      weightPerSide: 0,
      platesPerSide: [],
      actualTotalKg: barWeightKg,
      remainderKg: Math.max(0, targetWeightKg - barWeightKg),
    };
  }

  const sortedPlates = [...availablePlates].sort((a, b) => b - a);
  let neededPerSide = Math.floor(((targetWeightKg - barWeightKg) / 2) * 100) / 100;
  const initialNeeded = neededPerSide;
  const loadedPlates: number[] = [];

  for (const plate of sortedPlates) {
    while (neededPerSide >= plate - 0.001) {
      loadedPlates.push(plate);
      neededPerSide = Math.round((neededPerSide - plate) * 100) / 100;
    }
  }

  const actualPerSide = loadedPlates.reduce((acc, p) => acc + p, 0);
  const actualTotalKg = barWeightKg + actualPerSide * 2;
  const remainderKg = Math.round((targetWeightKg - actualTotalKg) * 100) / 100;

  return {
    targetWeightKg,
    barWeightKg,
    weightPerSide: initialNeeded,
    platesPerSide: loadedPlates,
    actualTotalKg,
    remainderKg,
  };
}

export interface RoutineSetInput {
  exercise_id: string;
  exercise_name: string;
  weight_kg: number;
  reps: number;
}

export interface DerivedRoutineExercise {
  exerciseId: string;
  exerciseName: string;
  targetSets: number;
  repMin: number;
  repMax: number;
  suggestedWeightKg: number;
}

export interface DerivedRoutine {
  defaultName: string;
  exercises: DerivedRoutineExercise[];
}

/**
 * Sensibly rounds a min-max rep range.
 * - Single set or uniform reps stay exact (e.g. 8 -> 8..8).
 * - Wide spreads (>= 4 reps with max >= 8) round outward to even bounds.
 */
export function roundRepRange(minReps: number, maxReps: number): { repMin: number; repMax: number } {
  const lo = Math.max(1, Math.round(Math.min(minReps, maxReps)));
  const hi = Math.max(lo, Math.round(Math.max(minReps, maxReps)));
  if (lo === hi) return { repMin: lo, repMax: hi };
  if (hi - lo >= 4 && hi >= 8) {
    return {
      repMin: Math.max(1, Math.floor(lo / 2) * 2),
      repMax: Math.ceil(hi / 2) * 2,
    };
  }
  return { repMin: lo, repMax: hi };
}

/**
 * Derives a reusable routine template from a completed session's logged sets.
 * Preserves exercises in the order first performed, merging non-contiguous sets.
 */
export function deriveRoutineFromSession(
  sets: RoutineSetInput[],
  muscleByExerciseId: Record<string, string> = {}
): DerivedRoutine {
  const order: string[] = [];
  const grouped = new Map<
    string,
    { exerciseName: string; weights: number[]; reps: number[] }
  >();
  const muscleCounts = new Map<string, number>();

  for (const s of sets) {
    if (!s.exercise_id) continue;
    let entry = grouped.get(s.exercise_id);
    if (!entry) {
      order.push(s.exercise_id);
      entry = {
        exerciseName: s.exercise_name || 'Exercise',
        weights: [],
        reps: [],
      };
      grouped.set(s.exercise_id, entry);
    }
    entry.weights.push(Number.isFinite(s.weight_kg) ? Math.max(0, s.weight_kg) : 0);
    entry.reps.push(Number.isFinite(s.reps) ? Math.max(1, Math.round(s.reps)) : 1);

    const mg = muscleByExerciseId[s.exercise_id];
    if (mg) {
      muscleCounts.set(mg, (muscleCounts.get(mg) ?? 0) + 1);
    }
  }

  let topMuscle: string | null = null;
  let topCount = 0;
  for (const [mg, cnt] of muscleCounts) {
    if (cnt > topCount) {
      topCount = cnt;
      topMuscle = mg;
    }
  }

  const defaultName = topMuscle
    ? `${topMuscle.charAt(0).toUpperCase()}${topMuscle.slice(1)} day`
    : 'Workout';

  const exercises: DerivedRoutineExercise[] = order.map((exerciseId) => {
    const g = grouped.get(exerciseId)!;
    const minR = Math.min(...g.reps);
    const maxR = Math.max(...g.reps);
    const { repMin, repMax } = roundRepRange(minR, maxR);
    const maxW = Math.max(...g.weights);
    const lastW = g.weights[g.weights.length - 1] ?? 0;
    const bestW = maxW > 0 ? maxW : lastW;
    const suggestedWeightKg = Math.round(bestW * 2) / 2;

    return {
      exerciseId,
      exerciseName: g.exerciseName,
      targetSets: g.reps.length,
      repMin,
      repMax,
      suggestedWeightKg,
    };
  });

  return { defaultName, exercises };
}

export interface SearchableExercise {
  id: string;
  name: string;
  muscle_group: string;
  equipment: string;
  pattern?: string;
  aliases?: string[];
}

/**
 * Forgiving exercise search: multi-word, case-insensitive, prefix & alias matching.
 */
export function searchExercises<T extends SearchableExercise>(
  exercises: T[],
  query: string,
  muscleFilter: string = 'all'
): T[] {
  const tokens = query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return exercises.filter((ex) => {
    if (muscleFilter !== 'all' && ex.muscle_group !== muscleFilter) return false;
    if (tokens.length === 0) return true;
    const haystack = [
      ex.name,
      ex.muscle_group,
      ex.equipment,
      ex.pattern ?? '',
      ...(ex.aliases ?? []),
    ]
      .join(' ')
      .toLowerCase();
    const words = haystack.split(/[^a-z0-9]+/).filter(Boolean);
    return tokens.every((t) => haystack.includes(t) || words.some((w) => w.startsWith(t)));
  });
}
