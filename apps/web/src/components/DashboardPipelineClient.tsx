'use client';

import Link from 'next/link';
import { useState } from 'react';

export interface PipelineAppRow {
  id: string;
  company_name: string | null;
  role_title: string | null;
  status: string | null;
  match_score: number | null;
}

const FILTERS = ['all', 'tailoring', 'applied', 'interviewing', 'rejected'] as const;

export function DashboardPipelineClient({ apps }: { apps: PipelineAppRow[] }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');

  const counts = {
    all: apps.length,
    tailoring: apps.filter((a) => (a.status || 'tailoring').toLowerCase() === 'tailoring').length,
    applied: apps.filter((a) => (a.status || '').toLowerCase() === 'applied').length,
    interviewing: apps.filter((a) => (a.status || '').toLowerCase() === 'interviewing').length,
    rejected: apps.filter((a) => (a.status || '').toLowerCase() === 'rejected').length,
  };

  const visibleApps =
    filter === 'all'
      ? apps
      : apps.filter((a) => (a.status || 'tailoring').toLowerCase() === filter);

  const statusBadge = (status: string | null) => {
    const s = (status || 'tailoring').toLowerCase();
    if (s === 'interviewing') return 'bg-success-container text-on-success-container';
    if (s === 'rejected') return 'bg-error-container text-on-error-container';
    if (s === 'applied') return 'bg-surface-desk text-on-surface-variant';
    return 'bg-primary-container text-on-primary-container';
  };

  return (
    <section
      id="pipeline"
      aria-label="Application Pipeline"
      className="lg:col-span-8 rounded-lg bg-surface border border-outline overflow-hidden flex flex-col"
    >
      {/* Filter Tabs Header */}
      <div className="px-space-4 border-b border-outline flex items-center justify-between gap-space-4 overflow-x-auto">
        <div className="flex items-center gap-space-5">
          {FILTERS.map((f) => {
            const isActive = filter === f;
            const label = f.charAt(0).toUpperCase() + f.slice(1);
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`py-space-3 border-b-2 font-label text-label-sm whitespace-nowrap transition-colors duration-state-change ${
                  isActive
                    ? 'border-primary text-on-surface font-semibold'
                    : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {label} ({counts[f]})
              </button>
            );
          })}
        </div>
        <Link
          href="/jobs/new"
          className="font-label text-label-sm text-primary hover:underline whitespace-nowrap shrink-0"
        >
          + New job
        </Link>
      </div>

      {visibleApps.length === 0 ? (
        <div className="p-space-8 text-center space-y-space-3">
          <p className="font-body text-body-md text-muted">
            {apps.length === 0
              ? 'No job applications yet. Start by pairing your resume with a job description.'
              : `No applications in "${filter}" status.`}
          </p>
          <Link
            href="/jobs/new"
            className="inline-flex items-center gap-1.5 h-9 px-space-4 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-obsidian transition-colors"
          >
            + New job
          </Link>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-outline bg-surface-subtle">
                <th className="py-2.5 px-space-4 font-label text-caption-xs text-muted uppercase tracking-wider">
                  Role &amp; Company
                </th>
                <th className="py-2.5 px-space-3 font-label text-caption-xs text-muted uppercase tracking-wider">
                  Match
                </th>
                <th className="py-2.5 px-space-3 font-label text-caption-xs text-muted uppercase tracking-wider">
                  Status
                </th>
                <th className="py-2.5 px-space-4 font-label text-caption-xs text-muted uppercase tracking-wider text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {visibleApps.map((app) => (
                <tr
                  key={app.id}
                  className="hover:bg-surface-subtle transition-colors duration-state-change"
                >
                  <td className="py-space-3 px-space-4">
                    <p className="font-title text-title-sm text-on-surface">
                      {app.role_title || 'Target Role'}
                    </p>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      {app.company_name || 'Target Company'}
                    </p>
                  </td>
                  <td className="py-space-3 px-space-3 font-mono text-mono-sm text-on-surface tabular-nums">
                    {typeof app.match_score === 'number' ? (
                      <strong className="text-success font-semibold">{app.match_score}%</strong>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="py-space-3 px-space-3">
                    <span
                      className={`inline-block px-space-2 py-0.5 rounded font-label text-caption-xs capitalize ${statusBadge(
                        app.status
                      )}`}
                    >
                      {app.status || 'tailoring'}
                    </span>
                  </td>
                  <td className="py-space-3 px-space-4 text-right">
                    <Link
                      href={`/prep/${app.id}`}
                      className="font-label text-label-sm text-primary hover:underline whitespace-nowrap"
                    >
                      Open Prep →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
