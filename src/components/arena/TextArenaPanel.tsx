'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  assessTranscriptSufficiency,
  MIN_SUBSTANTIVE_CANDIDATE_TURNS,
} from '@/lib/intelligence/interview-evidence';

export interface ArenaTurn {
  role: 'user' | 'interviewer';
  text: string;
  timestamp: string;
}

export function TextArenaPanel({
  sessionId,
  applicationId,
  companyName,
  roleTitle,
  initialTranscript,
  onSwitchToVoice,
}: {
  sessionId: string;
  applicationId: string;
  companyName: string;
  roleTitle: string;
  initialTranscript: ArenaTurn[];
  onSwitchToVoice?: () => void;
}) {
  const router = useRouter();
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const [transcript, setTranscript] = useState<ArenaTurn[]>(
    initialTranscript.length > 0
      ? initialTranscript
      : [
          {
            role: 'interviewer',
            text: `Welcome to your ${roleTitle} interview at ${companyName}. Walk me through the architecture of the strongest project on your resume and the hardest tradeoff you made.`,
            timestamp: new Date().toISOString(),
          },
        ]
  );
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [shouldConclude, setShouldConclude] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  const handleSendTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isSending || isEvaluating) return;

    const optimisticUserTurn: ArenaTurn = {
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    setTranscript((prev) => [...prev, optimisticUserTurn]);
    setInput('');
    setIsSending(true);
    setError(null);

    try {
      const res = await fetch('/api/interview/text-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          applicationId,
          userMessage: trimmed,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to send interview response');

      setTranscript(data.transcript);
      if (data.shouldConclude) {
        setShouldConclude(true);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setIsSending(false);
    }
  };

  const handleFinishAndScore = async () => {
    setIsEvaluating(true);
    setError(null);

    try {
      const res = await fetch('/api/interview/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          applicationId,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to evaluate session');

      router.push(`/report/${sessionId}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Evaluation failed');
      setIsEvaluating(false);
    }
  };

  return (
    <div className="flex h-full flex-col rounded-2xl border border-border-subtle bg-surface-raised">
      {/* Top Mode & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="rounded-md bg-surface-sunken px-2.5 py-1 text-xs font-semibold text-action-primary">
            Text Sparring Mode
          </span>
          <span className="text-xs text-content-secondary">
            {companyName} • {roleTitle}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onSwitchToVoice && (
            <button
              type="button"
              onClick={onSwitchToVoice}
              className="rounded-xl border border-border-subtle bg-surface-page px-3 py-1.5 text-xs font-medium text-content-secondary hover:text-content-primary cursor-pointer"
            >
              Switch to Voice Mic
            </button>
          )}
          <button
            type="button"
            disabled={isEvaluating || !assessTranscriptSufficiency(transcript).sufficient}
            title={
              !assessTranscriptSufficiency(transcript).sufficient
                ? `Provide at least ${MIN_SUBSTANTIVE_CANDIDATE_TURNS} substantive responses before scoring`
                : undefined
            }
            onClick={handleFinishAndScore}
            className="rounded-xl bg-action-primary px-4 py-1.5 text-xs font-semibold text-content-on-action hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {isEvaluating ? 'Generating Scorecard...' : 'End & Score Interview →'}
          </button>
        </div>
      </div>

      {/* Transcript Stream */}
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {transcript.map((turn, idx) => {
          const isInterviewer = turn.role === 'interviewer';
          return (
            <div
              key={`${turn.timestamp}-${idx}`}
              className={`flex flex-col ${isInterviewer ? 'items-start' : 'items-end'}`}
            >
              <span className="mb-1 text-xs font-semibold text-content-secondary uppercase">
                {isInterviewer ? 'Interviewer' : 'You'}
              </span>
              <div
                className={`max-w-xl rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                  isInterviewer
                    ? 'border border-border-subtle bg-surface-page text-content-primary'
                    : 'bg-action-primary text-content-on-action'
                }`}
              >
                {turn.text}
              </div>
            </div>
          );
        })}

        {isSending && (
          <div className="text-xs font-medium text-content-secondary">
            Interviewer is reviewing your answer...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Reply Input Box */}
      <form
        onSubmit={handleSendTurn}
        className="border-t border-border-subtle bg-surface-page p-4"
      >
        {error && (
          <p className="mb-2 rounded-lg bg-surface-sunken px-3 py-1.5 text-xs font-medium text-status-risk-content">
            {error}
          </p>
        )}

        {shouldConclude ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface-raised px-4 py-3">
            <p className="text-xs font-medium text-content-primary">
              Interview complete. Generate your grounded claim &amp; gap scorecard now.
            </p>
            <button
              type="button"
              disabled={isEvaluating}
              onClick={handleFinishAndScore}
              className="rounded-xl bg-action-primary px-4 py-2 text-xs font-semibold text-content-on-action cursor-pointer"
            >
              {isEvaluating ? 'Scoring...' : 'View Scorecard →'}
            </button>
          </div>
        ) : (
          <div className="flex items-end gap-2.5">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendTurn(e);
                }
              }}
              placeholder="Answer concisely with concrete architecture details (Enter to send, Shift+Enter for newline)..."
              className="flex-1 rounded-xl border border-border-subtle bg-surface-raised p-3 text-xs leading-relaxed text-content-primary focus:border-action-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              className="rounded-xl bg-action-primary px-5 py-3 text-xs font-semibold text-content-on-action hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              Send
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
