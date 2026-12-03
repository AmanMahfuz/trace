import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? '' });

const EvaluationSchema = z.object({
  overall_score: z.number().min(0).max(100),
  claim_defense_score: z.number().min(0).max(100),
  gap_handling_score: z.number().min(0).max(100),
  verified_strengths: z.array(z.string()),
  exposed_weaknesses: z.array(z.string()),
  actionable_drills: z.array(
    z.object({
      question_asked: z.string(),
      critique: z.string(),
      stronger_framing: z.string(),
    })
  ),
});

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { sessionId, applicationId, transcript, durationSeconds } = await req.json();

  const { data: app } = await supabase
    .from('applications')
    .select('locked_resume_snapshot, parsed_jd_json, gap_analysis_json')
    .eq('id', applicationId)
    .eq('user_id', user.id)
    .single();

  if (!app) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: JSON.stringify({
              locked_resume: app.locked_resume_snapshot,
              job_spec: app.parsed_jd_json,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              true_gaps: (app.gap_analysis_json as any)?.true_gaps ?? [],
              interview_transcript: transcript,
            }),
          },
        ],
      },
    ],
    config: {
      systemInstruction:
        'Evaluate the candidate strictly against their locked resume claims and identified true gaps. Flag any resume bullet the candidate failed to defend convincingly.',
      responseMimeType: 'application/json',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      responseSchema: z.toJSONSchema(EvaluationSchema) as any,
      temperature: 0.2,
    },
  });

  const evaluation = EvaluationSchema.parse(JSON.parse(response.text!));

  await supabase
    .from('interview_sessions')
    .update({
      transcript_json: transcript,
      evaluation_json: evaluation,
      duration_seconds: durationSeconds,
    })
    .eq('id', sessionId)
    .eq('user_id', user.id);

  return NextResponse.json({ evaluation });
}
