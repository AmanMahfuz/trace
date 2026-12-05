'use client';

import { useState } from 'react';
import Link from 'next/link';
import { TraceA4PdfDocument } from '@/components/resume/TraceA4PdfDocument';

export interface MasterResumeItem {
  id: string;
  sourceTable: 'canonical_profiles' | 'resumes';
  title: string;
  isActive: boolean;
  atsScore: number;
  warnings: string[];
  skillCount: number;
  projectCount: number;
  updatedAt: string;
  resumeData: Record<string, unknown>;
}

export function MasterResumesClient({
  initialItems,
}: {
  initialItems: MasterResumeItem[];
}) {
  const [items, setItems] = useState<MasterResumeItem[]>(initialItems);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSetActive = async (target: MasterResumeItem) => {
    setUpdatingId(target.id);
    setError(null);

    try {
      const res = await fetch('/api/resumes/set-active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: target.id,
          sourceTable: target.sourceTable,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to set active master');

      setItems((prev) =>
        prev.map((item) =>
          item.sourceTable === target.sourceTable
            ? { ...item, isActive: item.id === target.id }
            : item
        )
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update active master');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleInstantPdfDownload = async (item: MasterResumeItem) => {
    setDownloadingId(item.id);
    setError(null);

    try {
      const { pdf } = await import('@react-pdf/renderer');
      const fullName =
        typeof item.resumeData.full_name === 'string' && item.resumeData.full_name.trim()
          ? item.resumeData.full_name.trim().replace(/\s+/g, '_')
          : item.title.trim().replace(/\s+/g, '_');

      const blob = await pdf(
        <TraceA4PdfDocument data={item.resumeData} />
      ).toBlob();

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${fullName}_Resume.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'PDF generation failed');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink-primary">
            Master Resumes
          </h1>
          <p className="mt-0.5 text-xs text-ink-secondary">
            Your immutable canonical profiles and ATS-clean A4 drafts used for JD auto-matching.
          </p>
        </div>

        <Link
          href="/resumes/new"
          className="rounded-xl bg-brand-primary px-4 py-2 text-xs font-semibold text-white transition hover:opacity-95"
        >
          + Build From Scratch
        </Link>
      </header>

      {error && (
        <p className="rounded-xl border border-border-subtle bg-surface-muted px-4 py-2.5 text-xs font-medium text-status-danger">
          {error}
        </p>
      )}

      {/* Empty State */}
      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-subtle bg-surface-card p-10 text-center">
          <h2 className="text-base font-bold text-ink-primary">No saved resumes yet</h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">
            Build a single-column A4 resume from scratch in Resume Studio or upload a PDF when analyzing a new job.
          </p>
          <Link
            href="/resumes/new"
            className="mt-5 inline-block rounded-xl bg-brand-primary px-5 py-2.5 text-xs font-semibold text-white"
          >
            Open Resume Studio →
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {items.map((item) => {
            const scoreBadgeStyle =
              item.atsScore >= 85
                ? 'text-status-verified'
                : item.atsScore >= 70
                  ? 'text-status-warning'
                  : 'text-status-danger';

            return (
              <article
                key={`${item.sourceTable}-${item.id}`}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-border-subtle bg-surface-card p-5 sm:flex-row sm:items-center"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-ink-primary">{item.title}</h2>
                    <span className="rounded-md bg-surface-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-secondary uppercase">
                      {item.sourceTable === 'canonical_profiles'
                        ? 'Canonical Truth'
                        : 'Studio Draft'}
                    </span>
                    {item.isActive && (
                      <span className="rounded-md bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-status-verified">
                        ✓ Active Master
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-ink-secondary">
                    <span className={`font-semibold ${scoreBadgeStyle}`}>
                      ATS Hygiene: {item.atsScore}/100
                    </span>
                    <span>•</span>
                    <span>{item.skillCount} skills</span>
                    <span>•</span>
                    <span>{item.projectCount} projects</span>
                    <span>•</span>
                    <span>
                      Updated {new Date(item.updatedAt).toLocaleDateString('en-IN')}
                    </span>
                  </div>

                  {item.warnings.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.warnings.map((w) => (
                        <span
                          key={w}
                          className="rounded-md border border-border-subtle bg-surface-canvas px-2 py-0.5 text-[11px] text-ink-secondary"
                        >
                          {w}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Card Actions */}
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {!item.isActive && (
                    <button
                      type="button"
                      disabled={updatingId === item.id}
                      onClick={() => void handleSetActive(item)}
                      className="rounded-xl border border-border-subtle bg-surface-canvas px-3 py-2 text-xs font-medium text-ink-secondary hover:text-ink-primary disabled:opacity-50"
                    >
                      {updatingId === item.id ? 'Setting...' : 'Set Active Master'}
                    </button>
                  )}

                  <Link
                    href={`/resumes/${item.id}?source=${item.sourceTable}`}
                    className="rounded-xl border border-border-subtle bg-surface-canvas px-3.5 py-2 text-xs font-semibold text-ink-primary hover:bg-surface-muted"
                  >
                    Edit in Studio
                  </Link>

                  <button
                    type="button"
                    disabled={downloadingId === item.id}
                    onClick={() => void handleInstantPdfDownload(item)}
                    className="rounded-xl bg-brand-primary px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {downloadingId === item.id ? 'Rendering PDF...' : 'Download A4 PDF'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
