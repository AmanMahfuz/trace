'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Textarea } from '@/components/ui/FormControls';

const STAGES = ['1. Intro', '2. Resume Deep Dive', '3. Technical', '4. Scenario', '5. Behavioral', '6. Q&A'];

export interface ArenaRoomClientProps {
  applicationId: string;
  companyName: string;
  roleTitle: string;
  persona: 'technical_lead' | 'founder' | 'recruiter';
  initialMode: 'text' | 'voice';
  durationMinutes: 15 | 30;
  openingQuestion: string;
  followUpFocus: string[];
  existingSessionId?: string | null;
  existingTranscript?: Array<{ role: 'user' | 'interviewer'; text: string }>;
}

interface Message {
  role: 'interviewer' | 'user';
  stage: string;
  text: string;
}

const PERSONA_LABELS: Record<ArenaRoomClientProps['persona'], string> = {
  technical_lead: 'Strict Senior Engineer',
  founder: 'Startup Founder',
  recruiter: 'Friendly HR Screen',
};

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ArenaRoomClient({
  applicationId,
  companyName,
  roleTitle,
  persona,
  initialMode,
  durationMinutes,
  openingQuestion,
  followUpFocus,
  existingSessionId = null,
  existingTranscript = [],
}: ArenaRoomClientProps) {
  const personaLabel = PERSONA_LABELS[persona];
  const [messages, setMessages] = useState<Message[]>(() => {
    if (existingTranscript.length > 0) {
      return existingTranscript.map((t, i) => ({
        role: t.role,
        stage: t.role === 'user' ? 'YOU' : `${personaLabel.toUpperCase()} • TURN ${Math.floor(i / 2) + 1}`,
        text: t.text,
      }));
    }
    return [
      {
        role: 'interviewer',
        stage: `${personaLabel.toUpperCase()} • RESUME DEEP DIVE`,
        text: openingQuestion,
      },
    ];
  });
  const [sessionId, setSessionId] = useState<string | null>(existingSessionId);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [voiceMode, setVoiceMode] = useState(initialMode === 'voice');
  const [muted, setMuted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(durationMinutes * 60);
  const [stageIdx, setStageIdx] = useState(1);
  const followUpIdxRef = useRef(0);

  // Real ticking countdown timer from selected duration
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [secondsLeft > 0]);

  const toggleVoiceMode = async () => {
    setVoiceError(null);
    if (!voiceMode) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setVoiceError('Microphone API unavailable in this browser. Staying in text mode.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        setVoiceMode(true);
      } catch {
        setVoiceError('Microphone permission denied or unavailable. Continuing in text mode.');
      }
    } else {
      setVoiceMode(false);
    }
  };

  const ensureSession = async (): Promise<string | null> => {
    if (sessionId) return sessionId;
    try {
      const res = await fetch('/api/interview/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId, persona }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { sessionId?: string; id?: string };
      const id = data.sessionId ?? data.id ?? null;
      if (id) setSessionId(id);
      return id;
    } catch {
      return null;
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    setMessages((prev) => [...prev, { role: 'user', stage: 'YOU', text }]);
    setInput('');
    setSending(true);

    try {
      const sid = await ensureSession();
      if (sid) {
        const res = await fetch('/api/interview/text-turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: sid, applicationId, userMessage: text }),
        });
        if (res.ok) {
          const data = (await res.json()) as { interviewer_reply?: string };
          if (data.interviewer_reply) {
            setMessages((prev) => [
              ...prev,
              {
                role: 'interviewer',
                stage: `${personaLabel.toUpperCase()} • FOLLOW-UP`,
                text: data.interviewer_reply!,
              },
            ]);
            setStageIdx((s) => Math.min(STAGES.length - 1, s + 1));
            setSending(false);
            return;
          }
        }
      }
    } catch {
      // fall through to grounded local follow-up
    }

    const topic = followUpFocus[followUpIdxRef.current % Math.max(1, followUpFocus.length)];
    followUpIdxRef.current += 1;
    const groundedFollowUp = topic
      ? `Thanks. Connecting that to ${roleTitle} at ${companyName}, how would you approach ${topic} in production—and what trade-offs would you watch first?`
      : `Thanks. For ${roleTitle} at ${companyName}, what was the hardest technical trade-off in that work, and how would you validate it under heavier load?`;

    setMessages((prev) => [
      ...prev,
      {
        role: 'interviewer',
        stage: `${personaLabel.toUpperCase()} • DIGGING DEEPER`,
        text: groundedFollowUp,
      },
    ]);
    setStageIdx((s) => Math.min(STAGES.length - 1, s + 1));
    setSending(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-subtle text-on-surface font-body">
      <header className="sticky top-0 z-30 w-full min-h-14 py-space-2 bg-surface border-b border-outline px-space-4 sm:px-space-6 flex flex-wrap items-center justify-between gap-space-3 shrink-0">
        <div className="flex items-center gap-space-3 shrink-0">
          <Link
            href={`/prep/${applicationId}`}
            className="inline-flex items-center gap-1 font-label text-label-sm text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
          </Link>
          <span className="font-title text-title-sm text-on-surface">
            {roleTitle} · {companyName}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5 font-caption text-caption-xs text-success">
            <span className="w-1.5 h-1.5 rounded-full bg-success-dot" aria-hidden="true" />
            {personaLabel}
          </span>
        </div>

        <nav aria-label="Interview stages" className="hidden lg:flex items-center gap-1.5 font-mono text-mono-xs shrink-0">
          {STAGES.map((s, i) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              {i > 0 && <span className="text-outline-strong">•</span>}
              <span
                className={
                  i === stageIdx
                    ? 'px-2.5 py-space-1 rounded-full bg-primary-container text-primary'
                    : 'text-muted'
                }
              >
                {s}
              </span>
            </span>
          ))}
        </nav>

        <div className="flex items-center gap-space-2 shrink-0">
          <span
            aria-label="Time remaining"
            className={`px-space-3 py-space-1 rounded-md border font-mono text-mono-sm tabular-nums ${
              secondsLeft <= 60
                ? 'bg-error-container border-error/40 text-error'
                : 'bg-surface-subtle border-outline text-on-surface'
            }`}
          >
            {formatClock(secondsLeft)}
          </span>
          <Link
            href={`/report/${applicationId}`}
            className="h-9 px-space-4 rounded-full border border-error/30 bg-surface hover:bg-error-container font-label text-label-sm text-error inline-flex items-center transition-colors duration-state-change"
          >
            End &amp; Generate Report
          </Link>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[820px] mx-auto border-x border-outline bg-surface divide-y divide-outline flex flex-col">
        {messages.map((m, idx) => (
          <article
            key={idx}
            className={`p-space-5 sm:p-space-6 flex flex-col gap-space-2 ${
              m.role === 'user'
                ? 'bg-surface-subtle'
                : idx === messages.length - 1
                  ? 'bg-primary-container/20'
                  : 'bg-surface'
            }`}
          >
            <div className="flex items-center justify-between gap-space-2">
              <span
                className={`font-mono text-mono-xs uppercase tracking-wider ${
                  m.role === 'interviewer' ? 'text-primary' : 'text-on-surface-variant'
                }`}
              >
                {m.stage}
              </span>
              {m.role === 'interviewer' && idx === messages.length - 1 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-space-1 rounded-full bg-primary-container text-primary font-mono text-mono-xs">
                  Active Probe
                </span>
              )}
            </div>
            <p className="font-body text-body-md text-obsidian leading-relaxed text-pretty">
              {m.text}
            </p>
          </article>
        ))}
      </main>

      <footer className="sticky bottom-0 w-full max-w-[820px] mx-auto border-x border-t border-outline bg-surface p-space-4 sm:p-space-6 shrink-0">
        {voiceError && (
          <p className="mb-space-2 rounded-md border border-warning/40 bg-warning-container/60 px-3 py-1.5 text-[12px] text-on-warning-container">
            {voiceError}
          </p>
        )}
        <form onSubmit={send} className="flex flex-col gap-space-3">
          {voiceMode ? (
            <div className="flex items-center justify-between gap-space-4 py-space-2">
              <div className="flex items-center gap-space-3">
                <div className="w-10 h-10 rounded-full bg-primary-container text-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    graphic_eq
                  </span>
                </div>
                <div className="flex flex-col gap-space-1">
                  <span className="font-title text-title-sm text-obsidian">
                    {muted ? 'Microphone Muted' : 'Listening • Your turn to speak'}
                  </span>
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Live transcription streams automatically as you answer.
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <Textarea
              id="arena-answer-input"
              name="arenaAnswer"
              rows={3}
              placeholder="Explain your architecture, trade-offs, and metrics clearly..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="resize-none"
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-space-3 pt-space-2 border-t border-outline">
            <div className="flex items-center gap-space-3">
              {voiceMode && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface-variant hover:text-obsidian"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    {muted ? 'mic' : 'mic_off'}
                  </span>
                  <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={toggleVoiceMode}
                className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface-variant hover:text-obsidian"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  {voiceMode ? 'keyboard' : 'graphic_eq'}
                </span>
                <span>{voiceMode ? 'Switch to Text' : 'Switch to Voice'}</span>
              </button>
              <span className="hidden sm:inline font-mono text-mono-xs text-muted">
                No scores shown until session ends
              </span>
            </div>

            <button
              type="submit"
              disabled={sending || (!voiceMode && !input.trim())}
              className="h-10 px-space-5 rounded-full bg-obsidian text-on-obsidian hover:bg-primary font-label text-label-sm transition-colors duration-state-change disabled:opacity-40"
            >
              {sending ? 'Sending…' : 'Finish Turn ↵'}
            </button>
          </div>
        </form>
      </footer>
    </div>
  );
}
