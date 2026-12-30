'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { NewJobForm, type SavedResumeOption } from '@/components/NewJobForm';
import { DeleteEntityButton } from '@/components/DeleteEntityButton';
import { RejectionAutopsyModal } from '@/components/RejectionAutopsyModal';
import { Select, TextInput } from '@/components/ui/FormControls';

export interface JobRowItem {
  id: string;
  roleTitle: string;
  companyName: string;
  status: string;
  baseScore: number;
  tailoredScore: number;
  hasAutopsy?: boolean;
  createdAt: string;
}

const STATUS_TABS = ['All', 'Saved', 'Applied', 'Interview', 'Offer', 'Rejected'] as const;

const STATUS_PILL_CLASS: Record<(typeof STATUS_TABS)[number], string> = {
  All: 'bg-[#EBEFED] text-[#3E4947]',
  Saved: 'bg-[#EBEFED] text-[#3E4947]',
  Applied: 'bg-[#E8F3F0] text-[#003733]',
  Interview: 'bg-[#CCFBF1] text-[#115E59]',
  Offer: 'bg-[#D1FAE5] text-[#065F46]',
  Rejected: 'bg-[#FFE4E6] text-[#9F1239]',
};

function normalizeStatus(raw: string): (typeof STATUS_TABS)[number] {
  const s = raw.toLowerCase();
  if (s.includes('interview')) return 'Interview';
  if (s.includes('applied')) return 'Applied';
  if (s.includes('offer')) return 'Offer';
  if (s.includes('reject')) return 'Rejected';
  return 'Saved';
}

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
    }).format(new Date(iso));
  } catch {
    return 'Recent';
  }
}

