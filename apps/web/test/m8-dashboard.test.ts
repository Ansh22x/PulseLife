import { describe, it, expect, beforeEach } from 'vitest';
import {
  deriveGlassCount,
  logWater,
  getWaterForDate,
  __setWaterDbAvailable,
  __resetWaterForTesting,
} from '@/server/services/water.service';
import {
  getTodosForDate,
  createManualTodo,
  toggleTodoCheck,
  __setTodoDbAvailable,
  __resetTodosForTesting,
} from '@/server/services/todo.service';
import { getDashboardData } from '@/server/services/dashboard.service';
import { __setDbAvailable as __setPlanDbAvailable } from '@/server/services/plan.service';

describe('Milestone 8 (M8): To-Dos, Water Tracker & Home Dashboard Aggregator', () => {
  const testUserId = 'usr_m8_dashboard_runner';
  const testDate = '2026-11-25';

  beforeEach(() => {
    __setWaterDbAvailable(false);
    __resetWaterForTesting();
    __setTodoDbAvailable(false);
    __resetTodosForTesting();
    __setPlanDbAvailable(false);
  });

  describe('Water Tracker & Glass Calculations', () => {
    it('correctly derives glass count based on unit_system', () => {
      // Metric: 250ml per glass
      const metric4 = deriveGlassCount(1000, 'metric');
      expect(metric4.glasses).toBe(4);
      expect(metric4.glassCapacityMl).toBe(250);

      const metric10 = deriveGlassCount(2500, 'metric');
      expect(metric10.glasses).toBe(10);

      // Imperial: 237ml (8 fl oz) per glass
      const imperial4 = deriveGlassCount(948, 'imperial');
      expect(imperial4.glasses).toBe(4);
      expect(imperial4.glassCapacityMl).toBe(237);
    });

    it('accumulates logged water entries and computes daily hydration percentage', async () => {
      await logWater({ userId: testUserId, ml: 500, dateStr: testDate });
      const step1 = await getWaterForDate({ userId: testUserId, dateStr: testDate });
      expect(step1.totalMl).toBe(500);
      expect(step1.glasses).toBe(2);
      expect(step1.pct).toBe(20);

      await logWater({ userId: testUserId, ml: 750, dateStr: testDate });
      const step2 = await getWaterForDate({ userId: testUserId, dateStr: testDate });
      expect(step2.totalMl).toBe(1250);
      expect(step2.glasses).toBe(5);
      expect(step2.pct).toBe(50);
    });
  });

  describe('To-Dos Service & Auto-Completion', () => {
    it('initializes standard auto-todos and manual tasks', async () => {
      const summary = await getTodosForDate(testUserId, testDate);
      expect(summary.items.length).toBeGreaterThanOrEqual(4);

      const keys = summary.items.map((i) => i.autoKey).filter(Boolean);
      expect(keys).toContain('log_weight');
      expect(keys).toContain('hit_protein');
      expect(keys).toContain('workout_day');
      expect(keys).toContain('water_target');
    });

    it('auto-checks water_target todo when 2500ml water target is achieved', async () => {
      // Log 2500ml to hit the target
      await logWater({ userId: testUserId, ml: 2500, dateStr: testDate });

      const summary = await getTodosForDate(testUserId, testDate);
      const waterTodo = summary.items.find((i) => i.autoKey === 'water_target');
      expect(waterTodo).toBeDefined();
      expect(waterTodo?.checked).toBe(true);
    });

    it('supports creating and toggling manual todo tasks', async () => {
      const newTodo = await createManualTodo({
        userId: testUserId,
        label: 'Take Creatine & Omega-3',
        recurrence: 'daily',
      });

      expect(newTodo.id).toBeDefined();
      expect(newTodo.label).toBe('Take Creatine & Omega-3');
      expect(newTodo.checked).toBe(false);

      // Check it
      const afterCheck = await toggleTodoCheck({
        userId: testUserId,
        todoId: newTodo.id,
        dateStr: testDate,
        checked: true,
      });

      const checkedItem = afterCheck.items.find((i) => i.id === newTodo.id);
      expect(checkedItem?.checked).toBe(true);

      // Uncheck it
      const afterUncheck = await toggleTodoCheck({
        userId: testUserId,
        todoId: newTodo.id,
        dateStr: testDate,
        checked: false,
      });

      const uncheckedItem = afterUncheck.items.find((i) => i.id === newTodo.id);
      expect(uncheckedItem?.checked).toBe(false);
    });
  });

  describe('Unified Home Dashboard Aggregator', () => {
    it('aggregates calorie ring, macros, water, todos, next workout, and weight trend into one payload', async () => {
      const dashboard = await getDashboardData({
        userId: testUserId,
        dateStr: testDate,
      });

      expect(dashboard.date).toBe(testDate);

      // 1. Calorie ring
      expect(dashboard.calories.target).toBeGreaterThan(0);
      expect(dashboard.calories.remaining).toBeDefined();
      expect(dashboard.calories.pct).toBeDefined();

      // 2. Macros vs Target
      expect(dashboard.macros.protein.target).toBeGreaterThan(0);
      expect(dashboard.macros.carb.target).toBeGreaterThan(0);
      expect(dashboard.macros.fat.target).toBeGreaterThan(0);

      // 3. Water
      expect(dashboard.water.targetMl).toBe(2500);
      expect(dashboard.water.glasses).toBeDefined();

      // 4. Daily Todos
      expect(dashboard.todos.items.length).toBeGreaterThan(0);
      expect(dashboard.todos.completionRatePct).toBeDefined();

      // 5. Next Workout
      expect(dashboard.nextWorkout).not.toBeNull();
      expect(dashboard.nextWorkout?.dayLabel).toBeDefined();
      expect(dashboard.nextWorkout?.exercises.length).toBeGreaterThan(0);

      // 6. Weight Trend
      expect(dashboard.weightTrend.latestScaleWeight).toBeGreaterThan(0);
      expect(dashboard.weightTrend.emaWeight).toBeGreaterThan(0);
    });
  });
});
