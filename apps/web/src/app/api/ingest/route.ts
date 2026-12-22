import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { executeJobAgentPipeline } from '@/lib/pipeline/runJobIngestionPipeline';
import {
  resolveJobDescriptionText,
  UrlBlockedError,
} from '@/lib/pipeline/extractJobFromUrl';
import { AIUnavailableError } from '@/lib/ai/provider';
import {
  CandidateExtractionError,
  extractCandidateIntelligence,
  extractTextFromResumeBuffer,
  normalizeAndValidateCandidateProfile,
} from '@/lib/intelligence/candidate';
import {
  extractJobIntelligence,
  JobExtractionError,
} from '@/lib/intelligence/job';
import { evaluateCandidateJobMatch } from '@/lib/intelligence/matching';
import type { UserProfile } from '@/lib/eligibility';
import type { CandidateProfile } from '@/lib/schemas/ingest';
import { computeApplicationCoverage, normalizeResume } from '@/lib/schemas';

export const maxDuration = 60;

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB

function profileToMarkdown(p: CandidateProfile): string {
  const lines: string[] = [`# ${p.full_name}`];
  if (p.summary) lines.push('', p.summary);
  if (p.skills.length) lines.push('', '## Skills', p.skills.join(', '));
  if (p.experience.length) {
    lines.push('', '## Experience');
    for (const exp of p.experience) {
      const dateStr =
        exp.duration ||
        [exp.start_date, exp.end_date].filter(Boolean).join(' – ') ||
        'Dates not stated';
      lines.push(`### ${exp.role} — ${exp.company} (${dateStr})`);
      for (const b of exp.bullets) lines.push(`- ${b}`);
    }
  }
  if (p.projects.length) {
    lines.push('', '## Projects');
    for (const proj of p.projects) {
      lines.push(`### ${proj.name} (${proj.tech.join(', ')})`);
      for (const b of proj.bullets) lines.push(`- ${b}`);
    }
  }
  return lines.join('\n');
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const allowed = await checkRateLimit(user.id, 'ingest', 15);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly rate limit exceeded (15/hour). Please wait before analyzing another job.' },
        { status: 429 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('resume') as File | null;
    const rawJd = String(formData.get('rawJd') ?? '').trim();
    const jobUrl = String(formData.get('jobUrl') ?? '').trim() || null;
    const canonicalProfileId = String(formData.get('canonicalProfileId') ?? 'auto').trim();

    if (!rawJd) {
      return NextResponse.json(
        { error: 'Job description or URL is required.' },
        { status: 400 }
      );
    }

    let resolvedJdText = rawJd;
    let resolvedJobUrl = jobUrl;
    let scrapedHints: { company?: string; title?: string } | undefined;
    try {
      const extracted = await resolveJobDescriptionText(rawJd);
      resolvedJdText = extracted.text;
      if (extracted.sourceUrl) {
        resolvedJobUrl = extracted.sourceUrl;
      }
      if (extracted.scrapedCompany || extracted.scrapedTitle) {
        scrapedHints = {
          company: extracted.scrapedCompany,
          title: extracted.scrapedTitle,
        };
      }
    } catch (err: unknown) {
      if (err instanceof UrlBlockedError) {
        return NextResponse.json(
          { error: err.message, code: 'URL_FETCH_BLOCKED' },
          { status: 422 }
        );
      }
      throw err;
    }

    // 1. Parse Job Description via Job Intelligence Engine & fetch user baseline
    const [parsedJd, { data: baselineRow }] = await Promise.all([
      extractJobIntelligence({
        jdText: resolvedJdText,
        userId: user.id,
        metadataHints: scrapedHints,
      }),
      supabase
        .from('profiles')
        .select('grad_year, branch, aggregate_pct, active_backlogs, track')
        .eq('id', user.id)
        .maybeSingle(),
    ]);

    const userBaseline = (baselineRow as UserProfile | null) ?? null;

    // 2. Resolve Master Resume / Canonical Profile (uploaded file OR saved resume)
    let activeProfile: {
      id: string;
      title: string;
      parsed_json: CandidateProfile;
      raw_markdown: string;
    };
    let lockedSnapshot: ReturnType<typeof normalizeResume>;

    if (file && file.size > 0) {
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: 'Resume exceeds 5 MB limit.' }, { status: 400 });
      }

      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      const resumeText = await extractTextFromResumeBuffer(
        buffer,
        file.type,
        file.name
      );

      const parsedProfile = await extractCandidateIntelligence({
        resumeText,
        userId: user.id,
      });

      const rawMarkdown = profileToMarkdown(parsedProfile);
      const title = file.name.replace(/\.(pdf|docx)$/i, '') || 'Uploaded Resume';

      const { data: insertedProfile, error: insertErr } = await supabase
        .from('canonical_profiles')
        .insert({
          user_id: user.id,
          title,
          raw_markdown: rawMarkdown,
          parsed_json: parsedProfile,
          is_active: false,
        })
        .select('id, title, parsed_json, raw_markdown')
        .single();

      if (insertErr || !insertedProfile) {
        return NextResponse.json(
          { error: insertErr?.message ?? 'Failed to save canonical profile' },
          { status: 500 }
        );
      }

      // Persist uploaded resume to `resumes` so it appears on /resumes even if never downloaded
      await supabase.from('resumes').insert({
        id: insertedProfile.id,
        user_id: user.id,
        title,
        is_default: false,
        content_json: normalizeResume(parsedProfile),
      });

      activeProfile = {
        ...insertedProfile,
        parsed_json: parsedProfile,
      };
      lockedSnapshot = normalizeResume(parsedProfile);
    } else {
      // JD-Only Flow: prefer resumes.content_json (the exact Master Resume shown in the editor),
      // falling back to canonical_profiles only if no resumes row matches.
      const [{ data: savedResumes }, { data: savedProfiles, error: fetchErr }] = await Promise.all([
        supabase
          .from('resumes')
          .select('id, title, is_default, content_json, updated_at')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
        supabase
          .from('canonical_profiles')
          .select('id, title, parsed_json, raw_markdown, is_active')
          .eq('user_id', user.id),
      ]);

      const resumesList = savedResumes ?? [];
      const profilesList = savedProfiles ?? [];

      if (resumesList.length === 0 && (fetchErr || profilesList.length === 0)) {
        return NextResponse.json(
          {
            error:
              'No saved resumes found. Upload a PDF/DOCX or build one in Resume Studio first.',
          },
          { status: 400 }
        );
      }

      const activeCanonical =
        profilesList.find((p) => p.is_active) ?? profilesList[0] ?? null;

      if (canonicalProfileId && canonicalProfileId !== 'auto') {
        const chosenResume = resumesList.find((r) => r.id === canonicalProfileId);
        const chosenCanonical = profilesList.find((p) => p.id === canonicalProfileId);

        if (!chosenResume && !chosenCanonical) {
          return NextResponse.json(
            { error: 'Selected saved resume was not found.' },
            { status: 404 }
          );
        }

        const sourceJson = chosenResume?.content_json ?? chosenCanonical?.parsed_json ?? {};
        const parsed = normalizeAndValidateCandidateProfile(sourceJson);
        lockedSnapshot = normalizeResume(sourceJson);

        const canonicalRow = chosenCanonical ?? activeCanonical;
        activeProfile = {
          id: canonicalRow?.id ?? chosenResume!.id,
          title: chosenResume?.title ?? chosenCanonical?.title ?? 'Master Resume',
          parsed_json: parsed,
          raw_markdown: canonicalRow?.raw_markdown ?? profileToMarkdown(parsed),
        };
      } else {
        const baseResume =
          resumesList.find((r) => r.is_default) ??
          resumesList.find((r) => !(r.title || '').includes('(Tailored)')) ??
          resumesList[0] ??
          null;

        if (baseResume) {
          const parsed = normalizeAndValidateCandidateProfile(baseResume.content_json ?? {});
          lockedSnapshot = normalizeResume(baseResume.content_json ?? {});
          const canonicalRow =
            profilesList.find((p) => p.id === baseResume.id) ?? activeCanonical;
          activeProfile = {
            id: canonicalRow?.id ?? baseResume.id,
            title: baseResume.title || 'Master Resume',
            parsed_json: parsed,
            raw_markdown: canonicalRow?.raw_markdown ?? profileToMarkdown(parsed),
          };
        } else {
          // Fallback to ranking canonical_profiles if no resumes rows exist
          const ranked = profilesList
            .map((p) => {
              const parsed = normalizeAndValidateCandidateProfile(p.parsed_json);
              const evaluation = evaluateCandidateJobMatch({
                profile: parsed,
                jobSpec: parsedJd,
                userBaseline,
              });
              return {
                row: p,
                parsed,
                score: evaluation.overall_score ?? -1,
              };
            })
            .sort(
              (a, b) =>
                b.score - a.score || Number(b.row.is_active) - Number(a.row.is_active)
            );

          const winner = ranked[0];
          lockedSnapshot = normalizeResume(winner.row.parsed_json ?? {});
          activeProfile = {
            id: winner.row.id,
            title: winner.row.title,
            parsed_json: winner.parsed,
            raw_markdown: winner.row.raw_markdown,
          };
        }
      }
    }

    // 3. Score winning profile against JD & create Application row
    const matchAnalysis = evaluateCandidateJobMatch({
      profile: activeProfile.parsed_json,
      jobSpec: parsedJd,
      userBaseline,
    });
    const unifiedBaseline =
      computeApplicationCoverage({
        snapshot: lockedSnapshot,
        gapAnalysis: matchAnalysis as unknown as Record<string, unknown>,
        parsedJd: parsedJd as unknown as Record<string, unknown>,
        suggestions: [],
      }).baselineCoverage ?? matchAnalysis.overall_score;

    const { data: application, error: appErr } = await supabase
      .from('applications')
      .insert({
        user_id: user.id,
        canonical_profile_id: activeProfile.id,
        company_name: parsedJd.company_name,
        role_title: parsedJd.role_title,
        job_url: resolvedJobUrl,
        raw_jd: resolvedJdText,
        parsed_jd_json: parsedJd,
        baseline_ats_score: unifiedBaseline,
        gap_analysis_json: matchAnalysis,
        locked_resume_snapshot: lockedSnapshot,
      })
      .select('id')
      .single();

    if (appErr || !application) {
      return NextResponse.json(
        { error: appErr?.message ?? 'Failed to create application' },
        { status: 500 }
      );
    }

    // 4. Execute observable 4-stage internal job pipeline
    const pipelineResult = await executeJobAgentPipeline({
      userId: user.id,
      applicationId: application.id,
      canonicalProfile: {
        id: activeProfile.id,
        parsed_json: lockedSnapshot as unknown as Record<string, unknown>,
      },
      parsedJd: parsedJd as unknown as Record<string, unknown>,
      baselineAtsScore: unifiedBaseline ?? 0,
      framingGaps: matchAnalysis.framing_gaps,
      trueGaps: matchAnalysis.true_gaps,
      matchAnalysis,
    });

    return NextResponse.json({
      applicationId: application.id,
      pipelineRunId: pipelineResult.pipelineRunId,
      selectedResumeId: activeProfile.id,
      selectedResumeTitle: activeProfile.title,
      baselineAtsScore: unifiedBaseline ?? 0,
      autoTailored: pipelineResult.autoTailored,
      readyForDirectPdfExport: (unifiedBaseline ?? 0) >= 80,
    });
  } catch (err: unknown) {
    if (err instanceof CandidateExtractionError) {
      const status =
        err.code === 'INVALID_SIGNATURE' || err.code === 'EMPTY_DOCUMENT' ? 400 : 422;
      return NextResponse.json({ error: err.message, code: err.code }, { status });
    }
    if (err instanceof JobExtractionError) {
      const status = err.code === 'EMPTY_JD' ? 400 : 422;
      return NextResponse.json({ error: err.message, code: err.code }, { status });
    }
    if (err instanceof AIUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Structured extraction validation failed', details: err.issues },
        { status: 422 }
      );
    }
    const message = err instanceof Error ? err.message : 'Ingest failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
