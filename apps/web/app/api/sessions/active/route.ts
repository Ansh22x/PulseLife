import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getActiveSession } from '@/server/services/workout.service';

/**
 * GET /api/sessions/active
 * Retrieve the user's currently active (open) workout session
 */
export async function GET(_req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const activeSession = await getActiveSession(user.id);

    return NextResponse.json({
      success: true,
      session: activeSession,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch active session' },
      { status: 500 }
    );
  }
}
