import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { itemMacros, dayTotals, targetKcal, macroSplit } from '@/lib/calc/nutrition';
import { e1rm } from '@/lib/calc/trend';
import { calculatePlates } from '@/lib/calc/workout';
import { deriveGlassCount } from '@/lib/services/water.service';

describe('Milestone 9 (M9): Polish, RLS Policy Validation & Deterministic Invariants', () => {
  it('validates Row Level Security (RLS) policies exist for all user-owned database tables', () => {
    const migrationPath = path.resolve('E:/Projects/pulse-life-web/lib/db/migrations/0000_init_schema_and_rls.sql');
    expect(fs.existsSync(migrationPath)).toBe(true);

    const migrationSql = fs.readFileSync(migrationPath, 'utf8');

    // Required user-owned tables
    const userOwnedTables = [
      'users',
      'targets',
      'meal_items',
      'weight_entries',
      'exercises',
      'workout_sessions',
      'workout_sets',
      'plans',
      'plan_days',
      'plan_exercises',
      'todos',
      'todo_checks',
      'water_entries',
      'ai_corrections',
    ];

    for (const table of userOwnedTables) {
      // Must have ENABLE ROW LEVEL SECURITY
      expect(migrationSql).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`);

      // Must have policy referencing auth.uid()
      expect(migrationSql).toMatch(new RegExp(`ON ${table}[\\s\\S]*?auth\\.uid\\(\\)`, 'i'));
    }

    // Public catalog read on foods
    expect(migrationSql).toContain('ALTER TABLE foods ENABLE ROW LEVEL SECURITY;');
    expect(migrationSql).toContain('ON foods FOR SELECT');
  });

  it('guarantees THE CORE RULE: AI extracts, code computes with zero model trust', () => {
    // 1. Food Macros: raw grams * per_100g / 100
    const food = {
      per_100g_kcal: 200,
      per_100g_protein: 25,
      per_100g_carb: 10,
      per_100g_fat: 5,
    };
    const computed150g = itemMacros(150, food);
    expect(computed150g.kcal).toBe(300);
    expect(computed150g.protein_g).toBe(37.5);
    expect(computed150g.carb_g).toBe(15);
    expect(computed150g.fat_g).toBe(7.5);

    // 2. Calorie target & macro sum invariant: 4 * (P + C) + 9 * F ~= kcal
    const target = targetKcal(2500, 'lose', 1700, 'male');
    const macros = macroSplit(target, 80, 'lose');
    const macroKcal = macros.protein_g * 4 + macros.carb_g * 4 + macros.fat_g * 9;
    expect(Math.abs(macroKcal - target)).toBeLessThanOrEqual(5);

    // 3. Epley e1RM: weight * (1 + reps/30)
    expect(e1rm(100, 10)).toBe(133.3);
    expect(e1rm(100, 1)).toBe(100);

    // 4. Greedy barbell plate calculation
    const plates = calculatePlates(100, 20);
    expect(plates.weightPerSide).toBe(40);
    expect(plates.platesPerSide).toEqual([25, 15]);

    // 5. Water glass derivation from unit_system
    const metricGlasses = deriveGlassCount(2000, 'metric');
    expect(metricGlasses.glasses).toBe(8);

    const imperialGlasses = deriveGlassCount(1896, 'imperial');
    expect(imperialGlasses.glasses).toBe(8);
  });

  it('ensures app icon and visual branding assets are verified and in place', () => {
    const iconPublic = path.resolve('E:/Projects/pulse-life-web/public/app-icon.jpg');
    const iconApp = path.resolve('E:/Projects/pulse-life-web/app/icon.png');

    expect(fs.existsSync(iconPublic)).toBe(true);
    expect(fs.existsSync(iconApp)).toBe(true);

    const stats = fs.statSync(iconPublic);
    expect(stats.size).toBeGreaterThan(1000);
  });
});
