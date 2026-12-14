import { describe, expect, it } from 'vitest';
import { deriveRoutineFromSession, roundRepRange, searchExercises } from './workout';

describe('deriveRoutineFromSession & roundRepRange', () => {
  it('handles single set cleanly', () => {
    const res = deriveRoutineFromSession(
      [{ exercise_id: 'ex1', exercise_name: 'Bench Press', weight_kg: 80, reps: 5 }],
      { ex1: 'chest' }
    );
    expect(res.defaultName).toBe('Chest day');
    expect(res.exercises).toEqual([
      {
        exerciseId: 'ex1',
        exerciseName: 'Bench Press',
        targetSets: 1,
        repMin: 5,
        repMax: 5,
        suggestedWeightKg: 80,
      },
    ]);
  });

  it('handles uneven reps and rounds wide spreads sensibly', () => {
    expect(roundRepRange(8, 10)).toEqual({ repMin: 8, repMax: 10 });
    expect(roundRepRange(7, 11)).toEqual({ repMin: 6, repMax: 12 });

    const res = deriveRoutineFromSession(
      [
        { exercise_id: 'sq', exercise_name: 'Back Squat', weight_kg: 100, reps: 7 },
        { exercise_id: 'sq', exercise_name: 'Back Squat', weight_kg: 102.5, reps: 11 },
      ],
      { sq: 'legs' }
    );
    expect(res.exercises[0]).toMatchObject({
      targetSets: 2,
      repMin: 6,
      repMax: 12,
      suggestedWeightKg: 102.5,
    });
  });

  it('merges non-contiguous sets of the same exercise in first-performed order', () => {
    const res = deriveRoutineFromSession(
      [
        { exercise_id: 'a', exercise_name: 'Pull-Up', weight_kg: 0, reps: 10 },
        { exercise_id: 'b', exercise_name: 'Bench Press', weight_kg: 70, reps: 8 },
        { exercise_id: 'a', exercise_name: 'Pull-Up', weight_kg: 10, reps: 8 },
      ],
      { a: 'back', b: 'chest' }
    );
    expect(res.exercises.map((e) => e.exerciseId)).toEqual(['a', 'b']);
    expect(res.exercises[0].targetSets).toBe(2);
    expect(res.exercises[0].suggestedWeightKg).toBe(10);
    expect(res.defaultName).toBe('Back day');
  });

  it('handles unknown exercise ids without crashing', () => {
    const res = deriveRoutineFromSession([
      { exercise_id: 'unknown_99', exercise_name: 'Mystery Lift', weight_kg: 42.3, reps: 12 },
    ]);
    expect(res.defaultName).toBe('Workout');
    expect(res.exercises[0]).toMatchObject({
      exerciseId: 'unknown_99',
      exerciseName: 'Mystery Lift',
      suggestedWeightKg: 42.5,
    });
  });

  it('supports multi-word, case-insensitive, prefix, and alias search', () => {
    const catalog = [
      { id: '1', name: 'Overhead Barbell Press', muscle_group: 'shoulders', equipment: 'barbell', aliases: ['ohp', 'shoulder press'] },
      { id: '2', name: 'Romanian Deadlift', muscle_group: 'legs', equipment: 'barbell', aliases: ['rdl'] },
    ];
    expect(searchExercises(catalog, 'OHP').map((e) => e.id)).toEqual(['1']);
    expect(searchExercises(catalog, 'rom dead').map((e) => e.id)).toEqual(['2']);
    expect(searchExercises(catalog, 'rdl', 'chest')).toEqual([]);
  });
});
