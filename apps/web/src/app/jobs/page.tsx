import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AppShell } from '@/components/AppShell';
import { AddJobModalButton } from '@/components/AddJobModalButton';
import { JobsListClient, type JobRowItem } from '@/components/JobsListClient';
import type { SavedResumeOption } from '@/components/NewJobForm';
import { computeApplicationCoverage, type SavedDiffCoverageInput } from '@/lib/schemas';

export default async function JobsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: applications }, { data: resumes }, { data: profiles }, { data: allDiffs }] =
    await Promise.all([
      supabase
        .from('applications')
        .select(
          'id, company_name, role_title, status, baseline_ats_score, tailored_ats_score, gap_analysis_json, parsed_jd_json, locked_resume_snapshot, canonical_profile_id, rejection_autopsy_json, created_at'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('resumes')
        .select('id, title, is_default')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('canonical_profiles')
        .select('id, title, parsed_json, is_active')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })
        .limit(15),
      supabase
        .from('resume_diffs')
        .select(
          'id, application_id, section_path, original_text, proposed_text, reasoning, approval_status, hallucination_flag'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: true })
        .limit(200),
    ]);

  const apps = applications ?? [];
  const savedResumes = resumes ?? [];
  const masterResume =
    savedResumes.find((r) => r.is_default) ??
    savedResumes.find((r) => !(r.title || '').includes('(Tailored)')) ??
    savedResumes[0];
  const resumeOptions: SavedResumeOption[] = [
    ...savedResumes.filter((r) => r.id === masterResume?.id),
    ...savedResumes.filter((r) => r.id !== masterResume?.id),
  ].map((r) => ({
    id: r.id,
    label: r.title || 'Saved Resume',
    isMaster: r.id === masterResume?.id,
  }));
  const diffsByApp = new Map<string, SavedDiffCoverageInput[]>();
  for (const d of allDiffs ?? []) {
    const appId = (d as { application_id?: string | null }).application_id;
    if (!appId) continue;
    const list = diffsByApp.get(appId) ?? [];
    list.push(d as SavedDiffCoverageInput);
    diffsByApp.set(appId, list);
  }
  const canonicalById = new Map<string, unknown>(
    (profiles ?? []).map((p) => [p.id as string, p.parsed_json])
  );
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ||
    user.email?.split('@')[0] ||
    'Candidate';

  const jobRows: JobRowItem[] = apps.map((app) => {
    const snapshot =
      app.locked_resume_snapshot ??
      (app.canonical_profile_id ? canonicalById.get(app.canonical_profile_id) : null) ??
      {};
    const cov = computeApplicationCoverage({
      snapshot,
      gapAnalysis: app.gap_analysis_json as Record<string, unknown> | null,
      parsedJd: app.parsed_jd_json as Record<string, unknown> | null,
      suggestions: diffsByApp.get(app.id) ?? [],
    });
    const baseScore = cov.baselineCoverage ?? app.baseline_ats_score ?? 0;
    const tailoredScore = cov.currentCoverage ?? app.tailored_ats_score ?? baseScore;
    return {
      id: app.id,
      roleTitle: app.role_title || 'Target Role',
      companyName: app.company_name || 'Target Company',
      status: app.status || 'saved',
      baseScore,
      tailoredScore,
      hasAutopsy: Boolean(app.rejection_autopsy_json),
      createdAt: app.created_at,
    };
  });

  return (
    <AppShell
      active="new"
      activeResumeId={masterResume?.id}
      activeResumeTitle={masterResume?.title}
      latestApplicationId={apps[0]?.id}
      resumeCount={savedResumes.length}
      jobCount={apps.length}
      userName={fullName}
      userEmail={user.email ?? undefined}
    >
      <div className="p-6 sm:p-8 max-w-[1200px] flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-[32px] sm:text-[36px] leading-[1.15] font-bold tracking-tight text-[#181C1C]">
              Jobs
            </h1>
            <p className="text-[14px] text-[#3E4947] mt-1">
              Track applications, keyword coverage, and tailored resume versions.
            </p>
          </div>
          <AddJobModalButton savedResumes={resumeOptions} initialResumeId={masterResume?.id} />
        </header>

        <JobsListClient jobs={jobRows} savedResumes={resumeOptions} />
      </div>
    </AppShell>
  );
}
