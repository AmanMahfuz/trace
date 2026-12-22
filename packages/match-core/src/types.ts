// Minimal shape the core needs. Your ResumeDocument satisfies this structurally;
// every other field (basics, education, certifications...) is carried through untouched.

export interface ExperienceLike {
  role?: string;
  company?: string;
  dates?: string;
  bullets: string[];
}

export interface ProjectLike {
  name?: string;
  description?: string;
  tech?: string[];
  dates?: string;
  bullets: string[];
}

export interface ResumeLike {
  summary?: string;
  skills: string[];
  experience: ExperienceLike[];
  projects: ProjectLike[];
}

// ---------- indexed (id-carrying) form ----------

export interface CoreBullet {
  id: string;
  text: string;
}

export interface CoreItem {
  id: string;
  /** index of the item in the original resume array */
  ref: number;
  bullets: CoreBullet[];
}

export interface CoreResume {
  summary: string;
  skills: string[];
  experience: CoreItem[];
  projects: CoreItem[];
}

// ---------- requirements and evidence ----------

export type Level = 'must' | 'nice';

export interface Requirement {
  id: string;
  name: string;
  aliases?: string[];
  level: Level;
  /** optional explicit weight; default must=2, nice=1 */
  weight?: number;
  /** "Python or Bash": any one of these satisfies the requirement */
  anyOf?: string[];
}

export type Grade = 'proven' | 'mentioned' | 'listed' | 'missing';

export type HitWhere = 'bullet' | 'project_text' | 'summary' | 'skills';

export interface Hit {
  where: HitWhere;
  itemId?: string;
  bulletId?: string;
  /** the exact resume text that contains the term (for showing proof) */
  text: string;
  /**
   * true when the hit came only from a loose alias of a phrase requirement
   * (for example "LLM" for "LLM application development"). Weak hits never grade above "mentioned".
   */
  weak?: boolean;
  /** the specific tool that satisfied a generic or any-of requirement, or "related" for related wording */
  via?: string;
  /** the exact words that matched */
  matched?: string[];
}

export interface Evidence {
  requirementId: string;
  grade: Grade;
  hits: Hit[];
}

export interface ScoreResult {
  /** 0 to 100, rounded */
  score: number;
  earned: number;
  possible: number;
  rows: { requirementId: string; weight: number; credit: number; grade: Grade }[];
}

// ---------- suggestions ----------

export type SuggestionStatus = 'pending' | 'accepted' | 'rejected' | 'edited';

interface SuggestionBase {
  id: string;
  status: SuggestionStatus;
  /** used instead of afterText when status is "edited" */
  editedText?: string;
  keywords?: string[];
  reason?: string;
}

export interface RewriteBullet extends SuggestionBase {
  type: 'rewrite_bullet';
  bulletId: string;
  beforeText: string;
  afterText: string;
}

export interface RewriteSummary extends SuggestionBase {
  type: 'rewrite_summary';
  beforeText: string;
  afterText: string;
}

export interface ReorderBullets extends SuggestionBase {
  type: 'reorder_bullets';
  itemId: string;
  order: string[];
}

export interface ReorderItems extends SuggestionBase {
  type: 'reorder_items';
  section: 'experience' | 'projects';
  order: string[];
}

export interface ReorderSkills extends SuggestionBase {
  type: 'reorder_skills';
  order: string[];
}

/** A new bullet the user confirmed (for example from a gap answer). Always added at the end. */
export interface AppendBullet extends SuggestionBase {
  type: 'append_bullet';
  itemId: string;
  text: string;
}

/** Add a skill to the skills list (never used for skills the user said they do not have). */
export interface AddSkill extends SuggestionBase {
  type: 'add_skill';
  skill: string;
}

export type Suggestion =
  | AppendBullet
  | AddSkill
  | RewriteBullet
  | RewriteSummary
  | ReorderBullets
  | ReorderItems
  | ReorderSkills;

export type SkipReason = 'not_accepted' | 'stale' | 'already_applied' | 'unknown_target';

export interface WordOp {
  op: 'same' | 'add' | 'del';
  text: string;
}

export type Change =
  | { suggestionId: string; type: 'rewrite_bullet'; bulletId: string; before: string; after: string; words: WordOp[] }
  | { suggestionId: string; type: 'rewrite_summary'; before: string; after: string; words: WordOp[] }
  | { suggestionId: string; type: 'reorder_bullets'; itemId: string; from: string[]; to: string[] }
  | { suggestionId: string; type: 'reorder_items'; section: 'experience' | 'projects'; from: string[]; to: string[] }
  | { suggestionId: string; type: 'reorder_skills'; from: string[]; to: string[] }
  | { suggestionId: string; type: 'append_bullet'; itemId: string; bulletId: string; text: string }
  | { suggestionId: string; type: 'add_skill'; skill: string };

export interface ApplyResult<R> {
  resume: R;
  applied: string[];
  skipped: { id: string; reason: SkipReason }[];
  changes: Change[];
}
