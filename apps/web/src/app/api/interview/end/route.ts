import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      error:
        'This legacy interview end endpoint has been retired. Use POST /api/interview/evaluate.',
    },
    { status: 410 }
  );
}
