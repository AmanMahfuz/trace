import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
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
import type { CandidateProfile, JobSpec } from '@/lib/schemas/ingest';

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB

/**
 * Deterministic ATS skill & keyword overlap score (0–100) + gap split.
 */
function evaluateAtsAndGaps(profile: CandidateProfile, jobSpec: JobSpec) {
  const haystack = JSON.stringify(profile).toLowerCase();
  const explicitSkills = new Set(profile.skills.map((s) => s.toLowerCase().trim()));

  const required = jobSpec.required_skills.map((s) => s.trim()).filter(Boolean);
  const preferred = jobSpec.preferred_skills.map((s) => s.trim()).filter(Boolean);

  const matchedRequired: string[] = [];
  const framingGaps: string[] = [];
  const trueGaps: string[] = [];

  for (const skill of required) {
    const norm = skill.toLowerCase();
    if (explicitSkills.has(norm)) {
      matchedRequired.push(skill);
    } else if (haystack.includes(norm)) {
      // Present in project/experience narrative, missing from explicit skills list
      framingGaps.push(skill);
    } else {
      trueGaps.push(skill);
    }
  }

  const matchedPreferred = preferred.filter((s) => haystack.includes(s.toLowerCase()));

  if (required.length === 0) {
    return {
      score: 82,
      matchedRequired,
      framingGaps,
      trueGaps,
    };
  }

  const reqWeight =
    ((matchedRequired.length + framingGaps.length * 0.65) / required.length) * 85;
  const prefWeight =
    preferred.length > 0 ? (matchedPreferred.length / preferred.length) * 15 : 15;

  const score = Math.min(100, Math.max(0, Math.round(reqWeight + prefWeight)));

  return {
    score,
    matchedRequired,
    framingGaps,
    trueGaps,
  };
}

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

    // 1. Parse Job Description via Job Intelligence Engine
    const parsedJd = await extractJobIntelligence({
      jdText: resolvedJdText,
      userId: user.id,
      metadataHints: scrapedHints,
    });

    // 2. Resolve Canonical Profile (uploaded file OR saved canonical profile)
    let activeProfile: {
      id: string;
      title: string;
      parsed_json: CandidateProfile;
      raw_markdown: string;
    };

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
          is_active: true,
        })
        .select('id, title, parsed_json, raw_markdown')
        .single();

      if (insertErr || !insertedProfile) {
        return NextResponse.json(
          { error: insertErr?.message ?? 'Failed to save canonical profile' },
          { status: 500 }
        );
      }

      activeProfile = {
        ...insertedProfile,
        parsed_json: parsedProfile,
      };
    } else {
      // JD-Only Flow: fetch all saved canonical_profiles for this user
      const { data: savedProfiles, error: fetchErr } = await supabase
        .from('canonical_profiles')
        .select('id, title, parsed_json, raw_markdown, is_active')
        .eq('user_id', user.id);

      if (fetchErr || !savedProfiles || savedProfiles.length === 0) {
        return NextResponse.json(
          {
            error:
              'No saved resumes found. Upload a PDF/DOCX or build one in Resume Studio first.',
          },
          { status: 400 }
        );
      }

      if (canonicalProfileId && canonicalProfileId !== 'auto') {
        const chosen = savedProfiles.find((p) => p.id === canonicalProfileId);
        if (!chosen) {
          return NextResponse.json(
            { error: 'Selected saved resume was not found.' },
            { status: 404 }
          );
        }
        activeProfile = {
          id: chosen.id,
          title: chosen.title,
          parsed_json: normalizeAndValidateCandidateProfile(chosen.parsed_json),
          raw_markdown: chosen.raw_markdown,
        };
      } else {
        // Rank all saved resumes by deterministic ATS overlap against parsedJd
        const ranked = savedProfiles
          .map((p) => {
            const parsed = normalizeAndValidateCandidateProfile(p.parsed_json);
            const evaluation = evaluateAtsAndGaps(parsed, parsedJd);
            return {
              row: p,
              parsed,
              score: evaluation.score,
            };
          })
          .sort(
            (a, b) =>
              b.score - a.score || Number(b.row.is_active) - Number(a.row.is_active)
          );

        const winner = ranked[0];
        activeProfile = {
          id: winner.row.id,
          title: winner.row.title,
          parsed_json: winner.parsed,
          raw_markdown: winner.row.raw_markdown,
        };
      }
    }

    // 3. Score winning profile against JD & create Application row
    const atsEval = evaluateAtsAndGaps(activeProfile.parsed_json, parsedJd);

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
        baseline_ats_score: atsEval.score,
        gap_analysis_json: {
          matched_required: atsEval.matchedRequired,
          framing_gaps: atsEval.framingGaps,
          true_gaps: atsEval.trueGaps,
        },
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
        parsed_json: activeProfile.parsed_json as unknown as Record<string, unknown>,
      },
      parsedJd: parsedJd as unknown as Record<string, unknown>,
      baselineAtsScore: atsEval.score,
      framingGaps: atsEval.framingGaps,
      trueGaps: atsEval.trueGaps,
    });

    return NextResponse.json({
      applicationId: application.id,
      pipelineRunId: pipelineResult.pipelineRunId,
      selectedResumeId: activeProfile.id,
      selectedResumeTitle: activeProfile.title,
      baselineAtsScore: atsEval.score,
      autoTailored: pipelineResult.autoTailored,
      readyForDirectPdfExport: atsEval.score >= 80,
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
