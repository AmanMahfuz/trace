import type { CoreBullet, CoreItem, CoreResume, ResumeLike } from './types.ts';

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** FNV-1a 32 bit, hex. Deterministic and good enough for ids inside one resume. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function uniqueId(base: string, seen: Map<string, number>): string {
  const n = (seen.get(base) ?? 0) + 1;
  seen.set(base, n);
  return n === 1 ? base : `${base}-${n}`;
}

/** The id a bullet gets from its item id and text (used when appending a bullet). */
export function bulletIdFor(itemId: string, text: string): string {
  return `${itemId}.${hash(norm(text))}`;
}

function indexBullets(itemId: string, bullets: string[]): CoreBullet[] {
  const seen = new Map<string, number>();
  return bullets.map((text) => ({
    id: uniqueId(`${itemId}.${hash(norm(text))}`, seen),
    text,
  }));
}

/**
 * Build the indexed form. IDs come from CONTENT, not position, so they stay valid
 * when items or bullets are reordered. Always index the locked snapshot once and
 * generate suggestions from that same indexing.
 */
export function indexResume(resume: ResumeLike): CoreResume {
  const expSeen = new Map<string, number>();
  const projSeen = new Map<string, number>();

  const experience: CoreItem[] = resume.experience.map((e, ref) => {
    const id = uniqueId(`exp_${hash(norm(`${e.role ?? ''}|${e.company ?? ''}|${e.dates ?? ''}`))}`, expSeen);
    return { id, ref, bullets: indexBullets(id, e.bullets ?? []) };
  });

  const projects: CoreItem[] = resume.projects.map((p, ref) => {
    const id = uniqueId(`proj_${hash(norm(p.name ?? ''))}`, projSeen);
    return { id, ref, bullets: indexBullets(id, p.bullets ?? []) };
  });

  return {
    summary: resume.summary ?? '',
    skills: [...resume.skills],
    experience,
    projects,
  };
}

/**
 * Turn an indexed form back into the original resume shape, keeping every
 * field the core does not know about (basics, education, links, ...).
 */
export function rebuildResume<R extends ResumeLike>(original: R, core: CoreResume): R {
  const out = {
    ...original,
    summary: core.summary,
    skills: [...core.skills],
    experience: core.experience.map((item) => ({
      ...original.experience[item.ref],
      bullets: item.bullets.map((b) => b.text),
    })),
    projects: core.projects.map((item) => ({
      ...original.projects[item.ref],
      bullets: item.bullets.map((b) => b.text),
    })),
  };
  return out as unknown as R;
}

export function cloneCore(core: CoreResume): CoreResume {
  return {
    summary: core.summary,
    skills: [...core.skills],
    experience: core.experience.map((i) => ({ ...i, bullets: i.bullets.map((b) => ({ ...b })) })),
    projects: core.projects.map((i) => ({ ...i, bullets: i.bullets.map((b) => ({ ...b })) })),
  };
}