export function JobsListClient({
  jobs,
  savedResumes = [],
}: {
  jobs: JobRowItem[];
  savedResumes?: SavedResumeOption[];
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<(typeof STATUS_TABS)[number]>('All');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'coverage'>('recent');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [autopsyJob, setAutopsyJob] = useState<JobRowItem | null>(null);
  const [savedAutopsyIds, setSavedAutopsyIds] = useState<Record<string, boolean>>({});

  const effectiveJobs = useMemo(
    () => jobs.map((j) => (statusOverrides[j.id] ? { ...j, status: statusOverrides[j.id]! } : j)),
    [jobs, statusOverrides]
  );

  const handleStatusChange = async (jobId: string, nextStatus: string) => {
    const prev = statusOverrides[jobId];
    setStatusError(null);
    setStatusOverrides((curr) => ({ ...curr, [jobId]: nextStatus }));
    setUpdatingId(jobId);
    try {
      const res = await fetch(`/api/applications/${jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus.toLowerCase() }),
      });
      if (!res.ok) {
        setStatusOverrides((curr) => {
          const copy = { ...curr };
          if (prev) copy[jobId] = prev;
          else delete copy[jobId];
          return copy;
        });
        setStatusError('Could not update job status. Please try again.');
        return;
      }
      router.refresh();
    } catch {
      setStatusOverrides((curr) => {
        const copy = { ...curr };
        if (prev) copy[jobId] = prev;
        else delete copy[jobId];
        return copy;
      });
      setStatusError('Network error while updating job status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const counts = useMemo(() => {
    const map: Record<(typeof STATUS_TABS)[number], number> = {
      All: effectiveJobs.length,
      Saved: 0,
      Applied: 0,
      Interview: 0,
      Offer: 0,
      Rejected: 0,
    };
    for (const job of effectiveJobs) {
      map[normalizeStatus(job.status)] += 1;
    }
    return map;
  }, [effectiveJobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = effectiveJobs.filter((job) => {
      if (activeTab !== 'All' && normalizeStatus(job.status) !== activeTab) {
        return false;
      }
      if (
        q &&
        !job.roleTitle.toLowerCase().includes(q) &&
        !job.companyName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'coverage') {
      return [...list].sort((a, b) => b.tailoredScore - a.tailoredScore);
    }
    return list;
  }, [effectiveJobs, activeTab, search, sortBy]);

  return (
    <div className="flex flex-col gap-5">
      {/* Filter Tabs & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="tablist" aria-label="Job status filter" className="flex flex-wrap items-center gap-1.5">
          {STATUS_TABS.map((tab) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab)}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-[#E8F3F0] text-[#003733] border border-[#005C55]'
                    : 'bg-white border border-[#BDC9C6] text-[#3E4947] hover:text-[#181C1C]'
                }`}
              >
                {tab} ({counts[tab]})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-[12px]">
          <TextInput
            id="jobs-search"
            name="jobsSearch"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search role or company"
            containerClassName="w-full sm:w-[240px]"
            leftIcon={
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                search
              </span>
            }
          />
          <Select
            id="jobs-sort"
            name="jobsSort"
            aria-label="Sort jobs"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'coverage')}
            containerClassName="w-full sm:w-[200px]"
          >
            <option value="recent">Sort: Recent</option>
            <option value="coverage">Sort: Highest coverage</option>
          </Select>
        </div>
      </div>

      {statusError && (
        <div
          role="alert"
          className="rounded-lg border border-[#FECDD3] bg-[#FFE4E6] px-3.5 py-2 text-[13px] text-[#9F1239]"
        >
          {statusError}
        </div>
      )}

      {/* Jobs Table */}
      <section className="rounded-xl bg-white border border-[#BDC9C6] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center flex flex-col items-center gap-2">
            <p className="text-[14px] font-medium text-[#181C1C]">No jobs match your filter</p>
            <p className="text-[13px] text-[#3E4947]">
              Add a job description to see keyword coverage and tailored suggestions.
            </p>
            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#005C55] text-white text-[13px] font-medium hover:bg-[#0F766E]"
            >
              Add a job
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EBEFED] bg-[#F1F4F3] text-[11px] font-medium uppercase tracking-wider text-[#3E4947]">
                  <th className="py-3 px-4">Role &amp; Company</th>
                  <th className="py-3 px-4">Keyword coverage</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Added</th>
                  <th className="py-3 px-4 text-right">Next action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBEFED] text-[13px]">
                {filtered.map((job) => {
                  const statusLabel = normalizeStatus(job.status);
                  const isStrong = job.tailoredScore >= 70;
                  const jobHasAutopsy = Boolean(job.hasAutopsy || savedAutopsyIds[job.id]);
                  return (
                    <tr key={job.id} className="hover:bg-[#F7FAF8] transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-[#181C1C]">{job.roleTitle}</p>
                        <p className="text-[12px] text-[#3E4947]">{job.companyName}</p>
                      </td>
                      <td
                        className={`py-3.5 px-4 font-mono text-[12px] tabular-nums whitespace-nowrap ${
                          isStrong ? 'text-[#0F766E]' : 'text-[#78350F]'
                        }`}
                      >
                        {job.tailoredScore > job.baseScore
                          ? `${job.baseScore}% → ${job.tailoredScore}%`
                          : `${job.tailoredScore}%`}
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          id={`job-status-${job.id}`}
                          name={`jobStatus_${job.id}`}
                          aria-label={`Status for ${job.roleTitle} at ${job.companyName}`}
                          value={statusLabel}
                          disabled={updatingId === job.id}
                          onChange={(e) => void handleStatusChange(job.id, e.target.value)}
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border border-transparent focus:outline-none focus:ring-2 focus:ring-[#005C55]/25 cursor-pointer ${STATUS_PILL_CLASS[statusLabel]}`}
                        >
                          <option value="Saved">Saved</option>
                          <option value="Applied">Applied</option>
                          <option value="Interview">Interview</option>
                          <option value="Offer">Offer</option>
                          <option value="Rejected">Rejected</option>
                        </select>
                      </td>
                      <td className="py-3.5 px-4 text-[#3E4947] tabular-nums whitespace-nowrap">
                        {formatShortDate(job.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/prep/${job.id}`}
                            className="inline-flex items-center px-3 py-1 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium whitespace-nowrap transition-colors"
                          >
                            Review match
                          </Link>
                          <Link
                            href={`/arena/${job.id}/setup`}
                            className="inline-flex items-center px-3 py-1 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] hover:bg-[#F1F4F3] text-[12px] font-medium whitespace-nowrap transition-colors"
                          >
                            Practise
                          </Link>
                          {statusLabel === 'Rejected' && (
                            <button
                              type="button"
                              onClick={() => setAutopsyJob(job)}
                              className="inline-flex items-center px-3 py-1 rounded-lg border border-[#FECDD3] bg-[#FFE4E6] text-[#9F1239] hover:bg-[#FECDD3] text-[12px] font-medium whitespace-nowrap transition-colors"
                            >
                              {jobHasAutopsy ? 'View autopsy' : 'Autopsy'}
                            </button>
                          )}
                          <DeleteEntityButton
                            endpoint={`/api/applications/${job.id}`}
                            ariaLabel={`Delete ${job.roleTitle} at ${job.companyName}`}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {addModalOpen && (
        <NewJobForm
          savedResumes={savedResumes}
          onClose={() => setAddModalOpen(false)}
        />
      )}

      {autopsyJob && (
        <RejectionAutopsyModal
          open={Boolean(autopsyJob)}
          applicationId={autopsyJob.id}
          roleTitle={autopsyJob.roleTitle}
          companyName={autopsyJob.companyName}
          onClose={() => setAutopsyJob(null)}
          onAutopsySaved={() => {
            setSavedAutopsyIds((curr) => ({ ...curr, [autopsyJob.id]: true }));
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
