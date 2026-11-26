import { db } from '@/server/db';
import { water_entries } from '@/server/db/schema';
import { eq, and } from 'drizzle-orm';

export interface WaterLogRecord {
  id: string;
  userId: string;
  loggedOn: string;
  ml: number;
  createdAt: string;
}

export interface DailyWaterSummary {
  date: string;
  totalMl: number;
  targetMl: number;
  pct: number;
  glasses: number;
  glassCapacityMl: number;
  unitSystem: 'metric' | 'imperial';
}

let inMemoryWater: WaterLogRecord[] = [];
let dbAvailable = true;

export function __setWaterDbAvailable(val: boolean) {
  dbAvailable = val;
}

export function __resetWaterForTesting() {
  inMemoryWater = [];
}

async function withTimeout<T>(target: () => Promise<T>, timeoutMs = 200): Promise<T | null> {
  if (!dbAvailable) return null;
  let timer: NodeJS.Timeout;

  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      dbAvailable = false;
      resolve(null);
    }, timeoutMs);
  });

  try {
    const safePromise = target()
      .then((res) => {
        clearTimeout(timer);
        return res;
      })
      .catch(() => {
        clearTimeout(timer);
        dbAvailable = false;
        return null;
      });

    return await Promise.race([safePromise, timeoutPromise]);
  } catch {
    dbAvailable = false;
    return null;
  }
}

/**
 * Derives glass count based on unit system (250ml for metric, 237ml / 8oz for imperial)
 */
export function deriveGlassCount(
  ml: number,
  unitSystem: 'metric' | 'imperial' = 'metric'
): { glasses: number; glassCapacityMl: number } {
  const glassCapacityMl = unitSystem === 'imperial' ? 237 : 250;
  const glasses = Math.round((ml / glassCapacityMl) * 10) / 10;
  return { glasses, glassCapacityMl };
}

/**
 * Logs water intake for a specific date
 */
export async function logWater({
  userId,
  ml,
  dateStr,
}: {
  userId: string;
  ml: number;
  dateStr?: string;
}): Promise<DailyWaterSummary> {
  const targetDate = dateStr || new Date().toISOString().split('T')[0];
  const now = new Date().toISOString();
  const entryId = `water-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  await withTimeout(async () => {
    await db.insert(water_entries).values({
      user_id: userId,
      logged_on: targetDate,
      ml,
    });
  });

  // In-memory fallback
  inMemoryWater.push({
    id: entryId,
    userId,
    loggedOn: targetDate,
    ml,
    createdAt: now,
  });

  return getWaterForDate({ userId, dateStr: targetDate });
}

/**
 * Retrieves daily water consumption summary
 */
export async function getWaterForDate({
  userId,
  dateStr,
  unitSystem = 'metric',
  targetMl = 2500,
}: {
  userId: string;
  dateStr: string;
  unitSystem?: 'metric' | 'imperial';
  targetMl?: number;
}): Promise<DailyWaterSummary> {
  const dbRows = await withTimeout(async () => {
    return await db
      .select()
      .from(water_entries)
      .where(and(eq(water_entries.user_id, userId), eq(water_entries.logged_on, dateStr)));
  });

  let totalMl = 0;
  if (dbRows && dbRows.length > 0) {
    totalMl = dbRows.reduce((sum, r) => sum + r.ml, 0);
  } else {
    // In-memory
    const memRows = inMemoryWater.filter(
      (w) => w.userId === userId && w.loggedOn === dateStr
    );
    totalMl = memRows.reduce((sum, r) => sum + r.ml, 0);
  }

  const { glasses, glassCapacityMl } = deriveGlassCount(totalMl, unitSystem);
  const pct = Math.min(100, Math.round((totalMl / targetMl) * 100));

  return {
    date: dateStr,
    totalMl,
    targetMl,
    pct,
    glasses,
    glassCapacityMl,
    unitSystem,
  };
}
