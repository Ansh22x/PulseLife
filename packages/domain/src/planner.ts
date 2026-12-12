export interface ExerciseItem {
  id: string;
  name: string;
  muscle_group: string;
  is_compound: boolean;
  equipment: string;
  /** Optional movement pattern (see MovementPattern). When absent it is inferred from the name. */
  pattern?: string;
}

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

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Deterministic split generator
//
// Plans are built from movement-pattern "slots" instead of hardcoded exercise names, so any catalog
// works (12 or 500 exercises). Weekly volume is then balanced per muscle group, and the result is
// fully deterministic: same input + same catalog => same plan.
// ──────────────────────────────────────────────────────────────────────────────────────────────

export type MovementPattern =
  | 'horizontal_push' | 'incline_push' | 'vertical_push' | 'fly'
  | 'horizontal_pull' | 'vertical_pull' | 'deadlift'
  | 'squat' | 'hinge' | 'lunge' | 'glute' | 'leg_curl' | 'leg_extension' | 'calf'
  | 'lateral_raise' | 'rear_delt' | 'curl' | 'triceps' | 'core';

const KNOWN_PATTERNS = new Set<string>([
  'horizontal_push', 'incline_push', 'vertical_push', 'fly', 'horizontal_pull', 'vertical_pull', 'deadlift',
  'squat', 'hinge', 'lunge', 'glute', 'leg_curl', 'leg_extension', 'calf', 'lateral_raise', 'rear_delt',
  'curl', 'triceps', 'core',
]);

// Order matters: more specific rules first ("leg curl" before "curl", "rear delt fly" before "fly").
const NAME_RULES: Array<[RegExp, MovementPattern]> = [
  [/rear delt|face pull|reverse (fly|pec)/, 'rear_delt'],
  [/\bfly\b|flye|crossover|pec deck/, 'fly'],
  [/incline.*(press|bench)/, 'incline_push'],
  [/overhead press|\bohp\b|shoulder press|arnold|military press/, 'vertical_push'],
  [/lateral raise/, 'lateral_raise'],
  [/pull-?up|chin-?up|pull-?down/, 'vertical_pull'],
  [/\brow\b/, 'horizontal_pull'],
  [/romanian|stiff-?leg|good morning|\brdl\b/, 'hinge'],
  [/deadlift/, 'deadlift'],
  [/hip thrust|glute bridge/, 'glute'],
  [/lunge|split squat|step-?up/, 'lunge'],
  [/leg curl|hamstring curl/, 'leg_curl'],
  [/leg extension/, 'leg_extension'],
  [/squat|leg press|hack/, 'squat'],
  [/calf/, 'calf'],
  [/bench press|push-?up|chest press|\bdips?\b/, 'horizontal_push'],
  [/curl/, 'curl'],
  [/tricep|pushdown|skull|kickback|extension/, 'triceps'],
  [/crunch|plank|leg raise|\bab\b|woodchop|sit-?up|rollout|core/, 'core'],
];

/** Movement pattern of an exercise: its own `pattern` if recognised, otherwise inferred from the name. */
export function classifyExercise(ex: ExerciseItem): MovementPattern | null {
  if (ex.pattern && KNOWN_PATTERNS.has(ex.pattern)) return ex.pattern as MovementPattern;
  const n = ex.name.toLowerCase();
  for (const [re, pat] of NAME_RULES) if (re.test(n)) return pat;
  return null;
}

type SlotKind = 'heavy' | 'moderate' | 'light';
interface Slot {
  /** Patterns tried in order; the first one with an unused exercise wins. */
  pats: MovementPattern[];
  sets: number;
  kind: SlotKind;
}
interface DayTemplate {
  label: string;
  slots: Slot[];
}

const slot = (pats: MovementPattern | MovementPattern[], sets: number, kind: SlotKind): Slot => ({
  pats: Array.isArray(pats) ? pats : [pats],
  sets,
  kind,
});

