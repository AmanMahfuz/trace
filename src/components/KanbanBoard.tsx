'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import {
  ApplicationStatus,
  transitionApplicationStatus,
} from '@/app/actions/kanban';
import { RejectionAutopsyModal } from '@/components/dashboard/RejectionAutopsyModal';

export interface KanbanCard {
  id: string;
  company_name: string;
  role_title: string;
  status: ApplicationStatus;
  baseline_ats_score: number | null;
  tailored_ats_score: number | null;
  locked_resume_snapshot: Record<string, unknown> | null;
  needs_followup?: boolean;
  position_order: number;
}

const COLUMNS: Array<{ id: ApplicationStatus; label: string }> = [
  { id: 'saved', label: 'Saved' },
  { id: 'tailored', label: 'Tailored' },
  { id: 'applied', label: 'Applied' },
  { id: 'interviewing', label: 'Interviewing' },
  { id: 'offer', label: 'Offer' },
  { id: 'rejected', label: 'Rejected' },
];

export function KanbanBoard({ initialCards }: { initialCards: KanbanCard[] }) {
  const [cards, setCards] = useState<KanbanCard[]>(initialCards);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [autopsyTarget, setAutopsyTarget] = useState<{
    id: string;
    company_name: string | null;
    role_title: string | null;
  } | null>(null);
  const [, startTransition] = useTransition();

  const handleDrop = (targetStatus: ApplicationStatus) => {
    if (!draggedId) return;
    const card = cards.find((c) => c.id === draggedId);
    if (!card || card.status === targetStatus) return;

    const columnCards = cards.filter((c) => c.status === targetStatus);
    const nextOrder =
      columnCards.length > 0
        ? Math.max(...columnCards.map((c) => c.position_order)) + 100
        : 100;

    const willLock =
      (targetStatus === 'applied' || targetStatus === 'interviewing') &&
      !card.locked_resume_snapshot;

    // Optimistic board update
    setCards((prev) =>
      prev.map((c) =>
        c.id === draggedId
          ? {
              ...c,
              status: targetStatus,
              position_order: nextOrder,
              locked_resume_snapshot: willLock ? { locked: true } : c.locked_resume_snapshot,
            }
          : c
      )
    );
    setDraggedId(null);

    startTransition(async () => {
      await transitionApplicationStatus(card.id, targetStatus, nextOrder);
    });

    if (targetStatus === 'rejected') {
      setAutopsyTarget({
        id: card.id,
        company_name: card.company_name,
        role_title: card.role_title,
      });
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 overflow-x-auto pb-4 md:grid-cols-3 lg:grid-cols-6">
      {COLUMNS.map((col) => {
        const items = cards
          .filter((c) => c.status === col.id)
          .sort((a, b) => a.position_order - b.position_order);

        return (
          <div
            key={col.id}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDrop(col.id)}
            className="flex min-h-[420px] flex-col rounded-xl border border-zinc-200 bg-zinc-50/70 p-3"
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
                {col.label}
              </h3>
              <span className="rounded-full bg-zinc-200/80 px-2 py-0.5 text-xs font-medium text-zinc-700">
                {items.length}
              </span>
            </div>

            <div className="flex-1 space-y-2.5">
              {items.map((card) => {
                const activeScore = card.tailored_ats_score ?? card.baseline_ats_score;
                return (
                  <div
                    key={card.id}
                    draggable
                    onDragStart={() => setDraggedId(card.id)}
                    className="cursor-grab rounded-lg border border-zinc-200 bg-white p-3.5 shadow-sm transition hover:border-zinc-300 active:cursor-grabbing"
                  >
                    <Link
                      href={`/prep/${card.id}`}
                      className="block text-sm font-semibold text-zinc-900 hover:text-indigo-600"
                    >
                      {card.role_title}
                    </Link>
                    <p className="mt-0.5 text-xs text-zinc-500">{card.company_name}</p>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {activeScore !== null && (
                        <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                          ATS {activeScore}%
                        </span>
                      )}

                      {card.locked_resume_snapshot && (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                          Snapshot Locked
                        </span>
                      )}

                      {card.needs_followup && card.status === 'applied' && (
                        <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          14d+ Follow-Up
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <RejectionAutopsyModal
        application={autopsyTarget}
        onClose={() => setAutopsyTarget(null)}
        onCompleted={() => {}}
      />
    </div>
  );
}
