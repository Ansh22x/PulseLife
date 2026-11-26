import { NextRequest, NextResponse } from 'next/server';
import { searchFoods } from '@/server/food/search';
import { checkRateLimit } from '@/server/food/rate-limit';

export async function GET(req: NextRequest) {
  // Public endpoint with IP-based rate limiting (60 req/min)
  const ip = req.headers.get('x-forwarded-for') || '127.0.0.1';
  const rateLimit = checkRateLimit(ip, 60, 60_000);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please wait a moment.' },
      {
        status: 429,
        headers: {
          'Retry-After': Math.ceil(rateLimit.resetInMs / 1000).toString(),
        },
      }
    );
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q') || '';

  if (!q.trim()) {
    return NextResponse.json({ success: true, count: 0, foods: [] });
  }

  const results = await searchFoods(q, 10);

  return NextResponse.json(
    {
      success: true,
      count: results.length,
      foods: results,
    },
    {
      headers: {
        'X-RateLimit-Remaining': rateLimit.remaining.toString(),
      },
    }
  );
}
