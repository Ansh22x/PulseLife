import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { logWater, getWaterForDate } from '@/server/services/water.service';

/**
 * POST /api/water
 * Log water intake: { ml, date? }
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const ml = Number(body.ml);
    const date = body.date || new Date().toISOString().split('T')[0];

    if (isNaN(ml) || ml <= 0) {
      return NextResponse.json(
        { error: 'Valid positive ml amount is required' },
        { status: 400 }
      );
    }

    const summary = await logWater({
      userId: user.id,
      ml,
      dateStr: date,
    });

    return NextResponse.json({
      success: true,
      water: summary,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to log water' },
      { status: 500 }
    );
  }
}

/**
 * GET /api/water?date=
 * Fetch water summary for a date
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date') || new Date().toISOString().split('T')[0];

    const summary = await getWaterForDate({
      userId: user.id,
      dateStr: date,
    });

    return NextResponse.json({
      success: true,
      water: summary,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch water' },
      { status: 500 }
    );
  }
}
