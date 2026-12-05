'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ResumeTree } from '@trace/engine';
import { buildAtsDiagnosticCards, runAtsResumeLint } from '@/lib/ats/resumeLint';
import { A4ResumePreview } from './A4ResumePreview';
import { BulletRefinerPopover } from '@/components/resume/BulletRefinerPopover';
import { TraceA4PdfDocument } from '@/components/resume/TraceA4PdfDocument';

type SectionKey = 'profile' | 'contact' | 'education' | 'projects' | 'experience' | 'skills';

const SECTIONS: Array<{ key: SectionKey; label: string; required?: boolean }> = [
  { key: 'profile', label: '1. Role & Summary' },
  { key: 'contact', label: '2. Contact & Links', required: true },
  { key: 'education', label: '3. Education & CGPA', required: true },
  { key: 'projects', label: '4. Projects' },
  { key: 'experience', label: '5. Internships & Experience' },
  { key: 'skills', label: '6. Technical Skills & Certifications', required: true },
];

export const EMPTY_RESUME_TREE: ResumeTree = {
  contact: {
    name: '',
    email: '',
    phone: '',
    location: '',
    github: '',
    linkedin: '',
  },
  summary: '',
  sectionsOrder: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
  education: [],
  experience: [],
  projects: [],
  skills: [],
  certifications: [],
};

const FRESHER_PRESETS: Array<{ id: string; label: string; title: string; tree: ResumeTree }> = [
  {
    id: 'it-fresher',
    label: 'IT & Software Fresher',
    title: 'Software Engineer (Fresher)',
    tree: {
      ...EMPTY_RESUME_TREE,
      summary:
        'Final-year CS/MCA student specializing in TypeScript, Next.js, and PostgreSQL. Built and deployed full-stack web apps with deterministic ATS and AI tooling.',
      skills: ['TypeScript', 'Python', 'Next.js', 'React', 'PostgreSQL', 'Supabase', 'Git', 'Docker'],
      projects: [
        {
          id: 'proj-preset-1',
          name: 'Trace — ATS Resume & Interview Prep',
          tech: ['Next.js', 'TypeScript', 'PostgreSQL'],
          link: 'https://github.com/username/trace',
          bullets: [
            {
              id: 'pb-1',
              text: 'Built a single-column ATS resume parser and deterministic gap scorer in TypeScript and PostgreSQL.',
            },
          ],
        },
      ],
      education: [
        {
          id: 'edu-preset-1',
          school: 'Your College / University',
          degree: 'B.Tech / MCA in Computer Science',
          year: '2026',
          gpa: '8.5 / 10',
        },
      ],
    },
  },
  {
    id: 'mgmt-fresher',
    label: 'Management & Ops Fresher',
    title: 'Business / Product Analyst (Fresher)',
    tree: {
      ...EMPTY_RESUME_TREE,
      summary:
        'Final-year management graduate focused on product analytics, SQL reporting, and cross-functional operations.',
      skills: ['SQL', 'Excel', 'Tableau', 'Product Analytics', 'Figma', 'Jira'],
      projects: [
        {
          id: 'proj-preset-2',
          name: 'Campus Funnel Conversion Audit',
          tech: ['SQL', 'Excel', 'Tableau'],
          bullets: [
            {
              id: 'pb-2',
              text: 'Analyzed 1,200+ student placement records in SQL and Tableau to identify top interview drop-off stages.',
            },
          ],
        },
      ],
      education: [
        {
          id: 'edu-preset-2',
          school: 'Your Business School / University',
          degree: 'BBA / MBA in Operations & Analytics',
          year: '2026',
          gpa: '8.2 / 10',
        },
      ],
    },
  },
];

