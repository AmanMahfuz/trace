import { NextResponse } from 'next/server';

export const maxDuration = 60;
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? '' });

const StartInterviewSchema = z.object({
  applicationId: z.string().uuid(),
  persona: z.enum(['recruiter', 'technical_lead', 'founder']).default('technical_lead'),
  mode: z.enum(['text', 'voice']).optional(),
  liveAudio: z.boolean().optional(),
  openingQuestion: z.string().trim().min(1).max(2000).optional(),
  durationMinutes: z.number().int().min(5).max(120).optional(),
  forceNew: z.boolean().optional(),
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

  const allowed = await checkRateLimit(user.id, 'interview_start', 20);
  if (!allowed) {
    return NextResponse.json(
      { error: 'Hourly session limit exceeded (20/hour). Please try again later.' },
      { status: 429 }
    );
  }

  const rawBody = await req.json().catch(() => null);
  const parsedBody = StartInterviewSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: 'Invalid interview start payload', details: parsedBody.error.issues },
      { status: 400 }
    );
  }
  const {
    applicationId,
    persona,
    mode,
    liveAudio,
    openingQuestion,
    durationMinutes,
    forceNew,
  } = parsedBody.data;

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

  // Text sparring and browser voice sparring (STT/TTS) are free and resume an existing in-progress session (if not expired with <2 turns).
  // Paid credit debit + Gemini Live ephemeral token only runs when liveAudio=true (or legacy callers omitting mode).
  if (mode === 'text' || (mode === 'voice' && !liveAudio)) {
    const durationSec = (durationMinutes ?? 15) * 60;
    const seededTranscript = openingQuestion
      ? [{ role: 'interviewer' as const, text: openingQuestion, timestamp: new Date().toISOString() }]
      : [];

    if (!forceNew) {
      const { data: openSession } = await supabase
        .from('interview_sessions')
        .select('id, started_at, transcript_json')
        .eq('application_id', app.id)
        .eq('user_id', user.id)
        .is('evaluation_json', null)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (openSession?.id) {
        const existingTurns = Array.isArray(openSession.transcript_json)
          ? (openSession.transcript_json as Array<{ role?: string }>)
          : [];
        const userTurns = existingTurns.filter((t) => t?.role === 'user').length;
        const elapsed = openSession.started_at
          ? Math.floor((Date.now() - new Date(openSession.started_at).getTime()) / 1000)
          : 0;
        const isExpired = Number.isFinite(elapsed) && elapsed >= durationSec;

        if (!(isExpired && userTurns < 2)) {
          if (existingTurns.length === 0 && seededTranscript.length > 0) {
            await supabase
              .from('interview_sessions')
              .update({ transcript_json: seededTranscript })
              .eq('id', openSession.id)
              .eq('user_id', user.id);
          }
          return NextResponse.json({
            sessionId: openSession.id,
            persona,
            wsUrl: null,
            resumed: true,
          });
        }
      }
    }

    const { data: created, error: createErr } = await supabase
      .from('interview_sessions')
      .insert({
        application_id: app.id,
        user_id: user.id,
        persona,
        mode: mode === 'voice' ? 'voice' : 'full-round',
        transcript_json: seededTranscript,
      })
      .select('id')
      .single();

    if (createErr || !created?.id) {
      return NextResponse.json(
        { error: createErr?.message || 'Failed to create text interview session' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      sessionId: created.id,
      persona,
      wsUrl: null,
      resumed: false,
    });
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
