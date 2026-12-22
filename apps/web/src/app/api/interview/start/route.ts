import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? '' });

const StartInterviewSchema = z.object({
  applicationId: z.string().uuid(),
  persona: z.enum(['recruiter', 'technical_lead', 'founder']).default('technical_lead'),
});

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsedBody = StartInterviewSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: 'Invalid interview start payload', details: parsedBody.error.issues },
      { status: 400 }
    );
  }
  const { applicationId, persona } = parsedBody.data;

  // Verify application ownership via RLS (keep diagnostic fields server-side only)
  const { data: app, error: appError } = await supabase
    .from('applications')
    .select('id')
    .eq('id', applicationId)
    .eq('user_id', user.id)
    .single();

  if (appError || !app) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  // Atomic credit check, debit, and interview session creation in one DB transaction
  const { data: startResult, error: startError } = await supabase.rpc(
    'start_interview_session_with_credit',
    {
      p_user_id: user.id,
      p_application_id: app.id,
      p_persona: persona,
      p_reason: `voice_arena_${persona}`,
    }
  );

  if (startError || !startResult || startResult.success === false) {
    const errMsg = startError?.message || startResult?.error || 'Failed to start interview session';
    const isInsufficient = errMsg.includes('INSUFFICIENT_CREDITS');
    return NextResponse.json(
      { error: isInsufficient ? 'Insufficient practice credits' : errMsg },
      { status: isInsufficient ? 402 : 500 }
    );
  }

  const session = { id: startResult.session_id as string };

  // Mint short-lived ephemeral token (valid for 15 minutes) — best-effort so Text Mode still works
  // Never expose systemInstruction or internal diagnostic context to the client.
  let wsUrl: string | null = null;

  try {
    const expireTime = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
      },
    });

    wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${token.name}`;
  } catch (tokenErr) {
    console.warn('Ephemeral voice token unavailable; text mode remains available:', tokenErr);
  }

  return NextResponse.json({
    sessionId: session.id,
    persona,
    wsUrl,
  });
}
