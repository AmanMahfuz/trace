import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { validateRefinedOption } from '@/lib/tailoring/factGuard';
import { resolveVerifiedBulletSectionPath } from '@/lib/tailoring/buildFinalResumeData';
import { normalizeResume } from '@/lib/schemas';

const VerifySkillSchema = z.object({
  skill: z.string().trim().min(1).max(80),
  whereUsed: z.string().trim().min(2, 'Please specify where you used this skill.').max(120),
  whatDid: z.string().trim().min(10, 'Please describe what you actually did (at least 10 characters).').max(400),
  result: z.string().trim().min(3, 'Please include the concrete outcome or result.').max(200),
  customBullet: z.string().trim().min(10).max(500).optional(),
  autoAccept: z.boolean().optional(),
});

const AddSkillsOnlySchema = z.object({
  skillsOnly: z.array(z.string().trim().min(1).max(80)).min(1).max(25),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rawJson = await req.json().catch(() => null);
  const skillsOnlyParsed = AddSkillsOnlySchema.safeParse(rawJson);
  if (skillsOnlyParsed.success) {
    const uniqueSkills = Array.from(
      new Set(skillsOnlyParsed.data.skillsOnly.map((s) => s.trim()).filter(Boolean))
    );
    const { data: app, error: appErr } = await supabase
      .from('applications')
      .select('id')
      .eq('id', id)
      .eq('user_id', user.id)
      .single();
    if (appErr || !app) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }
    const { data: inserted, error: insErr } = await supabase
      .from('resume_diffs')
      .insert({
        application_id: id,
        user_id: user.id,
        section_path: 'skills.add',
        original_text: '(Added to Technical Skills)',
        proposed_text: uniqueSkills.join(', '),
        reasoning: `Added directly to Technical Skills (listed only): ${uniqueSkills.join(', ')}`,
        approval_status: 'accepted',
        hallucination_flag: false,
      })
      .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
      .single();
    if (insErr || !inserted) {
      return NextResponse.json(
        { error: insErr?.message || 'Could not add skills.' },
        { status: 500 }
      );
    }
    return NextResponse.json(
      {
        diff: {
          id: inserted.id,
          section_path: inserted.section_path,
          original_text: inserted.original_text,
          suggested_text: inserted.proposed_text,
          rationale: inserted.reasoning,
          diff_type: 'missing_skill',
          status: inserted.approval_status,
        },
      },
      { status: 201 }
    );
  }

  let body: z.infer<typeof VerifySkillSchema>;
  try {
    body = VerifySkillSchema.parse(rawJson);
  } catch (err: unknown) {
    const msg =
      err instanceof z.ZodError
        ? err.issues[0]?.message || 'Invalid skill verification input.'
        : 'Invalid request body.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const { data: app, error: appErr } = await supabase
    .from('applications')
    .select('id, locked_resume_snapshot, canonical_profile_id')
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  if (appErr || !app) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  let rawSnapshot: unknown = app.locked_resume_snapshot;
  if (!rawSnapshot && app.canonical_profile_id) {
    const { data: profile } = await supabase
      .from('canonical_profiles')
      .select('parsed_json')
      .eq('id', app.canonical_profile_id)
      .eq('user_id', user.id)
      .single();
    rawSnapshot = profile?.parsed_json ?? {};
  }
  const baseSectionPath = resolveVerifiedBulletSectionPath(
    normalizeResume(rawSnapshot ?? {}),
    body.whereUsed
  );

  // Advance the append index past any already-saved gap bullets for this same entry
  // so adding multiple gap bullets never overwrites an earlier one.
  let sectionPath = baseSectionPath;
  const pathMatch = baseSectionPath.match(/^(experience|projects)\[(\d+)\]\.bullets\[(\d+)\]$/);
  if (pathMatch) {
    const [, sec, entryIdx, baseLenStr] = pathMatch;
    const prefix = `${sec}[${entryIdx}].bullets[`;
    const diffTable = supabase.from('resume_diffs') as unknown as {
      select?: (cols: string) => {
        eq: (k: string, v: string) => {
          eq: (k2: string, v2: string) => {
            like: (k3: string, v3: string) => Promise<{ data: Array<{ section_path?: string | null }> | null }>;
          };
        };
      };
    };
    if (typeof diffTable?.select === 'function') {
      const { data: existingDiffs } = await diffTable
        .select('section_path')
        .eq('application_id', id)
        .eq('user_id', user.id)
        .like('section_path', `${prefix}%`);
      const existingCount = (existingDiffs ?? []).filter((row) =>
        row.section_path?.startsWith(prefix)
      ).length;
      const nextIdx = Number(baseLenStr) + existingCount;
      sectionPath = `${prefix}${nextIdx}]`;
    }
  }

  // Construct bullet strictly from what the user typed
  const bulletText =
    body.customBullet || `${body.whatDid} (${body.whereUsed}) — ${body.result}`;

  // Allow Course / Self-study / Other cleanly, only block hollow "Personal Project project" phrasing
  if (
    /^Built (?:the )?(?:Personal|Independent)\s+Project(?:\s+project)? using /i.test(bulletText)
  ) {
    return NextResponse.json(
      {
        error:
          'Please pick a specific project or role from your resume, or add a short detail of what you built.',
      },
      { status: 400 }
    );
  }

  const userEvidence = `${body.skill} ${body.whereUsed} ${body.whatDid} ${body.result} ${bulletText}`;

  const guard = validateRefinedOption({ rewritten_text: bulletText }, userEvidence, [userEvidence]);

  // Only reject genuinely invented numbers/entities; never block "Course" / "Self-study" gap bullets
  const hardReasons = guard.reasons.filter((r) => r !== 'malformed_text');
  if (hardReasons.length > 0) {
    return NextResponse.json(
      { error: 'Claim failed fact-guard verification.', reasons: hardReasons },
      { status: 400 }
    );
  }

  const { data: inserted, error: insErr } = await supabase
    .from('resume_diffs')
    .insert({
      application_id: id,
      user_id: user.id,
      section_path: sectionPath,
      original_text: '(New verified bullet)',
      proposed_text: bulletText,
      reasoning: `Candidate-verified evidence for ${body.skill}`,
      approval_status: body.autoAccept ? 'accepted' : 'pending',
      hallucination_flag: false,
    })
    .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
    .single();

  if (insErr || !inserted) {
    return NextResponse.json(
      { error: insErr?.message || 'Could not save verified skill.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      diff: {
        id: inserted.id,
        section_path: inserted.section_path,
        original_text: inserted.original_text,
        suggested_text: inserted.proposed_text,
        rationale: inserted.reasoning,
        diff_type: 'missing_skill',
        status: inserted.approval_status,
      },
    },
    { status: 201 }
  );
}