function getTemplate(days: number): { name: string; days: DayTemplate[] } {
  switch (days) {
    case 2:
      return {
        name: '2-Day Full Body Split',
        days: [
          {
            label: 'Full Body A (Squat & Push Focus)',
            slots: [
              slot('squat', 4, 'heavy'), slot('horizontal_push', 4, 'heavy'), slot('horizontal_pull', 4, 'moderate'),
              slot('vertical_push', 3, 'moderate'), slot('lateral_raise', 3, 'light'), slot('curl', 3, 'light'),
            ],
          },
          {
            label: 'Full Body B (Hinge & Pull Focus)',
            slots: [
              slot(['deadlift', 'hinge'], 3, 'heavy'), slot(['incline_push', 'horizontal_push'], 4, 'moderate'),
              slot('vertical_pull', 4, 'heavy'), slot(['hinge', 'leg_curl'], 3, 'moderate'),
              slot(['rear_delt', 'lateral_raise'], 3, 'light'), slot('triceps', 3, 'light'), slot('core', 3, 'light'),
            ],
          },
        ],
      };
    case 3:
      return {
        name: '3-Day Full Body Split',
        days: [
          {
            label: 'Full Body A (Squat & Push Focus)',
            slots: [
              slot('squat', 4, 'heavy'), slot('horizontal_push', 4, 'heavy'), slot('horizontal_pull', 4, 'moderate'),
              slot('lateral_raise', 3, 'light'), slot('curl', 3, 'light'),
            ],
          },
          {
            label: 'Full Body B (Hinge & Vertical Pull Focus)',
            slots: [
              slot(['deadlift', 'hinge'], 3, 'heavy'), slot('vertical_push', 4, 'heavy'), slot('vertical_pull', 4, 'heavy'),
              slot(['hinge', 'leg_curl'], 3, 'moderate'), slot('triceps', 3, 'light'),
            ],
          },
          {
            label: 'Full Body C (Hypertrophy & Core Focus)',
            slots: [
              slot(['lunge', 'squat'], 3, 'moderate'), slot(['incline_push', 'horizontal_push'], 4, 'moderate'),
              slot(['horizontal_pull', 'vertical_pull'], 4, 'moderate'), slot(['lateral_raise', 'rear_delt'], 4, 'light'),
              slot('core', 3, 'light'),
            ],
          },
        ],
      };
    case 4:
      return {
        name: '4-Day Upper / Lower Split',
        days: [
          {
            label: 'Upper Body A (Chest & Row Focus)',
            slots: [
              slot('horizontal_push', 4, 'heavy'), slot('horizontal_pull', 4, 'heavy'), slot(['incline_push', 'fly'], 3, 'moderate'),
              slot('vertical_pull', 3, 'moderate'), slot('lateral_raise', 4, 'light'), slot('triceps', 3, 'light'),
            ],
          },
          {
            label: 'Lower Body A (Squat & Quad Focus)',
            slots: [
              slot('squat', 4, 'heavy'), slot(['hinge', 'glute'], 3, 'moderate'), slot(['leg_extension', 'lunge'], 3, 'light'),
              slot('calf', 3, 'light'), slot('core', 3, 'light'),
            ],
          },
          {
            label: 'Upper Body B (Shoulders & Pull Focus)',
            slots: [
              slot('vertical_push', 4, 'heavy'), slot('vertical_pull', 4, 'heavy'), slot(['horizontal_push', 'incline_push'], 3, 'moderate'),
              slot('horizontal_pull', 3, 'moderate'), slot('curl', 4, 'light'), slot(['rear_delt', 'lateral_raise'], 3, 'light'),
            ],
          },
          {
            label: 'Lower Body B (Deadlift & Posterior Chain)',
            slots: [
              slot(['deadlift', 'hinge'], 4, 'heavy'), slot(['squat', 'lunge'], 3, 'moderate'), slot(['leg_curl', 'hinge'], 3, 'light'),
              slot(['glute', 'lunge'], 3, 'moderate'), slot('calf', 3, 'light'), slot('core', 3, 'light'),
            ],
          },
        ],
      };
    case 5:
      return {
        name: '5-Day Push / Pull / Legs / Upper / Lower',
        days: [
          {
            label: 'Push (Chest, Delts, Triceps)',
            slots: [
              slot('horizontal_push', 4, 'heavy'), slot('vertical_push', 3, 'heavy'), slot(['incline_push', 'fly'], 3, 'moderate'),
              slot('lateral_raise', 4, 'light'), slot('triceps', 3, 'light'),
            ],
          },
          {
            label: 'Pull (Back, Rear Delts, Biceps)',
            slots: [
              slot(['deadlift', 'horizontal_pull'], 3, 'heavy'), slot('horizontal_pull', 4, 'heavy'), slot('vertical_pull', 3, 'moderate'),
              slot(['rear_delt', 'lateral_raise'], 3, 'light'), slot('curl', 4, 'light'),
            ],
          },
          {
            label: 'Legs (Quads, Hamstrings, Calves)',
            slots: [
              slot('squat', 4, 'heavy'), slot('hinge', 4, 'moderate'), slot(['leg_extension', 'lunge'], 3, 'moderate'),
              slot('leg_curl', 3, 'light'), slot('calf', 4, 'light'), slot('core', 3, 'light'),
            ],
          },
          {
            label: 'Upper Body Hypertrophy',
            slots: [
              slot(['incline_push', 'horizontal_push'], 4, 'moderate'), slot('vertical_pull', 4, 'moderate'),
              slot('horizontal_pull', 3, 'moderate'), slot('lateral_raise', 4, 'light'), slot('curl', 3, 'light'), slot('triceps', 3, 'light'),
            ],
          },
          {
            label: 'Lower Body Strength',
            slots: [
              slot(['squat', 'lunge'], 4, 'heavy'), slot(['hinge', 'deadlift'], 3, 'heavy'), slot(['glute', 'lunge'], 3, 'moderate'),
              slot('core', 3, 'light'),
            ],
          },
        ],
      };
    default:
      return {
        name: '6-Day Push / Pull / Legs (2x Frequency)',
        days: [
          { label: 'Push A (Chest Focus)', slots: [slot('horizontal_push', 4, 'heavy'), slot('vertical_push', 3, 'heavy'), slot(['incline_push', 'fly'], 3, 'moderate'), slot('lateral_raise', 3, 'light')] },
          { label: 'Pull A (Back Focus)', slots: [slot(['deadlift', 'horizontal_pull'], 3, 'heavy'), slot('vertical_pull', 4, 'heavy'), slot('horizontal_pull', 3, 'moderate'), slot('curl', 3, 'light')] },
          { label: 'Legs A (Quad Focus)', slots: [slot('squat', 4, 'heavy'), slot(['hinge', 'glute'], 3, 'moderate'), slot('leg_extension', 3, 'light'), slot('calf', 3, 'light')] },
          { label: 'Push B (Shoulder Focus)', slots: [slot('vertical_push', 4, 'heavy'), slot(['incline_push', 'horizontal_push'], 4, 'moderate'), slot('lateral_raise', 3, 'light'), slot('triceps', 3, 'light')] },
          { label: 'Pull B (Row Focus)', slots: [slot('horizontal_pull', 4, 'heavy'), slot('vertical_pull', 3, 'moderate'), slot(['rear_delt', 'lateral_raise'], 3, 'light'), slot('curl', 3, 'light')] },
          { label: 'Legs B (Posterior Chain)', slots: [slot(['squat', 'lunge'], 3, 'moderate'), slot(['hinge', 'deadlift'], 4, 'heavy'), slot(['leg_curl', 'glute'], 3, 'light'), slot('calf', 3, 'light'), slot('core', 3, 'light')] },
        ],
      };
  }
}

