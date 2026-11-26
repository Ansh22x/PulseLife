import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getUserPlans } from '@/server/services/plan.service';

/**
 * GET /api/plans
 * List all plans generated for the authenticated user
 */
export async function GET(_req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const planList = await getUserPlans(user.id);

    return NextResponse.json({
      success: true,
      count: planList.length,
      plans: planList,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch user plans' },
      { status: 500 }
    );
  }
}
