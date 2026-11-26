import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { commitMealItems, getMealsByDate, CommitMealItemInput } from '@/server/services/meals.service';
import { saveAiCorrection } from '@/server/services/corrections.service';

/**
 * GET /api/meals?date=YYYY-MM-DD
 * Returns all meals for that date, grouped by slot, with day totals and remaining target budget.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date') || new Date().toISOString().split('T')[0];

    const result = await getMealsByDate({
      userId: user.id,
      date,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to retrieve meals' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/meals
 * Commit confirmed meal items.
 * Body can be either:
 * - { items: [ { loggedOn, slot, foodId, grams, ... } ] }
 * - or single item { loggedOn, slot, foodId, grams, ... }
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    let rawItems: any[] = [];

    if (Array.isArray(body.items)) {
      rawItems = body.items;
    } else if (body.foodId || body.customFood) {
      rawItems = [body];
    } else {
      return NextResponse.json(
        { error: 'Invalid payload: provide "items" array or single meal item' },
        { status: 400 }
      );
    }

    const todayDate = new Date().toISOString().split('T')[0];
    const inputs: CommitMealItemInput[] = rawItems.map((item) => ({
      userId: user.id,
      loggedOn: item.loggedOn || todayDate,
      slot: item.slot || 'lunch',
      foodId: item.foodId,
      grams: Number(item.grams),
      photoPath: item.photoPath || null,
      source: item.source || 'manual',
      confidence: item.confidence !== undefined ? Number(item.confidence) : null,
      aiRaw: item.aiRaw || null,
      customFood: item.customFood,
    }));

    const committed = await commitMealItems(inputs);

    // Save AI corrections if provided (e.g. user adjusted grams or items from snap)
    if (body.corrections && Array.isArray(body.corrections)) {
      for (const corr of body.corrections) {
        try {
          await saveAiCorrection({
            userId: user.id,
            kind: corr.kind || 'vision',
            input: corr.input,
            aiOutput: corr.aiOutput,
            finalOutput: corr.finalOutput,
          });
        } catch {
          // Non-blocking
        }
      }
    }

    return NextResponse.json({
      success: true,
      count: committed.length,
      items: committed,
    }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to commit meal items' },
      { status: 400 }
    );
  }
}
