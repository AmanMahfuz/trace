import { NextResponse } from 'next/server';

export async function GET() {
  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
  const aiConfigured = Boolean(
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.GROQ_API_KEY ||
      process.env.ANTHROPIC_API_KEY
  );
  const ok = supabaseConfigured && aiConfigured;

  return NextResponse.json(
    {
      ok,
      status: ok ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      services: {
        supabaseConfigured,
        aiConfigured,
      },
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
