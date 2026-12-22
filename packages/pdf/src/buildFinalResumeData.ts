import { validateTailoringDiff } from '@/lib/tailoring/factGuard';
import { stripMarkdownBold, type ResumeDocument } from '@/lib/schemas';

/**
 * Resolves a buildFinalResumeData-compatible bullet append path (`experience[i].bullets[n]`
 * or `projects[i].bullets[n]`) matching the experience or project named in `whereUsed`.
 */
export function resolveVerifiedBulletSectionPath(
  doc: ResumeDocument,
  whereUsed: string
): string {
  const needle = whereUsed.trim().toLowerCase();

  if (needle) {
    const expIdx = doc.experience.findIndex((exp) => {
      const company = exp.company.trim().toLowerCase();
      const role = exp.role.trim().toLowerCase();
      return (
        (company && (company.includes(needle) || needle.includes(company))) ||
        (role && (role.includes(needle) || needle.includes(role)))
      );
    });
    if (expIdx >= 0) {
      return `experience[${expIdx}].bullets[${doc.experience[expIdx].bullets.length}]`;
    }

    const projIdx = doc.projects.findIndex((proj) => {
      const name = proj.name.trim().toLowerCase();
      return Boolean(name && (name.includes(needle) || needle.includes(name)));
    });
    if (projIdx >= 0) {
      return `projects[${projIdx}].bullets[${doc.projects[projIdx].bullets.length}]`;
    }

    if (/\b(project|personal|independent|coursework)\b/i.test(needle) && doc.projects.length > 0) {
      return `projects[0].bullets[${doc.projects[0].bullets.length}]`;
    }
  }

  if (doc.projects.length > 0) {
    return `projects[0].bullets[${doc.projects[0].bullets.length}]`;
  }
  if (doc.experience.length > 0) {
    return `experience[0].bullets[${doc.experience[0].bullets.length}]`;
  }
  return 'experience[0].bullets[0]';
}

export interface AcceptedDiffInput {
  section_path: string;
  original_text?: string;
  proposed_text: string;
  canonical_evidence?: string;
  isUserEdited?: boolean;
}

/**
 * Deterministically builds the final resume data object by applying accepted diffs
 * onto a cloned canonical/tailored profile without duplicating or reordering sections.
 */
export function buildFinalResumeData(
  profile: Record<string, unknown>,
  acceptedDiffs: AcceptedDiffInput[] = []
): Record<string, unknown> {
  const cloned = structuredClone(profile ?? {}) as Record<string, unknown>;

  for (const diff of acceptedDiffs) {
    const proposed = stripMarkdownBold(diff.proposed_text ?? '');
    const sectionPath = diff.section_path?.trim();
    if (!proposed || !sectionPath) continue;

    if (!diff.isUserEdited && diff.canonical_evidence !== undefined) {
      const check = validateTailoringDiff(
        {
          section_path: sectionPath,
          original_text: diff.original_text ?? '',
          proposed_text: proposed,
          canonical_evidence: diff.canonical_evidence,
        },
        profile
      );
      if (!check.valid) continue;
    }

    // 1. Summary (sync both top-level summary and nested basics.summary)
    if (sectionPath === 'summary' || sectionPath === 'basics.summary') {
      cloned.summary = proposed;
      if (cloned.basics && typeof cloned.basics === 'object') {
        (cloned.basics as Record<string, unknown>).summary = proposed;
      }
      continue;
    }

    // 2. Skills (append verified skill or replace skills list)
    if (sectionPath === 'skills' || sectionPath === 'skills[+]' || sectionPath === 'skills.add') {
      const existingSkills = Array.isArray(cloned.skills)
        ? (cloned.skills as unknown[]).map((s) => String(s).trim()).filter(Boolean)
        : [];
      const incoming = proposed
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const skill of incoming) {
        if (!existingSkills.some((s) => s.toLowerCase() === skill.toLowerCase())) {
          existingSkills.push(skill);
        }
      }
      cloned.skills = existingSkills;
      continue;
    }

    // 3. Bullet replacement or safe append by stable ID (e.g. exp-0-b-1, proj-0-b-0)
    let resolvedById = false;
    for (const sectionKey of ['experience', 'projects'] as const) {
      const sectionArr = cloned[sectionKey];
      if (!Array.isArray(sectionArr)) continue;
      for (let eIdx = 0; eIdx < sectionArr.length; eIdx++) {
        const entry = sectionArr[eIdx] as Record<string, unknown> | undefined;
        if (!entry) continue;
        const entryId =
          typeof entry.id === 'string' && entry.id
            ? entry.id
            : `${sectionKey === 'experience' ? 'exp' : 'proj'}-${eIdx}`;
        const bulletIds = Array.isArray(entry.bulletIds)
          ? (entry.bulletIds as unknown[]).map((v) => String(v))
          : [];
        const bullets: unknown[] = Array.isArray(entry.bullets)
          ? entry.bullets
          : (entry.bullets = []);
        const idHitIdx = bulletIds.indexOf(sectionPath);
        const syntheticMatch = sectionPath.match(
          new RegExp(`^${entryId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-b-(\\d+)$`)
        );
        const targetIdx =
          idHitIdx >= 0 ? idHitIdx : syntheticMatch ? Number(syntheticMatch[1]) : -1;
        if (targetIdx >= 0 && targetIdx <= bullets.length) {
          if (targetIdx < bullets.length) {
            const existing = bullets[targetIdx];
            if (existing && typeof existing === 'object' && 'text' in existing) {
              (existing as { text: string }).text = proposed;
            } else {
              bullets[targetIdx] = proposed;
            }
          } else {
            bullets.push(proposed);
          }
          resolvedById = true;
          break;
        }
      }
      if (resolvedById) break;
    }
    if (resolvedById) continue;

    // 4. Legacy bullet replacement or safe append on projects[i].bullets[j] / experience[i].bullets[j]
    const bulletMatch = sectionPath.match(
      /^([a-zA-Z0-9_]+)\[(\d+)\]\.bullets\[(\d+)\]$/
    );
    if (bulletMatch) {
      const [, sectionKey, entryIdxStr, bulletIdxStr] = bulletMatch;
      const sectionArr = cloned[sectionKey];
      if (!Array.isArray(sectionArr)) continue;
      const entry = sectionArr[Number(entryIdxStr)] as Record<string, unknown> | undefined;
      if (!entry) continue;
      const bullets: unknown[] = Array.isArray(entry.bullets)
        ? entry.bullets
        : (entry.bullets = []);

      const bulletIdx = Number(bulletIdxStr);
      if (bulletIdx >= 0 && bulletIdx < bullets.length) {
        const existing = bullets[bulletIdx];
        if (existing && typeof existing === 'object' && 'text' in existing) {
          (existing as { text: string }).text = proposed;
        } else {
          bullets[bulletIdx] = proposed;
        }
      } else if (bulletIdx === bullets.length) {
        // Allow appending a single verified bullet at the end of an entry
        bullets.push(proposed);
      }
    }
  }

  return cloned;
}