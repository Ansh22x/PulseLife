import { describe, it, expect, beforeEach } from 'vitest';
import {
  validateAndRepairPlan,
  buildDeterministicSplit,
  GeneratedPlanResult,
} from '@/server/ai/planner';
import {
  createAndSaveWorkoutPlan,
  getActivePlan,
  activatePlan,
  getUserPlans,
  __setDbAvailable,
  __resetPlansForTesting,
} from '@/server/services/plan.service';
import seedExercises from '@/test/fixtures/exercises.json';
import { ExerciseItem } from '@/server/services/workout.service';

describe('Milestone 7 (M7): Workout Plan Generator, Drop-and-Repair & Activation', () => {
  const exercises = seedExercises as ExerciseItem[];
  const testUserId = 'usr_m7_test_lifter';

  beforeEach(() => {
    __setDbAvailable(false);
    __resetPlansForTesting();
  });

  it('validates and drop-and-repairs unknown exercise IDs to valid DB exercises', () => {
    const rawUnknownPlan = {
      split: 'Custom Split with Unknown IDs',
      days: [
        {
          day_index: 1,
          label: 'Day 1: Test Repair',
          exercises: [
            // Completely invalid random UUID
            {
              exercise_id: 'unknown-0000-0000-0000-000000000099',
              name: 'Incline Dumbbell Press',
              muscle_group: 'chest',
              target_sets: 4,
              rep_low: 8,
              rep_high: 10,
            },
            // Another invalid exercise with only muscle group hint
            {
              exercise_id: 'nonexistent-uuid-999',
              muscle_group: 'back',
              target_sets: 3,
              rep_low: 8,
              rep_high: 10,
            },
          ],
        },
      ],
    };

    const repaired = validateAndRepairPlan(rawUnknownPlan, exercises, 'maintain');

    expect(repaired.repaired_count).toBe(2);
    expect(repaired.days.length).toBe(1);
    expect(repaired.days[0].exercises.length).toBe(2);

    // Verify all exercise_ids now belong to our known exercise catalog
    const validIds = new Set(exercises.map((e) => e.id));
    for (const ex of repaired.days[0].exercises) {
      expect(validIds.has(ex.exercise_id)).toBe(true);
    }

    // Name match should have resolved to Incline Dumbbell Press
    expect(repaired.days[0].exercises[0].name).toBe('Incline Dumbbell Press');
  });

  it('strictly enforces compound exercises first in each day', () => {
    const rawUnorderedPlan = {
      split: 'Upper Day Unordered',
      days: [
        {
          day_index: 1,
          label: 'Upper Body',
          exercises: [
            // Isolation first in raw input
            {
              exercise_id: '20000000-0000-0000-0000-000000000009', // Dumbbell Lateral Raise (Isolation)
              target_sets: 3,
              rep_low: 12,
              rep_high: 15,
            },
            // Compound second in raw input
            {
              exercise_id: '20000000-0000-0000-0000-000000000001', // Barbell Bench Press (Compound)
              target_sets: 4,
              rep_low: 6,
              rep_high: 8,
            },
            // Another compound
            {
              exercise_id: '20000000-0000-0000-0000-000000000006', // Bent-Over Row (Compound)
              target_sets: 4,
              rep_low: 6,
              rep_high: 8,
            },
            // Isolation last
            {
              exercise_id: '20000000-0000-0000-0000-000000000010', // Bicep Curl (Isolation)
              target_sets: 3,
              rep_low: 10,
              rep_high: 12,
            },
          ],
        },
      ],
    };

    const result = validateAndRepairPlan(rawUnorderedPlan, exercises, 'gain');
    const day1 = result.days[0];

    // Compounds must come before isolations
    expect(day1.exercises[0].is_compound).toBe(true);
    expect(day1.exercises[1].is_compound).toBe(true);
    expect(day1.exercises[2].is_compound).toBe(false);
    expect(day1.exercises[3].is_compound).toBe(false);

    // Sequential order_index
    expect(day1.exercises.map((e) => e.order_index)).toEqual([0, 1, 2, 3]);
  });

  it('guarantees weekly volume conforms to 10â€“20 sets per muscle group per week', () => {
    const plan4Day = buildDeterministicSplit(
      { goal: 'gain', days_per_week: 4 },
      exercises
    );

    expect(plan4Day.days_per_week).toBe(4);
    expect(plan4Day.days.length).toBe(4);

    const volume = plan4Day.weekly_volume;

    // Major muscle groups must have 10-20 sets
    expect(volume['chest']).toBeGreaterThanOrEqual(10);
    expect(volume['chest']).toBeLessThanOrEqual(20);

    expect(volume['back']).toBeGreaterThanOrEqual(10);
    expect(volume['back']).toBeLessThanOrEqual(20);

    expect(volume['legs']).toBeGreaterThanOrEqual(10);
    expect(volume['legs']).toBeLessThanOrEqual(20);

    expect(volume['shoulders']).toBeGreaterThanOrEqual(10);
    expect(volume['shoulders']).toBeLessThanOrEqual(20);
  });

  it('generates 3-day full body split and 5-day split with valid muscle coverage', () => {
    const plan3 = buildDeterministicSplit({ goal: 'lose', days_per_week: 3 }, exercises);
    expect(plan3.days.length).toBe(3);
    expect(plan3.days[0].label).toContain('Full Body');

    const plan5 = buildDeterministicSplit({ goal: 'maintain', days_per_week: 5 }, exercises);
    expect(plan5.days.length).toBe(5);
    expect(plan5.days[0].label).toContain('Push');
    expect(plan5.days[1].label).toContain('Pull');
    expect(plan5.days[2].label).toContain('Legs');
  });

  it('manages plan creation, retrieval, and activation lifecycle', async () => {
    // 1. Create first plan (4-day)
    const planA = await createAndSaveWorkoutPlan(testUserId, {
      goal: 'gain',
      days_per_week: 4,
    });

    expect(planA.id).toBeDefined();
    expect(planA.active).toBe(true);
    expect(planA.daysPerWeek).toBe(4);
    expect(planA.days.length).toBe(4);

    // 2. Active plan query should return planA
    const active1 = await getActivePlan(testUserId);
    expect(active1).not.toBeNull();
    expect(active1?.id).toBe(planA.id);

    // 3. Create second plan (3-day)
    const planB = await createAndSaveWorkoutPlan(testUserId, {
      goal: 'lose',
      days_per_week: 3,
    });

    expect(planB.active).toBe(true);
    expect(planB.daysPerWeek).toBe(3);

    // Active plan should now be planB
    const active2 = await getActivePlan(testUserId);
    expect(active2?.id).toBe(planB.id);

    // 4. Reactivate planA
    const reactivated = await activatePlan(testUserId, planA.id);
    expect(reactivated?.id).toBe(planA.id);
    expect(reactivated?.active).toBe(true);

    const active3 = await getActivePlan(testUserId);
    expect(active3?.id).toBe(planA.id);

    // 5. User plans list should include both
    const userPlans = await getUserPlans(testUserId);
    expect(userPlans.length).toBeGreaterThanOrEqual(2);
  });
});
