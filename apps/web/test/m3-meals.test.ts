import { describe, it, expect, beforeEach } from 'vitest';
import {
  commitMealItems,
  getMealsByDate,
  updateMealItemGrams,
  deleteMealItem,
  __resetMealItemsForTesting,
} from '@/server/services/meals.service';

describe('Milestone 3 (M3): Meal Commit, Read-Time Computation & CRUD', () => {
  const TEST_USER = 'test-user-m3-verified';
  const TODAY = '2026-11-24';
  const YESTERDAY = '2026-11-23';

  // Seed food IDs from test/fixtures/foods.json
  const CHICKEN_BREAST_ID = '10000000-0000-0000-0000-000000000001'; // 165 kcal, 31.0p, 0.0c, 3.6f
  const ROLLED_OATS_ID = '10000000-0000-0000-0000-000000000006';   // 389 kcal, 16.9p, 66.3c, 6.9f
  const EGG_WHITES_ID = '10000000-0000-0000-0000-000000000005';    // 52 kcal, 10.9p, 0.7c, 0.2f

  beforeEach(() => {
    __resetMealItemsForTesting();
  });

  it('enforces CORE RULE: commits 140g chicken breast and deterministically computes 231 kcal', async () => {
    const committed = await commitMealItems([
      {
        userId: TEST_USER,
        loggedOn: TODAY,
        slot: 'lunch',
        foodId: CHICKEN_BREAST_ID,
        grams: 140,
        source: 'manual',
      },
    ]);

    expect(committed).toHaveLength(1);
    const item = committed[0];
    expect(item.foodName).toBe('Chicken breast, raw');
    expect(item.grams).toBe(140);
    // 140 * 165 / 100 = 231 kcal
    expect(item.macros.kcal).toBe(231);
    // 140 * 31 / 100 = 43.4g protein
    expect(item.macros.protein_g).toBe(43.4);
    // 140 * 0 / 100 = 0g carb
    expect(item.macros.carb_g).toBe(0);
    // 140 * 3.6 / 100 = 5.0g fat
    expect(item.macros.fat_g).toBe(5.0);
  });

  it('computes slot totals and whole-day totals at read time from raw stored grams', async () => {
    // Commit Breakfast items: 50g Oats (389 kcal/100g) + 200g Egg whites (52 kcal/100g)
    // 50g oats: 50 * 3.89 = 194.5 kcal, 8.5p, 33.2c, 3.5f
    // 200g egg whites: 200 * 0.52 = 104.0 kcal, 21.8p, 1.4c, 0.4f
    await commitMealItems([
      {
        userId: TEST_USER,
        loggedOn: TODAY,
        slot: 'breakfast',
        foodId: ROLLED_OATS_ID,
        grams: 50,
      },
      {
        userId: TEST_USER,
        loggedOn: TODAY,
        slot: 'breakfast',
        foodId: EGG_WHITES_ID,
        grams: 200,
      },
    ]);

    // Commit Lunch item: 140g Chicken Breast (231 kcal, 43.4p)
    await commitMealItems([
      {
        userId: TEST_USER,
        loggedOn: TODAY,
        slot: 'lunch',
        foodId: CHICKEN_BREAST_ID,
        grams: 140,
      },
    ]);

    const dayView = await getMealsByDate({ userId: TEST_USER, date: TODAY });

    // Breakfast slot verification
    const breakfast = dayView.slots.breakfast;
    expect(breakfast.items).toHaveLength(2);
    // 194.5 + 104.0 = 298.5 kcal
    expect(breakfast.totals.kcal).toBe(298.5);
    // 8.5 + 21.8 = 30.3g protein
    expect(breakfast.totals.protein_g).toBe(30.3);

    // Lunch slot verification
    const lunch = dayView.slots.lunch;
    expect(lunch.items).toHaveLength(1);
    expect(lunch.totals.kcal).toBe(231);

    // Day totals verification: 298.5 + 231 = 529.5 kcal
    expect(dayView.dayTotals.kcal).toBe(529.5);
    // 30.3 + 43.4 = 73.7g protein
    expect(dayView.dayTotals.protein_g).toBe(73.7);

    // Remaining budget calculation
    expect(dayView.remaining.kcal).toBe(dayView.target.kcal - 529.5);
  });

  it('supports date switcher navigation: empty day returns 0 consumed and full budget remaining', async () => {
    // Add item for TODAY
    await commitMealItems([
      {
        userId: TEST_USER,
        loggedOn: TODAY,
        slot: 'dinner',
        foodId: CHICKEN_BREAST_ID,
        grams: 100,
      },
    ]);

    // Query YESTERDAY (no entries)
    const yesterdayView = await getMealsByDate({ userId: TEST_USER, date: YESTERDAY });
    expect(yesterdayView.dayTotals.kcal).toBe(0);
    expect(yesterdayView.dayTotals.protein_g).toBe(0);
    expect(yesterdayView.dayTotals.carb_g).toBe(0);
    expect(yesterdayView.dayTotals.fat_g).toBe(0);
    expect(yesterdayView.remaining.kcal).toBe(yesterdayView.target.kcal);
    expect(yesterdayView.slots.breakfast.items).toHaveLength(0);
    expect(yesterdayView.slots.lunch.items).toHaveLength(0);
    expect(yesterdayView.slots.dinner.items).toHaveLength(0);

    // Query TODAY (has 1 entry)
    const todayView = await getMealsByDate({ userId: TEST_USER, date: TODAY });
    expect(todayView.dayTotals.kcal).toBe(165);
    expect(todayView.slots.dinner.items).toHaveLength(1);
  });

  it('PATCH /api/meals/items/:id rescales grams and recomputes all macros deterministically', async () => {
    const committed = await commitMealItems([
      {
        userId: TEST_USER,
        loggedOn: TODAY,
        slot: 'dinner',
        foodId: CHICKEN_BREAST_ID,
        grams: 140, // 231 kcal
      },
    ]);
    const itemId = committed[0].id;

    // Rescale to 200g: 200 * 165 / 100 = 330 kcal, 62g protein
    const updated = await updateMealItemGrams({
      userId: TEST_USER,
      itemId,
      grams: 200,
    });

    expect(updated.grams).toBe(200);
    expect(updated.macros.kcal).toBe(330);
    expect(updated.macros.protein_g).toBe(62.0);

    // Verify reading the day reflects the updated grams
    const dayView = await getMealsByDate({ userId: TEST_USER, date: TODAY });
    expect(dayView.dayTotals.kcal).toBe(330);
    expect(dayView.slots.dinner.items[0].grams).toBe(200);
  });

  it('DELETE /api/meals/items/:id removes the item and updates day totals immediately', async () => {
    const committed = await commitMealItems([
      {
        userId: TEST_USER,
        loggedOn: TODAY,
        slot: 'snack',
        foodId: ROLLED_OATS_ID,
        grams: 100, // 389 kcal
      },
      {
        userId: TEST_USER,
        loggedOn: TODAY,
        slot: 'snack',
        foodId: EGG_WHITES_ID,
        grams: 100, // 52 kcal
      },
    ]);

    let dayView = await getMealsByDate({ userId: TEST_USER, date: TODAY });
    expect(dayView.slots.snack.items).toHaveLength(2);
    // 389 + 52 = 441 kcal
    expect(dayView.dayTotals.kcal).toBe(441);

    // Delete Egg Whites
    const eggWhiteId = committed[1].id;
    const deleteResult = await deleteMealItem({ userId: TEST_USER, itemId: eggWhiteId });
    expect(deleteResult.success).toBe(true);

    dayView = await getMealsByDate({ userId: TEST_USER, date: TODAY });
    expect(dayView.slots.snack.items).toHaveLength(1);
    expect(dayView.slots.snack.items[0].foodName).toBe('Rolled oats, whole grain, dry');
    expect(dayView.dayTotals.kcal).toBe(389);
  });

  it('rejects invalid meal items with non-positive grams', async () => {
    await expect(
      commitMealItems([
        {
          userId: TEST_USER,
          loggedOn: TODAY,
          slot: 'lunch',
          foodId: CHICKEN_BREAST_ID,
          grams: 0,
        },
      ])
    ).rejects.toThrow('Grams must be strictly positive');

    await expect(
      commitMealItems([
        {
          userId: TEST_USER,
          loggedOn: TODAY,
          slot: 'lunch',
          foodId: CHICKEN_BREAST_ID,
          grams: -50,
        },
      ])
    ).rejects.toThrow('Grams must be strictly positive');
  });
});
