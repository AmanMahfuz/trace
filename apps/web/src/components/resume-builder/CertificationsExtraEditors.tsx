'use client';

import { useState } from 'react';
import { parseSkillInputText, type ResumeDocument } from '@/lib/schemas';
import { moveArrayItem } from './sectionHelpers';
import { DateInput, Field, Textarea, TextInput } from '@/components/ui/FormControls';

export function CertificationsEditor({
  doc,
  onChange,
  onDeleteItem,
}: {
  doc: ResumeDocument;
  onChange: (next: ResumeDocument) => void;
  onDeleteItem: (label: string, prevDoc: ResumeDocument) => void;
}) {
  const items = doc.certificationItems ?? [];
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const syncCerts = (nextItems: ResumeDocument['certificationItems']) => {
    const flat = nextItems
      .map((c) => [c.name, c.issuer, c.date].filter(Boolean).join(' — '))
      .filter(Boolean);
    onChange({ ...doc, certificationItems: nextItems, certifications: flat });
  };

  return (
    <div className="flex flex-col gap-space-4">
      <div className="flex items-center justify-between">
        <span className="font-body text-body-sm text-on-surface-variant">
          Add verified certifications with optional issuer, issue date, and credential link/ID.
        </span>
        <button
          type="button"
          onClick={() =>
            syncCerts([...items, { name: '', issuer: '', date: '', credential: '' }])
          }
          className="h-8 px-space-3 rounded-full bg-primary text-on-primary font-label text-label-sm font-semibold"
        >
          + Add Certification
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-outline-strong p-space-6 text-center text-body-sm text-muted">
          No certifications added yet.
        </div>
      ) : (
        items.map((cert, idx) => (
          <article
            key={idx}
            draggable
            onDragStart={() => setDragIdx(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIdx !== null && dragIdx !== idx) {
                syncCerts(moveArrayItem(items, dragIdx, idx));
              }
              setDragIdx(null);
            }}
            className="rounded-lg border border-outline bg-surface-subtle p-3.5 flex flex-col gap-2.5"
          >
            <div className="flex items-center justify-between gap-space-2">
              <span className="font-title text-title-sm text-obsidian">
                {cert.name || `Certification #${idx + 1}`}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => syncCerts(moveArrayItem(items, idx, idx - 1))}
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1}
                  onClick={() => syncCerts(moveArrayItem(items, idx, idx + 1))}
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs disabled:opacity-30"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const copy = [...items];
                    copy.splice(idx + 1, 0, { ...cert });
                    syncCerts(copy);
                  }}
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteItem(cert.name || 'certification', doc);
                    syncCerts(items.filter((_, i) => i !== idx));
                  }}
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs text-error"
                >
                  Delete
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
              <TextInput
                type="text"
                placeholder="Certification name *"
                value={cert.name}
                onChange={(e) =>
                  syncCerts(
                    items.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                  )
                }
              />
              <TextInput
                type="text"
                placeholder="Issuer (e.g. AWS, Coursera)"
                value={cert.issuer}
                onChange={(e) =>
                  syncCerts(
                    items.map((item, i) => (i === idx ? { ...item, issuer: e.target.value } : item))
                  )
                }
              />
              <DateInput
                placeholder="Issue date (e.g. Aug 2024)"
                value={cert.date}
                onChange={(e) =>
                  syncCerts(
                    items.map((item, i) => (i === idx ? { ...item, date: e.target.value } : item))
                  )
                }
              />
              <TextInput
                type="text"
                placeholder="Credential link or ID"
                value={cert.credential}
                onChange={(e) =>
                  syncCerts(
                    items.map((item, i) =>
                      i === idx ? { ...item, credential: e.target.value } : item
                    )
                  )
                }
              />
            </div>
          </article>
        ))
      )}
    </div>
  );
}

