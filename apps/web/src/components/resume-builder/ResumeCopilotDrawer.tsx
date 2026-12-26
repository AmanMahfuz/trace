'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ResumeDocument } from '@/lib/schemas';
import { bulletIdFor } from '@trace/match-core';
import { Textarea } from '@/components/ui/FormControls';
import { mergeToolsIntoSkills, type BuilderSectionKey } from './sectionHelpers';
import { useSpeechToText } from './useSpeechToText';

interface CopilotPatch {
  action: 'add_project' | 'add_experience' | 'update_bullet' | 'update_summary' | 'add_skills';
  source_quote: string;
  before?: string;
  payload: Record<string, unknown>;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  followUpQuestion?: string | null;
  patches?: Array<CopilotPatch & { id: string; status: 'pending' | 'applied' | 'dismissed' | 'stale' }>;
}

const STARTER_PROMPTS = [
  'Add my college hackathon project — we built an AI notes app in Next.js and Supabase',
  'Write a concise summary based only on my resume facts',
  'Strengthen my first project bullet without inventing numbers',
];

const ACTION_LABELS: Record<CopilotPatch['action'], string> = {
  add_project: 'Add Project',
  add_experience: 'Add Experience',
  update_bullet: 'Rewrite Bullet',
  update_summary: 'Update Summary',
  add_skills: 'Add Skills',
};

function buildSanitizedContext(doc: ResumeDocument) {
  return {
    title: doc.basics.title,
    summary: doc.summary,
    skills: doc.skills.slice(0, 50),
    experience: doc.experience.slice(0, 10).map((e, ei) => {
      const itemId = e.id || `exp_${ei}`;
      return {
        id: itemId,
        role: e.role,
        company: e.company,
        dates: e.dates,
        technologies: (e.technologies ?? []).slice(0, 20),
        bullets: e.bullets.slice(0, 10).map((text, bi) => ({
          id: e.bulletIds?.[bi] || bulletIdFor(itemId, text),
          text,
        })),
      };
    }),
    projects: doc.projects.slice(0, 10).map((p, pi) => {
      const itemId = p.id || `proj_${pi}`;
      return {
        id: itemId,
        name: p.name,
        tech: p.tech.slice(0, 20),
        dates: p.dates,
        bullets: p.bullets.slice(0, 10).map((text, bi) => ({
          id: p.bulletIds?.[bi] || bulletIdFor(itemId, text),
          text,
        })),
      };
    }),
    education: doc.education.slice(0, 4).map((ed) => ({
      degree: ed.degree,
      branch: ed.branch,
      institution: ed.institution,
    })),
  };
}

