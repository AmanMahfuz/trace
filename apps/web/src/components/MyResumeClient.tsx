'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NewJobForm } from '@/components/NewJobForm';
import { TraceLogo } from '@/components/TraceLogo';
import { Select, TextInput } from '@/components/ui/FormControls';
import {
  DEFAULT_EXPERIENCED_SECTIONS_ORDER,
  DEFAULT_FRESHER_SECTIONS_ORDER,
  normalizeResume,
  type ResumeDocument,
} from '@/lib/schemas';
import {
  getSectionStatus,
  getStudioCompleteness,
  getTailoringReadiness,
  moveArrayItem,
  SECTION_DEFAULT_LABELS,
  toMatchCoreResume,
  type BuilderSectionKey,
} from './resume-builder/sectionHelpers';
import { checkResumeTruth } from '@trace/match-core';
import { ProfileEditor, SummaryEditor } from './resume-builder/ProfileSummaryEditors';
import { ExperienceEditor, ProjectsEditor } from './resume-builder/ExperienceProjectsEditors';
import { EducationEditor, SkillsEditor } from './resume-builder/EducationSkillsEditors';
import {
  AchievementsExtraEditor,
  CertificationsEditor,
} from './resume-builder/CertificationsExtraEditors';
import { ResumeCopilotDrawer } from './resume-builder/ResumeCopilotDrawer';
import {
  reorderResumeForTrack,
  reviewResumeWithoutJd,
  ROLE_TRACKS,
} from './resume-builder/resumeReview';
import { PracticeFromResumeButton } from './PracticeFromResumeButton';

interface ResumeRecord {
  id: string;
  title: string;
  content?: unknown;
  content_json?: unknown;
}