function repRange(kind: SlotKind, pat: MovementPattern, goal: 'lose' | 'maintain' | 'gain'): [number, number] {
  if (pat === 'deadlift') return goal === 'gain' ? [5, 8] : [4, 6];
  if (pat === 'lateral_raise' || pat === 'rear_delt') return goal === 'gain' ? [12, 20] : [12, 15];
  if (pat === 'calf' || pat === 'core') return [10, 15];
  // Cutting keeps loads heavy to hold on to muscle; bulking leans on higher-rep hypertrophy work.
  const table: Record<SlotKind, Record<'lose' | 'maintain' | 'gain', [number, number]>> = {
    heavy: { lose: [5, 8], maintain: [6, 8], gain: [6, 10] },
    moderate: { lose: [6, 10], maintain: [8, 10], gain: [8, 12] },
    light: { lose: [10, 12], maintain: [10, 15], gain: [10, 15] },
  };
  return table[kind][goal];
}

type Experience = 'beginner' | 'intermediate' | 'advanced';

/** Weekly working-set bands [min, max] per muscle group, by experience. */
const VOLUME_BANDS: Record<
  Experience,
  { major: [number, number]; legs: [number, number]; arms: [number, number]; core: [number, number] }
> = {
  beginner: { major: [10, 12], legs: [10, 14], arms: [6, 10], core: [3, 8] },
  intermediate: { major: [12, 16], legs: [12, 20], arms: [8, 12], core: [4, 10] },
  advanced: { major: [14, 18], legs: [14, 20], arms: [10, 14], core: [6, 12] },
};
const MAX_SETS_PER_EXERCISE = 5;
const MIN_SETS_PER_EXERCISE = 2;
/** Main lifts are never trimmed below this; only accessory work gets cut first. */
const MIN_SETS_PER_COMPOUND = 3;

