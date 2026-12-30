import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';

const DB_CHECK_TIMEOUT_MS = 4_000;

async function checkDatabaseReachable(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const supabase = process.env.SUPABASE_SERVICE_ROLE_KEY
      ? createAdminClient()
      : await createClient();

    const queryPromise = supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true });

    const timeoutPromise = new Promise<{ error: Error }>((resolve) => {
      timer = setTimeout(
        () => resolve({ error: new Error('Database health check timed out') }),
        DB_CHECK_TIMEOUT_MS
      );
    });

    const result = await Promise.race([queryPromise, timeoutPromise]);
    return !result.error;
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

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
  const databaseReachable = supabaseConfigured ? await checkDatabaseReachable() : false;
  const ok = supabaseConfigured && databaseReachable && aiConfigured;

  return NextResponse.json(
    {
      ok,
      status: ok ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      services: {
        supabaseConfigured,
        databaseReachable,
        aiConfigured,
      },
    },
    {
      status: ok ? 200 : 503,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
