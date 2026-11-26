import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getExerciseHistory } from '@/server/services/workout.service';

/**
 * GET /api/exercises/[id]/history
 * Returns last session ghost values and e1RM progression series
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id: exerciseId } = await params;
    const history = await getExerciseHistory({
      userId: user.id,
      exerciseId,
    });

    return NextResponse.json({
      success: true,
      ...history,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch exercise history' },
      { status: 500 }
    );
  }
}
