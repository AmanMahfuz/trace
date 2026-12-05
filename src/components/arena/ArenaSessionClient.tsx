'use client';

import { useState } from 'react';
import Link from 'next/link';
import { TextArenaPanel, type ArenaTurn } from '@/components/arena/TextArenaPanel';

type ArenaMode = 'voice' | 'text';
type Persona = 'recruiter' | 'technical_lead' | 'founder';

export function ArenaSessionClient({
  applicationId,
  companyName,
  roleTitle,
  existingSessionId,
  initialPersona,
  initialTranscript,
}: {
  applicationId: string;
  companyName: string;
  roleTitle: string;
  existingSessionId: string | null;
  initialPersona: string;
  initialTranscript: ArenaTurn[];
}) {
  const [sessionId, setSessionId] = useState<string | null>(existingSessionId);
  const [persona, setPersona] = useState<Persona>(
    (['recruiter', 'technical_lead', 'founder'].includes(initialPersona)
      ? initialPersona
      : 'technical_lead') as Persona
  );
  const [mode, setMode] = useState<ArenaMode>('voice');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartSession = async (preferredMode: ArenaMode) => {
    setIsStarting(true);
    setError(null);
    setFallbackNotice(null);

    try {
      // Pre-flight microphone check when launching in Voice mode
      let resolvedMode: ArenaMode = preferredMode;
      if (preferredMode === 'voice') {
        try {
          if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            stream.getTracks().forEach((track) => track.stop());
          } else {
            resolvedMode = 'text';
            setFallbackNotice('Microphone API unavailable — switched automatically to Text Sparring Mode.');
          }
        } catch {
          resolvedMode = 'text';
          setFallbackNotice('Microphone access blocked or unavailable — switched automatically to Text Sparring Mode.');
        }
      }

      const res = await fetch('/api/interview/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId,
          persona,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to start interview session');

      setSessionId(data.sessionId);
      setMode(resolvedMode);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not initialize interview');
    } finally {
      setIsStarting(false);
    }
  };

  const handleSwitchToVoice = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setFallbackNotice(null);
      setMode('voice');
    } catch {
      setFallbackNotice('Microphone permission is still blocked — continuing in Text Sparring Mode.');
      setMode('text');
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-surface-canvas text-ink-primary">
      {/* Full-Bleed Focus Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle bg-surface-card px-6 py-3.5">
        <div className="flex items-center gap-3">
          <Link
            href={`/prep/${applicationId}`}
            className="rounded-lg border border-border-subtle bg-surface-canvas px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink-primary"
          >
            ← Prep Room
          </Link>
          <div>
            <h1 className="text-sm font-bold text-ink-primary">
              Interview Arena • {companyName}
            </h1>
            <p className="text-[11px] text-ink-secondary">{roleTitle}</p>
          </div>
        </div>

        {/* Mode Segmented Toggle */}
        {sessionId && (
          <div className="flex items-center rounded-xl border border-border-subtle bg-surface-canvas p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => void handleSwitchToVoice()}
              className={`rounded-lg px-3 py-1 transition cursor-pointer ${
                mode === 'voice'
                  ? 'bg-brand-primary text-white'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              Voice Live
            </button>
            <button
              type="button"
              onClick={() => setMode('text')}
              className={`rounded-lg px-3 py-1 transition cursor-pointer ${
                mode === 'text'
                  ? 'bg-brand-primary text-white'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              Text Mode
            </button>
          </div>
        )}
      </header>

      {fallbackNotice && (
        <div className="border-b border-border-subtle bg-surface-muted px-6 py-2 text-xs font-medium text-status-warning">
          {fallbackNotice}
        </div>
      )}

      {/* Main Arena Stage */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col p-6">
        {!sessionId ? (
          <div className="my-auto rounded-2xl border border-border-subtle bg-surface-card p-8">
            <span className="text-[11px] font-bold tracking-wider text-brand-primary uppercase">
              Pre-Interview Simulation (1 Credit)
            </span>
            <h2 className="mt-1 text-xl font-bold text-ink-primary">
              Choose your interviewer persona
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              Questions are grounded strictly in your locked resume claims, true skill gaps, and past rejection weak areas.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(
                [
                  ['recruiter', 'Recruiter Screen', 'Eligibility, project clarity & baseline fit'],
                  ['technical_lead', 'Technical Lead', 'Architecture tradeoffs, DB & stack depth'],
                  ['founder', 'Startup Founder', 'Product ownership, speed & 0-to-1 execution'],
                ] as const
              ).map(([key, title, desc]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPersona(key)}
                  className={`rounded-xl border p-4 text-left transition cursor-pointer ${
                    persona === key
                      ? 'border-brand-primary bg-surface-canvas'
                      : 'border-border-subtle bg-surface-card hover:bg-surface-canvas'
                  }`}
                >
                  <p className="text-xs font-bold text-ink-primary">{title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{desc}</p>
                </button>
              ))}
            </div>

            {error && (
              <p className="mt-4 rounded-xl bg-surface-muted px-3.5 py-2 text-xs font-medium text-status-danger">
                {error}
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isStarting}
                onClick={() => void handleStartSession('voice')}
                className="rounded-xl bg-brand-primary px-5 py-2.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                {isStarting ? 'Starting Arena...' : 'Start Voice Interview →'}
              </button>
              <button
                type="button"
                disabled={isStarting}
                onClick={() => void handleStartSession('text')}
                className="rounded-xl border border-border-subtle bg-surface-canvas px-4 py-2.5 text-xs font-semibold text-ink-primary hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
              >
                Start in Text Mode (No Mic)
              </button>
            </div>
          </div>
        ) : mode === 'text' ? (
          <div className="flex-1">
            <TextArenaPanel
              sessionId={sessionId}
              applicationId={applicationId}
              companyName={companyName}
              roleTitle={roleTitle}
              initialTranscript={initialTranscript}
              onSwitchToVoice={() => void handleSwitchToVoice()}
            />
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-border-subtle bg-surface-card p-8 text-center">
            <p className="text-sm font-bold text-ink-primary">
              Voice Live Session Active ({persona.replace('_', ' ')})
            </p>
            <p className="mt-1 max-w-md text-xs text-ink-secondary">
              Speak clearly into your microphone, or switch to Text Mode in the top right if you prefer typing.
            </p>
            <button
              type="button"
              onClick={() => setMode('text')}
              className="mt-5 rounded-xl border border-border-subtle bg-surface-canvas px-4 py-2 text-xs font-semibold text-ink-primary hover:bg-surface-muted cursor-pointer"
            >
              Switch to Text Mode
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