export function ResumeStudio({
  initialTree = EMPTY_RESUME_TREE,
  initialTitle = 'Fresher Master Resume',
  resumeId,
}: {
  initialTree?: ResumeTree;
  initialTitle?: string;
  resumeId?: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [tree, setTree] = useState<ResumeTree>(initialTree);
  const [openSection, setOpenSection] = useState<SectionKey>(resumeId ? 'projects' : 'contact');
  const [activeTab, setActiveTab] = useState<'edit' | 'versions'>('edit');
  const [previewMode, setPreviewMode] = useState<'visual' | 'raw'>('visual');
  const [isSaving, setIsSaving] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [skillInput, setSkillInput] = useState('');
  const [certInput, setCertInput] = useState('');

  const lintIssues = useMemo(
    () =>
      runAtsResumeLint({
        github: tree.contact.github,
        summary: tree.summary,
        skills: tree.skills,
        experiences: tree.experience.map((e) => ({
          company: e.company,
          role: e.title,
          startDate: e.startDate,
          endDate: e.endDate,
          bullets: e.bullets.map((b) => b.text),
        })),
        projects: tree.projects.map((p) => ({
          title: p.name,
          tech: p.tech.join(', '),
          description: p.bullets.map((b) => b.text).join(' '),
          link: p.link,
        })),
      }),
    [tree]
  );

  const diagnosticCards = useMemo(() => {
    const allBullets = [
      ...tree.experience.flatMap((e) => e.bullets.map((b) => b.text)),
      ...tree.projects.flatMap((p) => p.bullets.map((b) => b.text)),
    ].filter(Boolean);

    return buildAtsDiagnosticCards(tree.summary ?? '', allBullets, {
      hasContact: Boolean(tree.contact.email && tree.contact.phone && (tree.contact.github || tree.contact.linkedin)),
      hasSkills: tree.skills.length > 0,
      hasExperienceOrProjects: tree.experience.length > 0 || tree.projects.length > 0,
      hasEducation: tree.education.length > 0,
    });
  }, [tree]);

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      const res = await fetch('/api/resumes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'build',
          title: title.trim() || 'Fresher Resume',
          tree,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Save failed');

      // Best-effort sync to canonical_profiles
      await fetch('/api/resumes/canonical', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || 'Fresher Resume',
          parsed_json: {
            full_name: tree.contact.name || 'Candidate',
            email: tree.contact.email || null,
            phone: tree.contact.phone || null,
            location: tree.contact.location || null,
            links: [tree.contact.github, tree.contact.linkedin].filter(Boolean),
            summary: tree.summary || null,
            skills: tree.skills,
            experience: tree.experience.map((e) => ({
              role: e.title || 'Role',
              company: e.company || 'Company',
              start_date: e.startDate || null,
              end_date: e.endDate || null,
              bullets: e.bullets.map((b) => b.text),
            })),
            projects: tree.projects.map((p) => ({
              name: p.name,
              tech: p.tech,
              bullets: p.bullets.map((b) => b.text),
            })),
            education: tree.education.map((edu) => ({
              degree: edu.degree,
              institution: edu.school,
              graduation_year: edu.year || null,
            })),
          },
        }),
      }).catch(() => {});

      const savedId = data.resume?.id;
      if (!resumeId && savedId) {
        router.replace(`/resumes/${savedId}`);
      }
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    setIsDownloadingPdf(true);
    setSaveError(null);
    try {
      const { pdf } = await import('@react-pdf/renderer');
      const fullName = (tree.contact.name || title || 'Candidate').trim().replace(/\s+/g, '_');
      const blob = await pdf(
        <TraceA4PdfDocument data={tree as unknown as Record<string, unknown>} />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${fullName}_Resume.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      void handleSave();
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'PDF generation failed');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-white text-zinc-900">
      {/* Unified 56px Top Studio Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-200 px-5">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/resumes"
            className="rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 shrink-0"
          >
            ← Resumes
          </Link>
          <span className="h-4 w-px bg-zinc-200 shrink-0" />
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Resume title"
            className="w-56 truncate rounded px-2 py-1 text-sm font-semibold text-zinc-900 focus:bg-zinc-50 focus:outline-none focus:ring-1 focus:ring-zinc-300"
          />
        </div>

        {/* Mode Tabs */}
        <div className="hidden items-center gap-1 rounded-lg bg-zinc-100 p-1 sm:flex">
          <button
            type="button"
            onClick={() => setActiveTab('edit')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
              activeTab === 'edit' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
            }`}
          >
            Edit Studio
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('versions')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
              activeTab === 'versions' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
            }`}
          >
            ATS Checks ({lintIssues.length})
          </button>
          <span className="mx-1 h-4 w-px bg-zinc-200" />
          <button
            type="button"
            onClick={() => setPreviewMode('visual')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
              previewMode === 'visual' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
            }`}
          >
            A4 Visual
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode('raw')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
              previewMode === 'raw' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
            }`}
          >
            ATS Raw Stream
          </button>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2.5 shrink-0">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
              lintIssues.length === 0
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-800'
            }`}
          >
            {lintIssues.length === 0
              ? 'ATS Clean'
              : `${lintIssues.length} ATS ${lintIssues.length === 1 ? 'Check' : 'Checks'}`}
          </span>

          <button
            type="button"
            disabled={isDownloadingPdf}
            onClick={() => void handleDownloadPdf()}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
          >
            {isDownloadingPdf ? 'Rendering PDF...' : 'Download A4 PDF'}
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? 'Saving...' : resumeId ? 'Save Changes' : 'Save Resume'}
          </button>
        </div>
      </header>

      {/* Split Workspace */}
      <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
        {/* Left Accordion Editor (5 cols) */}
        <aside className="overflow-y-auto border-r border-zinc-200 bg-white p-5 lg:col-span-5">
          {saveError && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {saveError}
            </div>
          )}

          {activeTab === 'versions' ? (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-zinc-900">ATS Diagnostic Cards</h2>
              <div className="space-y-2.5">
                {diagnosticCards.map((card) => (
                  <div
                    key={card.id}
                    className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                      card.status === 'passed'
                        ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                        : card.status === 'warning'
                          ? 'border-amber-200 bg-amber-50/60 text-amber-950'
                          : 'border-rose-200 bg-rose-50/60 text-rose-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{card.title}</span>
                      <span className="uppercase font-mono text-[10px] font-bold">
                        {card.status}
                      </span>
                    </div>
                    <p className="opacity-80">{card.whyItMatters}</p>
                    {card.status !== 'passed' && card.offendingSnippets.length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5 pt-1">
                        {card.offendingSnippets.slice(0, 3).map((snip, idx) => (
                          <li key={idx} className="italic">
                            &ldquo;{snip}&rdquo;
                          </li>
                        ))}
                      </ul>
                    )}
                    {card.status !== 'passed' && (
                      <p className="font-medium pt-1">Fix: {card.fixAction}</p>
                    )}
                  </div>
                ))}
              </div>

              <h2 className="text-sm font-semibold text-zinc-900 pt-2">Real-Time ATS Lint Report</h2>
              {lintIssues.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-800">
                  All ATS checks passed. Single-column layout, valid dates, and keyword parity look clean.
                </div>
              ) : (
                lintIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs text-amber-950 space-y-1"
                  >
                    <p className="font-semibold">{issue.message}</p>
                    {issue.suggestion && <p className="text-amber-800">{issue.suggestion}</p>}
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              {/* 1-Click Preset Strip for Brand-New Resumes */}
              {!resumeId && (
                <div className="mb-4 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
                  <p className="text-xs font-semibold text-indigo-950">
                    Starting from scratch? Load a fresher layout:
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {FRESHER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setTitle(preset.title);
                          setTree(structuredClone(preset.tree));
                        }}
                        className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Progressive-Disclosure Section Accordions */}
              <div className="space-y-2.5">
                {SECTIONS.map((sec) => {
                  const isOpen = openSection === sec.key;
                  return (
                    <div
                      key={sec.key}
                      className="overflow-hidden rounded-xl border border-zinc-200 bg-white"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenSection(sec.key)}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-zinc-900 hover:bg-zinc-50 cursor-pointer"
                      >
                        <span>{sec.label}</span>
                        <span className="text-xs text-zinc-400">{isOpen ? '−' : '+'}</span>
                      </button>

                      {isOpen && (
                        <div className="border-t border-zinc-100 p-4 space-y-3">
                          {sec.key === 'profile' && (
                            <div className="space-y-2">
                              <label className="block text-xs font-medium text-zinc-700">
                                Summary (Optional — 2 lines max)
                              </label>
                              <textarea
                                rows={3}
                                value={tree.summary ?? ''}
                                onChange={(e) => setTree({ ...tree, summary: e.target.value })}
                                placeholder="Final-year CS student specializing in TypeScript and PostgreSQL..."
                                className="w-full rounded-lg border border-zinc-300 p-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none"
                              />
                              <BulletRefinerPopover
                                originalText={tree.summary ?? ''}
                                sectionType="summary"
                                techStackContext={tree.skills}
                                onApply={(refined) => setTree({ ...tree, summary: refined })}
                              />
                            </div>
                          )}

                          {sec.key === 'contact' && (
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <input
                                type="text"
                                placeholder="Full Name"
                                value={tree.contact.name}
                                onChange={(e) =>
                                  setTree({ ...tree, contact: { ...tree.contact, name: e.target.value } })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-2 text-xs sm:col-span-2"
                              />
                              <input
                                type="email"
                                placeholder="Email"
                                value={tree.contact.email ?? ''}
                                onChange={(e) =>
                                  setTree({ ...tree, contact: { ...tree.contact, email: e.target.value } })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
                              />
                              <input
                                type="text"
                                placeholder="Phone (+91 ...)"
                                value={tree.contact.phone ?? ''}
                                onChange={(e) =>
                                  setTree({ ...tree, contact: { ...tree.contact, phone: e.target.value } })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
                              />
                              <input
                                type="text"
                                placeholder="City, State"
                                value={tree.contact.location ?? ''}
                                onChange={(e) =>
                                  setTree({
                                    ...tree,
                                    contact: { ...tree.contact, location: e.target.value },
                                  })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
                              />
                              <input
                                type="url"
                                placeholder="https://github.com/username"
                                value={tree.contact.github ?? ''}
                                onChange={(e) =>
                                  setTree({ ...tree, contact: { ...tree.contact, github: e.target.value } })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
                              />
                              <input
                                type="url"
                                placeholder="https://linkedin.com/in/username"
                                value={tree.contact.linkedin ?? ''}
                                onChange={(e) =>
                                  setTree({
                                    ...tree,
                                    contact: { ...tree.contact, linkedin: e.target.value },
                                  })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-2 text-xs sm:col-span-2"
                              />
                            </div>
                          )}

                          {sec.key === 'education' && (
                            <div className="space-y-3">
                              {tree.education.map((edu, idx) => (
                                <div key={edu.id} className="rounded-lg border border-zinc-200 p-3 space-y-2">
                                  <input
                                    type="text"
                                    placeholder="Degree (e.g. B.Tech CSE)"
                                    value={edu.degree}
                                    onChange={(e) => {
                                      const next = [...tree.education];
                                      next[idx] = { ...edu, degree: e.target.value };
                                      setTree({ ...tree, education: next });
                                    }}
                                    className="w-full rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                  />
                                  <input
                                    type="text"
                                    placeholder="College / University"
                                    value={edu.school}
                                    onChange={(e) => {
                                      const next = [...tree.education];
                                      next[idx] = { ...edu, school: e.target.value };
                                      setTree({ ...tree, education: next });
                                    }}
                                    className="w-full rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                  />
                                  <div className="grid grid-cols-2 gap-2">
                                    <input
                                      type="text"
                                      placeholder="Grad Year (e.g. 2026)"
                                      value={edu.year ?? ''}
                                      onChange={(e) => {
                                        const next = [...tree.education];
                                        next[idx] = { ...edu, year: e.target.value };
                                        setTree({ ...tree, education: next });
                                      }}
                                      className="rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                    />
                                    <input
                                      type="text"
                                      placeholder="CGPA (e.g. 8.5 / 10)"
                                      value={edu.gpa ?? ''}
                                      onChange={(e) => {
                                        const next = [...tree.education];
                                        next[idx] = { ...edu, gpa: e.target.value };
                                        setTree({ ...tree, education: next });
                                      }}
                                      className="rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                    />
                                  </div>
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  setTree({
                                    ...tree,
                                    education: [
                                      ...tree.education,
                                      { id: `edu-${Date.now()}`, school: '', degree: '', year: '', gpa: '' },
                                    ],
                                  })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                              >
                                + Add Education
                              </button>
                            </div>
                          )}

                          {sec.key === 'projects' && (
                            <div className="space-y-3">
                              {tree.projects.map((proj, idx) => (
                                <div key={proj.id} className="rounded-lg border border-zinc-200 p-3 space-y-2">
                                  <input
                                    type="text"
                                    placeholder="Project Name"
                                    value={proj.name}
                                    onChange={(e) => {
                                      const next = [...tree.projects];
                                      next[idx] = { ...proj, name: e.target.value };
                                      setTree({ ...tree, projects: next });
                                    }}
                                    className="w-full rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Tech Stack (comma-separated)"
                                    value={proj.tech.join(', ')}
                                    onChange={(e) => {
                                      const next = [...tree.projects];
                                      next[idx] = {
                                        ...proj,
                                        tech: e.target.value
                                          .split(',')
                                          .map((t) => t.trim())
                                          .filter(Boolean),
                                      };
                                      setTree({ ...tree, projects: next });
                                    }}
                                    className="w-full rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                  />
                                  <textarea
                                    rows={2}
                                    placeholder="What you built and concrete result..."
                                    value={proj.bullets.map((b) => b.text).join('\n')}
                                    onChange={(e) => {
                                      const next = [...tree.projects];
                                      next[idx] = {
                                        ...proj,
                                        bullets: e.target.value
                                          .split('\n')
                                          .filter(Boolean)
                                          .map((line, bIdx) => ({
                                            id: `${proj.id}-b-${bIdx}`,
                                            text: line,
                                          })),
                                      };
                                      setTree({ ...tree, projects: next });
                                    }}
                                    className="w-full rounded border border-zinc-300 p-2 text-xs"
                                  />
                                  {proj.bullets.map((b, bIdx) => (
                                    <div key={b.id} className="rounded-lg bg-zinc-50 p-2 space-y-1">
                                      <p className="text-[11px] text-zinc-600 truncate">
                                        Bullet {bIdx + 1}: {b.text}
                                      </p>
                                      <BulletRefinerPopover
                                        originalText={b.text}
                                        sectionType="project"
                                        techStackContext={[...tree.skills, ...proj.tech]}
                                        onApply={(refined) => {
                                          const next = [...tree.projects];
                                          const nextBullets = [...proj.bullets];
                                          nextBullets[bIdx] = { ...b, text: refined };
                                          next[idx] = { ...proj, bullets: nextBullets };
                                          setTree({ ...tree, projects: next });
                                        }}
                                      />
                                    </div>
                                  ))}
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  setTree({
                                    ...tree,
                                    projects: [
                                      ...tree.projects,
                                      {
                                        id: `proj-${Date.now()}`,
                                        name: '',
                                        tech: [],
                                        bullets: [],
                                      },
                                    ],
                                  })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                              >
                                + Add Project
                              </button>
                            </div>
                          )}

                          {sec.key === 'experience' && (
                            <div className="space-y-3">
                              {tree.experience.map((exp, idx) => (
                                <div key={exp.id} className="rounded-lg border border-zinc-200 p-3 space-y-2">
                                  <input
                                    type="text"
                                    placeholder="Role Title"
                                    value={exp.title}
                                    onChange={(e) => {
                                      const next = [...tree.experience];
                                      next[idx] = { ...exp, title: e.target.value };
                                      setTree({ ...tree, experience: next });
                                    }}
                                    className="w-full rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Company"
                                    value={exp.company}
                                    onChange={(e) => {
                                      const next = [...tree.experience];
                                      next[idx] = { ...exp, company: e.target.value };
                                      setTree({ ...tree, experience: next });
                                    }}
                                    className="w-full rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                  />
                                  <div className="grid grid-cols-2 gap-2">
                                    <input
                                      type="text"
                                      placeholder="Start (MM/YYYY)"
                                      value={exp.startDate ?? ''}
                                      onChange={(e) => {
                                        const next = [...tree.experience];
                                        next[idx] = { ...exp, startDate: e.target.value };
                                        setTree({ ...tree, experience: next });
                                      }}
                                      className="rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                    />
                                    <input
                                      type="text"
                                      placeholder="End (MM/YYYY or Present)"
                                      value={exp.endDate ?? ''}
                                      onChange={(e) => {
                                        const next = [...tree.experience];
                                        next[idx] = { ...exp, endDate: e.target.value };
                                        setTree({ ...tree, experience: next });
                                      }}
                                      className="rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                                    />
                                  </div>
                                  <textarea
                                    rows={2}
                                    placeholder="Key bullets (one per line)"
                                    value={exp.bullets.map((b) => b.text).join('\n')}
                                    onChange={(e) => {
                                      const next = [...tree.experience];
                                      next[idx] = {
                                        ...exp,
                                        bullets: e.target.value
                                          .split('\n')
                                          .filter(Boolean)
                                          .map((line, bIdx) => ({
                                            id: `${exp.id}-b-${bIdx}`,
                                            text: line,
                                          })),
                                      };
                                      setTree({ ...tree, experience: next });
                                    }}
                                    className="w-full rounded border border-zinc-300 p-2 text-xs"
                                  />
                                  {exp.bullets.map((b, bIdx) => (
                                    <div key={b.id} className="rounded-lg bg-zinc-50 p-2 space-y-1">
                                      <p className="text-[11px] text-zinc-600 truncate">
                                        Bullet {bIdx + 1}: {b.text}
                                      </p>
                                      <BulletRefinerPopover
                                        originalText={b.text}
                                        sectionType="experience"
                                        techStackContext={tree.skills}
                                        onApply={(refined) => {
                                          const next = [...tree.experience];
                                          const nextBullets = [...exp.bullets];
                                          nextBullets[bIdx] = { ...b, text: refined };
                                          next[idx] = { ...exp, bullets: nextBullets };
                                          setTree({ ...tree, experience: next });
                                        }}
                                      />
                                    </div>
                                  ))}
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  setTree({
                                    ...tree,
                                    experience: [
                                      ...tree.experience,
                                      {
                                        id: `exp-${Date.now()}`,
                                        company: '',
                                        title: '',
                                        startDate: '',
                                        endDate: '',
                                        bullets: [],
                                      },
                                    ],
                                  })
                                }
                                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                              >
                                + Add Experience
                              </button>
                            </div>
                          )}

                          {sec.key === 'skills' && (
                            <div className="space-y-3">
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  placeholder="Add skill (e.g. TypeScript)"
                                  value={skillInput}
                                  onChange={(e) => setSkillInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && skillInput.trim()) {
                                      e.preventDefault();
                                      setTree({ ...tree, skills: [...tree.skills, skillInput.trim()] });
                                      setSkillInput('');
                                    }
                                  }}
                                  className="flex-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (skillInput.trim()) {
                                      setTree({ ...tree, skills: [...tree.skills, skillInput.trim()] });
                                      setSkillInput('');
                                    }
                                  }}
                                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
                                >
                                  Add
                                </button>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {tree.skills.map((skill, idx) => (
                                  <button
                                    key={`${skill}-${idx}`}
                                    type="button"
                                    onClick={() =>
                                      setTree({
                                        ...tree,
                                        skills: tree.skills.filter((_, i) => i !== idx),
                                      })
                                    }
                                    className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-700 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                                  >
                                    {skill} ×
                                  </button>
                                ))}
                              </div>

                              <div className="flex gap-2 pt-2">
                                <input
                                  type="text"
                                  placeholder="Add certification / achievement"
                                  value={certInput}
                                  onChange={(e) => setCertInput(e.target.value)}
                                  className="flex-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (certInput.trim()) {
                                      setTree({
                                        ...tree,
                                        certifications: [...(tree.certifications ?? []), certInput.trim()],
                                      });
                                      setCertInput('');
                                    }
                                  }}
                                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
                                >
                                  Add
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </aside>

        {/* Right Scaled A4 Desk Preview (7 cols) */}
        <section
          className="hidden overflow-y-auto bg-zinc-100/80 p-8 lg:col-span-7 lg:flex lg:flex-col lg:items-center"
          style={{
            backgroundImage: 'radial-gradient(#d4d4d8 1px, transparent 1px)',
            backgroundSize: '16px 16px',
          }}
        >
          <div className="w-full max-w-[680px]">
            {previewMode === 'visual' ? (
              <A4ResumePreview tree={tree} />
            ) : (
              <div className="rounded-2xl border border-zinc-200 bg-white p-6 font-mono text-xs leading-relaxed text-zinc-800 shadow-sm space-y-4">
                <div className="border-b border-zinc-200 pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  ATS Linear Plain-Text Extraction Order
                </div>
                <pre className="whitespace-pre-wrap break-words font-mono text-xs">
                  {[
                    tree.contact.name || 'Candidate Name',
                    [tree.contact.location, tree.contact.phone, tree.contact.email, tree.contact.github, tree.contact.linkedin]
                      .filter(Boolean)
                      .join(' | '),
                    tree.summary ? `\nSUMMARY\n${tree.summary.replace(/\*\*/g, '')}` : '',
                    tree.skills.length ? `\nTECHNICAL SKILLS\n${tree.skills.join(', ')}` : '',
                    tree.experience.length
                      ? `\nEXPERIENCE\n${tree.experience
                          .map(
                            (e) =>
                              `${e.title} — ${e.company} (${[e.startDate, e.endDate].filter(Boolean).join(' - ')})\n${e.bullets
                                .map((b) => `- ${b.text.replace(/\*\*/g, '')}`)
                                .join('\n')}`
                          )
                          .join('\n\n')}`
                      : '',
                    tree.projects.length
                      ? `\nPROJECTS\n${tree.projects
                          .map(
                            (p) =>
                              `${p.name} (${p.tech.join(', ')})\n${p.bullets
                                .map((b) => `- ${b.text.replace(/\*\*/g, '')}`)
                                .join('\n')}`
                          )
                          .join('\n\n')}`
                      : '',
                    tree.education.length
                      ? `\nEDUCATION\n${tree.education
                          .map((edu) => `${edu.degree} — ${edu.school} (${edu.year ?? ''}) ${edu.gpa ? `CGPA: ${edu.gpa}` : ''}`)
                          .join('\n')}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join('\n')}
                </pre>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
