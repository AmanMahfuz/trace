import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@/lib/supabase/server';
import { buildInterviewerPrompt } from '@/lib/prompts/interviewer';
import { buildPreparationContext } from '@/lib/intelligence/preparation';
import { MatchAnalysisSchema, PreparationPlanSchema } from '@/lib/schemas/ingest';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? '' });

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { applicationId, persona = 'technical_lead' } = await req.json();

  // Fetch application (RLS enforces user_id ownership) and carry-over weak areas in parallel
  const [{ data: app, error: appError }, { data: profile }] = await Promise.all([
    supabase
      .from('applications')
      .select('id, locked_resume_snapshot, parsed_jd_json, gap_analysis_json, prep_plan_json, canonical_profiles(parsed_json)')
      .eq('id', applicationId)
      .single(),
    supabase
      .from('profiles')
      .select('carry_over_weak_areas')
      .eq('id', user.id)
      .single(),
  ]);

  if (appError || !app) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  // Prefer frozen snapshot; fall back to canonical profile if user launches early
  const resumeContext =
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    app.locked_resume_snapshot ?? (app.canonical_profiles as any)?.parsed_json;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const trueGaps: string[] = (app.gap_analysis_json as any)?.true_gaps ?? [];

  const carryOverWeakAreas: string[] = Array.isArray(profile?.carry_over_weak_areas)
    ? (profile.carry_over_weak_areas as string[])
    : [];

  const parsedPrep = PreparationPlanSchema.safeParse(app.prep_plan_json);
  const parsedMatch = MatchAnalysisSchema.safeParse(app.gap_analysis_json);
  const prepContext = buildPreparationContext(
    parsedPrep.success ? parsedPrep.data : null,
    parsedMatch.success ? parsedMatch.data : null
  );

  const systemInstruction = buildInterviewerPrompt(
    resumeContext,
    app.parsed_jd_json as Record<string, unknown>,
    trueGaps,
    persona,
    carryOverWeakAreas,
    prepContext
  );

  // Atomic credit check & debit before minting ephemeral token
  const { data: creditResult, error: creditError } = await supabase.rpc(
    'deduct_interview_credit',
    {
      p_user_id: user.id,
      p_application_id: app.id,
      p_reason: `voice_arena_${persona}`,
    }
  );

  if (creditError || (creditResult && creditResult.success === false)) {
    const errMsg = creditError?.message || creditResult?.error || 'Failed to deduct credit';
    const isInsufficient = errMsg.includes('INSUFFICIENT_CREDITS');
    return NextResponse.json(
      { error: isInsufficient ? 'Insufficient practice credits' : errMsg },
      { status: isInsufficient ? 402 : 500 }
    );
  }

  // Create pre-populated interview session record
  const { data: session, error: sessionError } = await supabase
    .from('interview_sessions')
    .insert({
      application_id: app.id,
      user_id: user.id,
      persona,
    })
    .select('id')
    .single();

  if (sessionError || !session) {
    return NextResponse.json({ error: 'Failed to create interview record' }, { status: 500 });
  }

  // Mint short-lived ephemeral token (valid for 15 minutes) — best-effort so Text Mode still works
  let wsUrl: string | null = null;
  let setupMessage: Record<string, unknown> | null = null;

  try {
    const expireTime = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
      },
    });

    const voiceMap: Record<string, string> = {
      recruiter: 'Aoede',
      technical_lead: 'Fenrir',
      founder: 'Puck',
    };

    wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${token.name}`;

    setupMessage = {
      setup: {
        model: 'models/gemini-2.5-flash-native-audio-preview-09-2025',
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voiceMap[persona] ?? 'Fenrir',
              },
            },
          },
        },
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
      },
    };
  } catch (tokenErr) {
    console.warn('Ephemeral voice token unavailable; text mode remains available:', tokenErr);
  }

  return NextResponse.json({
    sessionId: session.id,
    wsUrl,
    setupMessage,
  });
}
