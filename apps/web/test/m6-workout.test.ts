import { describe, it, expect, beforeEach } from 'vitest';
import {
  getExercises,
  startWorkoutSession,
  getActiveSession,
  logWorkoutSet,
  finishWorkoutSession,
  getExerciseHistory,
  __resetWorkoutForTesting,
} from '@/server/services/workout.service';
import { e1rm } from '@pulselife/domain';
import { calculatePlates } from '@pulselife/domain';

describe('Milestone 6 (M6): Exercise DB, Session Logging, Ghost Values & e1RM', () => {
  const TEST_USER = 'test-user-m6-lifter';
  const BENCH_PRESS_ID = '20000000-0000-0000-0000-000000000001';
  const SQUAT_ID = '20000000-0000-0000-0000-000000000003';

  beforeEach(() => {
    __resetWorkoutForTesting();
  });

  it('computes deterministic e1RM using the Epley formula: weightKg * (1 + reps/30)', () => {
    // 100kg x 5 reps = 100 * (1 + 5/30) = 116.7 kg
    expect(e1rm(100, 5)).toBe(116.7);
    // 140kg x 1 rep = 140 kg
    expect(e1rm(140, 1)).toBe(140);
    // 80kg x 10 reps = 80 * (1 + 10/30) = 80 * 1.3333 = 106.7 kg
    expect(e1rm(80, 10)).toBe(106.7);
  });

  it('calculates exact barbell plates per side using greedy loading', () => {
    // 100kg total with 20kg bar: 40kg per side -> 25kg + 15kg
    const calc100 = calculatePlates(100, 20);
    expect(calc100.weightPerSide).toBe(40);
    expect(calc100.platesPerSide).toEqual([25, 15]);
    expect(calc100.actualTotalKg).toBe(100);
    expect(calc100.remainderKg).toBe(0);

    // 142.5kg total with 20kg bar: 61.25kg per side -> 25 + 20 + 15 + 1.25
    // 142.5kg on 20kg bar: (142.5 - 20) / 2 = 61.25kg per side. Greedy: 25 + 25 + 10 + 1.25 = 61.25kg
    const calc142 = calculatePlates(142.5, 20);
    expect(calc142.weightPerSide).toBe(61.25);
    expect(calc142.platesPerSide).toEqual([25, 25, 10, 1.25]);
    expect(calc142.actualTotalKg).toBe(142.5);
    expect(calc142.remainderKg).toBe(0);

    // Light weight under bar weight returns empty plates
    const calcUnder = calculatePlates(15, 20);
    expect(calcUnder.platesPerSide).toEqual([]);
    expect(calcUnder.actualTotalKg).toBe(20);
  });

  it('queries exercises filtered by muscle group and search text', async () => {
    // All exercises
    const all = await getExercises();
    expect(all.length).toBeGreaterThanOrEqual(10);

    // Filter by chest
    const chest = await getExercises({ muscleGroup: 'chest' });
    expect(chest.every((e) => e.muscle_group === 'chest')).toBe(true);
    expect(chest.some((e) => e.name.includes('Bench Press'))).toBe(true);

    // Search query
    const squats = await getExercises({ query: 'squat' });
    expect(squats.some((e) => e.name.includes('Squat'))).toBe(true);
  });

  it('manages full session lifecycle: start, log sets with RPE, and finish with volume calculation', async () => {
    // 1. Start Session
    const session = await startWorkoutSession({
      userId: TEST_USER,
      notes: 'Chest & Back Hypertrophy',
    });
    expect(session.id).toBeDefined();
    expect(session.endedAt).toBeNull();

    // 2. Verify active session
    const active = await getActiveSession(TEST_USER);
    expect(active?.id).toBe(session.id);

    // 3. Log Set 1: 80kg x 8 @ RPE 7.5
    const set1 = await logWorkoutSet({
      userId: TEST_USER,
      sessionId: session.id,
      exerciseId: BENCH_PRESS_ID,
      weightKg: 80,
      reps: 8,
      rpe: 7.5,
      restS: 120,
    });
    expect(set1.setIndex).toBe(1);
    expect(set1.e1rmKg).toBe(e1rm(80, 8));

    // 4. Log Set 2: 85kg x 8 @ RPE 8.5
    const set2 = await logWorkoutSet({
      userId: TEST_USER,
      sessionId: session.id,
      exerciseId: BENCH_PRESS_ID,
      weightKg: 85,
      reps: 8,
      rpe: 8.5,
      restS: 150,
    });
    expect(set2.setIndex).toBe(2);

    // 5. Finish Session
    const finished = await finishWorkoutSession({
      userId: TEST_USER,
      sessionId: session.id,
      notes: 'Strong bench sets',
    });

    expect(finished.session.endedAt).not.toBeNull();
    expect(finished.totalSets).toBe(2);
    // Total Volume = 80*8 + 85*8 = 640 + 680 = 1320 kg
    expect(finished.totalVolumeKg).toBe(1320);

    // Verify session is no longer active
    const activeAfterFinish = await getActiveSession(TEST_USER);
    expect(activeAfterFinish).toBeNull();
  });

  it('provides ghost values from the last session and calculates e1RM progression', async () => {
    // Complete Session 1 with Bench Press
    const s1 = await startWorkoutSession({ userId: TEST_USER });
    await logWorkoutSet({
      userId: TEST_USER,
      sessionId: s1.id,
      exerciseId: BENCH_PRESS_ID,
      weightKg: 80,
      reps: 8,
      rpe: 8.0,
    });
    await logWorkoutSet({
      userId: TEST_USER,
      sessionId: s1.id,
      exerciseId: BENCH_PRESS_ID,
      weightKg: 82.5,
      reps: 6,
      rpe: 9.0,
    });
    await finishWorkoutSession({ userId: TEST_USER, sessionId: s1.id });

    // Retrieve exercise history
    const history = await getExerciseHistory({
      userId: TEST_USER,
      exerciseId: BENCH_PRESS_ID,
    });

    // Ghost values should mirror last session's sets exactly
    expect(history.ghostSets).toHaveLength(2);
    expect(history.ghostSets[0].weightKg).toBe(80);
    expect(history.ghostSets[0].reps).toBe(8);
    expect(history.ghostSets[1].weightKg).toBe(82.5);
    expect(history.ghostSets[1].reps).toBe(6);

    // Peak e1RM
    // 80*8: 80 * (1+8/30) = 101.3
    // 82.5*6: 82.5 * (1+6/30) = 99.0
    expect(history.allTimePrE1rm).toBe(101.3);
    expect(history.e1rmSeries.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects invalid non-positive set inputs', async () => {
    const session = await startWorkoutSession({ userId: TEST_USER });

    await expect(
      logWorkoutSet({
        userId: TEST_USER,
        sessionId: session.id,
        exerciseId: BENCH_PRESS_ID,
        weightKg: 0,
        reps: 5,
      })
    ).rejects.toThrow('Weight and reps must be strictly positive');

    await expect(
      logWorkoutSet({
        userId: TEST_USER,
        sessionId: session.id,
        exerciseId: BENCH_PRESS_ID,
        weightKg: 80,
        reps: -3,
      })
    ).rejects.toThrow('Weight and reps must be strictly positive');
  });
});
