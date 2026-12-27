'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Textarea } from '@/components/ui/FormControls';
import { useSpeechToText } from '@/components/resume-builder/useSpeechToText';
import { useVoicePlayback } from '@/hooks/useVoicePlayback';
import { INTERVIEW_STAGES } from '@/lib/intelligence/interview-truth';

const STAGES = INTERVIEW_STAGES.map((s) => s.label);
const MIN_ANSWER_CHARS = 15;

export interface ArenaRoomClientProps {
  applicationId: string;
  companyName: string;
  roleTitle: string;
  persona: 'technical_lead' | 'founder' | 'recruiter';
  initialMode: 'text' | 'voice';
  durationMinutes: 10 | 15 | 30;
  initialSecondsLeft?: number;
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
  initialSecondsLeft,
  openingQuestion,
  followUpFocus,
  existingSessionId = null,
  existingTranscript = [],
}: ArenaRoomClientProps) {
  const router = useRouter();
  const personaLabel = PERSONA_LABELS[persona];
  const [messages, setMessages] = useState<Message[]>(() => {
    const opening: Message = {
      role: 'interviewer',
      stage: `${personaLabel.toUpperCase()} • RESUME DEEP DIVE`,
      text: openingQuestion,
    };
    if (existingTranscript.length > 0) {
      if (existingTranscript[0]?.role === 'interviewer') {
        return existingTranscript.map((t, i) => ({
          role: t.role,
          stage:
            i === 0
              ? `${personaLabel.toUpperCase()} • RESUME DEEP DIVE`
              : t.role === 'user'
                ? 'YOU'
                : `${personaLabel.toUpperCase()} • FOLLOW-UP ${Math.floor(i / 2)}`,
          text: t.text,
        }));
      }
      const restored = existingTranscript.map((t, i) => ({
        role: t.role,
        stage:
          t.role === 'user'
            ? 'YOU'
            : `${personaLabel.toUpperCase()} • TURN ${Math.floor(i / 2) + 1}`,
        text: t.text,
      }));
      return [opening, ...restored];
    }
    return [opening];
  });
  const [sessionId, setSessionId] = useState<string | null>(existingSessionId);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [startingFresh, setStartingFresh] = useState(false);
  const [voiceMode, setVoiceMode] = useState(initialMode === 'voice');
  const [muted, setMuted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [interimSpeech, setInterimSpeech] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(initialSecondsLeft ?? durationMinutes * 60);
  const [stageIdx, setStageIdx] = useState(() =>
    Math.min(
      STAGES.length - 1,
      existingTranscript.filter((t) => t.role === 'user').length
    )
  );
  const [ending, setEnding] = useState(false);
  const [savedToDb, setSavedToDb] = useState(existingTranscript.length > 0);
  const [apiError, setApiError] = useState<string | null>(null);

  const handleFinalTranscript = useCallback((chunk: string) => {
    const clean = chunk.trim();
    if (!clean) return;
    setInput((prev) => (prev.trim() ? `${prev.trim()} ${clean}` : clean));
  }, []);

  const speech = useSpeechToText(handleFinalTranscript, setInterimSpeech);
  const playback = useVoicePlayback(initialMode === 'voice');

  const combinedInput = interimSpeech.trim()
    ? `${input.trim()}${input.trim() ? ' ' : ''}${interimSpeech.trim()}`
    : input.trim();
  const userTurnCount = messages.filter((m) => m.role === 'user').length;
  const trimmedLen = combinedInput.length;
  const isExpired = secondsLeft <= 0;
  const isAnswerTooShort = trimmedLen > 0 && trimmedLen < MIN_ANSWER_CHARS;

  // Real ticking countdown timer from selected duration
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [secondsLeft > 0]);

  const toggleVoiceMode = () => {
    setVoiceError(null);
    if (!voiceMode) {
      setVoiceMode(true);
      playback.setEnabled(true);
    } else {
      speech.stop();
      playback.stop();
      setInterimSpeech('');
      setVoiceMode(false);
    }
  };

  const toggleMicListening = () => {
    setVoiceError(null);
    if (speech.listening) {
      speech.stop();
      setMuted(true);
      return;
    }
    playback.stop();
    setMuted(false);
    if (!speech.supported) {
      setVoiceError('Web Speech API is unavailable in this browser. Type your answer below or switch to Text.');
      return;
    }
    speech.start();
  };

  const ensureSession = async (): Promise<string | null> => {
    if (sessionId) return sessionId;
    try {
      const res = await fetch('/api/interview/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId,
          persona,
          mode: voiceMode ? 'voice' : 'text',
          openingQuestion,
          durationMinutes,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        session_id?: string;
        sessionId?: string;
        id?: string;
        error?: string;
      };
      if (!res.ok) {
        setApiError(`Start session failed (HTTP ${res.status}): ${data.error || 'Unknown error'}`);
        return null;
      }
      const id = data.session_id ?? data.sessionId ?? data.id ?? null;
      if (!id) {
        setApiError('Start session succeeded but returned no sessionId.');
        return null;
      }
      setSessionId(id);
      return id;
    } catch (err) {
      setApiError(`Network error starting session: ${err instanceof Error ? err.message : 'Unknown error'}`);
      return null;
    }
  };

  const handleEndAndEvaluate = async () => {
    setApiError(null);
    if (!sessionId || userTurnCount < 2) {
      setApiError(
        `Answer at least 2 questions before generating your evaluated report (${userTurnCount}/2 answered).`
      );
      return;
    }
    speech.stop();
    playback.stop();
    setInterimSpeech('');
    setEnding(true);
    try {
      const res = await fetch('/api/interview/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          applicationId,
          durationSeconds: Math.max(0, durationMinutes * 60 - secondsLeft),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok && res.status !== 409) {
        setApiError(
          `Report generation failed (HTTP ${res.status}): ${data.error || 'Unknown error'}`
        );
        setEnding(false);
        return;
      }
      router.push(`/report/${applicationId}`);
    } catch (err) {
      setApiError(
        `Network error generating report: ${err instanceof Error ? err.message : 'Unknown error'}`
      );
      setEnding(false);
    }
  };

  const handleStartFreshRound = async () => {
    setApiError(null);
    speech.stop();
    playback.stop();
    setInterimSpeech('');
    setStartingFresh(true);
    try {
      const res = await fetch('/api/interview/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId,
          persona,
          mode: voiceMode ? 'voice' : 'text',
          openingQuestion,
          durationMinutes,
          forceNew: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sessionId?: string;
        error?: string;
      };
      if (!res.ok || !data.sessionId) {
        setApiError(
          `Could not start fresh round (HTTP ${res.status}): ${data.error || 'Unknown error'}`
        );
        return;
      }
      setSessionId(data.sessionId);
      setMessages([
        {
          role: 'interviewer',
          stage: `${personaLabel.toUpperCase()} • RESUME DEEP DIVE`,
          text: openingQuestion,
        },
      ]);
      setSecondsLeft(durationMinutes * 60);
      setStageIdx(0);
      setInput('');
      setSavedToDb(false);
    } catch (err) {
      setApiError(
        `Network error starting fresh round: ${err instanceof Error ? err.message : 'Unknown error'}`
      );
    } finally {
      setStartingFresh(false);
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = combinedInput;
    if (isExpired || text.length < MIN_ANSWER_CHARS || sending) return;

    speech.stop();
    playback.stop();
    setInterimSpeech('');
    setApiError(null);
    setSending(true);

    try {
      const sid = await ensureSession();
      if (!sid) {
        setSending(false);
        return;
      }
      setMessages((prev) => [...prev, { role: 'user', stage: 'YOU', text }]);
      setInput('');

      const res = await fetch('/api/interview/text-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sid,
          applicationId,
          userMessage: text,
          openingQuestion,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        interviewer_reply?: string;
        error?: string;
      };
      if (!res.ok) {
        setApiError(`Turn failed (HTTP ${res.status}): ${data.error || 'Unknown error'}`);
        setSending(false);
        return;
      }
      const replyText = data.reply ?? data.interviewer_reply;
      if (!replyText) {
        setApiError('Turn succeeded but returned no interviewer reply.');
        setSending(false);
        return;
      }
      setSavedToDb(true);
      setMessages((prev) => [
        ...prev,
        {
          role: 'interviewer',
          stage: `${personaLabel.toUpperCase()} • FOLLOW-UP`,
          text: replyText,
        },
      ]);
      setStageIdx((s) => Math.min(STAGES.length - 1, s + 1));
      if (voiceMode && playback.enabled) {
        playback.speak(replyText);
      }
    } catch (err) {
      setApiError(`Network error sending turn: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setSending(false);
    }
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
            {savedToDb ? 'Transcript Saved' : personaLabel}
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
          <button
            type="button"
            disabled={ending}
            onClick={() => void handleEndAndEvaluate()}
            className="h-9 px-space-4 rounded-full border border-error/30 bg-surface hover:bg-error-container font-label text-label-sm text-error inline-flex items-center transition-colors duration-state-change disabled:opacity-50"
          >
            {ending ? 'Generating Report…' : 'End & Generate Report'}
          </button>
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
                <div className="flex items-center gap-2">
                  {voiceMode && playback.supported && (
                    <button
                      type="button"
                      onClick={() => (playback.speaking ? playback.stop() : playback.speak(m.text))}
                      className="inline-flex items-center gap-1 px-2.5 py-space-1 rounded-full border border-outline bg-surface hover:bg-surface-subtle font-label text-label-sm text-on-surface-variant"
                    >
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        {playback.speaking ? 'stop_circle' : 'volume_up'}
                      </span>
                      <span>{playback.speaking ? 'Stop audio' : 'Read aloud'}</span>
                    </button>
                  )}
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-space-1 rounded-full bg-primary-container text-primary font-mono text-mono-xs">
                    Active Probe
                  </span>
                </div>
              )}
            </div>
            <p className="font-body text-body-md text-obsidian leading-relaxed text-pretty">
              {m.text}
            </p>
          </article>
        ))}
      </main>

      <footer className="sticky bottom-0 w-full max-w-[820px] mx-auto border-x border-t border-outline bg-surface p-space-4 sm:p-space-6 shrink-0">
        {apiError && (
          <p
            role="alert"
            className="mb-space-2 rounded-md border border-error/40 bg-error-container px-3 py-2 text-[12px] text-on-error-container"
          >
            {apiError}
          </p>
        )}
        {(voiceError || speech.error) && (
          <p className="mb-space-2 rounded-md border border-warning/40 bg-warning-container/60 px-3 py-1.5 text-[12px] text-on-warning-container">
            {voiceError || speech.error}
          </p>
        )}
        {isExpired && (
          <div
            role="status"
            className="mb-space-3 rounded-lg border border-warning/40 bg-warning-container/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
          >
            <p className="text-[12.5px] font-medium text-on-warning-container">
              Time&apos;s up (00:00). Generate your report from this round or start a fresh session.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {sessionId && userTurnCount >= 2 && (
                <button
                  type="button"
                  disabled={ending}
                  onClick={() => void handleEndAndEvaluate()}
                  className="h-8 px-3.5 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-sm disabled:opacity-50"
                >
                  {ending ? 'Generating Report…' : 'End & Generate Report'}
                </button>
              )}
              <button
                type="button"
                disabled={startingFresh}
                onClick={() => void handleStartFreshRound()}
                className="h-8 px-3.5 rounded-full border border-outline bg-surface text-obsidian hover:bg-surface-subtle font-label text-label-sm disabled:opacity-50"
              >
                {startingFresh ? 'Starting…' : 'Start Fresh Round'}
              </button>
            </div>
          </div>
        )}
        <form onSubmit={send} className="flex flex-col gap-space-3">
          {voiceMode ? (
            <div className="flex flex-col gap-space-2">
              <div className="flex flex-wrap items-center justify-between gap-space-3 py-space-1">
                <div className="flex items-center gap-space-3">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      speech.listening
                        ? 'bg-primary text-on-primary'
                        : playback.speaking
                          ? 'bg-primary-container text-primary'
                          : 'bg-surface-subtle border border-outline text-on-surface-variant'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      {speech.listening ? 'mic' : playback.speaking ? 'volume_up' : 'graphic_eq'}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-title text-title-sm text-obsidian">
                      {speech.listening
                        ? 'Listening… speak now'
                        : playback.speaking
                          ? 'AI Speaking…'
                          : muted
                            ? 'Mic paused — click Start Speaking or edit below'
                            : 'Voice ready — click Start Speaking or edit below'}
                    </span>
                    <span className="font-body text-body-sm text-on-surface-variant">
                      Live transcript is editable so you can fix acronyms before sending.
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isExpired}
                    onClick={toggleMicListening}
                    className={`h-9 px-3.5 rounded-full font-label text-label-sm inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
                      speech.listening
                        ? 'bg-error-container border border-error/40 text-error'
                        : 'bg-primary text-on-primary hover:bg-obsidian'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      {speech.listening ? 'mic_off' : 'mic'}
                    </span>
                    <span>{speech.listening ? 'Pause Mic' : 'Start Speaking'}</span>
                  </button>
                  {playback.supported && (
                    <button
                      type="button"
                      onClick={() => playback.setEnabled((prev) => !prev)}
                      className="h-9 px-3 rounded-full border border-outline bg-surface hover:bg-surface-subtle font-label text-label-sm text-obsidian inline-flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        {playback.enabled ? 'volume_up' : 'volume_off'}
                      </span>
                      <span>{playback.enabled ? 'Voice Reply: On' : 'Voice Reply: Off'}</span>
                    </button>
                  )}
                </div>
              </div>

              <Textarea
                id="arena-voice-transcript"
                name="arenaVoiceTranscript"
                rows={3}
                disabled={isExpired}
                placeholder={
                  isExpired
                    ? 'Time expired — generate your report or start a fresh round.'
                    : 'Your spoken answer appears here — or type/edit technical terms directly...'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                className="resize-none disabled:opacity-60"
              />
              {interimSpeech.trim() && (
                <p className="text-[12px] italic text-on-surface-variant">
                  Hearing: {interimSpeech}
                </p>
              )}
              {isAnswerTooShort && (
                <p className="text-[11.5px] text-warning font-medium">
                  Write at least {MIN_ANSWER_CHARS} characters to submit ({trimmedLen}/{MIN_ANSWER_CHARS})
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <Textarea
                id="arena-answer-input"
                name="arenaAnswer"
                rows={3}
                disabled={isExpired}
                placeholder={
                  isExpired
                    ? 'Time expired — generate your report or start a fresh round.'
                    : 'Explain your architecture, trade-offs, and metrics clearly...'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                className="resize-none disabled:opacity-60"
              />
              {isAnswerTooShort && (
                <p className="text-[11.5px] text-warning font-medium">
                  Write at least {MIN_ANSWER_CHARS} characters to submit ({trimmedLen}/{MIN_ANSWER_CHARS})
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-space-3 pt-space-2 border-t border-outline">
            <div className="flex items-center gap-space-3">
              <button
                type="button"
                disabled={isExpired}
                onClick={toggleVoiceMode}
                className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface-variant hover:text-obsidian disabled:opacity-40"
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
              disabled={sending || isExpired || trimmedLen < MIN_ANSWER_CHARS}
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
