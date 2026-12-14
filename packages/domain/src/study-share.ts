export interface FriendWeekSummary {
  v: 1;
  name: string;
  weekOf: string; // YYYY-MM-DD
  weekMin: number; // 0..10080
  streak: number; // 0..3650
  avgFocusScore: number; // 0..100
  subjects?: string[]; // optional opt-in list
}

const PREFIX = 'PLW1:';
const MAX_CODE_LEN = 1024;

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(bin);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): string {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeFriendShareCode(input: Omit<FriendWeekSummary, 'v'>): string {
  const name = String(input.name || '').trim().slice(0, 32);
  if (!name) throw new Error('Display name is required');
  const payload: FriendWeekSummary = {
    v: 1,
    name,
    weekOf: /^\d{4}-\d{2}-\d{2}$/.test(input.weekOf) ? input.weekOf : '2026-01-01',
    weekMin: Math.max(0, Math.min(10080, Math.round(input.weekMin))),
    streak: Math.max(0, Math.min(3650, Math.round(input.streak))),
    avgFocusScore: Math.max(0, Math.min(100, Math.round(input.avgFocusScore))),
    ...(input.subjects && input.subjects.length > 0
      ? {
          subjects: input.subjects
            .map((s) => String(s).trim().slice(0, 24))
            .filter(Boolean)
            .slice(0, 8),
        }
      : {}),
  };
  return PREFIX + toBase64Url(JSON.stringify(payload));
}

export type ParseFriendResult =
  | { ok: true; data: FriendWeekSummary }
  | { ok: false; error: string };

export function parseFriendShareCode(raw: string): ParseFriendResult {
  if (typeof raw !== 'string') return { ok: false, error: 'Code must be a string.' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Code is empty.' };
  if (trimmed.length > MAX_CODE_LEN) return { ok: false, error: 'Code exceeds maximum size (1024 chars).' };
  if (!trimmed.startsWith(PREFIX)) return { ok: false, error: 'Unsupported code prefix (expected PLW1:).' };

  let parsed: unknown;
  try {
    const json = fromBase64Url(trimmed.slice(PREFIX.length));
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'Malformed share code.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid payload.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1) return { ok: false, error: 'Unsupported share code version.' };
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0 || obj.name.trim().length > 32) {
    return { ok: false, error: 'Invalid display name.' };
  }
  if (typeof obj.weekOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(obj.weekOf)) {
    return { ok: false, error: 'Invalid weekOf date.' };
  }
  if (
    typeof obj.weekMin !== 'number' ||
    !Number.isFinite(obj.weekMin) ||
    obj.weekMin < 0 ||
    obj.weekMin > 10080
  ) {
    return { ok: false, error: 'Invalid weekly minutes (must be 0..10080).' };
  }
  if (
    typeof obj.streak !== 'number' ||
    !Number.isFinite(obj.streak) ||
    obj.streak < 0 ||
    obj.streak > 3650
  ) {
    return { ok: false, error: 'Invalid streak.' };
  }
  if (
    typeof obj.avgFocusScore !== 'number' ||
    !Number.isFinite(obj.avgFocusScore) ||
    obj.avgFocusScore < 0 ||
    obj.avgFocusScore > 100
  ) {
    return { ok: false, error: 'Invalid average focus score (must be 0..100).' };
  }

  let subjects: string[] | undefined;
  if (obj.subjects !== undefined) {
    if (!Array.isArray(obj.subjects) || obj.subjects.length > 8) {
      return { ok: false, error: 'Invalid subjects list.' };
    }
    subjects = [];
    for (const item of obj.subjects) {
      if (typeof item !== 'string' || item.trim().length === 0 || item.length > 24) {
        return { ok: false, error: 'Invalid subject name.' };
      }
      subjects.push(item.trim());
    }
  }

  return {
    ok: true,
    data: {
      v: 1,
      name: obj.name.trim(),
      weekOf: obj.weekOf,
      weekMin: Math.round(obj.weekMin),
      streak: Math.round(obj.streak),
      avgFocusScore: Math.round(obj.avgFocusScore),
      ...(subjects && subjects.length > 0 ? { subjects } : {}),
    },
  };
}
