import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { lookupBarcode } from '@/server/food/barcode';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  // Auth required on barcode lookup
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { code } = await params;
  if (!code || !code.trim()) {
    return NextResponse.json({ error: 'Barcode code is required' }, { status: 400 });
  }

  const food = await lookupBarcode(code);
  if (!food) {
    return NextResponse.json(
      { error: `No food found matching barcode ${code}` },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    food,
  });
}