function applyCopilotPatch(
  doc: ResumeDocument,
  patch: CopilotPatch
): { nextDoc: ResumeDocument; section: BuilderSectionKey } | null {
  const p = patch.payload;

  if (patch.action === 'add_project') {
    const tech = Array.isArray(p.tech) ? (p.tech as string[]) : [];
    const bullets = Array.isArray(p.bullets) ? (p.bullets as string[]) : [''];
    const mergedSkills = mergeToolsIntoSkills(doc, tech);
    return {
      section: 'projects',
      nextDoc: {
        ...doc,
        ...mergedSkills,
        projects: [
          ...doc.projects,
          {
            name: String(p.name || ''),
            description: String(p.description || ''),
            role: '',
            tech,
            liveUrl: '',
            codeUrl: '',
            dates: String(p.dates || ''),
            bullets,
            sourceText: String(p.sourceText || patch.source_quote || ''),
          },
        ],
      },
    };
  }

  if (patch.action === 'add_experience') {
    const technologies = Array.isArray(p.technologies) ? (p.technologies as string[]) : [];
    const bullets = Array.isArray(p.bullets) ? (p.bullets as string[]) : [''];
    const dates = String(p.dates || '');
    const mergedSkills = mergeToolsIntoSkills(doc, technologies);
    return {
      section: 'experience',
      nextDoc: {
        ...doc,
        ...mergedSkills,
        experience: [
          ...doc.experience,
          {
            role: String(p.role || ''),
            company: String(p.company || ''),
            employmentType: String(p.employmentType || ''),
            location: '',
            startDate: '',
            endDate: '',
            current: /present/i.test(dates),
            dates,
            bullets,
            technologies,
            sourceText: String(p.sourceText || patch.source_quote || ''),
          },
        ],
      },
    };
  }

  if (patch.action === 'update_bullet') {
    const bulletId = String(p.bulletId || '').trim();
    const after = String(p.after || '').trim();
    const expectedBefore = (patch.before ?? '').trim();
    if (!bulletId || !after) return null;

    // Locate target strictly by bulletId and skip cleanly if the original text changed.
    for (let pi = 0; pi < doc.projects.length; pi++) {
      const proj = doc.projects[pi];
      const itemId = proj.id || `proj_${pi}`;
      const bi = proj.bullets.findIndex(
        (text, idx) => (proj.bulletIds?.[idx] || bulletIdFor(itemId, text)) === bulletId
      );
      if (bi >= 0) {
        if (expectedBefore && proj.bullets[bi].trim() !== expectedBefore) return null;
        return {
          section: 'projects',
          nextDoc: {
            ...doc,
            projects: doc.projects.map((item, i) =>
              i === pi
                ? {
                    ...item,
                    bullets: item.bullets.map((b, idx) => (idx === bi ? after : b)),
                  }
                : item
            ),
          },
        };
      }
    }

    for (let ei = 0; ei < doc.experience.length; ei++) {
      const exp = doc.experience[ei];
      const itemId = exp.id || `exp_${ei}`;
      const bi = exp.bullets.findIndex(
        (text, idx) => (exp.bulletIds?.[idx] || bulletIdFor(itemId, text)) === bulletId
      );
      if (bi >= 0) {
        if (expectedBefore && exp.bullets[bi].trim() !== expectedBefore) return null;
        return {
          section: 'experience',
          nextDoc: {
            ...doc,
            experience: doc.experience.map((item, i) =>
              i === ei
                ? {
                    ...item,
                    bullets: item.bullets.map((b, idx) => (idx === bi ? after : b)),
                  }
                : item
            ),
          },
        };
      }
    }

    return null;
  }

  if (patch.action === 'update_summary') {
    const after = String(p.after || '').trim();
    if (!after) return null;
    return {
      section: 'summary',
      nextDoc: { ...doc, summary: after },
    };
  }

  if (patch.action === 'add_skills') {
    const skills = Array.isArray(p.skills) ? (p.skills as string[]) : [];
    if (skills.length === 0) return null;
    const merged = mergeToolsIntoSkills(doc, skills);
    return {
      section: 'skills',
      nextDoc: { ...doc, ...merged },
    };
  }

  return null;
}

