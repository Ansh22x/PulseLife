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
