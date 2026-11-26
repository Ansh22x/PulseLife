import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getDashboardData } from '@/server/services/dashboard.service';

/**
 * GET /api/dashboard?date=
 * Aggregates calorie ring, macros vs target, water, todos, next workout, and weight trend
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date') || new Date().toISOString().split('T')[0];

    const dashboard = await getDashboardData({
      userId: user.id,
      dateStr: date,
    });

    return NextResponse.json({
      success: true,
      dashboard,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch dashboard data' },
      { status: 500 }
    );
  }
}