export function ResumeCopilotDrawer({
  open,
  onClose,
  doc,
  onApplyDoc,
  onUndo,
  onJumpSection,
}: {
  open: boolean;
  onClose: () => void;
  doc: ResumeDocument;
  onApplyDoc: (nextDoc: ResumeDocument) => void;
  onUndo: () => void;
  onJumpSection: (section: BuilderSectionKey) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleVoiceText = useCallback((chunk: string) => {
    setInput((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
  }, []);
  const mic = useSpeechToText(handleVoiceText);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  if (!open) return null;

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length < 3 || loading) return;
    if (mic.listening) mic.stop();

    setError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/resumes/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: nextHistory.slice(-8).map((m) => ({ role: m.role, content: m.content })),
          resumeContext: buildSanitizedContext(doc),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        followUpQuestion?: string | null;
        patches?: CopilotPatch[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not reach Trace Copilot right now.');
        return;
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'Here is what I prepared based on your words.',
        followUpQuestion: data.followUpQuestion ?? null,
        patches: (data.patches ?? []).map((p, idx) => ({
          ...p,
          id: `p-${Date.now()}-${idx}`,
          status: 'pending' as const,
        })),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch {
      setError('Network error while contacting Trace Copilot.');
    } finally {
      setLoading(false);
    }
  };

  const updatePatchStatus = (
    msgId: string,
    patchId: string,
    status: 'pending' | 'applied' | 'dismissed' | 'stale'
  ) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id !== msgId
          ? m
          : {
              ...m,
              patches: (m.patches ?? []).map((p) =>
                p.id === patchId ? { ...p, status } : p
              ),
            }
      )
    );
  };

  const handleApplyPatch = (msgId: string, patch: CopilotPatch & { id: string }) => {
    const result = applyCopilotPatch(doc, patch);
    if (!result) {
      updatePatchStatus(msgId, patch.id, 'stale');
      return;
    }
    onApplyDoc(result.nextDoc);
    onJumpSection(result.section);
    updatePatchStatus(msgId, patch.id, 'applied');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close Trace Copilot"
        onClick={onClose}
        className="fixed inset-0 bg-obsidian/30 backdrop-blur-[1px]"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Trace Copilot"
        className="relative z-10 w-full sm:w-[440px] h-full bg-surface border-l border-outline shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-outline flex items-center justify-between gap-2 bg-surface-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="material-symbols-outlined text-[19px] text-primary"
              aria-hidden="true"
            >
              auto_awesome
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-semibold text-obsidian truncate">
                Trace Copilot
              </h2>
              <p className="text-[11px] text-muted truncate">
                Fact-locked edits · 1-click Apply &amp; Undo
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="h-7 px-2.5 rounded-full border border-outline bg-surface text-[11px] text-on-surface-variant hover:text-obsidian"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="w-8 h-8 rounded-full border border-outline bg-surface inline-flex items-center justify-center text-on-surface-variant hover:text-obsidian"
            >
              <span className="material-symbols-outlined text-[17px]">close</span>
            </button>
          </div>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {messages.length === 0 ? (
            <div className="flex flex-col gap-3 py-4">
              <p className="text-[13px] text-on-surface-variant leading-relaxed">
                Describe a project, internship, or edit in plain words — or tap the mic to speak. Every change appears as a fact-locked card you approve in 1 click.
              </p>
              <div className="flex flex-col gap-2">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted font-semibold">
                  Try saying
                </span>
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="text-left rounded-lg border border-outline bg-surface-subtle hover:border-primary/50 hover:bg-primary-container/25 px-3 py-2 text-[12.5px] text-obsidian transition-colors"
                  >
                    &ldquo;{prompt}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed max-w-[92%] ${
                    msg.role === 'user'
                      ? 'bg-obsidian text-on-obsidian'
                      : 'bg-surface-subtle border border-outline text-obsidian'
                  }`}
                >
                  {msg.content}
                </div>

                {msg.followUpQuestion && (
                  <div className="w-full rounded-lg border border-warning/40 bg-warning-container/40 px-3 py-2 text-[12px] text-on-warning-container">
                    <span className="font-semibold">Quick follow-up: </span>
                    {msg.followUpQuestion}
                  </div>
                )}

                {(msg.patches ?? []).map((patch) => {
                  if (patch.status === 'dismissed') return null;
                  const p = patch.payload;
                  const applied = patch.status === 'applied';

                  return (
                    <div
                      key={patch.id}
                      className="w-full rounded-xl border border-primary/35 bg-surface p-3 flex flex-col gap-2.5 shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-primary-container text-primary font-mono text-[10px] font-semibold uppercase">
                          {ACTION_LABELS[patch.action]}
                        </span>
                        {applied && (
                          <span className="text-[11px] font-semibold text-success">
                            Applied ✓
                          </span>
                        )}
                      </div>

                      {patch.source_quote && (
                        <p className="text-[11px] text-muted italic">
                          Based on: &ldquo;{patch.source_quote}&rdquo;
                        </p>
                      )}

                      {(patch.action === 'add_project' || patch.action === 'add_experience') && (
                        <div className="flex flex-col gap-1.5 text-[12.5px]">
                          <p className="font-semibold text-obsidian">
                            {patch.action === 'add_project'
                              ? String(p.name || 'Project')
                              : `${String(p.role || 'Role')} — ${String(p.company || 'Company')}`}
                            {p.dates ? ` (${String(p.dates)})` : ''}
                          </p>
                          {Array.isArray(patch.action === 'add_project' ? p.tech : p.technologies) && (
                            <div className="flex flex-wrap gap-1">
                              {((patch.action === 'add_project' ? p.tech : p.technologies) as string[]).map(
                                (t) => (
                                  <span
                                    key={t}
                                    className="px-2 py-0.5 rounded-full bg-surface-subtle border border-outline text-[11px]"
                                  >
                                    {t}
                                  </span>
                                )
                              )}
                            </div>
                          )}
                          <ul className="list-disc pl-4 space-y-1 text-obsidian">
                            {((p.bullets as string[]) ?? []).map((b, i) => (
                              <li key={i}>{b}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {(patch.action === 'update_bullet' || patch.action === 'update_summary') && (
                        <div className="flex flex-col gap-1.5 text-[12px]">
                          {patch.action === 'update_bullet' && p.itemLabel ? (
                            <span className="text-[11px] font-medium text-on-surface-variant">
                              {String(p.itemLabel)}
                            </span>
                          ) : null}
                          {patch.before ? (
                            <div className="rounded bg-error-container/45 px-2.5 py-1.5 line-through text-on-surface-variant">
                              {patch.before}
                            </div>
                          ) : null}
                          <div className="rounded bg-success-container/55 px-2.5 py-1.5 text-obsidian">
                            {String(p.after || '')}
                          </div>
                        </div>
                      )}

                      {patch.action === 'add_skills' && (
                        <div className="flex flex-wrap gap-1.5">
                          {((p.skills as string[]) ?? []).map((s) => (
                            <span
                              key={s}
                              className="px-2.5 py-0.5 rounded-full bg-primary-container/50 border border-primary/30 text-primary text-[11.5px] font-medium"
                            >
                              + {s}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1 border-t border-outline">
                        {patch.status === 'stale' ? (
                          <span className="text-[11.5px] text-warning font-medium">
                            Skipped — this line was already edited
                          </span>
                        ) : applied ? (
                          <button
                            type="button"
                            onClick={() => {
                              onUndo();
                              updatePatchStatus(msg.id, patch.id, 'pending');
                            }}
                            className="h-7 px-3 rounded-full border border-outline bg-surface text-[11.5px] font-medium text-obsidian hover:bg-surface-hover"
                          >
                            Undo
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => updatePatchStatus(msg.id, patch.id, 'dismissed')}
                              className="h-7 px-3 rounded-full border border-outline bg-surface text-[11.5px] text-on-surface-variant hover:text-obsidian"
                            >
                              Dismiss
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyPatch(msg.id, patch)}
                              className="h-7 px-3.5 rounded-full bg-primary text-on-primary text-[11.5px] font-semibold hover:bg-obsidian"
                            >
                              Apply to Resume
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}

          {loading && (
            <div className="self-start rounded-xl bg-surface-subtle border border-outline px-3.5 py-2 text-[12.5px] text-muted animate-pulse">
              Checking your words and preparing fact-locked edits…
            </div>
          )}

          {error && (
            <p role="alert" className="text-[12px] text-error">
              {error}
            </p>
          )}
          {mic.error && <p className="text-[11.5px] text-warning">{mic.error}</p>}
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-3 border-t border-outline bg-surface-subtle flex flex-col gap-2"
        >
          {mic.supported && (
            <p className="text-[10.5px] text-muted">
              Voice uses your browser&apos;s speech service (audio may be sent to your browser vendor).
            </p>
          )}
          {mic.listening && (
            <span className="text-[11px] font-medium text-primary">
              Listening… speak naturally and tap Stop when done.
            </span>
          )}
          <Textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder="Ask to add a project, internship, skill, or rewrite a bullet…"
          />
          <div className="flex items-center justify-between gap-2">
            {mic.supported ? (
              <button
                type="button"
                onClick={mic.toggle}
                className={`h-8 px-3 rounded-full border text-[12px] font-medium inline-flex items-center gap-1 transition-colors ${
                  mic.listening
                    ? 'border-error bg-error-container text-on-error-container'
                    : 'border-outline bg-surface text-obsidian hover:bg-surface-hover'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  {mic.listening ? 'stop_circle' : 'mic'}
                </span>
                <span>{mic.listening ? 'Stop' : 'Speak'}</span>
              </button>
            ) : (
              <span className="text-[11px] text-muted">Enter to send</span>
            )}
            <button
              type="submit"
              disabled={loading || input.trim().length < 3}
              className="h-8 px-4 rounded-full bg-primary text-on-primary text-[12.5px] font-semibold hover:bg-obsidian disabled:opacity-45"
            >
              {loading ? 'Thinking…' : 'Send'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