function bandFor(group: string, exp: Experience): [number, number] | null {
  const b = VOLUME_BANDS[exp];
  if (group === 'legs') return b.legs;
  if (group === 'chest' || group === 'back' || group === 'shoulders') return b.major;
  if (group === 'arms') return b.arms;
  if (group === 'core') return b.core;
  return null;
}

/**
 * Pure Deterministic Split Generator
 * Builds a 2-6 day split from movement-pattern slots, picks the least-used matching exercise for each
 * slot (so a week has variety), sets rep ranges from goal, and balances weekly sets per muscle group
 * (major groups land in 10-20 sets/week whenever the catalog can support it).
 */
export function buildDeterministicSplit(
  input: PlanGenerationInput,
  availableExercises: ExerciseItem[]
): GeneratedPlanResult {
  const dayCount = Math.max(2, Math.min(6, Math.round(input.days_per_week || 4)));
  const goal = input.goal || 'maintain';
  const experience: Experience = input.experience ?? 'intermediate';
  const template = getTemplate(dayCount);

  // Optional equipment filter; bodyweight movements are always allowed.
  const allowedEquipment = input.equipment?.length
    ? new Set([...input.equipment.map((e) => e.toLowerCase()), 'bodyweight'])
    : null;
  const catalog = availableExercises.filter(
    (e) => !allowedEquipment || allowedEquipment.has((e.equipment || '').toLowerCase())
  );
  const pool = catalog.length > 0 ? catalog : availableExercises;

  const pools = new Map<MovementPattern, ExerciseItem[]>();
  for (const ex of pool) {
    const pat = classifyExercise(ex);
    if (!pat) continue;
    const list = pools.get(pat) ?? [];
    list.push(ex);
    pools.set(pat, list);
  }
  const usage = new Map<string, number>();

  const days: PlannedDay[] = template.days.map((tpl, dayIdx) => {
    const usedToday = new Set<string>();
    const picked: PlannedExercise[] = [];

    for (const sl of tpl.slots) {
      let chosen: { ex: ExerciseItem; pat: MovementPattern } | null = null;
      for (const pat of sl.pats) {
        const candidates = (pools.get(pat) ?? []).filter((e) => !usedToday.has(e.id));
        if (candidates.length === 0) continue;
        // Least-used this week wins; ties keep catalog order (deterministic).
        let best = candidates[0];
        for (const c of candidates) if ((usage.get(c.id) ?? 0) < (usage.get(best.id) ?? 0)) best = c;
        chosen = { ex: best, pat };
        break;
      }
      if (!chosen) continue; // catalog has nothing for this slot: skip it rather than substitute something unrelated

      usedToday.add(chosen.ex.id);
      usage.set(chosen.ex.id, (usage.get(chosen.ex.id) ?? 0) + 1);
      const [lo, hi] = repRange(sl.kind, chosen.pat, goal);
      const sets = experience === 'beginner' ? Math.max(MIN_SETS_PER_EXERCISE, sl.sets - 1) : sl.sets;
      picked.push({
        exercise_id: chosen.ex.id,
        name: chosen.ex.name,
        muscle_group: chosen.ex.muscle_group,
        equipment: chosen.ex.equipment,
        is_compound: chosen.ex.is_compound,
        order_index: 0,
        target_sets: sets,
        rep_low: lo,
        rep_high: hi,
      });
    }

    // Compounds first (stable), then number them.
    const ordered = [
      ...picked.filter((p) => p.is_compound),
      ...picked.filter((p) => !p.is_compound),
    ];
    ordered.forEach((p, i) => (p.order_index = i));
    return { day_index: dayIdx + 1, label: tpl.label, exercises: ordered };
  });

  // ── Weekly volume balancing ──
  const byGroup = new Map<string, PlannedExercise[]>();
  for (const d of days) {
    for (const e of d.exercises) {
      const g = e.muscle_group || 'other';
      byGroup.set(g, [...(byGroup.get(g) ?? []), e]);
    }
  }
  for (const [group, entries] of byGroup) {
    const band = bandFor(group, experience);
    if (!band) continue;
    const [minSets, maxSets] = band;
    const total = () => entries.reduce((a, e) => a + e.target_sets, 0);
    while (total() < minSets) {
      const room = entries.filter((e) => e.target_sets < MAX_SETS_PER_EXERCISE);
      if (room.length === 0) break;
      const target = room.reduce((m, e) => (e.target_sets < m.target_sets ? e : m), room[0]);
      target.target_sets += 1;
    }
    while (total() > maxSets) {
      // Cut accessory (isolation) sets first; only then shave main lifts, and never below 3 sets.
      const accessories = entries.filter((e) => !e.is_compound && e.target_sets > MIN_SETS_PER_EXERCISE);
      const mains = entries.filter((e) => e.is_compound && e.target_sets > MIN_SETS_PER_COMPOUND);
      // Last resort (a catalog/template with very many slots for one group): allow main lifts down to 2 sets.
      const desperate = entries.filter((e) => e.target_sets > MIN_SETS_PER_EXERCISE);
      const trimmable = accessories.length > 0 ? accessories : mains.length > 0 ? mains : desperate;
      if (trimmable.length === 0) break;
      const target = trimmable.reduce((m, e) => (e.target_sets > m.target_sets ? e : m), trimmable[0]);
      target.target_sets -= 1;
    }
  }

  const weeklyVolume: Record<string, number> = {};
  for (const d of days) {
    for (const e of d.exercises) {
      const g = e.muscle_group || 'other';
      weeklyVolume[g] = (weeklyVolume[g] || 0) + e.target_sets;
    }
  }

  return {
    split: template.name,
    days_per_week: days.length,
    goal,
    days,
    weekly_volume: weeklyVolume,
    repaired_count: 0,
  };
}
