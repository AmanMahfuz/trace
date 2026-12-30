'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { SignOutButton } from '@/components/SignOutButton';
import { ResumeExtractionAnimationCard } from '@/components/ResumeExtractionAnimationCard';
import { TraceLogo } from '@/components/TraceLogo';
import { DateInput, Field, FieldStack, Textarea, TextInput } from '@/components/ui/FormControls';
import { useSpeechToText } from '@/components/resume-builder/useSpeechToText';
import { normalizeResume, parseSkillInputText, type ResumeDocument } from '@/lib/schemas';

type Mode = 'upload' | 'verify';

interface EducationItem {
  institution: string;
  degree: string;
  branch: string;
  dates: string;
  score: string;
}

interface ProjectItem {
  name: string;
  tech: string;
  dates: string;
  bullets: string;
}

interface ExperienceItem {
  role: string;
  company: string;
  dates: string;
  bullets: string;
}

interface DraftResume {
  title: string;
  fullName: string;
  email: string;
  phone: string;
  location: string;
  links: string;
  summary: string;
  educationList: EducationItem[];
  projectsList: ProjectItem[];
  experienceList: ExperienceItem[];
  skills: string;
  certifications: string;
  achievements: string;
}

export function OnboardingFlow({ userEmail }: { userEmail: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [brainDumpText, setBrainDumpText] = useState('');
  const [extractSourceName, setExtractSourceName] = useState('resume.pdf');
  const [extracting, setExtracting] = useState(false);

  const handleVoiceBrainDump = useCallback((chunk: string) => {
    setBrainDumpText((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
  }, []);
  const mic = useSpeechToText(handleVoiceBrainDump);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [scanStage, setScanStage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingJd] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const saved = window.sessionStorage.getItem('trace_pending_jd');
      if (saved && saved.trim().length > 0) {
        return saved.trim().slice(0, 56);
      }
    } catch {
      // ignore
    }
    return null;
  });

  const [draft, setDraft] = useState<DraftResume>({
    title: 'Master Resume',
    fullName: '',
    email: userEmail,
    phone: '',
    location: '',
    links: '',
    summary: '',
    educationList: [],
    projectsList: [],
    experienceList: [],
    skills: '',
    certifications: '',
    achievements: '',
  });

  useEffect(() => {
    if (!extracting) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      setElapsedMs(elapsed);
      setScanStage(Math.min(4, Math.floor(elapsed / 650)));
    }, 100);
    return () => window.clearInterval(timer);
  }, [extracting]);

  const applyExtractedProfile = (rawProfile: unknown, defaultTitle: string) => {
    const doc = normalizeResume(rawProfile);
    const eduList: EducationItem[] = doc.education.map((e) => ({
      institution: e.institution,
      degree: e.degree,
      branch: e.branch,
      dates: e.dates,
      score: e.score,
    }));
    const projList: ProjectItem[] = doc.projects.map((pr) => ({
      name: pr.name,
      tech: pr.tech.join(', '),
      dates: pr.dates,
      bullets: pr.bullets.join('\n'),
    }));
    const expList: ExperienceItem[] = doc.experience.map((ex) => ({
      role: ex.role,
      company: ex.company,
      dates: ex.dates,
      bullets: ex.bullets.join('\n'),
    }));

    setDraft((prev) => ({
      ...prev,
      title: defaultTitle || 'Master Resume',
      fullName: doc.basics.name || prev.fullName,
      email: doc.basics.email || prev.email,
      phone: doc.basics.phone,
      location: doc.basics.location,
      links: doc.basics.links.join(', '),
      summary: doc.summary,
      educationList:
        eduList.length > 0
          ? eduList
          : [{ institution: '', degree: '', branch: '', dates: '', score: '' }],
      projectsList: projList,
      experienceList: expList,
      skills: doc.skills.join(', '),
      certifications: doc.certifications.join(', '),
      achievements: doc.achievements.join('\n'),
    }));
    setMode('verify');
  };

  const handleExtractUpload = async () => {
    if (!file) {
      setError('Please select a PDF or DOCX resume file.');
      return;
    }
    setError(null);
    setExtractSourceName(file.name);
    setElapsedMs(0);
    setScanStage(0);
    setExtracting(true);
    try {
      const fd = new FormData();
      fd.append('resume', file);
      const res = await fetch('/api/resumes/extract', { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        profile?: unknown;
        error?: string;
      };

      if (!res.ok || !data.profile) {
        setError(data.error || 'Could not extract resume details. Please try another file.');
        return;
      }

      applyExtractedProfile(
        data.profile,
        file.name.replace(/\.(pdf|docx)$/i, '') || 'Master Resume'
      );
    } catch {
      setError('Network error while extracting resume. Please try again.');
    } finally {
      setExtracting(false);
    }
  };

  const handleExtractBrainDump = async () => {
    const trimmed = brainDumpText.trim();
    if (trimmed.length < 40) {
      setError('Paste at least 40 characters about your degree, projects, or tools.');
      return;
    }
    setError(null);
    setExtractSourceName('Rough notes');
    setElapsedMs(0);
    setScanStage(0);
    setExtracting(true);
    try {
      const fd = new FormData();
      fd.append('rawText', trimmed);
      const res = await fetch('/api/resumes/extract', { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        profile?: unknown;
        error?: string;
      };

      if (!res.ok || !data.profile) {
        setError(data.error || 'Could not extract details from your notes. Please try again.');
        return;
      }

      applyExtractedProfile(data.profile, 'Base Resume');
    } catch {
      setError('Network error while extracting your notes. Please try again.');
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveMaster = async (destination: 'studio' | 'job' = 'studio') => {
    setError(null);
    setLoading(true);
    try {
      const content: ResumeDocument = normalizeResume({
        basics: {
          name: draft.fullName || 'Candidate',
          email: draft.email || userEmail,
          phone: draft.phone,
          location: draft.location,
          links: parseSkillInputText(draft.links),
        },
        summary: draft.summary,
        skills: parseSkillInputText(draft.skills),
        experience: draft.experienceList
          .filter((ex) => ex.role || ex.company || ex.bullets)
          .map((ex) => ({
            role: ex.role,
            company: ex.company,
            dates: ex.dates,
            bullets: ex.bullets
              .split('\n')
              .map((b) => b.trim())
              .filter(Boolean),
          })),
        projects: draft.projectsList
          .filter((pr) => pr.name || pr.bullets)
          .map((pr) => ({
            name: pr.name,
            tech: parseSkillInputText(pr.tech),
            dates: pr.dates,
            bullets: pr.bullets
              .split('\n')
              .map((b) => b.trim())
              .filter(Boolean),
          })),
        education: draft.educationList
          .filter((e) => e.institution || e.degree || e.branch || e.dates || e.score)
          .map((e) => ({
            institution: e.institution,
            degree: e.degree,
            branch: e.branch,
            dates: e.dates,
            score: e.score,
          })),
        certifications: parseSkillInputText(draft.certifications),
        achievements: draft.achievements
          .split('\n')
          .map((a) => a.trim())
          .filter(Boolean),
      });

      const res = await fetch('/api/resumes/master', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: draft.title || 'Master Resume',
          content,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { resumeId?: string; error?: string };
      if (!res.ok || !data.resumeId) {
        setError(data.error || 'Could not save resume.');
        return;
      }
      if (destination === 'job') {
        router.push(`/jobs/new?firstRun=1&resumeId=${encodeURIComponent(data.resumeId)}`);
      } else {
        router.push(`/resumes/${encodeURIComponent(data.resumeId)}`);
      }
    } catch {
      setError('Network error while saving resume.');
    } finally {
      setLoading(false);
    }
  };

  const linksCount = parseSkillInputText(draft.links).length;
  const skillsCount = parseSkillInputText(draft.skills).length;
  const expBulletsCount = draft.experienceList.reduce(
    (sum, ex) =>
      sum +
      ex.bullets
        .split('\n')
        .map((b) => b.trim())
        .filter(Boolean).length,
    0
  );
  const projBulletsCount = draft.projectsList.reduce(
    (sum, pr) =>
      sum +
      pr.bullets
        .split('\n')
        .map((b) => b.trim())
        .filter(Boolean).length,
    0
  );

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F7FAF8] text-[#181C1C] font-body antialiased">
      {/* Focused Setup Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#BDC9C6]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link href="/dashboard" className="flex items-center">
              <TraceLogo size="md" />
            </Link>
            <span className="h-4 w-px bg-[#BDC9C6] hidden sm:inline-block" aria-hidden="true" />
            <span className="text-[12px] text-[#3E4947] hidden sm:inline-flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-[#005C55]" aria-hidden="true">
                bolt
              </span>
              Master Resume Setup · ~30 sec
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/resumes/new"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8F3F0] text-[#003733] border border-[#005C55]/25 hover:bg-[#D5EAE4] text-[13px] font-medium transition-colors"
            >
              Start from scratch
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-[#181C1C] border border-[#BDC9C6] hover:bg-[#F1F4F3] text-[13px] font-medium transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                grid_view
              </span>
              <span>Dashboard</span>
            </Link>
            <SignOutButton />
          </div>
        </div>
      </header>

      {/* Main Setup Content */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {/* Stepper & Page Title */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#BDC9C6]">
          <div className="flex flex-col gap-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${
                  mode === 'verify'
                    ? 'bg-[#CCFBF1] text-[#115E59]'
                    : 'bg-[#E8F3F0] text-[#003733] border border-[#005C55]'
                }`}
              >
                {mode === 'verify' && (
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    check_circle
                  </span>
                )}
                <span>1. Upload PDF / DOCX</span>
              </span>
              <span className="material-symbols-outlined text-[16px] text-[#6E7977]" aria-hidden="true">
                chevron_right
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${
                  mode === 'verify'
                    ? 'bg-[#E8F3F0] text-[#003733] border border-[#005C55]'
                    : 'bg-[#EBEFED] text-[#3E4947]'
                }`}
              >
                <span>2. Verify extracted details</span>
              </span>
            </div>

            <h1 className="font-display text-[28px] sm:text-[34px] leading-[1.15] font-bold tracking-tight text-[#181C1C]">
              {mode === 'upload' ? 'Upload your Master Resume' : 'Verify extracted details'}
            </h1>
            <p className="text-[15px] text-[#3E4947]">
              Upload your PDF or DOCX resume. Trace parses verbatim claims without inventing a single detail.
            </p>
          </div>

          {mode === 'verify' && file && (
            <div className="rounded-xl bg-white border border-[#BDC9C6] p-2.5 flex items-center gap-3 shrink-0">
              <div className="w-10 h-10 rounded-lg bg-[#E8F3F0] text-[#003733] inline-flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  description
                </span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-[13px] font-medium text-[#181C1C] truncate max-w-[200px]">
                  {file.name}
                </span>
                <span className="font-mono text-[11px] text-[#3E4947] tabular-nums">
                  {Math.max(1, Math.round(file.size / 1024))} KB
                  {elapsedMs > 0 ? ` · Parsed in ${(elapsedMs / 1000).toFixed(1)}s` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMode('upload')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#BDC9C6] text-[#181C1C] hover:bg-[#F1F4F3] text-[12px] font-medium"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  refresh
                </span>
                <span>Re-upload</span>
              </button>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[#FFDAD6] border border-[#BA1A1A]/25 text-[13px] text-[#93000A] flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            {mode === 'upload' && file && !extracting && (
              <button
                type="button"
                onClick={handleExtractUpload}
                className="shrink-0 px-3 py-1 rounded-md bg-white/80 border border-[#BA1A1A]/30 text-[#93000A] font-semibold hover:bg-white transition-colors"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {/* Mode: Upload */}
        {mode === 'upload' && !extracting && (
          <div className="rounded-xl bg-white border border-[#BDC9C6] p-6 sm:p-8 flex flex-col gap-6 max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[#005C55] uppercase tracking-wider font-semibold">
                01 / Master Resume Upload (PDF or DOCX)
              </span>
              <span className="font-mono text-[11px] text-[#6E7977]">
                Immutable — never overwritten
              </span>
            </div>

            <label className="block border-2 border-dashed border-[#BDC9C6] rounded-xl bg-[#F7FAF8] p-10 text-center cursor-pointer hover:border-[#005C55] hover:bg-[#E8F3F0]/30 transition-colors">
              <input
                type="file"
                accept=".pdf,.docx"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              <span
                className="material-symbols-outlined text-[32px] text-[#005C55] mb-2"
                aria-hidden="true"
              >
                upload_file
              </span>
              <div className="text-[16px] font-semibold text-[#181C1C]">
                {file ? file.name : 'Drop your PDF or DOCX resume here, or click to browse'}
              </div>
              <div className="text-[13px] text-[#3E4947] mt-1">
                Max 5 MB · Extracts Profile, Education, Projects, Experience, and Skills for your review.
              </div>
            </label>

            <div className="pt-4 border-t border-[#EBEFED] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="inline-flex items-center gap-2 font-mono text-[12px] text-[#005C55]">
                <span className="w-2 h-2 rounded-full bg-[#005C55] shrink-0" aria-hidden="true" />
                <span>
                  {pendingJd
                    ? `Carried-over JD ready: ${pendingJd}`
                    : 'Fact-locked extraction · Verbatim claims only'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleExtractUpload}
                disabled={extracting || !file}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <span>Extract &amp; Verify</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
          </div>
        )}

        {mode === 'upload' && !extracting && (
          <div className="rounded-xl bg-white border border-[#BDC9C6] p-6 sm:p-8 flex flex-col gap-4 max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[#005C55] uppercase tracking-wider font-semibold">
                02 / Paste Rough Details (Brain-Dump)
              </span>
              <span className="font-mono text-[11px] text-[#6E7977]">
                min 40 chars · {brainDumpText.trim().length} entered
              </span>
            </div>
            <p className="text-[13px] text-[#3E4947]">
              No resume file? Paste 5–10 messy lines about your degree, projects, internships, and tools. We&apos;ll extract only what you wrote for you to verify.
            </p>
            <Textarea
              rows={5}
              value={brainDumpText}
              onChange={(e) => setBrainDumpText(e.target.value)}
              placeholder={`Example: B.Tech CS at RVCE Bengaluru (2022–2026), 8.6 CGPA. Built a Task Tracker API with FastAPI, PostgreSQL, and JWT login for my college team. Interned at Acme Labs using React and Node.js. Skills: Python, TypeScript, Git, Docker. Phone: +91 98765 43210.`}
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#EBEFED]">
              <div className="flex flex-wrap items-center gap-2.5">
                {mic.supported && (
                  <button
                    type="button"
                    onClick={mic.toggle}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-[13px] font-medium transition-colors ${
                      mic.listening
                        ? 'border-[#BA1A1A] bg-[#FFDAD6] text-[#93000A]'
                        : 'border-[#BDC9C6] bg-white text-[#181C1C] hover:bg-[#F1F4F3]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      {mic.listening ? 'stop_circle' : 'mic'}
                    </span>
                    <span>{mic.listening ? 'Stop listening' : 'Speak (Mic)'}</span>
                  </button>
                )}
                <span className="text-[12px] text-[#3E4947]">
                  {mic.listening
                    ? 'Listening… speak naturally about your degree, projects, and tools.'
                    : 'Uses the same fact-locked extractor — review every field before saving.'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleExtractBrainDump}
                disabled={extracting || brainDumpText.trim().length < 40}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
              >
                <span>Extract &amp; Pre-fill</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
            {mic.supported && (
              <p className="text-[11.5px] text-[#6E7977]">
                Voice input uses your browser&apos;s speech service (audio may be sent to your browser vendor).
              </p>
            )}
            {mic.error && (
              <p className="text-[12px] text-[#B45309]">{mic.error}</p>
            )}
          </div>
        )}

        {mode === 'upload' && !extracting && (
          <div className="rounded-xl bg-white border border-[#BDC9C6] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 max-w-4xl">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-[17px] font-semibold text-[#181C1C]">
                Don&apos;t have a resume yet?
              </h2>
              <p className="text-[13px] text-[#3E4947]">
                Build a clean, fact-locked 1-page resume right in Resume Studio — then optionally match it to a job.
              </p>
            </div>
            <Link
              href="/resumes/new"
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#E8F3F0] border border-[#005C55]/30 text-[#003733] hover:bg-[#D5EAE4] text-[13.5px] font-semibold shrink-0 transition-colors"
            >
              <span>Start from scratch</span>
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                arrow_forward
              </span>
            </Link>
          </div>
        )}

        {/* Mode: Extracting Telemetry */}
        {mode === 'upload' && extracting && (
          <ResumeExtractionAnimationCard
            fileName={extractSourceName}
            fileSizeKb={file ? Math.max(1, Math.round(file.size / 1024)) : Math.max(1, Math.round(brainDumpText.length / 1024))}
            elapsedMs={elapsedMs}
            scanStage={scanStage}
            onCancel={() => setExtracting(false)}
          />
        )}

        {/* Mode: Verify */}
        {mode === 'verify' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 Cols: Extracted Sections */}
            <div className="lg:col-span-7 flex flex-col gap-6">
              {/* Profile & Links */}
              <section className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
                      Profile &amp; Links
                    </h2>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#CCFBF1] text-[#115E59] text-[11px] font-medium">
                      <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                        check_circle
                      </span>
                      Verified
                    </span>
                  </div>
                  <span className="text-[12px] text-[#3E4947]">All links preserved</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
                  <Field label="Full name">
                    <TextInput
                      type="text"
                      placeholder="Full name"
                      value={draft.fullName}
                      onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                    />
                  </Field>
                  <Field label="Email">
                    <TextInput
                      type="email"
                      placeholder="Email"
                      value={draft.email}
                      onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                    />
                  </Field>
                  <Field label="Phone">
                    <TextInput
                      type="tel"
                      placeholder="+91 ..."
                      value={draft.phone}
                      onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                      className="font-mono"
                    />
                  </Field>
                  <Field label="Location">
                    <TextInput
                      type="text"
                      placeholder="City, Country"
                      value={draft.location}
                      onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                    />
                  </Field>
                  <Field
                    label="Links (GitHub, LinkedIn, Portfolio — comma-separated)"
                    className="sm:col-span-2"
                  >
                    <TextInput
                      type="text"
                      placeholder="github.com/..., linkedin.com/in/..."
                      value={draft.links}
                      onChange={(e) => setDraft({ ...draft, links: e.target.value })}
                    />
                  </Field>
                </div>
              </section>

              {/* Experience Section */}
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
                    Experience
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        experienceList: [
                          ...draft.experienceList,
                          { role: '', company: '', dates: '', bullets: '' },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[13px] font-medium text-[#005C55] hover:bg-[#E8F3F0] transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      add
                    </span>
                    <span>Add Experience</span>
                  </button>
                </div>

                {draft.experienceList.length === 0 ? (
                  <div className="rounded-xl bg-white border border-[#BDC9C6] p-5 text-[13px] text-[#3E4947]">
                    No work experience detected. Click &ldquo;Add Experience&rdquo; if you want to add an internship or role.
                  </div>
                ) : (
                  draft.experienceList.map((exp, idx) => (
                    <article
                      key={idx}
                      className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-4"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
                        <Field label="Job title">
                          <TextInput
                            type="text"
                            placeholder="Role"
                            value={exp.role}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                experienceList: draft.experienceList.map((item, i) =>
                                  i === idx ? { ...item, role: e.target.value } : item
                                ),
                              })
                            }
                          />
                        </Field>
                        <Field label="Company">
                          <TextInput
                            type="text"
                            placeholder="Company"
                            value={exp.company}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                experienceList: draft.experienceList.map((item, i) =>
                                  i === idx ? { ...item, company: e.target.value } : item
                                ),
                              })
                            }
                          />
                        </Field>
                        <Field label="Dates (verbatim)">
                          <DateInput
                            placeholder="May 2024 – Aug 2024"
                            value={exp.dates}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                experienceList: draft.experienceList.map((item, i) =>
                                  i === idx ? { ...item, dates: e.target.value } : item
                                ),
                              })
                            }
                          />
                        </Field>
                      </div>
                      <Field
                        label="Extracted bullets (one per line)"
                        className="pt-2 border-t border-[#EBEFED]"
                      >
                        <Textarea
                          rows={3}
                          placeholder="Experience bullets (one per line)"
                          value={exp.bullets}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              experienceList: draft.experienceList.map((item, i) =>
                                i === idx ? { ...item, bullets: e.target.value } : item
                              ),
                            })
                          }
                        />
                      </Field>
                    </article>
                  ))
                )}
              </section>

              {/* Education Section */}
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
                    Education
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        educationList: [
                          ...draft.educationList,
                          { institution: '', degree: '', branch: '', dates: '', score: '' },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[13px] font-medium text-[#005C55] hover:bg-[#E8F3F0] transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      add
                    </span>
                    <span>Add Education</span>
                  </button>
                </div>

                {draft.educationList.map((edu, idx) => (
                  <article
                    key={idx}
                    className="rounded-xl bg-white border border-[#BDC9C6] p-6 grid grid-cols-1 sm:grid-cols-2 gap-[16px]"
                  >
                    <Field label="Degree">
                      <TextInput
                        type="text"
                        placeholder="Degree"
                        value={edu.degree}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            educationList: draft.educationList.map((item, i) =>
                              i === idx ? { ...item, degree: e.target.value } : item
                            ),
                          })
                        }
                      />
                    </Field>
                    <Field label="College / School">
                      <TextInput
                        type="text"
                        placeholder="Institution"
                        value={edu.institution}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            educationList: draft.educationList.map((item, i) =>
                              i === idx ? { ...item, institution: e.target.value } : item
                            ),
                          })
                        }
                      />
                    </Field>
                    <Field label="Branch">
                      <TextInput
                        type="text"
                        placeholder="Branch / Specialisation"
                        value={edu.branch}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            educationList: draft.educationList.map((item, i) =>
                              i === idx ? { ...item, branch: e.target.value } : item
                            ),
                          })
                        }
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-[12px]">
                      <Field label="Dates">
                        <DateInput
                          placeholder="Dates"
                          value={edu.dates}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              educationList: draft.educationList.map((item, i) =>
                                i === idx ? { ...item, dates: e.target.value } : item
                              ),
                            })
                          }
                        />
                      </Field>
                      <Field label="Score">
                        <TextInput
                          type="text"
                          placeholder="CGPA / %"
                          value={edu.score}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              educationList: draft.educationList.map((item, i) =>
                                i === idx ? { ...item, score: e.target.value } : item
                              ),
                            })
                          }
                          className="font-mono"
                        />
                      </Field>
                    </div>
                  </article>
                ))}
              </section>

              {/* Projects Section */}
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
                    Projects
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        projectsList: [
                          ...draft.projectsList,
                          { name: '', tech: '', dates: '', bullets: '' },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[13px] font-medium text-[#005C55] hover:bg-[#E8F3F0] transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      add
                    </span>
                    <span>Add Project</span>
                  </button>
                </div>

                {draft.projectsList.map((proj, idx) => (
                  <article
                    key={idx}
                    className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-[16px]"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
                      <Field label="Project name">
                        <TextInput
                          type="text"
                          placeholder="Project name"
                          value={proj.name}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              projectsList: draft.projectsList.map((item, i) =>
                                i === idx ? { ...item, name: e.target.value } : item
                              ),
                            })
                          }
                        />
                      </Field>
                      <Field label="Tech (comma-separated)">
                        <TextInput
                          type="text"
                          placeholder="Next.js, TypeScript"
                          value={proj.tech}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              projectsList: draft.projectsList.map((item, i) =>
                                i === idx ? { ...item, tech: e.target.value } : item
                              ),
                            })
                          }
                        />
                      </Field>
                      <Field label="Dates">
                        <DateInput
                          placeholder="Jan 2024 – Mar 2024"
                          value={proj.dates}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              projectsList: draft.projectsList.map((item, i) =>
                                i === idx ? { ...item, dates: e.target.value } : item
                              ),
                            })
                          }
                        />
                      </Field>
                    </div>
                    <Field label="Project bullets (one per line)">
                      <Textarea
                        rows={2}
                        placeholder="Project bullets (one per line)"
                        value={proj.bullets}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            projectsList: draft.projectsList.map((item, i) =>
                              i === idx ? { ...item, bullets: e.target.value } : item
                            ),
                          })
                        }
                      />
                    </Field>
                  </article>
                ))}
              </section>

              {/* Skills, Summary, Certifications & Achievements */}
              <section className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-[16px]">
                <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
                  Skills, Summary &amp; Extras
                </h2>
                <FieldStack>
                  <Field label="Summary">
                    <Textarea
                      rows={2}
                      placeholder="Professional summary"
                      value={draft.summary}
                      onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                    />
                  </Field>
                  <Field label="Skills (comma-separated)">
                    <Textarea
                      rows={2}
                      placeholder="TypeScript, React, Next.js, PostgreSQL"
                      value={draft.skills}
                      onChange={(e) => setDraft({ ...draft, skills: e.target.value })}
                    />
                  </Field>
                  <Field label="Certifications (comma-separated)">
                    <TextInput
                      type="text"
                      placeholder="AWS Certified Cloud Practitioner"
                      value={draft.certifications}
                      onChange={(e) => setDraft({ ...draft, certifications: e.target.value })}
                    />
                  </Field>
                  <Field label="Achievements (one per line)">
                    <Textarea
                      rows={2}
                      placeholder="Achievements (one per line)"
                      value={draft.achievements}
                      onChange={(e) => setDraft({ ...draft, achievements: e.target.value })}
                    />
                  </Field>
                </FieldStack>
              </section>
            </div>

            {/* Right 5 Cols: Sticky Extraction Summary & Confirm CTA */}
            <aside className="lg:col-span-5 lg:sticky lg:top-[84px] flex flex-col gap-4">
              <div className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-4">
                <div>
                  <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
                    Extraction summary
                  </h2>
                  <p className="text-[13px] text-[#3E4947] mt-1">
                    Review your extracted sections before saving your base resume.
                  </p>
                </div>

                <ul className="flex flex-col divide-y divide-[#EBEFED] text-[14px]">
                  <li className="py-2.5 flex items-center justify-between">
                    <span className="text-[#181C1C]">Profile &amp; {linksCount} links</span>
                    <span className="inline-flex items-center gap-1 text-[#0F766E] text-[12px] font-medium">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        check_circle
                      </span>
                      Verified
                    </span>
                  </li>
                  <li className="py-2.5 flex items-center justify-between">
                    <span className="text-[#181C1C]">
                      {draft.experienceList.length} Experience roles ({expBulletsCount} bullets)
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#0F766E] text-[12px] font-medium">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        check_circle
                      </span>
                      Ready
                    </span>
                  </li>
                  <li className="py-2.5 flex items-center justify-between">
                    <span className="text-[#181C1C]">
                      {draft.educationList.length} Education entries
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#0F766E] text-[12px] font-medium">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        check_circle
                      </span>
                      Ready
                    </span>
                  </li>
                  <li className="py-2.5 flex items-center justify-between">
                    <span className="text-[#181C1C]">
                      {draft.projectsList.length} Projects ({projBulletsCount} bullets)
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#0F766E] text-[12px] font-medium">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        check_circle
                      </span>
                      Ready
                    </span>
                  </li>
                  <li className="py-2.5 flex items-center justify-between">
                    <span className="text-[#181C1C]">{skillsCount} Skills extracted</span>
                    <span className="inline-flex items-center gap-1 text-[#0F766E] text-[12px] font-medium">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        check_circle
                      </span>
                      Ready
                    </span>
                  </li>
                </ul>

                <div className="rounded-lg bg-[#E8F3F0] border border-[#005C55]/40 p-4 flex items-start gap-2.5">
                  <span
                    className="material-symbols-outlined text-[20px] text-[#005C55] shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    verified_user
                  </span>
                  <p className="text-[12px] text-[#003733] leading-relaxed">
                    <strong>Verbatim guarantee:</strong> Every date, bullet, and link is kept exactly as extracted. Nothing is invented or rewritten without your approval.
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 pt-1">
                  {pendingJd ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleSaveMaster('job')}
                        disabled={loading}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium disabled:opacity-50 transition-colors"
                      >
                        <span>{loading ? 'Saving…' : 'Save & Match This Job'}</span>
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          arrow_forward
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveMaster('studio')}
                        disabled={loading}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white text-[#181C1C] border border-[#BDC9C6] hover:bg-[#F1F4F3] text-[14px] font-medium disabled:opacity-50 transition-colors"
                      >
                        <span>Save &amp; Edit in Studio</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleSaveMaster('studio')}
                        disabled={loading}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium disabled:opacity-50 transition-colors"
                      >
                        <span>{loading ? 'Saving…' : 'Save & Edit in Studio'}</span>
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          arrow_forward
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveMaster('job')}
                        disabled={loading}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white text-[#181C1C] border border-[#BDC9C6] hover:bg-[#F1F4F3] text-[14px] font-medium disabled:opacity-50 transition-colors"
                      >
                        <span>Save &amp; Match to a Job</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setMode('upload')}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white text-[#181C1C] border border-[#BDC9C6] hover:bg-[#F1F4F3] text-[14px] font-medium transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_back
                    </span>
                    <span>Re-upload different file</span>
                  </button>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
