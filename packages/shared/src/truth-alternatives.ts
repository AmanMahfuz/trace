import type { ResumeDocument } from './resume-document';

export interface TruthAlternative {
  sectionPath: string;
  targetId: string;
  originalText: string;
  proposedText: string;
  reason: string;
}

const SUPERLATIVE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bhigh-converting\b/gi, 'production'],
  [/\bcutting[- ]edge\b/gi, 'modern'],
  [/\bworld[- ]class\b/gi, 'production'],
  [/\bbest[- ]in[- ]class\b/gi, 'reliable'],
  [/\bflawless\b/gi, 'reliable'],
  [/\bseamless\b/gi, 'responsive'],
  [/\bexpert\b/gi, 'experienced'],
  [/\bmastered\b/gi, 'worked with'],
  [/\brevolutionized\b/gi, 'improved'],
];

const METRIC_SOFTENERS: Array<[RegExp, string]> = [
  [/\bby about a third\b/gi, 'measurably'],
  [/\bby about half\b/gi, 'significantly'],
  [/\bhalved\b/gi, 'reduced'],
  [/\bdoubled\b/gi, 'expanded'],
  [/\bby about \d+%/gi, 'measurably'],
  [/\babout \d+%/gi, 'measurably'],
];

const OWNERSHIP_SOFTENERS: Array<[RegExp, string]> = [
  [/\bspearheaded\b/gi, 'contributed to'],
  [/\barchitected\b/gi, 'built'],
  [/\bdirected\b/gi, 'supported'],
  [/\bowned\b/gi, 'built and maintained'],
  [/\bowning\b/gi, 'maintaining'],
  [/\bled\b/gi, 'contributed to'],
];

function applyReplacements(text: string, rules: Array<[RegExp, string]>): string {
  let next = text;
  for (const [pattern, replacement] of rules) {
    next = next.replace(pattern, replacement);
  }
  return next.replace(/\s{2,}/g, ' ').trim();
}

function locateQuoteInResume(
  resume: ResumeDocument,
  quote: string
): { sectionPath: string; targetId: string; text: string } | null {
  const q = quote.trim().toLowerCase();
  if (!q) return null;

  if (resume.summary && resume.summary.toLowerCase().includes(q)) {
    return { sectionPath: 'summary', targetId: 'summary', text: resume.summary };
  }

  for (let i = 0; i < resume.experience.length; i++) {
    const exp = resume.experience[i];
    for (let j = 0; j < exp.bullets.length; j++) {
      const b = exp.bullets[j];
      if (b.toLowerCase().includes(q)) {
        return {
          sectionPath: `experience[${i}].bullets[${j}]`,
          targetId: exp.bulletIds?.[j] || `exp-${i}-b-${j}`,
          text: b,
        };
      }
    }
  }

  for (let i = 0; i < resume.projects.length; i++) {
    const proj = resume.projects[i];
    for (let j = 0; j < proj.bullets.length; j++) {
      const b = proj.bullets[j];
      if (b.toLowerCase().includes(q)) {
        return {
          sectionPath: `projects[${i}].bullets[${j}]`,
          targetId: proj.bulletIds?.[j] || `proj-${i}-b-${j}`,
          text: b,
        };
      }
    }
  }

  return null;
}

/**
 * Produces a more believable, defensible phrasing alternative for a truth/credibility flag
 * so the candidate can apply it in one click instead of leaving vague estimates or hype.
 */
export function buildSaferTruthAlternative(
  flag: { code?: string; quote?: string; message?: string },
  resume: ResumeDocument
): TruthAlternative | null {
  const quote = (flag.quote ?? '').trim();
  const loc = locateQuoteInResume(resume, quote);
  if (!loc) return null;

  const code = (flag.code ?? '').toLowerCase();
  let proposed = loc.text;
  let reason = 'Replaced vague or overstated phrasing with believable, defensible wording.';

  if (code.includes('superlative')) {
    proposed = applyReplacements(loc.text, SUPERLATIVE_REPLACEMENTS);
    reason = 'Replaced subjective superlative with concrete, verifiable phrasing.';
  } else if (code.includes('ownership') || code.includes('intern')) {
    proposed = applyReplacements(loc.text, OWNERSHIP_SOFTENERS);
    reason = 'Aligned ownership verb with role scope so it holds up in interviews.';
  } else if (code.includes('number') || code.includes('metric') || code.includes('word')) {
    proposed = applyReplacements(loc.text, METRIC_SOFTENERS);
    reason = 'Softened unverified estimate into defensible, non-exaggerated wording.';
  } else {
    proposed = applyReplacements(loc.text, [
      ...SUPERLATIVE_REPLACEMENTS,
      ...METRIC_SOFTENERS,
      ...OWNERSHIP_SOFTENERS,
    ]);
  }

  if (!proposed || proposed === loc.text) return null;

  return {
    sectionPath: loc.sectionPath,
    targetId: loc.targetId,
    originalText: loc.text,
    proposedText: proposed,
    reason,
  };
}