export function AchievementsExtraEditor({
  doc,
  onChange,
  onDeleteItem,
}: {
  doc: ResumeDocument;
  onChange: (next: ResumeDocument) => void;
  onDeleteItem: (label: string, prevDoc: ResumeDocument) => void;
}) {
  const items = doc.achievementItems ?? [];
  const extra = doc.extraSections ?? {
    languages: [],
    volunteering: [],
    publications: [],
    positions: [],
    custom: [],
  };

  const syncAchievements = (nextItems: ResumeDocument['achievementItems']) => {
    const flat = nextItems
      .map((a) => [a.title, a.date, a.detail].filter(Boolean).join(' — '))
      .filter(Boolean);
    onChange({ ...doc, achievementItems: nextItems, achievements: flat });
  };

  const updateExtra = (patch: Partial<ResumeDocument['extraSections']>) => {
    onChange({ ...doc, extraSections: { ...extra, ...patch } });
  };

  return (
    <div className="flex flex-col gap-space-5">
      {/* Achievements */}
      <div className="flex flex-col gap-space-3">
        <div className="flex items-center justify-between">
          <span className="font-title text-title-sm text-obsidian">Achievements</span>
          <button
            type="button"
            onClick={() => syncAchievements([...items, { title: '', date: '', detail: '' }])}
            className="h-8 px-space-3 rounded-full bg-primary text-on-primary font-label text-label-sm font-semibold"
          >
            + Add Achievement
          </button>
        </div>

        {items.map((ach, idx) => (
          <div
            key={idx}
            className="rounded-lg border border-outline bg-surface-subtle p-space-3 flex flex-col gap-space-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-[12px]">
              <TextInput
                type="text"
                placeholder="Achievement title *"
                value={ach.title}
                onChange={(e) =>
                  syncAchievements(
                    items.map((a, i) => (i === idx ? { ...a, title: e.target.value } : a))
                  )
                }
                containerClassName="flex-1 min-w-[180px]"
              />
              <DateInput
                placeholder="Date"
                value={ach.date}
                onChange={(e) =>
                  syncAchievements(
                    items.map((a, i) => (i === idx ? { ...a, date: e.target.value } : a))
                  )
                }
                containerClassName="w-32"
              />
              <button
                type="button"
                onClick={() => {
                  onDeleteItem(ach.title || 'achievement', doc);
                  syncAchievements(items.filter((_, i) => i !== idx));
                }}
                className="h-10 px-3 rounded-lg border border-outline bg-surface text-caption-xs text-error"
              >
                Delete
              </button>
            </div>
            <TextInput
              type="text"
              placeholder="Optional one-line detail"
              value={ach.detail}
              onChange={(e) =>
                syncAchievements(
                  items.map((a, i) => (i === idx ? { ...a, detail: e.target.value } : a))
                )
              }
            />
          </div>
        ))}
      </div>

      {/* Optional Extra Sections */}
      <div className="pt-space-4 border-t border-outline flex flex-col gap-space-4">
        <span className="font-mono text-mono-xs uppercase tracking-wider text-muted">
          Optional Extra Sections (empty ones are hidden in PDF)
        </span>

        {/* Languages */}
        <Field label="Languages">
          <TextInput
            type="text"
            placeholder="English (Fluent), Hindi (Native)"
            value={extra.languages.join(', ')}
            onChange={(e) =>
              updateExtra({
                languages: parseSkillInputText(e.target.value),
              })
            }
          />
        </Field>

        {/* Volunteering, Publications, Positions of Responsibility */}
        {(
          [
            { key: 'volunteering', label: 'Volunteering' },
            { key: 'publications', label: 'Publications' },
            { key: 'positions', label: 'Positions of responsibility' },
          ] as const
        ).map(({ key, label }) => (
          <div key={key} className="rounded-lg border border-outline bg-surface-subtle p-space-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm text-obsidian">{label}</span>
              <button
                type="button"
                onClick={() =>
                  updateExtra({
                    [key]: [
                      ...extra[key],
                      { title: '', organization: '', dates: '', detail: '' },
                    ],
                  })
                }
                className="font-label text-caption-xs text-primary hover:underline"
              >
                + Add
              </button>
            </div>
            {extra[key].map((entry, i) => (
              <div key={i} className="grid grid-cols-1 sm:grid-cols-12 gap-[12px] items-center">
                <TextInput
                  type="text"
                  placeholder="Title / Role"
                  value={entry.title}
                  onChange={(e) =>
                    updateExtra({
                      [key]: extra[key].map((it, idx) =>
                        idx === i ? { ...it, title: e.target.value } : it
                      ),
                    })
                  }
                  containerClassName="sm:col-span-4"
                />
                <TextInput
                  type="text"
                  placeholder="Org / Venue"
                  value={entry.organization}
                  onChange={(e) =>
                    updateExtra({
                      [key]: extra[key].map((it, idx) =>
                        idx === i ? { ...it, organization: e.target.value } : it
                      ),
                    })
                  }
                  containerClassName="sm:col-span-4"
                />
                <DateInput
                  placeholder="Dates"
                  value={entry.dates}
                  onChange={(e) =>
                    updateExtra({
                      [key]: extra[key].map((it, idx) =>
                        idx === i ? { ...it, dates: e.target.value } : it
                      ),
                    })
                  }
                  containerClassName="sm:col-span-3"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateExtra({ [key]: extra[key].filter((_, idx) => idx !== i) })
                  }
                  className="sm:col-span-1 h-10 rounded-lg border border-outline bg-surface text-error"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ))}

        {/* Custom Section */}
        <div className="rounded-lg border border-outline bg-surface-subtle p-space-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-obsidian">Custom Section</span>
            <button
              type="button"
              onClick={() =>
                updateExtra({
                  custom: [
                    ...extra.custom,
                    { id: `custom-${Date.now()}`, heading: 'Additional', bullets: [''] },
                  ],
                })
              }
              className="font-label text-caption-xs text-primary hover:underline"
            >
              + Add Custom Section
            </button>
          </div>
          {extra.custom.map((cs, idx) => (
            <div key={cs.id} className="rounded border border-outline bg-surface p-space-3 flex flex-col gap-2">
              <div className="flex items-center gap-[12px]">
                <TextInput
                  type="text"
                  placeholder="Section heading"
                  value={cs.heading}
                  onChange={(e) =>
                    updateExtra({
                      custom: extra.custom.map((c, i) =>
                        i === idx ? { ...c, heading: e.target.value } : c
                      ),
                    })
                  }
                  containerClassName="flex-1"
                  className="font-semibold"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateExtra({ custom: extra.custom.filter((_, i) => i !== idx) })
                  }
                  className="h-10 px-3 rounded-lg border border-outline text-caption-xs text-error"
                >
                  Remove
                </button>
              </div>
              <Textarea
                rows={2}
                placeholder="Bullets (one per line)"
                value={cs.bullets.join('\n')}
                onChange={(e) =>
                  updateExtra({
                    custom: extra.custom.map((c, i) =>
                      i === idx
                        ? { ...c, bullets: e.target.value.split('\n') }
                        : c
                    ),
                  })
                }
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
