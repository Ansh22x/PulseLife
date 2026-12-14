import { describe, expect, it } from 'vitest';
import { encodeFriendShareCode, parseFriendShareCode } from './study-share';

describe('Friend Share Code (offline, strictly validated)', () => {
  it('round-trips a valid weekly share code with optional subjects', () => {
    const code = encodeFriendShareCode({
      name: 'Riya',
      weekOf: '2026-12-07',
      weekMin: 420,
      streak: 9,
      avgFocusScore: 94,
      subjects: ['Physics', 'Calculus'],
    });
    expect(code.startsWith('PLW1:')).toBe(true);

    const parsed = parseFriendShareCode(code);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data).toEqual({
        v: 1,
        name: 'Riya',
        weekOf: '2026-12-07',
        weekMin: 420,
        streak: 9,
        avgFocusScore: 94,
        subjects: ['Physics', 'Calculus'],
      });
    }
  });

  it('rejects malformed, oversized, negative, or out-of-range codes', () => {
    expect(parseFriendShareCode('').ok).toBe(false);
    expect(parseFriendShareCode('PLW2:abc').ok).toBe(false);
    expect(parseFriendShareCode('PLW1:not-valid-base64!').ok).toBe(false);
    expect(parseFriendShareCode('PLW1:' + 'a'.repeat(1100)).ok).toBe(false);

    const badMinutes = 'PLW1:' + btoa(JSON.stringify({ v: 1, name: 'X', weekOf: '2026-12-07', weekMin: 99999, streak: 1, avgFocusScore: 90 }));
    expect(parseFriendShareCode(badMinutes).ok).toBe(false);

    const negStreak = 'PLW1:' + btoa(JSON.stringify({ v: 1, name: 'X', weekOf: '2026-12-07', weekMin: 100, streak: -3, avgFocusScore: 90 }));
    expect(parseFriendShareCode(negStreak).ok).toBe(false);
  });
});
