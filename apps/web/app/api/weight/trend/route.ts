import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getWeightTrend } from '@/server/services/weight.service';

/**
 * GET /api/weight/trend
 * Returns raw entries, EMA series, Â±0.4kg bands, weekly rate vs target rate, and adjustment recommendations.
 */
export async function GET(_req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const trend = await getWeightTrend(user.id);

    return NextResponse.json({
      success: true,
      ...trend,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch weight trend' },
      { status: 500 }
    );
  }
}
