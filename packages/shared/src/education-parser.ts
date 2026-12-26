export type ScoreTypeOption = 'CGPA' | 'GPA' | 'Percentage' | 'Grade';

export interface ParsedEducation {
  degree: string;
  branch: string;
  institution: string;
  university: string;
  dates: string;
  score: string;
  scoreType: ScoreTypeOption;
  sourceQuote: string;
  isVagueDegree: boolean;
  missingQuestions: string[];
}

export interface ParsedEducationUpdate {
  dates?: string;
  score?: string;
  scoreType?: ScoreTypeOption;
  institution?: string;
  university?: string;
  degreeHint?: string;
  sourceQuote: string;
}

const DEGREE_CANONICAL_MAP: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\bb\.?\s*tech\b/i, canonical: 'B.Tech' },
  { pattern: /\bm\.?\s*tech\b/i, canonical: 'M.Tech' },
  { pattern: /\bb\.?\s*sc\b|\bbsc\b/i, canonical: 'B.Sc' },
  { pattern: /\bm\.?\s*sc\b|\bmsc\b/i, canonical: 'M.Sc' },
  { pattern: /\bb\.?\s*e\.?\b(?=\s+(?:in|from|at|cs|cse|it|ece|eee|mech|civil|\d|$))/i, canonical: 'B.E.' },
  { pattern: /\bm\.?\s*e\.?\b(?=\s+(?:in|from|at|cs|cse|it|ece|eee|mech|civil|\d|$))/i, canonical: 'M.E.' },
  { pattern: /\bb\.?\s*com\b|\bbcom\b/i, canonical: 'B.Com' },
  { pattern: /\bm\.?\s*com\b|\bmcom\b/i, canonical: 'M.Com' },
  { pattern: /\bb\.?\s*a\.?\b(?=\s+(?:in|from|at|english|economics|history|\d|$))/i, canonical: 'B.A.' },
  { pattern: /\bm\.?\s*a\.?\b(?=\s+(?:in|from|at|english|economics|history|\d|$))/i, canonical: 'M.A.' },
  { pattern: /\bb\.?\s*c\.?\s*a\b|\bbca\b/i, canonical: 'BCA' },
  { pattern: /\bm\.?\s*c\.?\s*a\b|\bmca\b/i, canonical: 'MCA' },
  { pattern: /\bb\.?\s*b\.?\s*a\b|\bbba\b/i, canonical: 'BBA' },
  { pattern: /\bm\.?\s*b\.?\s*a\b|\bmba\b/i, canonical: 'MBA' },
  { pattern: /\bph\.?\s*d\b|\bphd\b/i, canonical: 'Ph.D' },
  { pattern: /\bdiploma\b/i, canonical: 'Diploma' },
];

const BRANCH_NORMALIZE: Record<string, string> = {
  maths: 'Mathematics',
  math: 'Mathematics',
  mathematics: 'Mathematics',
  cs: 'Computer Science',
  cse: 'Computer Science & Engineering',
  'computer science': 'Computer Science',
  'computer applications': 'Computer Applications',
  it: 'Information Technology',
  ece: 'Electronics & Communication',
  eee: 'Electrical & Electronics',
  physics: 'Physics',
  chemistry: 'Chemistry',
  economics: 'Economics',
  statistics: 'Statistics',
  stats: 'Statistics',
  'data science': 'Data Science',
  ai: 'Artificial Intelligence',
};

const KNOWN_ABBR_EXPANSIONS: Array<{ abbr: RegExp; expanded: RegExp; label: string }> = [
  { abbr: /\bmg\s+university\b/i, expanded: /\bmahatma\s+gandhi\s+university\b/i, label: 'MG University' },
  { abbr: /\bktu\b/i, expanded: /\bapj\s+abdul\s+kalam\s+technological\s+university\b/i, label: 'KTU' },
  { abbr: /\bvtu\b/i, expanded: /\bvisvesvaraya\s+technological\s+university\b/i, label: 'VTU' },
  { abbr: /\bdu\b/i, expanded: /\bdelhi\s+university\b|\buniversity\s+of\s+delhi\b/i, label: 'DU' },
];

