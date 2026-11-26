import { describe, it, expect } from 'vitest';
import { searchFoods } from '@/server/food/search';
import { lookupBarcode } from '@/server/food/barcode';
import { checkRateLimit } from '@/server/food/rate-limit';
import { itemMacros } from '@pulselife/domain';

describe('Milestone 2 (M2) â€” Food Ingestion, Search & Barcode Lookup', () => {
  it('searches for foods and returns ranked matches with complete per-100g macros', async () => {
    const results = await searchFoods('chicken');
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThanOrEqual(10);

    const topHit = results[0];
    expect(topHit.name.toLowerCase()).toContain('chicken');
    expect(topHit.per_100g_kcal).toBeGreaterThan(0);
    expect(topHit.per_100g_protein).toBeGreaterThan(0);
    expect(typeof topHit.per_100g_carb).toBe('number');
    expect(typeof topHit.per_100g_fat).toBe('number');
  });

  it('accurately searches by brand or partial word', async () => {
    const quakerResults = await searchFoods('Quaker');
    expect(quakerResults.length).toBeGreaterThan(0);
    expect(quakerResults[0].brand).toBe('Quaker');

    const yogurtResults = await searchFoods('Greek yogurt');
    expect(yogurtResults.length).toBeGreaterThan(0);
    expect(yogurtResults[0].name.toLowerCase()).toContain('greek yogurt');
  });

  it('limits results to at most 10 items', async () => {
    const broadResults = await searchFoods('raw');
    expect(broadResults.length).toBeLessThanOrEqual(10);
  });

  it('finds exact item by barcode from ingested dataset', async () => {
    // Quaker Oats barcode: 030000010204
    const oats = await lookupBarcode('030000010204');
    expect(oats).not.toBeNull();
    expect(oats?.name).toContain('Rolled oats');
    expect(oats?.per_100g_kcal).toBe(389);
    expect(oats?.per_100g_protein).toBe(16.9);
    expect(oats?.per_100g_carb).toBe(66.3);
    expect(oats?.per_100g_fat).toBe(6.9);
  });

  it('finds Optimum Nutrition Whey protein by barcode', async () => {
    // Barcode: 748927028669
    const whey = await lookupBarcode('748927028669');
    expect(whey).not.toBeNull();
    expect(whey?.brand).toBe('Optimum Nutrition');
    expect(whey?.per_100g_protein).toBe(78.7);
  });

  it('returns null for an invalid non-existent barcode', async () => {
    const none = await lookupBarcode('0000000000000');
    expect(none).toBeNull();
  }, 10000);

  it('enforces rate limiting per IP', () => {
    const testIp = '192.168.1.100';
    // Consume limit
    for (let i = 0; i < 5; i++) {
      const res = checkRateLimit(testIp, 5, 10000);
      expect(res.allowed).toBe(true);
    }
    // 6th request is blocked
    const blocked = checkRateLimit(testIp, 5, 10000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.resetInMs).toBeGreaterThan(0);
  });

  it('computes exact deterministic nutrition from searched item: 40g oats', async () => {
    const oats = await lookupBarcode('030000010204');
    expect(oats).not.toBeNull();

    // 40g serving of Quaker Oats (389 kcal/100g, 16.9g P, 66.3g C, 6.9g F)
    const calculated = itemMacros(40, oats!);
    // 40 * 389 / 100 = 155.6 kcal
    expect(calculated.kcal).toBe(155.6);
    // 40 * 16.9 / 100 = 6.76 -> 6.8 g
    expect(calculated.protein_g).toBe(6.8);
    // 40 * 66.3 / 100 = 26.52 -> 26.5 g
    expect(calculated.carb_g).toBe(26.5);
    // 40 * 6.9 / 100 = 2.76 -> 2.8 g
    expect(calculated.fat_g).toBe(2.8);
  });
});
