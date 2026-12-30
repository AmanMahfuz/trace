import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AppShell } from '@/components/AppShell';
import { AddJobModalButton } from '@/components/AddJobModalButton';
import { DeleteEntityButton } from '@/components/DeleteEntityButton';
import { DuplicateResumeButton } from '@/components/DuplicateResumeButton';
import { SetMasterResumeButton } from '@/components/SetMasterResumeButton';
import { computeApplicationCoverage, type SavedDiffCoverageInput } from '@/lib/schemas';

function formatShortDate(iso?: string | null): string {
  if (!iso) return 'Recently';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
    }).format(new Date(iso));
  } catch {
    return 'Recently';
  }
}

export default async function ResumesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: resumes }, { data: applications }, { data: allDiffs }, { data: canonicalProfiles }] =
    await Promise.all([
      supabase
        .from('resumes')
        .select('id, title, is_default, created_at, updated_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('applications')
        .select(
          'id, company_name, role_title, status, baseline_ats_score, tailored_ats_score, gap_analysis_json, parsed_jd_json, locked_resume_snapshot, canonical_profile_id, created_at'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30),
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

  const savedResumes = resumes ?? [];
  const apps = applications ?? [];
  const diffCountsByApp = new Map<string, { accepted: number; pending: number; total: number }>();
  const diffsByApp = new Map<string, SavedDiffCoverageInput[]>();
  for (const d of allDiffs ?? []) {
    const appId = d.application_id as string | null;
    if (!appId) continue;
    const cur = diffCountsByApp.get(appId) ?? { accepted: 0, pending: 0, total: 0 };
    cur.total += 1;
    if (d.approval_status === 'accepted') cur.accepted += 1;
    else if (d.approval_status !== 'rejected') cur.pending += 1;
    diffCountsByApp.set(appId, cur);

    const list = diffsByApp.get(appId) ?? [];
    list.push(d as SavedDiffCoverageInput);
    diffsByApp.set(appId, list);
  }
  const canonicalById = new Map<string, unknown>(
    (canonicalProfiles ?? []).map((p) => [p.id as string, p.parsed_json])
  );
  const baseResume =
    savedResumes.find((r) => r.is_default) ??
    savedResumes.find((r) => !(r.title || '').includes('(Tailored)')) ??
    savedResumes[0] ??
    null;
  const orderedResumeOptions = [
    ...savedResumes.filter((r) => r.id === baseResume?.id),
    ...savedResumes.filter((r) => r.id !== baseResume?.id),
  ].map((r) => ({
    id: r.id,
    label: r.title || 'Saved Resume',
    isMaster: r.id === baseResume?.id,
  }));
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ||
    user.email?.split('@')[0] ||
    'Candidate';

  const totalCount = savedResumes.length + apps.length;

  return (
    <AppShell
      active="resume"
      activeResumeId={baseResume?.id}
      activeResumeTitle={baseResume?.title}
      latestApplicationId={apps[0]?.id}
      resumeCount={savedResumes.length}
      jobCount={apps.length}
      userName={fullName}
      userEmail={user.email ?? undefined}
    >
      <div className="p-6 sm:p-8 max-w-[1200px] flex flex-col gap-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-[32px] sm:text-[36px] leading-[1.15] font-bold tracking-tight text-[#181C1C]">
                Resumes
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-[#EBEFED] text-[#3E4947] font-mono text-[12px] tabular-nums">
                {totalCount}
              </span>
            </div>
            <p className="text-[14px] text-[#3E4947] mt-1">
              One master base resume, plus separate tailored copies per job.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/resumes/new"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-[#BDC9C6] text-[#181C1C] hover:bg-[#F1F4F3] text-[14px] font-medium transition-colors"
            >
              Create blank
            </Link>
            <Link
              href="/onboarding?new=1"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                upload_file
              </span>
              <span>Upload resume</span>
            </Link>
          </div>
        </header>

        {/* Base Resume Card */}
        {baseResume ? (
          <section className="rounded-xl bg-white border border-[#BDC9C6] p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            {/* Mini A4 Thumbnail */}
            <div className="md:col-span-3 rounded-lg border border-[#BDC9C6] bg-[#F1F4F3] p-4 flex flex-col gap-1.5">
              <div className="h-2.5 w-24 rounded-sm bg-[#181C1C]" />
              <div className="h-1.5 w-32 rounded-sm bg-[#BDC9C6]" />
              <div className="h-px w-full bg-[#BDC9C6] my-1" />
              <div className="h-1.5 w-full rounded-sm bg-[#BDC9C6]" />
              <div className="h-1.5 w-5/6 rounded-sm bg-[#BDC9C6]" />
              <div className="h-1.5 w-full rounded-sm bg-[#BDC9C6] mt-1" />
              <div className="h-1.5 w-4/5 rounded-sm bg-[#BDC9C6]" />
            </div>

            <div className="md:col-span-9 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-[20px] font-semibold text-[#181C1C]">
                      {baseResume.title || 'Master Resume'}
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#E8F3F0] text-[#003733] text-[11px] font-mono font-semibold">
                      MASTER
                    </span>
                  </div>
                  <p className="text-[12px] text-[#3E4947] mt-1">
                    Updated {formatShortDate(baseResume.updated_at ?? baseResume.created_at)} · Single-column A4
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#CCFBF1] text-[#115E59] text-[12px] font-medium">
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    check_circle
                  </span>
                  Fact-locked
                </span>
              </div>

              <p className="text-[13px] text-[#3E4947]">
                Your base resume stays untouched whenever you tailor for a job. Edit it in the builder or download a parser-safe A4 PDF anytime.
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href={`/resumes/${baseResume.id}`}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[13px] font-medium transition-colors"
                >
                  Edit
                </Link>
                <AddJobModalButton
                  savedResumes={orderedResumeOptions}
                  initialResumeId={baseResume.id}
                  label="Use for a job"
                  icon={null}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-white border border-[#BDC9C6] text-[#181C1C] hover:bg-[#F1F4F3] text-[13px] font-medium transition-colors"
                />
                <a
                  href={`/api/resumes/${baseResume.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-white border border-[#BDC9C6] text-[#181C1C] hover:bg-[#F1F4F3] text-[13px] font-medium transition-colors"
                >
                  Download PDF
                </a>
                <DuplicateResumeButton resumeId={baseResume.id} variant="button" />
                {apps.length === 0 && (
                  <DeleteEntityButton
                    endpoint={`/api/resumes/${baseResume.id}`}
                    ariaLabel={`Delete ${baseResume.title || 'Master Resume'}`}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-white border border-[#FECDD3] text-[#9F1239] hover:bg-[#FFE4E6] text-[13px] font-medium transition-colors"
                  />
                )}
              </div>
            </div>
          </section>
        ) : (
          <section className="rounded-xl bg-white border border-[#BDC9C6] p-8 text-center flex flex-col items-center gap-3">
            <h2 className="font-display text-[20px] font-semibold text-[#181C1C]">
              No base resume yet
            </h2>
            <p className="text-[14px] text-[#3E4947] max-w-md">
              Upload your PDF/DOCX resume or start from a clean template to unlock job matching and interview prep.
            </p>
            <div className="flex items-center gap-3 mt-2">
              <Link
                href="/onboarding?new=1"
                className="px-4 py-2 rounded-lg bg-[#005C55] text-white text-[14px] font-medium hover:bg-[#0F766E]"
              >
                Upload resume
              </Link>
              <Link
                href="/resumes/new"
                className="px-4 py-2 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] text-[14px] font-medium hover:bg-[#F1F4F3]"
              >
                Create blank
              </Link>
            </div>
          </section>
        )}

        {/* Additional Saved Base Resumes */}
        {savedResumes.length > 1 && (
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
              Other saved resumes ({savedResumes.length - 1})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {savedResumes
                .filter((r) => r.id !== baseResume?.id)
                .map((r) => {
                  const isTailoredCopy = (r.title || '').includes('(Tailored)');
                  return (
                  <article
                    key={r.id}
                    className="rounded-xl bg-white border border-[#BDC9C6] p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[15px] font-semibold text-[#181C1C] truncate">
                          {r.title || 'Saved Resume'}
                        </h3>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold ${
                            isTailoredCopy
                              ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                              : 'bg-[#EBEFED] text-[#3E4947]'
                          }`}
                        >
                          {isTailoredCopy ? 'TAILORED' : 'UPLOADED'}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#3E4947] mt-0.5">
                        Saved {formatShortDate(r.updated_at ?? r.created_at)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#EBEFED]">
                      <div className="flex items-center gap-3">
                        <Link
                          href={`/resumes/${r.id}`}
                          className="text-[13px] font-medium text-[#005C55] hover:underline"
                        >
                          Edit
                        </Link>
                        <a
                          href={`/api/resumes/${r.id}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[13px] font-medium text-[#3E4947] hover:text-[#181C1C]"
                        >
                          PDF
                        </a>
                        <DuplicateResumeButton resumeId={r.id} variant="link" />
                        {!isTailoredCopy && <SetMasterResumeButton resumeId={r.id} />}
                      </div>
                      <DeleteEntityButton
                        endpoint={`/api/resumes/${r.id}`}
                        ariaLabel={`Delete ${r.title || 'Saved Resume'}`}
                      />
                    </div>
                  </article>
                  );
                })}
            </div>
          </section>
        )}

        {/* Tailored & Rewritten Versions Grid */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-[20px] font-semibold text-[#181C1C]">
              Tailored &amp; rewritten resumes ({apps.length})
            </h2>
            <span className="text-[12px] text-[#3E4947]">
              Saved automatically for every job — even before downloading
            </span>
          </div>
          {apps.length === 0 ? (
            <div className="rounded-xl bg-white border border-[#BDC9C6] p-6 text-[13px] text-[#3E4947]">
              No job-tailored copies yet. Click &ldquo;Use for a job&rdquo; to tailor your base resume for a specific JD.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {apps.map((app) => {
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
                const base = cov.baselineCoverage ?? app.baseline_ats_score ?? 0;
                const tailored = cov.currentCoverage ?? app.tailored_ats_score ?? base;
                const isStrong = tailored >= 70;
                const diffCounts = diffCountsByApp.get(app.id) ?? {
                  accepted: 0,
                  pending: 0,
                  total: 0,
                };
                return (
                  <article
                    key={app.id}
                    className="rounded-xl bg-white border border-[#BDC9C6] p-4 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-mono text-[12px] px-2.5 py-0.5 rounded-full tabular-nums ${
                            isStrong
                              ? 'bg-[#CCFBF1] text-[#115E59]'
                              : 'bg-[#FEF3C7] text-[#78350F]'
                          }`}
                        >
                          {tailored > base ? `${base}% → ${tailored}%` : `${tailored}% match`}
                        </span>
                        <span className="text-[12px] text-[#3E4947]">
                          {formatShortDate(app.created_at)}
                        </span>
                      </div>
                      <h3 className="text-[15px] font-semibold text-[#181C1C] mt-2.5 truncate">
                        {app.company_name || 'Company'} — {app.role_title || 'Target Role'}
                      </h3>
                      <p className="text-[12px] text-[#3E4947] mt-0.5">
                        {diffCounts.accepted > 0
                          ? `${diffCounts.accepted} rewrite${diffCounts.accepted === 1 ? '' : 's'} applied`
                          : diffCounts.pending > 0
                            ? `${diffCounts.pending} suggested rewrite${diffCounts.pending === 1 ? '' : 's'} pending`
                            : 'Saved tailored branch'}
                      </p>
                      {baseResume?.updated_at &&
                        app.created_at &&
                        new Date(baseResume.updated_at).getTime() >
                          new Date(app.created_at).getTime() && (
                          <p className="text-[11px] text-[#B45309] mt-1 font-medium">
                            Base changed since this version
                          </p>
                        )}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#EBEFED]">
                      <div className="flex items-center gap-3">
                        <Link
                          href={`/prep/${app.id}`}
                          className="text-[13px] font-medium text-[#005C55] hover:underline"
                        >
                          Open &amp; review
                        </Link>
                        <a
                          href={`/api/export/${app.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[13px] font-medium text-[#3E4947] hover:text-[#181C1C]"
                        >
                          PDF
                        </a>
                      </div>
                      <DeleteEntityButton
                        endpoint={`/api/applications/${app.id}`}
                        ariaLabel={`Delete ${app.company_name || 'Company'} — ${app.role_title || 'Target Role'}`}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
