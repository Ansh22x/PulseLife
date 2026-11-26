import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { activatePlan } from '@/server/services/plan.service';

/**
 * PATCH /api/plans/[id]/activate
 * Activates the specified plan and deactivates all others for the user
 */
export async function PATCH(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id: planId } = await params;
    const activated = await activatePlan(user.id, planId);

    if (!activated) {
      return NextResponse.json({ error: 'Plan not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      plan: activated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to activate plan' },
      { status: 500 }
    );
  }
}
