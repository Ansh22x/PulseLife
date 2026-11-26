import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getTodosForDate, createManualTodo } from '@/server/services/todo.service';

/**
 * GET /api/todos?date=
 * Fetch user's todos for date
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date') || new Date().toISOString().split('T')[0];

    const todosSummary = await getTodosForDate(user.id, date);

    return NextResponse.json({
      success: true,
      todos: todosSummary,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch todos' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/todos
 * Create a manual task: { label, recurrence? }
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const label = body.label?.trim();
    const recurrence = body.recurrence || 'daily';

    if (!label) {
      return NextResponse.json({ error: 'Label is required' }, { status: 400 });
    }

    const item = await createManualTodo({
      userId: user.id,
      label,
      recurrence,
    });

    return NextResponse.json(
      {
        success: true,
        todo: item,
      },
      { status: 201 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to create todo' },
      { status: 500 }
    );
  }
}
