import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { analyzeMealPhoto } from '@/server/ai/vision';
import { matchFoodItem } from '@/server/ai/matcher';
import { MealAnalysisResult } from '@pulselife/domain';

/**
 * POST /api/meals/analyze
 * Multipart photo upload -> returns uncommitted candidates and assumptions.
 * CORE RULE: Nothing is persisted to the database here.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let buffer: Buffer | undefined;
    let mimeType = 'image/jpeg';

    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('photo') as File | null;
      if (file) {
        const arrayBuffer = await file.arrayBuffer();
        buffer = Buffer.from(arrayBuffer);
        mimeType = file.type || 'image/jpeg';
      }
    } else {
      // JSON with optional base64
      try {
        const json = await req.json();
        if (json.imageBase64) {
          buffer = Buffer.from(json.imageBase64, 'base64');
          mimeType = json.mimeType || 'image/jpeg';
        }
      } catch {
        // Empty body fallback
      }
    }

    const aiResponse = await analyzeMealPhoto({
      imageBytes: buffer,
      mimeType,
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
      { error: error?.message || 'Failed to analyze meal photo' },
      { status: 500 }
    );
  }
}
