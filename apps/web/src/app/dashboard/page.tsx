import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AppShell } from '@/components/AppShell';
import { AddJobModalButton } from '@/components/AddJobModalButton';
import {
  computeApplicationCoverage,
  extractMatchCoreRequirements,
  type SavedDiffCoverageInput,
} from '@/lib/schemas';
import { isSoftSkillRequirement, matchAll as coreMatchAll } from '@trace/match-core';

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Recently';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'Just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: applications }, { data: resumes }, { data: allDiffs }, { data: canonicalProfiles }] =
    await Promise.all([
      supabase
        .from('applications')
        .select(
          'id, company_name, role_title, status, baseline_ats_score, tailored_ats_score, gap_analysis_json, parsed_jd_json, locked_resume_snapshot, canonical_profile_id, created_at, updated_at'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('resumes')
        .select('id, title, is_default, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('resume_diffs')
        .select(
          'id, application_id, section_path, original_text, proposed_text, reasoning, approval_status, hallucination_flag'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: true })
        .limit(200),
      supabase
        .from('canonical_profiles')
        .select('id, parsed_json')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true })
        .limit(15),
    ]);

  const apps = applications ?? [];
  const savedResumes = resumes ?? [];
  if (savedResumes.length === 0) {
    redirect('/onboarding');
  }

  const latestResume =
    savedResumes.find((r) => r.is_default) ??
    savedResumes.find((r) => !(r.title || '').includes('(Tailored)')) ??
    savedResumes[0];
  const orderedResumeOptions = [
    ...savedResumes.filter((r) => r.id === latestResume?.id),
    ...savedResumes.filter((r) => r.id !== latestResume?.id),
  ].map((r) => ({
    id: r.id,
    label: r.title || 'Saved Resume',
    isMaster: r.id === latestResume?.id,
  }));
  const latestApp = apps[0] ?? null;

  const diffsByApp = new Map<string, SavedDiffCoverageInput[]>();
  for (const d of allDiffs ?? []) {
    const appId = (d as { application_id?: string | null }).application_id;
    if (!appId) continue;
    const list = diffsByApp.get(appId) ?? [];
    list.push(d as SavedDiffCoverageInput);
    diffsByApp.set(appId, list);
  }
  const canonicalById = new Map<string, unknown>(
    (canonicalProfiles ?? []).map((p) => [p.id as string, p.parsed_json])
  );
  const coverageByApp = new Map<string, { baseline: number | null; current: number | null; missing: string[] }>();
  for (const app of apps) {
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
    const coreReqs = extractMatchCoreRequirements(
      app.parsed_jd_json as Record<string, unknown> | null,
      app.gap_analysis_json as Record<string, unknown> | null
    );
    const resumeLike = {
      summary: cov.tailoredResume.summary || '',
      skills: cov.tailoredResume.skills,
      experience: cov.tailoredResume.experience.map((e) => ({
        id: e.id,
        role: e.role,
        company: e.company,
        dates: e.dates,
        bullets: e.bullets,
      })),
      projects: cov.tailoredResume.projects.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        tech: p.tech,
        bullets: p.bullets,
      })),
    };
    const coreMissingIds =
      coreReqs.length > 0
        ? new Set(
            coreMatchAll(resumeLike, coreReqs)
              .filter((e) => e.grade === 'missing')
              .map((e) => e.requirementId)
          )
        : new Set<string>();
    const covMissing = coreReqs.filter((r) => coreMissingIds.has(r.id)).map((r) => r.name);
    coverageByApp.set(app.id, {
      baseline: cov.baselineCoverage ?? app.baseline_ats_score ?? null,
      current: cov.currentCoverage ?? app.tailored_ats_score ?? app.baseline_ats_score ?? null,
      missing: covMissing,
    });
  }

  const pendingDiffsCount = latestApp
    ? (diffsByApp.get(latestApp.id) ?? []).filter(
        (d) => (d.approval_status ?? 'pending') === 'pending'
      ).length
    : 0;

  const fullName =
    (user.user_metadata?.full_name as string | undefined) ||
    user.email?.split('@')[0] ||
    'there';
  const firstName = fullName.split(/\s+/)[0] || 'there';

  const todayFormatted = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

  const interviewingApps = apps.filter((a) =>
    ['interviewing', 'interview'].includes((a.status || '').toLowerCase())
  );
  const latestInterviewApp = interviewingApps[0] ?? latestApp;

  // Aggregate missing skills across saved JDs
  const missingMap = new Map<string, { count: number; appId: string }>();
  for (const app of apps) {
    const gap = (app.gap_analysis_json ?? {}) as {
      true_gaps?: string[];
      missing_skills?: string[];
    };
    const missingFromGap = Array.isArray(gap.true_gaps)
      ? gap.true_gaps
      : Array.isArray(gap.missing_skills)
        ? gap.missing_skills
        : [];
    const liveCovMissing = coverageByApp.get(app.id)?.missing;
    const missing =
      liveCovMissing !== undefined ? liveCovMissing : missingFromGap;
    for (const rawSkill of missing) {
      const skill = typeof rawSkill === 'string' ? rawSkill.trim() : '';
      if (!skill || isSoftSkillRequirement(skill)) continue;
      const existing = missingMap.get(skill);
      if (existing) {
        existing.count += 1;
      } else {
        missingMap.set(skill, { count: 1, appId: app.id });
      }
    }
  }
  const topMissingSkills = Array.from(missingMap.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 4);

  const getAppScore = (app: (typeof apps)[number]): number | null => {
    return coverageByApp.get(app.id)?.current ?? null;
  };

  return (
    <AppShell
      active="home"
      activeResumeId={latestResume?.id}
      activeResumeTitle={latestResume?.title ?? undefined}
      latestApplicationId={latestApp?.id}
      resumeCount={savedResumes.length}
      jobCount={apps.length}
      arenaCount={interviewingApps.length}
      userName={fullName}
      userEmail={user.email ?? undefined}
    >
      <main className="flex-1 min-h-screen p-6 sm:p-8 max-w-[1200px] flex flex-col gap-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-headline text-[26px] sm:text-[30px] leading-[1.2] font-bold tracking-tight text-[#181C1C] break-words">
              Hi, {firstName}
            </h1>
            <p className="text-[14px] text-[#3E4947] mt-0.5">
              {todayFormatted} · {latestResume ? `Base resume ready (${latestResume.title})` : 'Upload a resume to start'}
            </p>
          </div>
          <AddJobModalButton
            savedResumes={orderedResumeOptions}
            initialResumeId={latestResume?.id}
          />
        </header>

        {/* Row 1: Next Step Card */}
        <section className="rounded-xl bg-white border border-[#005C55] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#005C55]">
              NEXT STEP
            </span>
            {latestApp ? (
              <>
                <h2 className="font-headline text-[18px] font-semibold text-[#181C1C] mt-1">
                  {pendingDiffsCount > 0
                    ? `Review ${pendingDiffsCount} tailoring ${pendingDiffsCount === 1 ? 'suggestion' : 'suggestions'} for ${latestApp.role_title || 'Target Role'} at ${latestApp.company_name || 'Company'}`
                    : `Review match & practise for ${latestApp.role_title || 'Target Role'} at ${latestApp.company_name || 'Company'}`}
                </h2>
                <p className="text-[13px] text-[#3E4947] mt-1">
                  {(() => {
                    const cov = coverageByApp.get(latestApp.id);
                    if (
                      cov &&
                      typeof cov.baseline === 'number' &&
                      typeof cov.current === 'number' &&
                      cov.current > cov.baseline
                    ) {
                      return `Accepted changes lifted your keyword coverage from ${cov.baseline}% to ${cov.current}%.`;
                    }
                    if (cov && typeof cov.current === 'number') {
                      return `Current keyword coverage is ${cov.current}%. Review matched keywords, confirm any missing skills, and download your tailored A4 PDF.`;
                    }
                    return 'Review matched keywords, confirm any missing skills, and download your tailored A4 PDF.';
                  })()}
                </p>
              </>
            ) : (
              <>
                <h2 className="font-headline text-[18px] font-semibold text-[#181C1C] mt-1">
                  Paste your first job description to tailor your resume
                </h2>
                <p className="text-[13px] text-[#3E4947] mt-1">
                  Trace matches JD keywords against your base resume without fabricating claims.
                </p>
              </>
            )}
          </div>
          {latestApp ? (
            <Link
              href={`/prep/${latestApp.id}`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#005C55] bg-[#E8F3F0] text-[#003733] hover:bg-[#005C55] hover:text-white font-label text-[13px] font-medium transition-colors duration-100 shrink-0"
            >
              <span>Review suggestions</span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                arrow_forward
              </span>
            </Link>
          ) : (
            <AddJobModalButton
              savedResumes={orderedResumeOptions}
              initialResumeId={latestResume?.id}
              label="Add a job"
              icon="arrow_forward"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#005C55] bg-[#E8F3F0] text-[#003733] hover:bg-[#005C55] hover:text-white font-label text-[13px] font-medium transition-colors duration-100 shrink-0"
            />
          )}
        </section>

        {/* Row 2: 3 Metric Cards */}
        <section aria-label="Career Metrics" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link
            href="/resumes"
            className="rounded-xl bg-white border border-[#BDC9C6]/80 hover:border-[#005C55] p-5 flex items-start justify-between gap-3 transition-colors"
          >
            <div>
              <span className="text-[13px] font-medium text-[#3E4947]">Resumes</span>
              <p className="font-headline text-[28px] font-bold text-[#181C1C] tabular-nums mt-1">
                {savedResumes.length + apps.length}
              </p>
              <p className="text-[12px] text-[#6E7977] mt-1">
                {savedResumes.length} saved · {apps.length} tailored
              </p>
            </div>
            <span className="w-9 h-9 rounded-lg bg-[#E8F3F0] text-[#005C55] inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                description
              </span>
            </span>
          </Link>

          <Link
            href="/jobs"
            className="rounded-xl bg-white border border-[#BDC9C6]/80 hover:border-[#005C55] p-5 flex items-start justify-between gap-3 transition-colors"
          >
            <div>
              <span className="text-[13px] font-medium text-[#3E4947]">Active jobs</span>
              <p className="font-headline text-[28px] font-bold text-[#181C1C] tabular-nums mt-1">
                {apps.length}
              </p>
              <p className="text-[12px] text-[#6E7977] mt-1">
                {`${interviewingApps.length} ${interviewingApps.length === 1 ? 'interview' : 'interviews'} scheduled`}
              </p>
            </div>
            <span className="w-9 h-9 rounded-lg bg-[#E8F3F0] text-[#005C55] inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                work
              </span>
            </span>
          </Link>

          <Link
            href="/interviews"
            className="rounded-xl bg-white border border-[#BDC9C6]/80 hover:border-[#005C55] p-5 flex items-start justify-between gap-3 transition-colors"
          >
            <div>
              <span className="text-[13px] font-medium text-[#3E4947]">Interviews ready</span>
              <p className="font-headline text-[28px] font-bold text-[#181C1C] tabular-nums mt-1">
                {interviewingApps.length > 0 ? interviewingApps.length : apps.length}
              </p>
              <p className="text-[12px] text-[#6E7977] mt-1 truncate max-w-[180px]">
                {latestInterviewApp
                  ? `Latest: ${latestInterviewApp.company_name || 'Role'}`
                  : 'Add a job to practise'}
              </p>
            </div>
            <span className="w-9 h-9 rounded-lg bg-[#E8F3F0] text-[#005C55] inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                mic
              </span>
            </span>
          </Link>
        </section>

        {/* Row 3: 12-Col Split Grid (8 cols Recent jobs / 4 cols Skills + Latest interview) */}
        <div id="recent-jobs" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 8 Cols: Recent Jobs Table */}
          <section className="lg:col-span-8 rounded-xl bg-white border border-[#BDC9C6]/80 overflow-hidden">
            <div className="px-6 py-4 border-b border-[#EBEFED] flex items-center justify-between gap-3">
              <h2 className="font-headline text-[18px] font-semibold text-[#181C1C]">Recent jobs</h2>
              <Link
                href="/jobs"
                className="font-label text-[13px] font-medium text-[#005C55] hover:underline"
              >
                View all jobs
              </Link>
            </div>

            {apps.length === 0 ? (
              <div className="p-8 text-center text-[14px] text-[#3E4947]">
                No jobs added yet. Click <strong>Add a job</strong> to match your resume against a JD.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#EBEFED] text-[11px] font-mono uppercase tracking-wider text-[#6E7977]">
                      <th className="py-3 px-6 font-medium">ROLE &amp; COMPANY</th>
                      <th className="py-3 px-4 font-medium">KEYWORD COVERAGE</th>
                      <th className="py-3 px-4 font-medium">STATUS</th>
                      <th className="py-3 px-4 font-medium">UPDATED</th>
                      <th className="py-3 px-6 font-medium text-right">NEXT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBEFED] text-[13px]">
                    {apps.slice(0, 8).map((app) => {
                      const score = getAppScore(app);
                      const statusLower = (app.status || 'saved').toLowerCase();
                      const isInterview =
                        statusLower === 'interviewing' || statusLower === 'interview';
                      const isApplied = statusLower === 'applied';
                      const barColor =
                        score !== null && score >= 75 ? 'bg-[#0F766E]' : 'bg-[#B45309]';

                      return (
                        <tr key={app.id} className="hover:bg-[#F7FAF8] transition-colors">
                          <td className="py-3.5 px-6">
                            <p className="font-medium text-[#181C1C]">
                              {app.role_title || 'Target Role'}
                            </p>
                            <p className="text-[12px] text-[#3E4947]">
                              {app.company_name || 'Company'}
                            </p>
                          </td>
                          <td className="py-3.5 px-4">
                            {score !== null ? (
                              <div className="flex items-center gap-2.5">
                                <div className="w-20 h-2 rounded-full bg-[#EBEFED] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${barColor}`}
                                    style={{ width: `${Math.min(100, Math.max(4, score))}%` }}
                                  />
                                </div>
                                <span className="font-mono text-[12px] tabular-nums text-[#181C1C]">
                                  {score}%
                                </span>
                              </div>
                            ) : (
                              <span className="font-mono text-[12px] text-[#6E7977]">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-label text-[11px] font-medium capitalize ${
                                isInterview
                                  ? 'bg-[#CCFBF1] text-[#115E59]'
                                  : isApplied
                                    ? 'bg-[#E8F3F0] text-[#003733]'
                                    : 'bg-[#EBEFED] text-[#3E4947]'
                              }`}
                            >
                              {app.status || 'Saved'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-[#3E4947]">
                            {formatRelativeTime(app.updated_at || app.created_at)}
                          </td>
                          <td className="py-3.5 px-6 text-right">
                            <Link
                              href={isInterview ? `/arena/${app.id}/setup` : `/prep/${app.id}`}
                              className="font-label text-[13px] font-medium text-[#005C55] hover:underline whitespace-nowrap"
                            >
                              {isInterview ? 'Practise' : 'Review match'}
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Right 4 Cols: Skills to Work On + Latest Interview */}
          <div className="lg:col-span-4 flex flex-col gap-5">
            <section className="rounded-xl bg-white border border-[#BDC9C6]/80 p-5 flex flex-col gap-3">
              <div>
                <h2 className="font-headline text-[18px] font-semibold text-[#181C1C]">
                  Skills to work on
                </h2>
                <p className="text-[12px] text-[#3E4947] mt-0.5">
                  Missing across your saved JDs.
                </p>
              </div>
              {topMissingSkills.length === 0 ? (
                <p className="text-[13px] text-[#6E7977]">
                  No missing skills flagged yet. Add a JD to see skill gaps.
                </p>
              ) : (
                <ul className="divide-y divide-[#EBEFED] text-[13px]">
                  {topMissingSkills.map(([skill, info]) => (
                    <li key={skill} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[12px] text-[#181C1C]">{skill}</span>
                        <span className="text-[12px] text-[#6E7977] ml-1.5">
                          · {info.count} {info.count === 1 ? 'JD' : 'JDs'}
                        </span>
                      </div>
                      <Link
                        href={`/prep/${info.appId}`}
                        className="font-label text-[12px] font-medium text-[#005C55] hover:underline shrink-0"
                      >
                        I have used this
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl bg-white border border-[#BDC9C6]/80 p-5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-headline text-[18px] font-semibold text-[#181C1C]">
                  Latest interview
                </h2>
                {latestInterviewApp && (
                  <span className="text-[12px] text-[#6E7977]">
                    {formatRelativeTime(latestInterviewApp.updated_at || latestInterviewApp.created_at)}
                  </span>
                )}
              </div>
              {latestInterviewApp ? (
                <>
                  <p className="font-label text-[13px] font-semibold text-[#181C1C]">
                    {latestInterviewApp.company_name || 'Company'} ·{' '}
                    {latestInterviewApp.role_title || 'Technical Round'}
                  </p>
                  <p className="text-[12px] text-[#3E4947]">
                    Practise role-specific questions grounded in your tailored resume and JD.
                  </p>
                  <Link
                    href={`/arena/${latestInterviewApp.id}/setup`}
                    className="mt-2 inline-flex items-center gap-1 font-label text-[13px] font-medium text-[#005C55] hover:underline"
                  >
                    <span>Start interview</span>
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </Link>
                </>
              ) : (
                <p className="text-[13px] text-[#6E7977]">
                  Add a job first to unlock your tailored interview room.
                </p>
              )}
            </section>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
