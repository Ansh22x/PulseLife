import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { parseMealText } from '@/server/ai/parser';
import { matchFoodItem } from '@/server/ai/matcher';
import { MealAnalysisResult } from '@pulselife/domain';

/**
 * POST /api/meals/analyze-text
 * Natural language description -> returns uncommitted candidates and assumptions.
 * CORE RULE: Nothing is persisted to the database here.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const text = body.text;

    if (!text || typeof text !== 'string' || !text.trim()) {
      return NextResponse.json(
        { error: 'Valid text description is required' },
        { status: 400 }
      );
    }

    const aiResponse = await parseMealText({
      text,
      userId: user.id,
    });

    // Match each extracted item against the food catalogue
    const candidates = await Promise.all(
      aiResponse.items.map((item) => matchFoodItem(item))
    );

    const result: MealAnalysisResult = {
      candidates,
      assumed_context: aiResponse.assumed_context,
      assumptions: aiResponse.assumptions,
      uncommitted: true,
    };

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to parse meal text' },
      { status: 500 }
    );
  }
}
