import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { normalizeResume } from '@/lib/schemas';

const RequestSchema = z.object({
  resumeId: z.string().uuid(),
  roleTitle: z.string().trim().min(2).max(120),
});

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = RequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Please select a resume and enter a target role (2–120 characters).' },
        { status: 400 }
      );
    }

    const allowed = await checkRateLimit(user.id, 'interview_practice_create', 20);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly practice creation limit reached. Please try again shortly.' },
        { status: 429 }
      );
    }

    const { resumeId, roleTitle } = parsed.data;

    const { data: resumeRow } = await supabase
      .from('resumes')
      .select('id, title, content_json')
      .eq('id', resumeId)
      .eq('user_id', user.id)
      .maybeSingle();

    let sourceContent: unknown = resumeRow?.content_json ?? null;
    let canonicalProfileId: string | null = null;

    const { data: matchingCanonical } = await supabase
      .from('canonical_profiles')
      .select('id, parsed_json')
      .eq('id', resumeId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (matchingCanonical?.id) {
      canonicalProfileId = matchingCanonical.id;
      if (!sourceContent) sourceContent = matchingCanonical.parsed_json;
    }

    if (!sourceContent) {
      return NextResponse.json({ error: 'Resume not found.' }, { status: 404 });
    }

    const normalized = normalizeResume(sourceContent);

    if (!canonicalProfileId) {
      const { data: anyCanonical } = await supabase
        .from('canonical_profiles')
        .select('id')
        .eq('user_id', user.id)
        .order('is_active', { ascending: false })
        .limit(1)
        .maybeSingle();
      canonicalProfileId = anyCanonical?.id ?? null;
    }

    const parsedJd = {
      role_title: roleTitle,
      company_name: 'Resume Practice',
      required_skills: [],
      preferred_skills: [],
      practice_mode: 'resume_only',
    };

    const { data: app, error: insertErr } = await supabase
      .from('applications')
      .insert({
        user_id: user.id,
        canonical_profile_id: canonicalProfileId,
        company_name: 'Resume Practice',
        role_title: roleTitle,
        job_url: null,
        raw_jd: '',
        parsed_jd_json: parsedJd,
        baseline_ats_score: 0,
        status: 'saved',
        locked_resume_snapshot: normalized,
        gap_analysis_json: {
          matched_required: [],
          true_gaps: [],
          practice_mode: 'resume_only',
          source_resume_id: resumeId,
        },
      })
      .select('id')
      .single();

    if (insertErr || !app?.id) {
      return NextResponse.json(
        { error: insertErr?.message || 'Failed to create practice interview.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ applicationId: app.id }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create practice interview.' },
      { status: 500 }
    );
  }
}
