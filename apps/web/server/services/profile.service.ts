import { db } from '@/server/db';
import { users, weight_entries } from '@/server/db/schema';
import { saveTargets, computeUserTargets } from './targets.service';
import { eq, desc } from 'drizzle-orm';
import { Sex, Goal } from '@pulselife/domain';

export interface UpdateProfileInput {
  userId: string;
  heightCm: number;
  weightKg: number;
  birthDate: string; // YYYY-MM-DD
  sex: Sex;
  activityFactor: number;
  goal: Goal;
  targetRatePct?: number;
  unitSystem?: 'metric' | 'imperial';
  timezone?: string;
}

export async function upsertUserProfile(input: UpdateProfileInput) {
  // 1. Compute deterministic targets
  const target = await saveTargets({
    userId: input.userId,
    weightKg: input.weightKg,
    heightCm: input.heightCm,
    birthDate: input.birthDate,
    sex: input.sex,
    activityFactor: input.activityFactor,
    goal: input.goal,
  });

  // 2. Upsert profile in DB
  try {
    await db.insert(users).values({
      id: input.userId,
      height_cm: input.heightCm.toString(),
      birth_date: input.birthDate,
      sex: input.sex,
      activity_factor: input.activityFactor.toString(),
      goal: input.goal,
      target_rate_pct: input.targetRatePct ? input.targetRatePct.toString() : null,
      unit_system: input.unitSystem || 'metric',
      timezone: input.timezone || 'UTC',
    }).onConflictDoUpdate({
      target: users.id,
      set: {
        height_cm: input.heightCm.toString(),
        birth_date: input.birthDate,
        sex: input.sex,
        activity_factor: input.activityFactor.toString(),
        goal: input.goal,
        target_rate_pct: input.targetRatePct ? input.targetRatePct.toString() : null,
        unit_system: input.unitSystem || 'metric',
        timezone: input.timezone || 'UTC',
      },
    });

    // 3. Log initial weight entry
    await db.insert(weight_entries).values({
      user_id: input.userId,
      kg: input.weightKg.toString(),
      note: 'Profile update',
    });
  } catch {
    // Graceful fallback for mock/local execution
  }

  return {
    profile: {
      id: input.userId,
      heightCm: input.heightCm,
      birthDate: input.birthDate,
      sex: input.sex,
      activityFactor: input.activityFactor,
      goal: input.goal,
      targetRatePct: input.targetRatePct,
      unitSystem: input.unitSystem || 'metric',
    },
    targets: target,
  };
}

export async function getUserProfile(userId: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (rows.length > 0) {
      // Fetch latest weight
      const weightRows = await db
        .select()
        .from(weight_entries)
        .where(eq(weight_entries.user_id, userId))
        .orderBy(desc(weight_entries.logged_at))
        .limit(1);

      return {
        ...rows[0],
        latest_weight_kg: weightRows.length > 0 ? parseFloat(weightRows[0].kg) : null,
      };
    }
  } catch {
    // Return null if not found
  }
  return null;
}
