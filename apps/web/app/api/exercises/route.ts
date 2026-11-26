import { NextRequest, NextResponse } from 'next/server';
import { getExercises } from '@/server/services/workout.service';

/**
 * GET /api/exercises?q=&muscle=
 * Query exercises with optional query text and muscle group
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const query = searchParams.get('q') || undefined;
    const muscleGroup = searchParams.get('muscle') || undefined;

    const exercises = await getExercises({
      query,
      muscleGroup,
    });

    return NextResponse.json({
      success: true,
      count: exercises.length,
      exercises,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch exercises' },
      { status: 500 }
    );
  }
}