export function normalizeDegreeCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  for (const entry of DEGREE_CANONICAL_MAP) {
    if (entry.pattern.test(trimmed)) return entry.canonical;
  }
  return trimmed;
}

function normalizeBranch(raw: string): string {
  const clean = raw
    .trim()
    .replace(/^(in|of)\s+/i, '')
    .replace(/[,.;:]+$/, '')
    .replace(/\s+(?:from|at|in)\s+.*$/i, '')
    .replace(/\b(19|20)\d{2}\b.*$/, '')
    .trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (BRANCH_NORMALIZE[lower]) return BRANCH_NORMALIZE[lower];
  return clean.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function preserveInstitutionCasing(raw: string): string {
  const clean = raw
    .trim()
    .replace(/[,.;:]+$/, '')
    .replace(/\s+(?:with|and|from|in\s+(?:19|20)\d{2}|(?:19|20)\d{2}|b\.?\s*sc|m\.?\s*sc|b\.?\s*tech|m\.?\s*tech|bca|mca|mba|b\.?\s*e|b\.?\s*a|b\.?\s*com|diploma|cgpa|gpa|percentage).*$/i, '')
    .trim();
  if (!clean) return '';
  // Preserve acronyms (e.g., "MG", "RVCE", "IIT") while title-casing lowercase words
  return clean
    .split(/\s+/)
    .map((word) => {
      if (word.toLowerCase() === 'mg') return 'MG';
      if (word.toLowerCase() === 'of' || word.toLowerCase() === 'at') return word.toLowerCase();
      if (/^[A-Z0-9]{2,}$/.test(word)) return word;
      if (/^[a-z]{2}$/.test(word) && !['in', 'at', 'of', 'to', 'on'].includes(word)) {
        return word.toUpperCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function extractDatesFromText(text: string): string {
  const range = text.match(/\b((?:19|20)\d{2})\s*(?:to|[-–—])\s*((?:19|20)\d{2}|present|current|now|expected)\b/i);
  if (range) {
    const end = /^present|current|now$/i.test(range[2]) ? 'Present' : range[2];
    return `${range[1]} – ${end}`;
  }
  const single = text.match(/\b(?:in|finished(?:\s+in)?|graduated(?:\s+in)?|completed(?:\s+in)?|class\s+of|expected(?:\s+in)?|year)\s+((?:19|20)\d{2})\b/i);
  if (single) return single[1];
  return '';
}

function extractScoreFromText(text: string): { score: string; scoreType: ScoreTypeOption } | null {
  const cgpa = text.match(/\b(\d{1,2}(?:\.\d{1,2})?)\s*cgpa\b|\bcgpa\s*(?:of|:|is)?\s*(\d{1,2}(?:\.\d{1,2})?)\b/i);
  if (cgpa) return { score: cgpa[1] || cgpa[2], scoreType: 'CGPA' };

  const gpa = text.match(/\b(\d(?:\.\d{1,2})?)\s*gpa\b|\bgpa\s*(?:of|:|is)?\s*(\d(?:\.\d{1,2})?)\b/i);
  if (gpa) return { score: gpa[1] || gpa[2], scoreType: 'GPA' };

  const pct = text.match(/\b(\d{2,3}(?:\.\d{1,2})?)\s*(?:%|percent|percentage)\b/i);
  if (pct) return { score: `${pct[1]}%`, scoreType: 'Percentage' };

  return null;
}

function extractInstitutionFromText(text: string): string {
  const m = text.match(
    /\b(?:from|at|in)\s+([A-Za-z][A-Za-z0-9.&'\s]{1,55}?(?:university|univ\.?|college|institute|school|iit|nit|iiit|harvard|mit|stanford|bits|rvce|[A-Z]{2,}(?:\s+university)?))/i
  );
  if (m?.[1]) {
    const inst = preserveInstitutionCasing(m[1]);
    if (inst && !/^(mathematics|maths|math|computer|physics|chemistry|economics|science|arts)$/i.test(inst)) {
      return inst;
    }
  }
  const univOnly = text.match(/\b([A-Za-z]{2,15}\s+university)\b/i);
  if (univOnly?.[1]) return preserveInstitutionCasing(univOnly[1]);

  const atShort = text.match(/\b(?:at|from)\s+([A-Z][A-Za-z0-9.&']+(?:\s+[A-Z][A-Za-z0-9.&']+){0,3})/);
  if (atShort?.[1]) return preserveInstitutionCasing(atShort[1]);
  return '';
}

function findMatchingDegree(text: string): { degree: string; rawMatch: string } | null {
  for (const entry of DEGREE_CANONICAL_MAP) {
    const m = text.match(entry.pattern);
    if (m?.[0]) {
      return { degree: entry.canonical, rawMatch: m[0] };
    }
  }
  return null;
}

export function parseEducationFromText(rawText: string): ParsedEducation | null {
  const text = rawText.trim().replace(/\s+/g, ' ');
  if (!text) return null;

  const degMatch = findMatchingDegree(text);
  const mentionsEducationCue = /\b(education|degree|graduated|studied|college|university|school)\b/i.test(text);

  if (!degMatch && !mentionsEducationCue) {
    return null;
  }

  // Case: vague degree request like "Add a degree at Harvard"
  if (!degMatch) {
    if (/\b(degree|graduated|studied)\b/i.test(text) && /\b(from|at|in)\b/i.test(text)) {
      const institution = extractInstitutionFromText(text);
      const dates = extractDatesFromText(text);
      const scoreInfo = extractScoreFromText(text);
      const missingQuestions = ['Which degree and branch did you study?'];
      if (!dates) missingQuestions.push('When did you finish, or when will you?');
      return {
        degree: '',
        branch: '',
        institution,
        university: /\buniversity\b/i.test(institution) ? institution : '',
        dates,
        score: scoreInfo?.score ?? '',
        scoreType: scoreInfo?.scoreType ?? 'CGPA',
        sourceQuote: text.slice(0, 200),
        isVagueDegree: true,
        missingQuestions,
      };
    }
    return null;
  }

  const branchMatch = text.match(
    new RegExp(
      `(?:${degMatch.rawMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\s+(?:in|of)\\s+([A-Za-z][A-Za-z\\s&/]{1,40})`,
      'i'
    )
  );
  const branch = branchMatch?.[1] ? normalizeBranch(branchMatch[1]) : '';
  const institution = extractInstitutionFromText(text);
  const isUniversityOnly = /\buniversity|univ\.?\b/i.test(institution) && !/\bcollege\b/i.test(text);
  const dates = extractDatesFromText(text);
  const scoreInfo = extractScoreFromText(text);

  const missingQuestions: string[] = [];
  if (!institution || isUniversityOnly) {
    missingQuestions.push('Which college?');
  }
  if (!dates) {
    missingQuestions.push('When did you finish, or when will you?');
  }

  return {
    degree: degMatch.degree,
    branch,
    institution,
    university: /\buniversity|univ\.?\b/i.test(institution) ? institution : '',
    dates,
    score: scoreInfo?.score ?? '',
    scoreType: scoreInfo?.scoreType ?? 'CGPA',
    sourceQuote: text.slice(0, 200),
    isVagueDegree: false,
    missingQuestions: missingQuestions.slice(0, 2),
  };
}

export function parseEducationUpdateFromText(rawText: string): ParsedEducationUpdate | null {
  const text = rawText.trim().replace(/\s+/g, ' ');
  if (!text) return null;

  const dates = extractDatesFromText(text);
  const scoreInfo = extractScoreFromText(text);
  const institution = /\b(college|university|institute|school)\b/i.test(text)
    ? extractInstitutionFromText(text)
    : '';
  const degMatch = findMatchingDegree(text);

  if (!dates && !scoreInfo && !institution) {
    return null;
  }

  // Only treat plain dates/score as an education update when phrasing matches education context
  if (
    !institution &&
    !degMatch &&
    !/\b(finish|finished|graduat|complet|cgpa|gpa|percent|%|score|grade|pass(?:ed)?\s+out|batch)\b/i.test(
      text
    )
  ) {
    return null;
  }

  return {
    dates: dates || undefined,
    score: scoreInfo?.score || undefined,
    scoreType: scoreInfo?.scoreType || undefined,
    institution: institution || undefined,
    university: institution && /\buniversity|univ\.?\b/i.test(institution) ? institution : undefined,
    degreeHint: degMatch?.degree || undefined,
    sourceQuote: text.slice(0, 200),
  };
}

export function findMatchingEducationIndex(
  existing: Array<{ degree: string; institution: string; university?: string }>,
  candidate: { degree?: string; institution?: string }
): number {
  const candDeg = normalizeDegreeCode(candidate.degree || '').toLowerCase();
  if (!candDeg) return -1;
  return existing.findIndex(
    (item) => normalizeDegreeCode(item.degree || '').toLowerCase() === candDeg
  );
}

/**
 * Shared guard for Brain-Dump / resume extraction:
 * 1. Reverts unconfirmed abbreviation expansions (e.g. "Mahatma Gandhi University" -> "MG University")
 *    when the expanded name never appeared in the user's raw text.
 * 2. Strips any year/score numbers that don't appear in rawText.
 * 3. Falls back to parseEducationFromText if the extractor returned 0 education entries.
 */
export function reconcileExtractedEducation<
  T extends {
    institution?: string;
    degree?: string;
    branch?: string | null;
    dates?: string | null;
    graduation_year?: string | null;
    score?: string | null;
  }
>(rawText: string, extracted: T[]): T[] {
  const numbersInRaw = new Set(
    (rawText.match(/\d[\d.]*/g) ?? []).map((n) => n.replace(/\.+$/, ''))
  );

  const sanitizeInstitution = (inst: string): string => {
    let out = inst.trim();
    for (const rule of KNOWN_ABBR_EXPANSIONS) {
      if (rule.abbr.test(rawText) && !rule.expanded.test(rawText) && rule.expanded.test(out)) {
        out = out.replace(rule.expanded, rule.label);
      }
    }
    return out;
  };

  const cleaned = extracted.map((item) => {
    const inst = item.institution ? sanitizeInstitution(item.institution) : '';
    const dateStr = item.dates || item.graduation_year || '';
    const dateYears = dateStr.match(/\b(?:19|20)\d{2}\b/g) ?? [];
    const safeDates = dateYears.every((y) => numbersInRaw.has(y)) ? dateStr : '';

    const scoreStr = item.score || '';
    const scoreNums = scoreStr.match(/\d+(?:\.\d+)?/g) ?? [];
    const safeScore = scoreNums.length > 0 && scoreNums.every((n) => numbersInRaw.has(n)) ? scoreStr : '';

    return {
      ...item,
      institution: inst,
      degree: item.degree ? normalizeDegreeCode(item.degree) : '',
      dates: safeDates || null,
      graduation_year: safeDates || null,
      score: safeScore || null,
    };
  });

  if (cleaned.length === 0) {
    const fallback = parseEducationFromText(rawText);
    if (fallback && fallback.degree) {
      return [
        {
          institution: fallback.institution,
          degree: fallback.degree,
          branch: fallback.branch || null,
          dates: fallback.dates || null,
          graduation_year: fallback.dates || null,
          score: fallback.score || null,
        } as T,
      ];
    }
  }

  return cleaned;
}
