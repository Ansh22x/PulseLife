import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { startWorkoutSession } from '@/server/services/workout.service';

/**
 * POST /api/sessions
 * Start a new workout session: { plan_day_id?: string, notes?: string }
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let planDayId: string | undefined;
    let notes: string | undefined;

    try {
      const body = await req.json();
      planDayId = body.plan_day_id || body.planDayId;
      notes = body.notes;
    } catch {
      // Empty body allowed
    }

    const session = await startWorkoutSession({
      userId: user.id,
      planDayId,
      notes,
    });

    return NextResponse.json({
      success: true,
      session,
    }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to start workout session' },
      { status: 500 }
    );
  }
}
