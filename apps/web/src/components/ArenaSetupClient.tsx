'use client';

import Link from 'next/link';
import { useState } from 'react';

import type { TruthAgendaItem } from '@/lib/intelligence/interview-truth';

export interface ArenaSetupClientProps {
  applicationId: string;
  companyName: string;
  roleTitle: string;
  topProjectName?: string;
  agendaItems?: TruthAgendaItem[];
  truthProbeCount?: number;
}

export function ArenaSetupClient({
  applicationId,
  companyName,
  roleTitle,
  topProjectName,
  agendaItems = [],
  truthProbeCount = 0,
}: ArenaSetupClientProps) {
  const [persona, setPersona] = useState<'technical_lead' | 'founder' | 'recruiter'>('technical_lead');
  const [mode, setMode] = useState<'text' | 'voice'>('text');
  const [length, setLength] = useState<'10' | '15' | '30'>('10');
  const [micStatus, setMicStatus] = useState<'idle' | 'checking' | 'ready' | 'fallback' | 'denied'>('idle');
  const [micNote, setMicNote] = useState('Click Test Mic to check microphone access and live speech recognition.');

  const runMicCheck = async () => {
    setMicStatus('checking');
    setMicNote('Checking microphone access…');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicStatus('denied');
      setMicNote('Microphone API unavailable in this browser — you can still type in Voice mode or switch to Text.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      const w = window as unknown as {
        SpeechRecognition?: unknown;
        webkitSpeechRecognition?: unknown;
      };
      const hasSpeech = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
      if (hasSpeech) {
        setMicStatus('ready');
        setMicNote('Microphone verified · Live speech transcription ready');
      } else {
        setMicStatus('fallback');
        setMicNote('Microphone active, but this browser lacks Web Speech API — you can still type or switch to Text.');
      }
    } catch {
      setMicStatus('denied');
      setMicNote('Microphone permission denied or unavailable — you can still type in Voice mode or switch to Text.');
    }
  };

  const personas = [
    {
      id: 'technical_lead',
      title: 'Strict Senior Engineer',
      desc: 'Probes architecture, edge cases, and vague claims.',
    },
    {
      id: 'founder',
      title: 'Startup Founder',
      desc: 'Tests product ownership, speed, and trade-offs.',
    },
    {
      id: 'recruiter',
      title: 'Friendly HR Screen',
      desc: 'Checks clarity, background, and role alignment.',
    },
  ] as const;

  return (
    <div className="min-h-screen flex flex-col bg-surface-subtle text-on-surface font-body">
      {/* Focused Top Bar */}
      <header className="w-full min-h-14 py-space-2 bg-surface border-b border-outline px-space-4 sm:px-space-6 flex items-center justify-between gap-space-4 shrink-0">
        <div className="flex items-center gap-space-3 min-w-0">
          <Link
            href={`/prep/${applicationId}`}
            className="inline-flex items-center gap-1.5 font-label text-label-md text-on-surface-variant hover:text-on-surface shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Back to Prep</span>
          </Link>

          <div className="w-px h-5 bg-outline hidden sm:block" />

          <span className="hidden sm:inline font-title text-title-sm text-on-surface truncate">
            {roleTitle} · {companyName}
          </span>
        </div>

        <span className="inline-flex items-center px-space-3 py-space-1 rounded-full bg-surface-subtle border border-outline font-mono text-mono-xs text-on-surface-variant tabular-nums shrink-0">
          {length} min • 6 stages
        </span>
      </header>

      {/* Configuration Stage */}
      <main className="flex-1 w-full max-w-[840px] mx-auto border-x border-outline bg-surface flex flex-col divide-y divide-outline">
        <section className="p-space-5 sm:p-space-8 bg-surface-subtle flex flex-col gap-space-2">
          <span className="font-mono text-mono-xs text-primary uppercase tracking-wider">
            PRE-INTERVIEW CALIBRATION · {companyName.toUpperCase()}
          </span>
          <h1 className="font-display text-display-lg-mobile text-obsidian">
            Configure your mock interview
          </h1>
          <p className="font-body text-body-md text-on-surface-subtle text-pretty max-w-prose">
            Practicing for <strong>{roleTitle}</strong> at <strong>{companyName}</strong>
            {topProjectName ? ` — anchored on ${topProjectName}` : ''}. The interviewer probes your real resume claims and JD gaps.
          </p>
        </section>

        {/* Section 1: Interviewer Style */}
        <section className="p-space-5 sm:p-space-8 flex flex-col gap-space-3">
          <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
            01 / INTERVIEWER STYLE
          </span>
          <div
            role="radiogroup"
            aria-label="Interviewer Style"
            className="grid grid-cols-1 md:grid-cols-3 gap-px bg-outline border border-outline"
          >
            {personas.map((p) => {
              const isSelected = persona === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setPersona(p.id)}
                  className={`text-left p-space-5 flex flex-col gap-1.5 transition-colors duration-state-change ${
                    isSelected
                      ? 'bg-primary-container/30'
                      : 'bg-surface hover:bg-surface-subtle'
                  }`}
                >
                  <span className="font-title text-title-sm text-obsidian">{p.title}</span>
                  <span className="font-body text-body-sm text-on-surface-subtle text-pretty">
                    {p.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 2: Format & Duration */}
        <section className="p-space-5 sm:p-space-8 flex flex-col gap-space-4">
          <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
            02 / FORMAT &amp; DURATION
          </span>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-space-5">
            <div className="flex flex-col gap-space-2">
              <span className="font-label text-label-sm text-on-surface-variant">
                Interaction Mode
              </span>
              <div
                role="tablist"
                aria-label="Interaction Mode"
                className="p-space-1 rounded-md border border-outline-strong bg-surface-subtle grid grid-cols-2 gap-space-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'text'}
                  onClick={() => setMode('text')}
                  className={`h-9 px-space-2 rounded font-label text-label-sm transition-colors duration-state-change ${
                    mode === 'text'
                      ? 'bg-obsidian text-on-obsidian'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Text Sparring (Recommended)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'voice'}
                  onClick={() => setMode('voice')}
                  className={`h-9 px-space-2 rounded font-label text-label-sm transition-colors duration-state-change ${
                    mode === 'voice'
                      ? 'bg-obsidian text-on-obsidian'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Live Voice + Mic Check
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-space-2">
              <span className="font-label text-label-sm text-on-surface-variant">
                Session Length
              </span>
              <div
                role="tablist"
                aria-label="Session Length"
                className="p-space-1 rounded-md border border-outline-strong bg-surface-subtle grid grid-cols-3 gap-space-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={length === '10'}
                  onClick={() => setLength('10')}
                  className={`h-9 px-space-2 rounded font-label text-label-sm transition-colors duration-state-change ${
                    length === '10'
                      ? 'bg-obsidian text-on-obsidian'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  10 Min Sprint
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={length === '15'}
                  onClick={() => setLength('15')}
                  className={`h-9 px-space-2 rounded font-label text-label-sm transition-colors duration-state-change ${
                    length === '15'
                      ? 'bg-obsidian text-on-obsidian'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  15 Min Rapid
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={length === '30'}
                  onClick={() => setLength('30')}
                  className={`h-9 px-space-2 rounded font-label text-label-sm transition-colors duration-state-change ${
                    length === '30'
                      ? 'bg-obsidian text-on-obsidian'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  30 Min Full
                </button>
              </div>
            </div>
          </div>

          {mode === 'voice' && (
            <div className="rounded-md border border-outline bg-surface-subtle px-space-4 py-space-3 flex flex-wrap items-center justify-between gap-space-3">
              <div className="flex items-center gap-space-2 min-w-0 flex-1">
                <span
                  className={`material-symbols-outlined text-[18px] shrink-0 ${
                    micStatus === 'ready'
                      ? 'text-success'
                      : micStatus === 'denied' || micStatus === 'fallback'
                        ? 'text-warning'
                        : 'text-primary'
                  }`}
                  aria-hidden="true"
                >
                  mic
                </span>
                <span className="font-body text-body-sm text-obsidian">
                  {micNote}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-space-2 py-space-1 rounded-full font-caption text-caption-xs ${
                    micStatus === 'ready'
                      ? 'bg-success-container text-on-success-container'
                      : micStatus === 'denied' || micStatus === 'fallback'
                        ? 'bg-warning-container text-on-warning-container'
                        : 'bg-surface border border-outline text-on-surface-variant'
                  }`}
                >
                  {micStatus === 'ready'
                    ? 'Ready'
                    : micStatus === 'checking'
                      ? 'Checking…'
                      : micStatus === 'fallback'
                        ? 'Text Fallback'
                        : micStatus === 'denied'
                          ? 'Unavailable'
                          : 'Untested'}
                </span>
                <button
                  type="button"
                  disabled={micStatus === 'checking'}
                  onClick={() => void runMicCheck()}
                  className="h-8 px-3 rounded-full border border-outline bg-surface hover:bg-primary-container/30 font-label text-label-sm text-obsidian disabled:opacity-50 transition-colors"
                >
                  {micStatus === 'checking' ? 'Testing…' : 'Test Mic'}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Section 3: Planned Claim-Defense Syllabus */}
        <section className="p-space-5 sm:p-space-8 bg-surface-subtle flex flex-col gap-space-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
              03 / HIDDEN AGENDA GENERATED FROM YOUR RESUME, TRUTH CHECKS &amp; JD GAPS
            </span>
            {truthProbeCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-primary-container text-primary font-mono text-mono-xs">
                {truthProbeCount} Truth probe{truthProbeCount === 1 ? '' : 's'} active
              </span>
            )}
          </div>

          <ul className="flex flex-col divide-y divide-outline border border-outline bg-surface">
            {agendaItems.length > 0 ? (
              agendaItems.map((item, idx) => (
                <li key={`${item.tag}-${idx}`} className="p-space-4 font-body text-body-md text-obsidian">
                  <span
                    className={`font-mono text-mono-xs mr-space-1 ${
                      item.tone === 'warning' ? 'text-warning' : 'text-primary'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')} / {item.tag}:
                  </span>
                  {item.text}
                </li>
              ))
            ) : (
              <>
                <li className="p-space-4 font-body text-body-md text-obsidian">
                  <span className="font-mono text-mono-xs text-primary mr-space-1">01 / Verify Claim:</span>
                  Implementation trade-offs on {topProjectName ? topProjectName : 'your primary project bullets'}
                </li>
                <li className="p-space-4 font-body text-body-md text-obsidian">
                  <span className="font-mono text-mono-xs text-primary mr-space-1">02 / Deep Dive:</span>
                  Design decisions, edge cases, and failure handling in your work
                </li>
                <li className="p-space-4 font-body text-body-md text-obsidian">
                  <span className="font-mono text-mono-xs text-warning mr-space-1">03 / True Gap Probe:</span>
                  Conceptual reasoning on missing JD stack items without bluffing
                </li>
              </>
            )}
          </ul>
        </section>

        <footer className="p-space-5 sm:p-space-8 bg-surface flex items-center justify-end">
          <Link
            href={`/arena/${applicationId}?persona=${persona}&mode=${mode}&length=${length}`}
            className="h-11 px-space-6 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-md font-semibold inline-flex items-center gap-space-2 transition-colors duration-state-change"
          >
            <span>Enter Interview Room</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_forward
            </span>
          </Link>
        </footer>
      </main>
    </div>
  );
}
