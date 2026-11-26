import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/server/auth/session';
import { upsertUserProfile, getUserProfile } from '@/server/services/profile.service';

const ProfileSchema = z.object({
  height_cm: z.number().min(80).max(250),
  weight_kg: z.number().min(30).max(350),
  birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be in YYYY-MM-DD format'),
  sex: z.enum(['male', 'female']),
  activity_factor: z.number().min(1.0).max(2.5),
  goal: z.enum(['lose', 'maintain', 'gain']),
  target_rate_pct: z.number().min(-2.0).max(2.0).optional(),
  unit_system: z.enum(['metric', 'imperial']).default('metric'),
  timezone: z.string().default('UTC'),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = ProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid profile data', details: parsed.error.format() },
        { status: 400 }
      );
    }

    const {
      height_cm,
      weight_kg,
      birth_date,
      sex,
      activity_factor,
      goal,
      target_rate_pct,
      unit_system,
      timezone,
    } = parsed.data;

    const result = await upsertUserProfile({
      userId: user.id,
      heightCm: height_cm,
      weightKg: weight_kg,
      birthDate: birth_date,
      sex,
      activityFactor: activity_factor,
      goal,
      targetRatePct: target_rate_pct,
      unitSystem: unit_system,
      timezone,
    });

    return NextResponse.json({
      success: true,
      profile: result.profile,
      targets: result.targets,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to update profile' },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const profile = await getUserProfile(user.id);
    return NextResponse.json({ profile });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch profile' },
      { status: 500 }
    );
  }
}
