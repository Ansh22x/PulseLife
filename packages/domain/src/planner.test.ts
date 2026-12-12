import { describe, it, expect } from 'vitest';
import { buildDeterministicSplit, classifyExercise, ExerciseItem } from './planner';
// The mobile app's bundled catalog (52 exercises) and the original 12-exercise catalog used by the web tests.
import mobileSeed from '../../../apps/mobile/lib/exercises-seed.json';
import webFixture from '../../../apps/web/test/fixtures/exercises.json';

const GOALS = ['lose', 'maintain', 'gain'] as const;
const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
const catalogs: Array<[string, ExerciseItem[]]> = [
  ['mobile catalog (52)', mobileSeed as ExerciseItem[]],
  ['web fixture (12)', webFixture as ExerciseItem[]],
];

describe.each(catalogs)('buildDeterministicSplit - %s', (_name, catalog) => {
  const ids = new Set(catalog.map((e) => e.id));

  it('builds every day count 2-6 with valid, ordered, non-empty days', () => {
    for (const days of [2, 3, 4, 5, 6]) {
      for (const goal of GOALS) {
        for (const experience of LEVELS) {
          const plan = buildDeterministicSplit({ goal, days_per_week: days, experience }, catalog);
          expect(plan.days.length).toBe(days);
          expect(plan.days_per_week).toBe(days);
          for (const day of plan.days) {
            expect(day.exercises.length).toBeGreaterThan(0);
            const seen = new Set<string>();
            let sawIsolation = false;
            day.exercises.forEach((e, i) => {
              expect(ids.has(e.exercise_id)).toBe(true);
              expect(seen.has(e.exercise_id)).toBe(false); // no duplicate exercise within a day
              seen.add(e.exercise_id);
              expect(e.order_index).toBe(i);
              expect(e.target_sets).toBeGreaterThanOrEqual(2);
              expect(e.target_sets).toBeLessThanOrEqual(5);
              expect(e.rep_low).toBeLessThan(e.rep_high);
              if (!e.is_compound) sawIsolation = true;
              else expect(sawIsolation).toBe(false); // compounds first
            });
          }
        }
      }
    }
  });

  it('keeps chest/back/legs/shoulders at 10-20 weekly sets for every split, goal and level', () => {
    for (const days of [2, 3, 4, 5, 6]) {
      for (const goal of GOALS) {
        for (const experience of LEVELS) {
          const v = buildDeterministicSplit({ goal, days_per_week: days, experience }, catalog).weekly_volume;
          for (const g of ['chest', 'back', 'legs', 'shoulders']) {
            expect(v[g], `${days}d/${goal}/${experience} ${g}`).toBeGreaterThanOrEqual(10);
            expect(v[g], `${days}d/${goal}/${experience} ${g}`).toBeLessThanOrEqual(20);
          }
        }
      }
    }
  });

  it('is deterministic and responds to goal', () => {
    const a = buildDeterministicSplit({ goal: 'gain', days_per_week: 4 }, catalog);
    const b = buildDeterministicSplit({ goal: 'gain', days_per_week: 4 }, catalog);
    expect(a).toEqual(b);
    const lose = buildDeterministicSplit({ goal: 'lose', days_per_week: 4 }, catalog);
    expect(lose.days).not.toEqual(a.days); // different rep ranges for a cut vs a bulk
  });

  it('keeps the labels the web app relies on', () => {
    expect(buildDeterministicSplit({ goal: 'lose', days_per_week: 3 }, catalog).days[0].label).toContain('Full Body');
    const five = buildDeterministicSplit({ goal: 'maintain', days_per_week: 5 }, catalog);
    expect(five.days[0].label).toContain('Push');
    expect(five.days[1].label).toContain('Pull');
    expect(five.days[2].label).toContain('Legs');
  });
});

describe('buildDeterministicSplit - edge cases', () => {
  it('never substitutes an unrelated exercise for a slot the catalog cannot fill', () => {
    // Regression: the old planner replaced a missing "Hanging Leg Raise" with the first catalog entry (Bench Press).
    const noCore = (mobileSeed as ExerciseItem[]).filter((e) => e.muscle_group !== 'core');
    const plan = buildDeterministicSplit({ goal: 'gain', days_per_week: 4 }, noCore);
    expect(plan.weekly_volume.core).toBeUndefined();
    expect(plan.days.flatMap((d) => d.exercises).every((e) => e.muscle_group !== 'core')).toBe(true);
  });

  it('clamps day counts and survives an empty catalog', () => {
    expect(buildDeterministicSplit({ goal: 'gain', days_per_week: 1 }, mobileSeed as ExerciseItem[]).days.length).toBe(2);
    expect(buildDeterministicSplit({ goal: 'gain', days_per_week: 9 }, mobileSeed as ExerciseItem[]).days.length).toBe(6);
    expect(() => buildDeterministicSplit({ goal: 'gain', days_per_week: 3 }, [])).not.toThrow();
  });

  it('honours an equipment filter (bodyweight always allowed)', () => {
    const plan = buildDeterministicSplit(
      { goal: 'gain', days_per_week: 3, equipment: ['dumbbell'] },
      mobileSeed as ExerciseItem[]
    );
    for (const e of plan.days.flatMap((d) => d.exercises)) {
      expect(['dumbbell', 'bodyweight']).toContain(e.equipment);
    }
  });

  it('classifies exercises by pattern or, failing that, by name', () => {
    const base = { id: 'x', muscle_group: 'x', is_compound: true, equipment: 'x' };
    expect(classifyExercise({ ...base, name: 'Anything', pattern: 'squat' })).toBe('squat');
    expect(classifyExercise({ ...base, name: 'Conventional Deadlift' })).toBe('deadlift');
    expect(classifyExercise({ ...base, name: 'Romanian Deadlift' })).toBe('hinge');
    expect(classifyExercise({ ...base, name: 'Incline Dumbbell Curl' })).toBe('curl');
    expect(classifyExercise({ ...base, name: 'Lying Leg Curl' })).toBe('leg_curl');
    expect(classifyExercise({ ...base, name: 'Rear Delt Fly' })).toBe('rear_delt');
    expect(classifyExercise({ ...base, name: 'Mystery Move' })).toBeNull();
  });
});
