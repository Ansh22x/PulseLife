import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { logWeightEntry, getWeightTrend } from '@/server/services/weight.service';

/**
 * POST /api/weight
 * Log a new weight entry: { kg: number, loggedAt?: string, note?: string }
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const kg = Number(body.kg);

    if (!kg || isNaN(kg) || kg <= 0) {
      return NextResponse.json(
        { error: 'Valid positive kg value is required' },
        { status: 400 }
      );
    }

    const entry = await logWeightEntry({
      userId: user.id,
      kg,
      loggedAt: body.loggedAt,
      note: body.note,
    });

    const trend = await getWeightTrend(user.id);

    return NextResponse.json({
      success: true,
      entry,
      trend,
    }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to log weight entry' },
      { status: 500 }
    );
  }
}
