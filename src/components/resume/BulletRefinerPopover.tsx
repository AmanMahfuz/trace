'use client';

import { useState } from 'react';

export interface RefinedBulletOption {
  rewritten_text: string;
  bolded_markdown: string;
  change_note: string;
}

type RefineMode = 'tighten' | 'action_impact' | 'jd_align';

export function BulletRefinerPopover({
  originalText,
  sectionType,
  techStackContext = [],
  targetJdKeywords = [],
  onApply,
}: {
  originalText: string;
  sectionType: 'summary' | 'experience' | 'project';
  techStackContext?: string[];
  targetJdKeywords?: string[];
  onApply: (newMarkdownText: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<RefineMode>('action_impact');
  const [options, setOptions] = useState<RefinedBulletOption[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRefinements = async (selectedMode: RefineMode) => {
    const cleanInput = originalText.replace(/\*\*/g, '').trim();
    if (cleanInput.length < 5) {
      setError('Write at least a few words first so Trace can refine without inventing facts.');
      return;
    }

    setMode(selectedMode);
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/resumes/refine-bullet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanInput,
          sectionType,
          mode: selectedMode,
          techStackContext,
          targetJdKeywords,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Refinement failed');

      setOptions(data.options ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to generate options');
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpen = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen && options.length === 0) {
      void fetchRefinements(mode);
    }
  };

  return (
    <div className="relative inline-block w-full">
      <button
        type="button"
        onClick={handleOpen}
        className="rounded-lg border border-border-subtle bg-surface-muted px-2.5 py-1 text-[11px] font-semibold text-brand-primary transition hover:bg-surface-canvas cursor-pointer"
      >
        {isOpen ? 'Close AI' : '✦ AI Refine'}
      </button>

      {isOpen && (
        <div className="mt-2 w-full rounded-2xl border border-border-subtle bg-surface-card p-3.5 shadow-lg">
          {/* Mode Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
            <div className="flex gap-1.5">
              {(
                [
                  ['action_impact', 'Action Verb'],
                  ['tighten', 'Tighten (<22w)'],
                  ['jd_align', 'JD Keywords'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => void fetchRefinements(key)}
                  disabled={isLoading}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    mode === key
                      ? 'bg-brand-primary text-white'
                      : 'bg-surface-muted text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-medium text-ink-secondary">
              Fact-locked • Zero invented metrics
            </span>
          </div>

          {error && (
            <p className="mt-2.5 rounded-lg bg-surface-muted px-3 py-2 text-xs text-status-danger">
              {error}
            </p>
          )}

          {isLoading ? (
            <div className="py-5 text-center text-xs text-ink-secondary">
              Generating factual variations...
            </div>
          ) : (
            <div className="mt-2.5 space-y-2">
              {options.map((opt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onApply(opt.bolded_markdown || opt.rewritten_text);
                    setIsOpen(false);
                  }}
                  className="block w-full rounded-xl border border-border-subtle bg-surface-canvas p-3 text-left transition hover:border-brand-primary cursor-pointer"
                >
                  <p className="text-xs leading-relaxed text-ink-primary">
                    <FormattedBoldText text={opt.bolded_markdown || opt.rewritten_text} />
                  </p>
                  <span className="mt-1 block text-[11px] font-medium text-status-verified">
                    ✓ {opt.change_note} — Click to replace
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Safely renders **keyword** markdown segments as <strong> without dangerouslySetInnerHTML.
 */
export function FormattedBoldText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={idx} className="font-semibold text-ink-primary">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}
