import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { toggleTodoCheck } from '@/server/services/todo.service';

/**
 * PATCH /api/todos/[id]/check
 * Toggle completion of a todo for a date: { date, checked }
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

    const { id: todoId } = await params;
    const body = await req.json();
    const date = body.date || new Date().toISOString().split('T')[0];
    const checked = Boolean(body.checked);

    const updated = await toggleTodoCheck({
      userId: user.id,
      todoId,
      dateStr: date,
      checked,
    });

    return NextResponse.json({
      success: true,
      todos: updated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to toggle todo check' },
      { status: 500 }
    );
  }
}
