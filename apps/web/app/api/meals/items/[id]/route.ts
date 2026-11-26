import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { updateMealItemGrams, deleteMealItem } from '@/server/services/meals.service';

/**
 * PATCH /api/meals/items/[id]
 * Rescale grams for a specific meal item.
 * Body: { grams: number }
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();

    const grams = Number(body.grams);
    if (!grams || isNaN(grams) || grams <= 0) {
      return NextResponse.json(
        { error: 'Valid positive grams value is required' },
        { status: 400 }
      );
    }

    const updated = await updateMealItemGrams({
      userId: user.id,
      itemId: id,
      grams,
    });

    return NextResponse.json({
      success: true,
      item: updated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to update meal item' },
      { status: 400 }
    );
  }
}

/**
 * DELETE /api/meals/items/[id]
 * Delete a meal item.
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
    const result = await deleteMealItem({
      userId: user.id,
      itemId: id,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to delete meal item' },
      { status: 400 }
    );
  }
}
