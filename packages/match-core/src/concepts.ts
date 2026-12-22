/**
 * Some requirements are ideas, not tools: "authentication and authorization",
 * "networking fundamentals". A resume shows them through related wording ("audited
 * Supabase RLS permissions"). These patterns find that wording. A related match is always
 * WEAK: it can reach "mentioned" at most, never "proven", and the user is shown the line.
 */
export interface Concept {
  id: string;
  /** matches the requirement name */
  test: RegExp;
  /** matches resume text that shows the idea */
  patterns: RegExp[];
}

export const CONCEPTS: Concept[] = [
  {
    id: 'auth',
    test: /authenticat|authoriz|access control|identity management/i,
    patterns: [
      /\bauth(?:entication|orization)?\b/i, /\boauth\b/i, /\bjwt\b/i, /\bsso\b/i,
      /row[- ]level security/i, /\brls\b/i, /\bpermissions?\b/i, /role[- ]based/i, /access control/i,
    ],
  },
  {
    id: 'network',
    test: /\bnetwork|\btcp\b|\bdns\b|\bhttps?\b/i,
    patterns: [/\btcp\b/i, /\bdns\b/i, /\bhttps?\b/i, /\bnetwork(?:ing|s)?\b/i, /\bfirewalls?\b/i, /\bpackets?\b/i],
  },
  {
    id: 'cli',
    test: /command[- ]line|shell commands?|terminal|\bcli\b/i,
    patterns: [/command[- ]line/i, /\bcli\b/i, /\bterminal\b/i, /\bbash\b/i, /\bshell\b/i],
  },
  {
    id: 'security',
    test: /cyber ?security (?:concept|fundamental|basics)|security (?:concept|fundamental)|common threats|threat/i,
    patterns: [
      /vulnerabilit/i, /\bthreats?\b/i, /\bmalware\b/i, /\bincident/i, /\bsiem\b/i, /\bfirewalls?\b/i,
      /\bencrypt/i, /\bowasp\b/i, /penetration/i, /\bxss\b/i, /\bcsrf\b/i, /sql injection/i,
    ],
  },
  {
    id: 'websec',
    test: /web (?:application )?security/i,
    patterns: [
      /\bowasp\b/i, /\bxss\b/i, /\bcsrf\b/i, /sql injection/i, /\bcors\b/i,
      /row[- ]level security/i, /\brls\b/i, /\bauth(?:entication|orization)?\b/i, /\bpermissions?\b/i,
    ],
  },
];

CONCEPTS.push(
  {
    id: 'deployment',
    test: /\bdeploy/i,
    patterns: [/\bdeploy(?:ed|ing|ment|ments|s)?\b/i, /\bvercel\b/i, /\bnetlify\b/i, /\bhosting\b/i, /\bci\/cd\b/i],
  },
  {
    id: 'testing',
    test: /testing workflows?|automated testing|test automation/i,
    patterns: [/\bplaywright\b/i, /\bjest\b/i, /\btest suites?\b/i, /\bautomated tests?\b/i, /\bunit tests?\b/i],
  },
  {
    id: 'web-scraping',
    test: /web\s*scraping|scraping|web\s*crawling/i,
    patterns: [/\bscrap(?:e|es|ed|ing|er)\b/i, /\bplaywright\b/i, /\bpuppeteer\b/i, /\bcheerio\b/i, /\bbeautifulsoup\b/i, /\bselenium\b/i],
  },
  {
    id: 'responsive-ui',
    test: /responsive\s+(?:web\s+)?(?:ui|design|interfaces?|layouts?|apps?)/i,
    patterns: [/\bresponsive\b/i, /\btailwind\b/i, /\bcss3?\b/i, /\bmobile[- ]first\b/i, /\baccessibility\b|\baccessible\b/i],
  },
  {
    id: 'ai-workflows',
    test: /ai[- ](?:assisted|first|powered)\s+workflows?|dashboard\s+interfaces?/i,
    patterns: [/\bai[- ]first\b/i, /\bai[- ]assisted\b/i, /\bai[- ]powered\b/i, /\bantigravity\b/i, /\bdashboards?\b/i, /\bllm\b/i],
  },
  {
    id: 'animations',
    test: /\banimations?\b|motion\s+design/i,
    patterns: [/\banimat(?:ed|ion|ions|ing)\b/i, /\bmotion\b/i, /\bframer\b/i, /\btransitions?\b/i],
  },
  {
    id: 'android-performance',
    test: /low[- ]end\s+android|mobile\s+performance|android\s+(?:devices?|performance)/i,
    patterns: [/\blow[- ]end\s+android\b/i, /\bandroid\b/i, /\bperformance\b/i, /\bcore\s+web\s+vitals\b/i],
  },
  {
    id: 'ai-llm-features',
    test: /\bai\s*\/?\s*llm\b|\bllm\s+(?:features?|integration|apps?|applications?|outputs?)\b|\bai\s+(?:features?|evaluation)\b/i,
    patterns: [/\bllm\b/i, /\bgemini\b/i, /\bollama\b/i, /\bopenai\b/i, /\bai[- ]powered\b/i, /\bai\s+insights?\b/i],
  },
);

export function conceptFor(requirementName: string): Concept | undefined {
  return CONCEPTS.find((c) => c.test.test(requirementName));
}
