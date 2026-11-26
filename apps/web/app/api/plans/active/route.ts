import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getActivePlan } from '@/server/services/plan.service';

/**
 * GET /api/plans/active
 * Retrieves the user's currently active workout plan
 */
export async function GET(_req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const plan = await getActivePlan(user.id);

    return NextResponse.json({
      success: true,
      plan,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch active plan' },
      { status: 500 }
    );
  }
}
