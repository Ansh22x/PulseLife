import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { deleteWeightEntry } from '@/server/services/weight.service';

/**
 * DELETE /api/weight/[id]
 * Delete a weight entry
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const result = await deleteWeightEntry({
      userId: user.id,
      entryId: id,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to delete weight entry' },
      { status: 500 }
    );
  }
}
