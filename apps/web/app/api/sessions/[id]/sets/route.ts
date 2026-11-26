import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { logWorkoutSet } from '@/server/services/workout.service';

/**
 * POST /api/sessions/[id]/sets
 * Log a completed workout set: { exercise_id, weight_kg, reps, rpe?, rest_s? }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id: sessionId } = await params;
    const body = await req.json();

    const exerciseId = body.exercise_id || body.exerciseId;
    const weightKg = Number(body.weight_kg !== undefined ? body.weight_kg : body.weightKg);
    const reps = parseInt(body.reps, 10);
    const rpe = body.rpe !== undefined ? Number(body.rpe) : null;
    const restS = body.rest_s !== undefined ? parseInt(body.rest_s, 10) : (body.restS ? parseInt(body.restS, 10) : null);

    if (!exerciseId || isNaN(weightKg) || weightKg <= 0 || isNaN(reps) || reps <= 0) {
      return NextResponse.json(
        { error: 'Valid exercise_id, positive weight_kg, and positive reps are required' },
        { status: 400 }
      );
    }

    const setRecord = await logWorkoutSet({
      userId: user.id,
      sessionId,
      exerciseId,
      weightKg,
      reps,
      rpe,
      restS,
    });

    return NextResponse.json({
      success: true,
      set: setRecord,
    }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to log workout set' },
      { status: 500 }
    );
  }
}
