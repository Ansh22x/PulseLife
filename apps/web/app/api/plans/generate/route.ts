import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { createAndSaveWorkoutPlan } from '@/server/services/plan.service';

/**
 * POST /api/plans/generate
 * Generates an evidence-based workout split: { goal, days_per_week, equipment?, experience? }
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const goal = body.goal || 'maintain';
    const daysPerWeek = parseInt(body.days_per_week || body.daysPerWeek || 4, 10);
    const equipment = body.equipment || ['barbell', 'dumbbell'];
    const experience = body.experience || 'intermediate';

    if (!['lose', 'maintain', 'gain'].includes(goal)) {
      return NextResponse.json(
        { error: "Goal must be 'lose', 'maintain', or 'gain'" },
        { status: 400 }
      );
    }

    if (isNaN(daysPerWeek) || daysPerWeek < 2 || daysPerWeek > 7) {
      return NextResponse.json(
        { error: 'days_per_week must be between 2 and 7' },
        { status: 400 }
      );
    }

    const plan = await createAndSaveWorkoutPlan(user.id, {
      goal,
      days_per_week: daysPerWeek,
      equipment,
      experience,
    });

    return NextResponse.json(
      {
        success: true,
        plan,
      },
      { status: 201 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to generate plan' },
      { status: 500 }
    );
  }
}