export function MyResumeClient({
  resume,
  isScratchStart = false,
}: {
  resume: ResumeRecord;
  isScratchStart?: boolean;
}) {
  const initialDoc = useMemo(
    () => normalizeResume(resume.content_json ?? resume.content ?? {}),
    [resume.content, resume.content_json]
  );

  const [title, setTitle] = useState(resume.title || 'Base Resume');
  const [history, setHistory] = useState<{
    doc: ResumeDocument;
    past: ResumeDocument[];
    future: ResumeDocument[];
  }>(() => ({ doc: initialDoc, past: [], future: [] }));
  const { doc, past, future } = history;

  const [activeSection, setActiveSection] = useState<BuilderSectionKey>('basics');
  const [renamingSection, setRenamingSection] = useState(false);
  const [dragSection, setDragSection] = useState<string | null>(null);

  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deletedUndo, setDeletedUndo] = useState<{ label: string; snapshot: ResumeDocument } | null>(
    null
  );

  const [previewTab, setPreviewTab] = useState<'pdf' | 'ats'>('pdf');
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfPageWarning, setPdfPageWarning] = useState<string | null>(null);
  const copilotEnabled = process.env.NEXT_PUBLIC_ENABLE_COPILOT !== 'false';
  const [jdModalOpen, setJdModalOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [jdMissingCard, setJdMissingCard] = useState(false);
  const [checklistDismissed, setChecklistDismissed] = useState(false);
  const [truthExpanded, setTruthExpanded] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [appliedTrack, setAppliedTrack] = useState<string | null>(null);

  const isFirstRender = useRef(true);
  const saveTimerRef = useRef<number | null>(null);
  const lastHistoryPushRef = useRef<number>(0);
  const jdButtonRef = useRef<HTMLButtonElement | null>(null);

  const commitDoc = useCallback((next: ResumeDocument) => {
    const now = Date.now();
    const shouldPush = now - lastHistoryPushRef.current > 800;
    lastHistoryPushRef.current = now;
    setHistory((h) => ({
      doc: next,
      past: shouldPush ? [...h.past.slice(-29), h.doc] : h.past,
      future: [],
    }));
    setSaveStatus((s) => (s === 'saving' ? s : 'saving'));
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const prev = h.past[h.past.length - 1];
      return {
        doc: prev,
        past: h.past.slice(0, -1),
        future: [h.doc, ...h.future.slice(0, 29)],
      };
    });
    setSaveStatus((s) => (s === 'saving' ? s : 'saving'));
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const [next, ...rest] = h.future;
      return {
        doc: next,
        past: [...h.past.slice(-29), h.doc],
        future: rest,
      };
    });
    setSaveStatus((s) => (s === 'saving' ? s : 'saving'));
  }, []);

  // Keyboard Undo/Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (past.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      } else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') {
        if (future.length > 0) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [future.length, handleRedo, handleUndo, past.length]);

  const persistToServer = useCallback(
    async (nextTitle: string, nextDoc: ResumeDocument) => {
      setSaveStatus('saving');
      setSaveError(null);
      try {
        const res = await fetch('/api/resumes/master', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resumeId: resume.id,
            title: nextTitle.trim() || 'Base Resume',
            content: nextDoc,
          }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setSaveError(data.error || 'Could not autosave changes.');
          setSaveStatus('error');
          return;
        }
        setSaveStatus('saved');
      } catch {
        setSaveError('Network error while autosaving.');
        setSaveStatus('error');
      }
    },
    [resume.id]
  );

  // Debounced autosave
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void persistToServer(title, doc);
    }, 850);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [doc, persistToServer, title]);

  // Real Live PDF Preview via fitResumeToPages
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const timer = window.setTimeout(() => {
      import('@trace/pdf')
        .then(({ fitResumeToPages }) => fitResumeToPages(doc, 1))
        .then((result) => {
          if (!active) return;
          const blob = new Blob([new Uint8Array(result.pdfBytes)], { type: 'application/pdf' });
          objectUrl = URL.createObjectURL(blob);
          setPdfUrl(objectUrl);

          if (result.overflow) {
            const sectionHint = result.overflowSection
              ? ` (overflow begins in "${result.overflowSection}")`
              : '';
            setPdfPageWarning(
              `Resume spans ${result.pageCount} pages even at ${result.preset.fontSize}pt (${result.preset.name})${sectionHint}. Trim older bullets or details to fit 1 page.`
            );
          } else {
            setPdfPageWarning(null);
          }
        })
        .catch(() => {
          if (active) setPdfUrl(null);
        });
    }, 700);

    return () => {
      active = false;
      window.clearTimeout(timer);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [doc]);

  const orderedSections = useMemo(() => {
    const baseKeys: BuilderSectionKey[] = [
      'basics',
      ...(doc.meta.sectionsOrder.filter(
        (k): k is BuilderSectionKey => k !== 'basics' && k in SECTION_DEFAULT_LABELS
      ) as BuilderSectionKey[]),
    ];
    for (const k of Object.keys(SECTION_DEFAULT_LABELS) as BuilderSectionKey[]) {
      if (!baseKeys.includes(k)) baseKeys.push(k);
    }
    return baseKeys;
  }, [doc.meta.sectionsOrder]);

  const activeInfo = getSectionStatus(doc, activeSection);
  const completeness = useMemo(() => getStudioCompleteness(doc), [doc]);
  const readiness = useMemo(() => getTailoringReadiness(doc), [doc]);
  const truthFlags = useMemo(() => {
    const flags = checkResumeTruth(toMatchCoreResume(doc));
    return flags.filter((f) => f.severity === 'critical' || f.severity === 'warning');
  }, [doc]);
  const reviewItems = useMemo(
    () => reviewResumeWithoutJd(doc, pdfPageWarning),
    [doc, pdfPageWarning]
  );
  const actionableReviewCount = reviewItems.filter((item) => item.severity !== 'tip').length;
  const isHidden = doc.meta.hiddenSections.includes(activeSection);
  const activeHeading =
    doc.meta.sectionTitles[activeSection]?.trim() || SECTION_DEFAULT_LABELS[activeSection];

  const handleOpenJdMatch = () => {
    if (!readiness.ready) {
      setJdMissingCard(true);
      return;
    }
    setJdMissingCard(false);
    setJdModalOpen(true);
    if (saveStatus !== 'saved') {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      void persistToServer(title, doc);
    }
  };

  const toggleHideSection = (key: BuilderSectionKey) => {
    if (key === 'basics') return;
    const hidden = doc.meta.hiddenSections.includes(key)
      ? doc.meta.hiddenSections.filter((s) => s !== key)
      : [...doc.meta.hiddenSections, key];
    commitDoc({ ...doc, meta: { ...doc.meta, hiddenSections: hidden } });
  };

  const reorderSection = (fromKey: string, toKey: string) => {
    if (fromKey === 'basics' || toKey === 'basics' || fromKey === toKey) return;
    const order: BuilderSectionKey[] = orderedSections.filter((k) => k !== 'basics');
    const fromIdx = order.indexOf(fromKey as BuilderSectionKey);
    const toIdx = order.indexOf(toKey as BuilderSectionKey);
    if (fromIdx < 0 || toIdx < 0) return;
    const nextOrder = ['basics', ...moveArrayItem(order, fromIdx, toIdx)];
    commitDoc({ ...doc, meta: { ...doc.meta, sectionsOrder: nextOrder } });
  };

  const atsRawText = useMemo(() => {
    const headerLines = [
      (doc.basics.name || 'CANDIDATE').toUpperCase(),
      doc.basics.title,
      [doc.basics.location, doc.basics.email, doc.basics.phone, ...doc.basics.links]
        .filter(Boolean)
        .join(' | '),
    ].filter(Boolean);

    const sectionBlocks: string[] = [];
    for (const key of orderedSections) {
      if (key === 'basics' || doc.meta.hiddenSections.includes(key)) continue;
      const heading = (doc.meta.sectionTitles[key]?.trim() || SECTION_DEFAULT_LABELS[key]).toUpperCase();

      if (key === 'summary' && doc.summary) {
        sectionBlocks.push(`\n${heading}\n${doc.summary}`);
      } else if (key === 'skills' && doc.skills.length) {
        sectionBlocks.push(`\n${heading}\n${doc.skills.join(', ')}`);
      } else if (key === 'experience' && doc.experience.length) {
        sectionBlocks.push(
          `\n${heading}\n${doc.experience
            .map(
              (e) =>
                `${[e.role, e.company, e.dates].filter(Boolean).join(' — ')}\n${e.bullets.map((b) => `• ${b}`).join('\n')}`
            )
            .join('\n\n')}`
        );
      } else if (key === 'projects' && doc.projects.length) {
        sectionBlocks.push(
          `\n${heading}\n${doc.projects
            .map((p) => {
              const header = `${p.name}${p.dates ? ` (${p.dates})` : ''}${p.tech.length ? ` | ${p.tech.join(', ')}` : ''}`;
              const lines = [header];
              if (p.description?.trim()) lines.push(p.description.trim());
              for (const b of p.bullets) lines.push(`• ${b}`);
              return lines.join('\n');
            })
            .join('\n\n')}`
        );
      } else if (key === 'education' && doc.education.length) {
        sectionBlocks.push(
          `\n${heading}\n${doc.education
            .map((ed) => {
              const scoreText =
                ed.hideScore || !ed.score
                  ? ''
                  : ed.scoreType
                    ? `${ed.scoreType}: ${ed.score}`
                    : ed.score;
              return [ed.degree, ed.branch, ed.institution, ed.dates, scoreText]
                .filter(Boolean)
                .join(' — ');
            })
            .join('\n')}`
        );
      } else if (key === 'certifications' && doc.certifications.length) {
        sectionBlocks.push(`\n${heading}\n${doc.certifications.map((c) => `• ${c}`).join('\n')}`);
      } else if (key === 'achievements' && doc.achievements.length) {
        sectionBlocks.push(`\n${heading}\n${doc.achievements.map((a) => `• ${a}`).join('\n')}`);
      }
    }

    return [...headerLines, ...sectionBlocks].join('\n');
  }, [doc, orderedSections]);

  return (
    <div className="min-h-screen w-full flex flex-col bg-surface-subtle text-on-surface font-body">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-surface border-b border-outline">
        <div className="max-w-[1440px] mx-auto px-space-4 sm:px-space-6 py-space-2 flex flex-wrap items-center justify-between gap-space-3">
          <div className="flex items-center gap-space-3 min-w-0">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 hover:opacity-80 transition-opacity shrink-0"
            >
              <TraceLogo size="sm" />
            </Link>
            <span className="text-outline-strong">/</span>
            <TextInput
              id="resume-title-input"
              name="resumeTitle"
              type="text"
              aria-label="Resume title"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setSaveStatus((s) => (s === 'saving' ? s : 'saving'));
              }}
              className="max-w-[180px]"
            />
            <span className="px-space-2 py-0.5 rounded-full bg-primary-container text-primary font-mono text-[10px] font-semibold shrink-0">
              BASE RESUME
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-mono-xs text-muted">
              <span
                className={`material-symbols-outlined text-[15px] ${saveStatus === 'saved'
                    ? 'text-success'
                    : saveStatus === 'error'
                      ? 'text-error'
                      : 'text-primary animate-spin'
                  }`}
                aria-hidden="true"
              >
                {saveStatus === 'saved' ? 'cloud_done' : saveStatus === 'error' ? 'error' : 'sync'}
              </span>
              <span>
                {saveStatus === 'saved'
                  ? 'Saved'
                  : saveStatus === 'error'
                    ? 'Save failed'
                    : 'Saving…'}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-space-2">
            <button
              type="button"
              aria-label="Undo"
              disabled={past.length === 0}
              onClick={handleUndo}
              className="h-8 w-8 rounded border border-outline bg-surface inline-flex items-center justify-center text-on-surface-variant hover:bg-surface-hover disabled:opacity-35"
            >
              <span className="material-symbols-outlined text-[17px]">undo</span>
            </button>
            <button
              type="button"
              aria-label="Redo"
              disabled={future.length === 0}
              onClick={handleRedo}
              className="h-8 w-8 rounded border border-outline bg-surface inline-flex items-center justify-center text-on-surface-variant hover:bg-surface-hover disabled:opacity-35"
            >
              <span className="material-symbols-outlined text-[17px]">redo</span>
            </button>
            <Link
              href="/onboarding?new=1"
              className="h-8 px-space-3 rounded-full border border-outline bg-surface hover:bg-surface-hover font-label text-label-sm text-obsidian inline-flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[15px]">upload_file</span>
              <span>Upload</span>
            </Link>
            {copilotEnabled && (
              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                className="h-8 px-space-3 rounded-full border border-outline bg-surface hover:bg-surface-hover font-label text-label-sm font-semibold text-obsidian inline-flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[15px] text-primary" aria-hidden="true">
                  auto_awesome
                </span>
                <span>Ask AI</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setReviewOpen((v) => !v)}
              aria-expanded={reviewOpen}
              className={`h-8 px-space-3 rounded-full border font-label text-label-sm font-semibold inline-flex items-center gap-1 transition-colors ${
                reviewOpen
                  ? 'border-primary bg-primary-container/50 text-primary'
                  : 'border-outline bg-surface text-obsidian hover:bg-surface-hover'
              }`}
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                {actionableReviewCount === 0 ? 'task_alt' : 'checklist'}
              </span>
              <span>
                {actionableReviewCount > 0 ? `Review (${actionableReviewCount})` : 'Review ✓'}
              </span>
            </button>
            <PracticeFromResumeButton
              resumes={[
                {
                  id: resume.id,
                  label: title || 'Base Resume',
                  defaultRole: doc.basics.title || 'Software Developer',
                },
              ]}
              defaultResumeId={resume.id}
              defaultRole={doc.basics.title || 'Software Developer'}
              label="Practice"
              variant="compact"
            />
            <button
              ref={jdButtonRef}
              type="button"
              onClick={() => void handleOpenJdMatch()}
              className="h-8 px-space-3 rounded-full border border-primary/40 bg-primary-container/50 text-primary hover:bg-primary-container font-label text-label-sm font-semibold inline-flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[15px]">fact_check</span>
              <span>JD Match</span>
            </button>
            <a
              href={`/api/resumes/${resume.id}/pdf`}
              target="_blank"
              rel="noreferrer"
              className="h-8 px-space-4 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>Download PDF</span>
            </a>
          </div>
        </div>

        {/* Horizontal Selectable Section Bar (All sections on one page) */}
        <nav
          aria-label="Resume sections"
          className="max-w-[1440px] mx-auto px-space-4 sm:px-space-6 py-space-2 border-t border-outline flex items-center gap-1.5 overflow-x-auto bg-surface-subtle"
        >
          {orderedSections.map((key) => {
            const { status } = getSectionStatus(doc, key);
            const selected = activeSection === key;
            const hidden = doc.meta.hiddenSections.includes(key);
            const label = doc.meta.sectionTitles[key]?.trim() || SECTION_DEFAULT_LABELS[key];
            return (
              <button
                key={key}
                type="button"
                draggable={key !== 'basics'}
                onDragStart={() => setDragSection(key)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragSection) reorderSection(dragSection, key);
                  setDragSection(null);
                }}
                onClick={() => {
                  setActiveSection(key);
                  setRenamingSection(false);
                }}
                className={`shrink-0 inline-flex items-center gap-1.5 px-space-3 py-1 rounded-full font-label text-label-sm border transition-colors ${selected
                    ? 'bg-obsidian text-on-obsidian border-obsidian'
                    : 'bg-surface text-on-surface-variant border-outline hover:border-outline-strong hover:text-obsidian'
                  } ${hidden ? 'opacity-55 line-through' : ''}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${status === 'done'
                      ? 'bg-success-dot'
                      : status === 'attention'
                        ? 'bg-warning'
                        : 'bg-outline-strong'
                    }`}
                />
                <span>{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setActiveSection('achievements')}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-primary hover:bg-primary-container/50 font-label text-label-sm"
          >
            <span>+ Custom section</span>
          </button>
        </nav>
      </header>

      {/* Main 50/50 Split Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-space-4 sm:px-space-6 py-space-5 grid grid-cols-1 lg:grid-cols-12 gap-space-5 items-start">
        {/* Left 50%: Active Section Editor */}
        <section className="lg:col-span-6 flex flex-col gap-space-4">
          {reviewOpen && (
            <div
              role="region"
              aria-label="Resume review without a job description"
              className="rounded-lg border border-outline bg-surface px-space-4 py-space-3 flex flex-col gap-3 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-[14px] font-semibold text-obsidian">
                    Resume Review (No JD needed)
                  </h2>
                  <p className="text-[11.5px] text-muted">
                    Deterministic checks across structure, bullets, dates, and truth flags.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close resume review"
                  onClick={() => setReviewOpen(false)}
                  className="text-muted hover:text-obsidian px-1 text-[16px] leading-none"
                >
                  ×
                </button>
              </div>

              {reviewItems.length === 0 ? (
                <p className="text-[12.5px] text-success font-medium">
                  Looks crisp! No structural issues or truth warnings detected.
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {reviewItems.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-md border border-outline bg-surface-subtle px-3 py-2 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-semibold uppercase ${
                              item.severity === 'high'
                                ? 'bg-error-container text-on-error-container'
                                : item.severity === 'medium'
                                  ? 'bg-warning-container text-on-warning-container'
                                  : 'bg-primary-container/60 text-primary'
                            }`}
                          >
                            {item.severity === 'high'
                              ? 'High'
                              : item.severity === 'medium'
                                ? 'Improve'
                                : 'Tip'}
                          </span>
                          <span className="text-[12.5px] font-semibold text-obsidian">
                            {item.title}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-on-surface-variant mt-0.5 leading-snug">
                          {item.detail}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveSection(item.section)}
                        className="shrink-0 text-[11.5px] font-semibold text-primary hover:underline whitespace-nowrap"
                      >
                        {item.ctaLabel} →
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="pt-2 border-t border-outline flex flex-col gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted font-semibold">
                  Focus order for a track (fact-locked, no words changed)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ROLE_TRACKS.map((track) => (
                    <button
                      key={track.key}
                      type="button"
                      onClick={() => {
                        commitDoc(reorderResumeForTrack(doc, track.key));
                        setAppliedTrack(track.label);
                      }}
                      className="px-2.5 py-1 rounded-full border border-outline bg-surface hover:border-primary/50 hover:bg-primary-container/25 text-[11.5px] font-medium text-obsidian transition-colors"
                    >
                      {track.label}
                    </button>
                  ))}
                </div>
                {appliedTrack && (
                  <p className="text-[11px] text-success">
                    Reordered existing items for {appliedTrack}. Use Undo anytime.
                  </p>
                )}
              </div>
            </div>
          )}

          {jdMissingCard && !readiness.ready && (
            <div
              role="alert"
              className="rounded-lg border border-warning/50 bg-warning-container/70 px-space-4 py-space-3 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[13px] font-semibold text-on-warning-container">
                  Add these essentials before matching a JD:
                </p>
                <button
                  type="button"
                  aria-label="Dismiss tailoring requirements"
                  onClick={() => setJdMissingCard(false)}
                  className="text-on-warning-container/70 hover:text-on-warning-container text-[16px] leading-none px-1"
                >
                  ×
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {readiness.missing.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setActiveSection(item.section)}
                    className="px-2.5 py-1 rounded-full bg-surface border border-warning/50 text-[12px] font-medium text-obsidian hover:bg-surface-hover"
                  >
                    + {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(isScratchStart || completeness.doneCount < completeness.totalCount) && !checklistDismissed && (
            <div
              role="region"
              aria-label="Starter resume checklist"
              className="rounded-lg border border-primary/30 bg-primary-container/35 px-space-4 py-space-3 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-space-3">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-[10.5px] uppercase tracking-wider text-primary font-semibold">
                    Starter Checklist · {completeness.doneCount} of {completeness.totalCount} done
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss starter checklist"
                  onClick={() => setChecklistDismissed(true)}
                  className="text-on-surface-variant hover:text-obsidian px-1 text-[16px] leading-none"
                >
                  ×
                </button>
              </div>
              <div className="h-1.5 w-full rounded-full bg-surface overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${Math.round((completeness.doneCount / completeness.totalCount) * 100)}%` }}
                />
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[12px] text-obsidian">
                {completeness.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setActiveSection(item.section)}
                      className="flex items-center gap-1.5 text-left hover:text-primary transition-colors"
                    >
                      <span className="font-mono text-primary">{item.done ? '[✓]' : '[ ]'}</span>
                      <span className={item.done ? 'line-through opacity-70' : ''}>{item.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {truthFlags.length > 0 && (
            <div className="rounded-lg border border-warning/40 bg-warning-container/40 px-space-4 py-space-2.5 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => setTruthExpanded((v) => !v)}
                className="flex items-center justify-between text-left text-[12.5px] font-semibold text-on-warning-container"
              >
                <span>
                  Truth check: {truthFlags.length} item{truthFlags.length === 1 ? '' : 's'} to verify (download never blocked)
                </span>
                <span className="font-mono text-[11px]">{truthExpanded ? 'Hide' : 'Show'}</span>
              </button>
              {truthExpanded && (
                <ul className="space-y-1 text-[12px] text-on-warning-container pt-1 border-t border-warning/30">
                  {truthFlags.slice(0, 6).map((f, i) => (
                    <li key={i}>
                      <span className="font-mono uppercase text-[10px] mr-1.5">[{f.severity}]</span>
                      {f.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {saveError && (
            <div className="rounded-lg border border-error/30 bg-error-container px-space-3 py-space-2 text-body-sm text-on-error-container">
              {saveError}
            </div>
          )}

          {deletedUndo && (
            <div className="rounded-lg border border-outline bg-obsidian text-on-obsidian px-space-4 py-2.5 flex items-center justify-between text-body-sm">
              <span>Deleted &ldquo;{deletedUndo.label}&rdquo;.</span>
              <button
                type="button"
                onClick={() => {
                  commitDoc(deletedUndo.snapshot);
                  setDeletedUndo(null);
                }}
                className="font-semibold text-primary-container hover:underline"
              >
                Undo
              </button>
            </div>
          )}

          <div className="rounded-xl border border-outline bg-surface p-space-5 flex flex-col gap-space-4">
            {/* Section Header Card Controls */}
            <div className="flex flex-wrap items-center justify-between gap-space-3 pb-space-3 border-b border-outline">
              <div className="flex items-center gap-space-2">
                {renamingSection && activeSection !== 'basics' ? (
                  <TextInput
                    id="resume-section-title-input"
                    name="sectionTitle"
                    type="text"
                    aria-label="Section title"
                    autoFocus
                    value={doc.meta.sectionTitles[activeSection] ?? SECTION_DEFAULT_LABELS[activeSection]}
                    onChange={(e) =>
                      commitDoc({
                        ...doc,
                        meta: {
                          ...doc.meta,
                          sectionTitles: {
                            ...doc.meta.sectionTitles,
                            [activeSection]: e.target.value,
                          },
                        },
                      })
                    }
                    onBlur={() => setRenamingSection(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setRenamingSection(false);
                    }}
                    className="w-48"
                  />
                ) : (
                  <h1 className="font-headline text-headline-md text-obsidian">{activeHeading}</h1>
                )}
                <span
                  className={`px-2 py-0.5 rounded-full font-label text-[11px] font-semibold ${activeInfo.status === 'done'
                      ? 'bg-success-container text-on-success-container'
                      : activeInfo.status === 'attention'
                        ? 'bg-warning-container text-on-warning-container'
                        : 'bg-surface-subtle text-muted border border-outline'
                    }`}
                >
                  {activeInfo.status === 'done'
                    ? 'Done'
                    : activeInfo.status === 'attention'
                      ? 'Needs attention'
                      : 'Empty'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeSection !== 'basics' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setRenamingSection((v) => !v)}
                      className="h-7 px-2.5 rounded border border-outline bg-surface text-caption-xs hover:bg-surface-hover"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleHideSection(activeSection)}
                      className="h-7 px-2.5 rounded border border-outline bg-surface text-caption-xs hover:bg-surface-hover"
                    >
                      {isHidden ? 'Show in PDF' : 'Hide in PDF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const order = orderedSections.filter((k) => k !== 'basics');
                        const idx = order.indexOf(activeSection);
                        if (idx > 0) reorderSection(activeSection, order[idx - 1]);
                      }}
                      className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs"
                      title="Move section earlier"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const order = orderedSections.filter((k) => k !== 'basics');
                        const idx = order.indexOf(activeSection);
                        if (idx >= 0 && idx < order.length - 1) {
                          reorderSection(activeSection, order[idx + 1]);
                        }
                      }}
                      className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs"
                      title="Move section later"
                    >
                      →
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Gentle Non-Blocking Warnings */}
            {activeInfo.warnings.length > 0 && (
              <div className="rounded-lg border border-warning/30 bg-warning-container/60 px-space-3 py-space-2 text-caption-xs text-on-warning-container flex flex-col gap-0.5">
                {activeInfo.warnings.map((w, i) => (
                  <span key={i}>• {w}</span>
                ))}
              </div>
            )}

            {/* Active Section Body */}
            {activeSection === 'basics' && <ProfileEditor doc={doc} onChange={commitDoc} />}
            {activeSection === 'summary' && <SummaryEditor doc={doc} onChange={commitDoc} />}
            {activeSection === 'experience' && (
              <ExperienceEditor
                doc={doc}
                onChange={commitDoc}
                onDeleteItem={(label, prev) => setDeletedUndo({ label, snapshot: prev })}
              />
            )}
            {activeSection === 'projects' && (
              <ProjectsEditor
                doc={doc}
                isScratchStart={isScratchStart}
                onChange={commitDoc}
                onDeleteItem={(label, prev) => setDeletedUndo({ label, snapshot: prev })}
              />
            )}
            {activeSection === 'education' && (
              <EducationEditor
                doc={doc}
                onChange={commitDoc}
                onDeleteItem={(label, prev) => setDeletedUndo({ label, snapshot: prev })}
              />
            )}
            {activeSection === 'skills' && <SkillsEditor doc={doc} onChange={commitDoc} />}
            {activeSection === 'certifications' && (
              <CertificationsEditor
                doc={doc}
                onChange={commitDoc}
                onDeleteItem={(label, prev) => setDeletedUndo({ label, snapshot: prev })}
              />
            )}
            {activeSection === 'achievements' && (
              <AchievementsExtraEditor
                doc={doc}
                onChange={commitDoc}
                onDeleteItem={(label, prev) => setDeletedUndo({ label, snapshot: prev })}
              />
            )}
          </div>
        </section>

        {/* Right 50%: Live Real PDF Preview + Layout Controls */}
        <section className="lg:col-span-6 lg:sticky lg:top-[108px] flex flex-col gap-space-3">
          <div className="rounded-lg border border-outline bg-surface px-space-3 py-space-2 flex flex-wrap items-center justify-between gap-space-2">
            <div className="inline-flex rounded bg-surface-subtle border border-outline p-0.5 gap-1">
              <button
                type="button"
                onClick={() => setPreviewTab('pdf')}
                className={`px-2.5 py-1 rounded text-caption-xs font-semibold ${previewTab === 'pdf' ? 'bg-surface text-obsidian shadow-sm' : 'text-muted'
                  }`}
              >
                Live A4 PDF
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('ats')}
                className={`px-2.5 py-1 rounded text-caption-xs font-semibold ${previewTab === 'ats' ? 'bg-surface text-obsidian shadow-sm' : 'text-muted'
                  }`}
              >
                ATS Raw Text
              </button>
            </div>

            {/* Safe Layout Controls */}
            <div className="flex flex-wrap items-center gap-space-2 text-caption-xs">
              <label className="inline-flex items-center gap-1.5">
                <span className="text-muted">Font</span>
                <Select
                  id="resume-layout-font"
                  name="resumeFontSize"
                  value={doc.meta.layout.fontSize}
                  onChange={(e) =>
                    commitDoc({
                      ...doc,
                      meta: {
                        ...doc.meta,
                        layout: { ...doc.meta.layout, fontSize: Number(e.target.value) },
                      },
                    })
                  }
                  containerClassName="w-[100px]"
                >
                  <option value={10}>10pt</option>
                  <option value={10.5}>10.5pt</option>
                  <option value={11}>11pt</option>
                  <option value={11.5}>11.5pt</option>
                </Select>
              </label>

              <label className="inline-flex items-center gap-1.5">
                <span className="text-muted">Spacing</span>
                <Select
                  id="resume-layout-spacing"
                  name="resumeLineHeight"
                  value={doc.meta.layout.lineHeight}
                  onChange={(e) =>
                    commitDoc({
                      ...doc,
                      meta: {
                        ...doc.meta,
                        layout: { ...doc.meta.layout, lineHeight: Number(e.target.value) },
                      },
                    })
                  }
                  containerClassName="w-[125px]"
                >
                  <option value={1.2}>Compact</option>
                  <option value={1.35}>Standard</option>
                  <option value={1.45}>Relaxed</option>
                </Select>
              </label>

              <label className="inline-flex items-center gap-1.5">
                <span className="text-muted">Margins</span>
                <Select
                  id="resume-layout-margin"
                  name="resumeMargin"
                  value={doc.meta.layout.margin}
                  onChange={(e) =>
                    commitDoc({
                      ...doc,
                      meta: {
                        ...doc.meta,
                        layout: { ...doc.meta.layout, margin: Number(e.target.value) },
                      },
                    })
                  }
                  containerClassName="w-[115px]"
                >
                  <option value={36}>0.50 in</option>
                  <option value={40}>0.55 in</option>
                  <option value={54}>0.75 in</option>
                </Select>
              </label>

              <button
                type="button"
                onClick={() => {
                  const preset =
                    doc.experience.length > 0
                      ? [...DEFAULT_EXPERIENCED_SECTIONS_ORDER]
                      : [...DEFAULT_FRESHER_SECTIONS_ORDER];
                  commitDoc({ ...doc, meta: { ...doc.meta, sectionsOrder: preset } });
                }}
                className="h-7 px-2 rounded border border-outline text-caption-xs hover:bg-surface-hover"
              >
                Reset order
              </button>
            </div>
          </div>

          {pdfPageWarning && (
            <div className="rounded-lg border border-warning/30 bg-warning-container/70 px-space-3 py-space-2 text-caption-xs text-on-warning-container">
              {pdfPageWarning}
            </div>
          )}

          {previewTab === 'pdf' ? (
            <div className="rounded-xl border border-outline bg-surface-desk overflow-hidden h-[760px] shadow-paper">
              {pdfUrl ? (
                <iframe
                  title="Live Resume PDF Preview"
                  src={`${pdfUrl}#toolbar=0&navpanes=0`}
                  className="w-full h-full border-0"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-body-sm text-muted">
                  Rendering live A4 PDF…
                </div>
              )}
            </div>
          ) : (
            <pre className="rounded-xl bg-obsidian text-on-obsidian p-space-5 font-mono text-mono-xs leading-relaxed whitespace-pre-wrap h-[760px] overflow-y-auto shadow-paper">
              {atsRawText}
            </pre>
          )}
        </section>
      </main>

      {copilotEnabled && (
        <ResumeCopilotDrawer
          open={copilotOpen}
          onClose={() => setCopilotOpen(false)}
          doc={doc}
          onApplyDoc={commitDoc}
          onUndo={handleUndo}
          onJumpSection={setActiveSection}
        />
      )}

      {jdModalOpen && (
        <div className="fixed inset-0 z-50">
          <NewJobForm
            savedResumes={[{ id: resume.id, label: title, isMaster: true }]}
            initialResumeId={resume.id}
            onClose={() => {
              setJdModalOpen(false);
              requestAnimationFrame(() => {
                jdButtonRef.current?.focus();
              });
            }}
          />
        </div>
      )}
    </div>
  );
}
