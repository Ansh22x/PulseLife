import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { finishWorkoutSession } from '@/server/services/workout.service';

/**
 * POST /api/sessions/[id]/finish
 * Marks the workout session ended: { notes?: string }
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
    let notes: string | undefined;

    try {
      const body = await req.json();
      notes = body.notes;
    } catch {
      // Empty body allowed
    }

    const result = await finishWorkoutSession({
      userId: user.id,
      sessionId,
      notes,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to finish workout session' },
      { status: 500 }
    );
  }
}
