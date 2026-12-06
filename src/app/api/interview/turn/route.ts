import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      error:
        'This legacy interview turn endpoint has been retired. Use POST /api/interview/text-turn.',
    },
    { status: 410 }
  );
}
