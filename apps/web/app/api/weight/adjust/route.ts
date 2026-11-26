import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { adjustTargetCalories, undoTargetAdjustment } from '@/server/services/weight.service';

/**
 * POST /api/weight/adjust
 * Apply target adjustment (+/- 125 kcal) or undo previous adjustment:
 * Body: { deltaKcal?: number, undo?: boolean }
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();

    if (body.undo) {
      const restored = await undoTargetAdjustment(user.id);
      return NextResponse.json({
        success: true,
        undone: true,
        ...restored,
      });
    }

    const deltaKcal = Number(body.deltaKcal);
    if (!deltaKcal || isNaN(deltaKcal)) {
      return NextResponse.json(
        { error: 'Valid deltaKcal number (e.g. -125 or +125) is required' },
        { status: 400 }
      );
    }

    const result = await adjustTargetCalories({
      userId: user.id,
      deltaKcal,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to adjust target calories' },
      { status: 500 }
    );
  }
}
