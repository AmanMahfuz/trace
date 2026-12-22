'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NewJobForm } from '@/components/NewJobForm';
import { TraceLogo } from '@/components/TraceLogo';
import { fitResumeToPages } from '@trace/pdf';
import { Select, TextInput } from '@/components/ui/FormControls';
import {
  DEFAULT_EXPERIENCED_SECTIONS_ORDER,
  DEFAULT_FRESHER_SECTIONS_ORDER,
  normalizeResume,
  type ResumeDocument,
} from '@/lib/schemas';
import {
  getSectionStatus,
  moveArrayItem,
  SECTION_DEFAULT_LABELS,
  type BuilderSectionKey,
} from './resume-builder/sectionHelpers';
import { ProfileEditor, SummaryEditor } from './resume-builder/ProfileSummaryEditors';
import { ExperienceEditor, ProjectsEditor } from './resume-builder/ExperienceProjectsEditors';
import { EducationEditor, SkillsEditor } from './resume-builder/EducationSkillsEditors';
import {
  AchievementsExtraEditor,
  CertificationsEditor,
} from './resume-builder/CertificationsExtraEditors';

interface ResumeRecord {
  id: string;
  title: string;
  content?: unknown;
  content_json?: unknown;
}

export function MyResumeClient({ resume }: { resume: ResumeRecord }) {
  const initialDoc = useMemo(
    () => normalizeResume(resume.content_json ?? resume.content ?? {}),
    [resume.content, resume.content_json]
  );

  const [title, setTitle] = useState(resume.title || 'Base Resume');
  const [doc, setDoc] = useState<ResumeDocument>(initialDoc);
  const [past, setPast] = useState<ResumeDocument[]>([]);
  const [future, setFuture] = useState<ResumeDocument[]>([]);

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
  const [jdModalOpen, setJdModalOpen] = useState(false);

  const isFirstRender = useRef(true);
  const saveTimerRef = useRef<number | null>(null);
  const jdButtonRef = useRef<HTMLButtonElement | null>(null);

  const commitDoc = useCallback((next: ResumeDocument) => {
    setPast((prev) => [...prev.slice(-29), doc]);
    setFuture([]);
    setDoc(next);
  }, [doc]);

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [doc, ...f.slice(0, 29)]);
    setDoc(prev);
  }, [doc, past]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const [next, ...rest] = future;
    setFuture(rest);
    setPast((p) => [...p.slice(-29), doc]);
    setDoc(next);
  }, [doc, future]);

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
    setSaveStatus('saving');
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
      fitResumeToPages(doc, 1)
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
    }, 350);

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
  const isHidden = doc.meta.hiddenSections.includes(activeSection);
  const activeHeading =
    doc.meta.sectionTitles[activeSection]?.trim() || SECTION_DEFAULT_LABELS[activeSection];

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
    const lines = [
      (doc.basics.name || 'CANDIDATE').toUpperCase(),
      doc.basics.title,
      [doc.basics.location, doc.basics.email, doc.basics.phone, ...doc.basics.links]
        .filter(Boolean)
        .join(' | '),
      doc.summary ? `\nSUMMARY\n${doc.summary}` : '',
      doc.skills.length ? `\nSKILLS\n${doc.skills.join(', ')}` : '',
      doc.experience.length
        ? `\nEXPERIENCE\n${doc.experience
          .map(
            (e) =>
              `${[e.role, e.company, e.dates].filter(Boolean).join(' — ')}\n${e.bullets.map((b) => `• ${b}`).join('\n')}`
          )
          .join('\n\n')}`
        : '',
      doc.projects.length
        ? `\nPROJECTS\n${doc.projects
          .map(
            (p) =>
              `${p.name}${p.dates ? ` (${p.dates})` : ''}\n${p.bullets.map((b) => `• ${b}`).join('\n')}`
          )
          .join('\n\n')}`
        : '',
      doc.education.length
        ? `\nEDUCATION\n${doc.education
          .map((ed) =>
            [ed.degree, ed.branch, ed.institution, ed.dates, ed.hideScore ? '' : ed.score]
              .filter(Boolean)
              .join(' — ')
          )
          .join('\n')}`
        : '',
      doc.certifications.length
        ? `\nCERTIFICATIONS\n${doc.certifications.map((c) => `• ${c}`).join('\n')}`
        : '',
      doc.achievements.length
        ? `\nACHIEVEMENTS\n${doc.achievements.map((a) => `• ${a}`).join('\n')}`
        : '',
    ];
    return lines.filter(Boolean).join('\n');
  }, [doc]);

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
              type="text"
              aria-label="Resume title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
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
            <button
              ref={jdButtonRef}
              type="button"
              onClick={() => setJdModalOpen(true)}
              className="h-8 px-space-3 rounded-full border border-primary/40 bg-primary-container/50 text-primary hover:bg-primary-container font-label text-label-sm font-semibold inline-flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[15px]">fact_check</span>
              <span>JD Match</span>
            </button>
            <a
              href={`/api/resumes/${resume.id}/pdf`}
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
