'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Textarea } from '@/components/ui/FormControls';

const STAGES = ['1. Intro', '2. Resume Deep Dive', '3. Technical', '4. Scenario', '5. Behavioral', '6. Q&A'];

export default function InterviewRoomPage() {
  const params = useParams<{ id: string }>();
  const appId = params?.id || 'demo-session-1';

  const [messages, setMessages] = useState([
    {
      role: 'interviewer',
      stage: 'SENIOR ENGINEER • RESUME DEEP DIVE',
      text: 'Walk me through your primary project architecture—why did you choose this database and API design, and what breaks at 100x concurrent users?',
    },
  ]);
  const [input, setInput] = useState('');
  const [voiceMode, setVoiceMode] = useState(false);
  const [muted, setMuted] = useState(false);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    setMessages((prev) => [
      ...prev,
      { role: 'user', stage: 'YOU', text: input.trim() },
      {
        role: 'interviewer',
        stage: 'SENIOR ENGINEER • DIGGING DEEPER',
        text: 'Good. Now what happens to query latency once you have 500,000 rows and every query evaluates user-level isolation? How do you structure the index?',
      },
    ]);
    setInput('');
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-subtle text-on-surface font-body">
      {/* Top Session Telemetry Bar (56px, #FFFFFF) */}
      <header className="sticky top-0 z-30 w-full min-h-14 py-space-2 bg-surface border-b border-outline px-space-4 sm:px-space-6 flex flex-wrap items-center justify-between gap-space-3 shrink-0">
        <div className="flex items-center gap-space-3 shrink-0">
          <span className="font-title text-title-sm text-on-surface">
            Live Arena • Strict Senior Engineer
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5 font-caption text-caption-xs text-success">
            <span className="w-1.5 h-1.5 rounded-full bg-success-dot" aria-hidden="true" />
            Transcript Auto-Saved
          </span>
        </div>

        {/* 6-Stage Progress Stepper */}
        <nav aria-label="Interview stages" className="hidden lg:flex items-center gap-1.5 font-mono text-mono-xs shrink-0">
          {STAGES.map((s, i) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              {i > 0 && <span className="text-outline-strong">•</span>}
              <span
                className={
                  i === 1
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
          <span className="px-space-3 py-space-1 rounded-md bg-surface-subtle border border-outline font-mono text-mono-sm text-on-surface tabular-nums">
            24:10
          </span>
          <Link
            href={`/report/${appId}`}
            className="h-9 px-space-4 rounded-full border border-error/30 bg-surface hover:bg-error-container font-label text-label-sm text-error inline-flex items-center transition-colors duration-state-change"
          >
            End &amp; Generate Report
          </Link>
        </div>
      </header>

      {/* Architectural Transcript Stage (max-w-820px) */}
      <main className="flex-1 w-full max-w-[820px] mx-auto border-x border-outline bg-surface divide-y divide-outline flex flex-col">
        {messages.map((m, idx) => (
          <article
            key={idx}
            className={`p-space-5 sm:p-space-6 flex flex-col gap-space-2 ${
              m.role === 'user' ? 'bg-surface-subtle' : idx === messages.length - 1 ? 'bg-primary-container/20' : 'bg-surface'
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

      {/* Bottom Sticky Voice & Composer Dock (max-w-820px) */}
      <footer className="sticky bottom-0 w-full max-w-[820px] mx-auto border-x border-t border-outline bg-surface p-space-4 sm:p-space-6 shrink-0">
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

              <div className="flex items-center gap-space-1 h-8 px-space-3 rounded-md bg-surface-subtle border border-outline" aria-hidden="true">
                <span className={`w-1 h-5 rounded-full bg-primary ${muted ? 'opacity-30' : 'wave-bar'}`} />
                <span className={`w-1 h-7 rounded-full bg-primary ${muted ? 'opacity-30' : 'wave-bar wave-bar-2'}`} />
                <span className={`w-1 h-4 rounded-full bg-primary ${muted ? 'opacity-30' : 'wave-bar wave-bar-3'}`} />
                <span className={`w-1 h-8 rounded-full bg-primary ${muted ? 'opacity-30' : 'wave-bar wave-bar-4'}`} />
                <span className={`w-1 h-6 rounded-full bg-primary ${muted ? 'opacity-30' : 'wave-bar wave-bar-5'}`} />
              </div>
            </div>
          ) : (
            <Textarea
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
                onClick={() => setVoiceMode((v) => !v)}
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
              className="h-10 px-space-5 rounded-full bg-obsidian text-on-obsidian hover:bg-primary font-label text-label-sm transition-colors duration-state-change"
            >
              Finish Turn ↵
            </button>
          </div>
        </form>
      </footer>
    </div>
  );
}
