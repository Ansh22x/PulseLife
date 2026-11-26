import { NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getCurrentTarget } from '@/server/services/targets.service';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const currentTarget = await getCurrentTarget(user.id);
    return NextResponse.json({
      success: true,
      target: currentTarget,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch current targets' },
      { status: 500 }
    );
  }
}
