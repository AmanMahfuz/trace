import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AppShell } from '@/components/AppShell';
import { PracticeFromResumeButton } from '@/components/PracticeFromResumeButton';
import {
  computeApplicationCoverage,
  extractMatchCoreRequirements,
  type SavedDiffCoverageInput,
} from '@/lib/schemas';
import { isSoftSkillRequirement, matchAll as coreMatchAll } from '@trace/match-core';

function formatShortDate(iso?: string | null): string {
  if (!iso) return 'Recent';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
    }).format(new Date(iso));
  } catch {
    return 'Recent';
  }
}

export default async function InterviewsPage() {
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
          'id, company_name, role_title, status, baseline_ats_score, tailored_ats_score, gap_analysis_json, parsed_jd_json, locked_resume_snapshot, canonical_profile_id, created_at'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('resumes')
        .select('id, title, is_default')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('resume_diffs')
        .select(
          'id, application_id, section_path, original_text, proposed_text, reasoning, approval_status, hallucination_flag'
        )
        .eq('user_id', user.id)
        .limit(200),
      supabase
        .from('canonical_profiles')
        .select('id, parsed_json')
        .eq('user_id', user.id)
        .limit(15),
    ]);

  const apps = applications ?? [];
  const savedResumes = resumes ?? [];
  const masterResume =
    savedResumes.find((r) => r.is_default) ??
    savedResumes.find((r) => !(r.title || '').includes('(Tailored)')) ??
    savedResumes[0];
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
  const latestApp = apps[0] ?? null;
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ||
    user.email?.split('@')[0] ||
    'Candidate';

  // Aggregate missing / focus topics across applications
  const topicCounts = new Map<string, number>();
  for (const app of apps) {
    const gap = (app.gap_analysis_json ?? {}) as {
      true_gaps?: string[];
      missing_skills?: string[];
    };
    const itemsFromGap = Array.isArray(gap.true_gaps)
      ? gap.true_gaps
      : Array.isArray(gap.missing_skills)
        ? gap.missing_skills
        : [];
    const snapshot =
      app.locked_resume_snapshot ??
      (app.canonical_profile_id ? canonicalById.get(app.canonical_profile_id) : null) ??
      {};
    const items =
      itemsFromGap.length > 0
        ? itemsFromGap
        : (() => {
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
            if (coreReqs.length === 0) return [];
            const missingIds = new Set(
              coreMatchAll(resumeLike, coreReqs)
                .filter((e) => e.grade === 'missing')
                .map((e) => e.requirementId)
            );
            return coreReqs.filter((r) => missingIds.has(r.id)).map((r) => r.name);
          })();
    for (const item of items) {
      const clean = String(item).trim();
      if (!clean || isSoftSkillRequirement(clean)) continue;
      topicCounts.set(clean, (topicCounts.get(clean) ?? 0) + 1);
    }
  }
  const weakTopics = Array.from(topicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return (
    <AppShell
      active="arena"
      activeResumeId={masterResume?.id}
      activeResumeTitle={masterResume?.title}
      latestApplicationId={latestApp?.id}
      resumeCount={savedResumes.length}
      jobCount={apps.length}
      userName={fullName}
      userEmail={user.email ?? undefined}
    >
      <div className="p-6 sm:p-8 max-w-[1200px] flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-[32px] sm:text-[36px] leading-[1.15] font-bold tracking-tight text-[#181C1C]">
              Interviews
            </h1>
            <p className="text-[14px] text-[#3E4947] mt-1">
              Mock rounds grounded in your real projects and target job descriptions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <PracticeFromResumeButton
              resumes={savedResumes.map((r) => ({
                id: r.id,
                label: r.title || 'Saved Resume',
              }))}
              defaultResumeId={masterResume?.id}
              label="Practice without JD"
              variant="secondary"
            />
            <Link
              href={latestApp ? `/arena/${latestApp.id}/setup` : '/jobs/new'}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                mic
              </span>
              <span>{latestApp ? 'Start practice' : 'Add a job first'}</span>
            </Link>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main Column: Interview Rounds */}
          <div className="lg:col-span-8 flex flex-col gap-4">
            {apps.length === 0 ? (
              <div className="rounded-xl bg-white border border-[#BDC9C6] p-8 text-center flex flex-col items-center gap-3">
                <h2 className="font-display text-[20px] font-semibold text-[#181C1C]">
                  No interview targets yet
                </h2>
                <p className="text-[14px] text-[#3E4947] max-w-md">
                  Add a job description first so Trace can generate interview questions grounded in your projects and the role&apos;s requirements.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-1">
                  <PracticeFromResumeButton
                    resumes={savedResumes.map((r) => ({
                      id: r.id,
                      label: r.title || 'Saved Resume',
                    }))}
                    defaultResumeId={masterResume?.id}
                    label="Practice from my resume"
                    variant="primary"
                  />
                  <Link
                    href="/jobs/new"
                    className="px-4 py-2.5 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] text-[14px] font-medium hover:bg-[#F1F4F3]"
                  >
                    Add a job
                  </Link>
                </div>
              </div>
            ) : (
              apps.map((app) => {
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
                const score = cov.currentCoverage ?? app.tailored_ats_score ?? app.baseline_ats_score ?? 0;
                const isStrong = score >= 70;
                return (
                  <article
                    key={app.id}
                    className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-[20px] font-semibold text-[#181C1C]">
                          {app.company_name || 'Company'} — {app.role_title || 'Target Role'}
                        </h2>
                        <p className="text-[12px] text-[#3E4947] mt-0.5">
                          Added {formatShortDate(app.created_at)} · Resume match {score}%
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                          isStrong
                            ? 'bg-[#CCFBF1] text-[#115E59]'
                            : 'bg-[#FEF3C7] text-[#78350F]'
                        }`}
                      >
                        {isStrong ? 'Ready for round' : 'Needs prep'}
                      </span>
                    </div>

                    <p className="text-[13px] text-[#3E4947]">
                      Questions focus on your real project architecture, trade-offs, and the specific skills required for {app.role_title || 'this role'}.
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <Link
                        href={`/arena/${app.id}/setup`}
                        className="px-4 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[13px] font-medium transition-colors"
                      >
                        Practise round
                      </Link>
                      <Link
                        href={`/report/${app.id}`}
                        className="px-4 py-1.5 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] hover:bg-[#F1F4F3] text-[13px] font-medium transition-colors"
                      >
                        View report
                      </Link>
                      <Link
                        href={`/prep/${app.id}`}
                        className="px-3 py-1.5 rounded-lg text-[#005C55] hover:bg-[#E8F3F0] text-[13px] font-medium transition-colors"
                      >
                        Review resume match
                      </Link>
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Side Column: Weak / Focus Topics */}
          <aside className="lg:col-span-4 rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-3">
            <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
              Focus topics across JDs
            </h2>
            {weakTopics.length === 0 ? (
              <p className="text-[13px] text-[#3E4947]">
                No recurring skill gaps detected yet. Add more JDs to spot patterns.
              </p>
            ) : (
              <ul className="divide-y divide-[#EBEFED] text-[13px]">
                {weakTopics.map(([topic, count]) => (
                  <li key={topic} className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-[#181C1C] truncate">{topic}</span>
                    <span className="font-mono text-[12px] text-[#B45309] shrink-0">
                      {count} {count === 1 ? 'JD' : 'JDs'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
