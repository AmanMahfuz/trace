import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CandidateProfileSchema,
  JobSpecSchema,
  type CandidateProfile,
  type InterviewEvaluation,
  type JobSpec,
  type PreparationPlan,
} from '@/lib/schemas/ingest';
import { evaluateCandidateJobMatch } from '@/lib/intelligence/matching';
import {
  adaptPreparationPlan,
  buildPreparationContext,
  generatePreparationPlan,
  isGenericFillerDrill,
  parseTargetSkills,
  reconcilePrepWithEvaluation,
  recordDrillPractice,
} from '@/lib/intelligence/preparation';

const mockGenerateJSON = vi.fn();

vi.mock('@/lib/ai/provider', () => ({
  generateJSON: (...args: unknown[]) => mockGenerateJSON(...args),
  AIUnavailableError: class AIUnavailableError extends Error {},
}));

function makeProfile(overrides: Partial<CandidateProfile> = {}): CandidateProfile {
  return CandidateProfileSchema.parse({
    full_name: 'Jordan Patel',
    skills: ['TypeScript', 'PostgreSQL'],
    explicit_skills: ['PostgreSQL'],
    demonstrated_skills: [
      { skill: 'TypeScript', evidence_source: 'Project: TelemetryRouter' },
    ],
    projects: [
      {
        name: 'TelemetryRouter',
        tech: ['TypeScript'],
        bullets: ['Built an event router in TypeScript handling 5,000 req/min.'],
      },
    ],
    education: [{ degree: 'B.Tech CS', institution: 'State Univ', graduation_year: '2025' }],
    ...overrides,
  });
}

function makeJobSpec(overrides: Partial<JobSpec> = {}): JobSpec {
  return JobSpecSchema.parse({
    company_name: 'Acme Cloud',
    role_title: 'Backend Engineer',
    required_skills: ['TypeScript', 'PostgreSQL', 'Python'],
    preferred_skills: ['Docker'],
    responsibilities: ['Build REST APIs and optimize database queries'],
    required_qualifications: ['B.Tech in Computer Science'],
    ...overrides,
  });
}

describe('Phase 4A Preparation Intelligence Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generates relevant demonstration drills for missing required, weak-evidence, and demonstrated claims', async () => {
    const profile = makeProfile();
    const jobSpec = makeJobSpec();
    const matchAnalysis = evaluateCandidateJobMatch({ profile, jobSpec });

    mockGenerateJSON.mockResolvedValueOnce({
      drills: [
        {
          title: 'Build Python async worker prototype',
          target_skill: 'Python',
          target_claim: null,
          source_requirement: 'Python (required)',
          source_candidate_evidence: null,
          reason: 'Python is a missing required skill.',
          task_description:
            'Implement a small FastAPI endpoint with async background task handling and error retries.',
          expected_demonstration:
            'Walk through the endpoint code and explain async concurrency tradeoffs.',
          evaluation_criteria: ['Correct async/await usage', 'Explicit error handling'],
        },
        {
          title: 'Design PostgreSQL index strategy',
          target_skill: 'PostgreSQL',
          target_claim: null,
          source_requirement: 'PostgreSQL (required)',
          source_candidate_evidence: null,
          reason: 'PostgreSQL is listed without project proof.',
          task_description:
            'Design a normalized schema and composite B-tree index for time-series event queries.',
          expected_demonstration:
            'Explain EXPLAIN ANALYZE output and why the chosen index avoids sequential scans.',
          evaluation_criteria: ['Schema normalization', 'Index selectivity reasoning'],
        },
        {
          title: 'Defend TelemetryRouter TypeScript throughput claim',
          target_skill: 'TypeScript',
          target_claim: 'TelemetryRouter handling 5,000 req/min',
          source_requirement: 'TypeScript (required)',
          source_candidate_evidence: 'Project: TelemetryRouter',
          reason: 'Demonstrated claim that interviewers will probe.',
          task_description:
            'Explain the backpressure and event-loop architecture of TelemetryRouter under load.',
          expected_demonstration:
            'Present concrete bottlenecks, memory limits, and TypeScript type-safety choices.',
          evaluation_criteria: ['Accurate load bottleneck analysis', 'Concrete tradeoff defense'],
        },
      ],
    });

    const plan = await generatePreparationPlan({
      applicationId: 'app-1',
      profile,
      jobSpec,
      matchAnalysis,
    });

    expect(plan.drills).toHaveLength(3);
    expect(plan.drills[0].target_skill).toBe('Python');
    expect(plan.drills[1].target_skill).toBe('PostgreSQL');
    expect(plan.drills[2].source_candidate_evidence).toBe('Project: TelemetryRouter');
    expect(plan.overall_progress.total_drills).toBe(3);
    expect(plan.overall_progress.untested_count).toBe(3);
  });

  it('rejects generic filler drills and strips invented candidate evidence', async () => {
    const profile = makeProfile();
    const jobSpec = makeJobSpec();
    const matchAnalysis = evaluateCandidateJobMatch({ profile, jobSpec });

    expect(
      isGenericFillerDrill({
        task_description: 'Study Python',
        expected_demonstration: 'Know Python',
      })
    ).toBe(true);

    mockGenerateJSON.mockResolvedValueOnce({
      drills: [
        {
          title: 'Study Python',
          target_skill: 'Python',
          target_claim: null,
          source_requirement: 'Python',
          source_candidate_evidence: null,
          reason: 'Missing',
          task_description: 'Study Python',
          expected_demonstration: 'Learn basics',
          evaluation_criteria: ['Know syntax'],
        },
        {
          title: 'Explain Python API design',
          target_skill: 'Python',
          target_claim: null,
          source_requirement: 'Python',
          source_candidate_evidence: 'Senior Engineer at Google building Kubernetes clusters',
          reason: 'Missing required skill',
          task_description:
            'Write and explain a Python REST endpoint with Pydantic request validation.',
          expected_demonstration:
            'Demonstrate input validation and HTTP error mapping in live walkthrough.',
          evaluation_criteria: ['Valid Pydantic schema', 'Clean error handling'],
        },
      ],
    });

    const plan = await generatePreparationPlan({
      applicationId: 'app-1',
      profile,
      jobSpec,
      matchAnalysis,
    });

    // Generic drill was filtered out; invented Google/Kubernetes evidence was stripped to null
    expect(plan.drills).toHaveLength(1);
    expect(plan.drills[0].title).toBe('Explain Python API design');
    expect(plan.drills[0].source_candidate_evidence).toBeNull();
  });

  it('returns an empty plan with explanation when JD or matching data is insufficient', async () => {
    const profile = makeProfile();
    const emptyJob = makeJobSpec({
      required_skills: [],
      preferred_skills: [],
      responsibilities: [],
      required_qualifications: [],
    });
    const matchAnalysis = evaluateCandidateJobMatch({ profile, jobSpec: emptyJob });

    const plan = await generatePreparationPlan({
      applicationId: 'app-empty',
      profile,
      jobSpec: emptyJob,
      matchAnalysis,
    });

    expect(mockGenerateJSON).not.toHaveBeenCalled();
    expect(plan.drills).toEqual([]);
    expect(plan.status_note).toContain('Insufficient job requirements');
  });

  it('does not demonstrate all skills from a high overall score alone, and requires skill-specific verified evidence', () => {
    const plan: PreparationPlan = {
      version: 1,
      application_id: 'app-1',
      generated_at: '2026-12-05T00:00:00Z',
      source_requirements: ['TypeScript', 'PostgreSQL', 'Python'],
      status_note: null,
      overall_progress: {
        total_drills: 3,
        practiced_count: 0,
        submitted_count: 0,
        demonstrated_count: 0,
        needs_work_count: 0,
        untested_count: 3,
        needs_reassessment_count: 0,
      },
      drills: [
        {
          id: 'drill-ts',
          title: 'Defend TypeScript router',
          target_skill: 'TypeScript',
          target_claim: 'TelemetryRouter event routing',
          source_requirement: 'TypeScript',
          source_candidate_evidence: 'Project: TelemetryRouter',
          reason: 'Verify claim',
          task_description: 'Explain TypeScript architecture.',
          expected_demonstration: 'Walk through type-safe event routing.',
          evaluation_criteria: ['Type safety', 'Throughput defense'],
          practice_status: 'not_started',
          competency_status: 'untested',
          user_attempt_note: null,
          artifact_url: null,
          verified_by_session_id: null,
          evidence_summary: null,
          last_evaluated_at: null,
        },
        {
          id: 'drill-pg',
          title: 'PostgreSQL indexing drill',
          target_skill: 'PostgreSQL',
          target_claim: null,
          source_requirement: 'PostgreSQL',
          source_candidate_evidence: null,
          reason: 'Weak evidence',
          task_description: 'Design composite index.',
          expected_demonstration: 'Explain query plan.',
          evaluation_criteria: ['Index choice'],
          practice_status: 'not_started',
          competency_status: 'untested',
          user_attempt_note: null,
          artifact_url: null,
          verified_by_session_id: null,
          evidence_summary: null,
          last_evaluated_at: null,
        },
        {
          id: 'drill-py',
          title: 'Python API drill',
          target_skill: 'Python',
          target_claim: null,
          source_requirement: 'Python',
          source_candidate_evidence: null,
          reason: 'Missing required skill',
          task_description: 'Build FastAPI endpoint.',
          expected_demonstration: 'Walk through endpoint.',
          evaluation_criteria: ['Async handling'],
          practice_status: 'not_started',
          competency_status: 'untested',
          user_attempt_note: null,
          artifact_url: null,
          verified_by_session_id: null,
          evidence_summary: null,
          last_evaluated_at: null,
        },
      ],
    };

    const evaluation: InterviewEvaluation = {
      overall_score: 92,
      claim_defense_score: 90,
      gap_handling_score: 75,
      verified_strengths: [
        'Convincingly defended TypeScript event routing architecture in TelemetryRouter.',
      ],
      exposed_weaknesses: [
        'Struggled to explain PostgreSQL composite index selectivity.',
      ],
      actionable_drills: [],
    };

    const reconciled = reconcilePrepWithEvaluation({
      plan,
      evaluation,
      sessionId: 'sess-123',
      evaluatedAt: '2026-12-05T10:00:00Z',
    });

    const tsDrill = reconciled.drills.find((d) => d.id === 'drill-ts')!;
    const pgDrill = reconciled.drills.find((d) => d.id === 'drill-pg')!;
    const pyDrill = reconciled.drills.find((d) => d.id === 'drill-py')!;

    expect(tsDrill.competency_status).toBe('demonstrated');
    expect(tsDrill.verified_by_session_id).toBe('sess-123');
    expect(pgDrill.competency_status).toBe('needs_work');
    expect(pgDrill.verified_by_session_id).toBe('sess-123');
    // Python had no unambiguous evidence in evaluation -> stays untested despite 92 overall_score
    expect(pyDrill.competency_status).toBe('untested');
    expect(pyDrill.verified_by_session_id).toBeNull();
  });

  it('prevents practice completion from directly awarding demonstrated competency', () => {
    const plan: PreparationPlan = {
      version: 1,
      application_id: 'app-1',
      generated_at: '2026-12-05T00:00:00Z',
      source_requirements: ['Python'],
      status_note: null,
      overall_progress: {
        total_drills: 1,
        practiced_count: 0,
        submitted_count: 0,
        demonstrated_count: 0,
        needs_work_count: 0,
        untested_count: 1,
        needs_reassessment_count: 0,
      },
      drills: [
        {
          id: 'drill-py',
          title: 'Python API drill',
          target_skill: 'Python',
          target_claim: null,
          source_requirement: 'Python',
          source_candidate_evidence: null,
          reason: 'Missing',
          task_description: 'Build FastAPI endpoint.',
          expected_demonstration: 'Walk through endpoint.',
          evaluation_criteria: ['Async handling'],
          practice_status: 'not_started',
          competency_status: 'untested',
          user_attempt_note: null,
          artifact_url: null,
          verified_by_session_id: null,
          evidence_summary: null,
          last_evaluated_at: null,
        },
      ],
    };

    const updated = recordDrillPractice(plan, 'drill-py', {
      practice_status: 'submitted',
      user_attempt_note: 'Built and tested FastAPI endpoint locally.',
      artifact_url: 'https://github.com/example/fastapi-demo',
    });

    expect(updated.drills[0].practice_status).toBe('submitted');
    expect(updated.drills[0].competency_status).toBe('untested');
    expect(updated.overall_progress.submitted_count).toBe(1);
    expect(updated.overall_progress.demonstrated_count).toBe(0);
  });

  it('preserves existing drill IDs, practice history, and prior evaluation links during adaptation', () => {
    const previousPlan: PreparationPlan = {
      version: 1,
      application_id: 'app-1',
      generated_at: '2026-12-05T00:00:00Z',
      source_requirements: ['TypeScript'],
      status_note: null,
      overall_progress: {
        total_drills: 1,
        practiced_count: 1,
        submitted_count: 0,
        demonstrated_count: 1,
        needs_work_count: 0,
        untested_count: 0,
        needs_reassessment_count: 0,
      },
      drills: [
        {
          id: 'drill-1-typescript',
          title: 'Defend TypeScript router',
          target_skill: 'TypeScript',
          target_claim: 'TelemetryRouter',
          source_requirement: 'TypeScript',
          source_candidate_evidence: 'Project: TelemetryRouter',
          reason: 'Claim defense',
          task_description: 'Explain architecture.',
          expected_demonstration: 'Walk through bottlenecks.',
          evaluation_criteria: ['Type safety'],
          practice_status: 'practiced',
          competency_status: 'demonstrated',
          user_attempt_note: 'Practiced architecture pitch.',
          artifact_url: null,
          verified_by_session_id: 'sess-prev',
          evidence_summary: 'Strong TypeScript explanation in sess-prev.',
          last_evaluated_at: '2026-12-04T12:00:00Z',
        },
      ],
    };

    const newEval: InterviewEvaluation = {
      overall_score: 70,
      claim_defense_score: 75,
      gap_handling_score: 60,
      verified_strengths: [],
      exposed_weaknesses: ['Weak explanation of Redis cache invalidation under load.'],
      actionable_drills: [
        {
          question_asked: 'How do you handle cache stampedes?',
          critique: 'Did not mention TTL jitter or single-flight locking.',
          stronger_framing: 'Use single-flight coalescing with bounded TTL jitter.',
        },
      ],
    };

    const adapted = adaptPreparationPlan({
      previousPlan,
      evaluation: newEval,
      sessionId: 'sess-new-456',
      evaluatedAt: '2026-12-05T15:00:00Z',
    });

    expect(adapted.drills).toHaveLength(2);
    // Original drill ID, practice history, and prior session link preserved
    expect(adapted.drills[0].id).toBe('drill-1-typescript');
    expect(adapted.drills[0].practice_status).toBe('practiced');
    expect(adapted.drills[0].user_attempt_note).toBe('Practiced architecture pitch.');
    expect(adapted.drills[0].verified_by_session_id).toBe('sess-prev');

    // New weakness drill appended
    expect(adapted.drills[1].competency_status).toBe('needs_work');
    expect(adapted.drills[1].verified_by_session_id).toBe('sess-new-456');

    const ctx = buildPreparationContext(adapted);
    expect(ctx.needs_work_drills).toHaveLength(1);
    expect(ctx.demonstrated_claims_to_defend).toHaveLength(1);
  });

  it('prevents duplicate drill IDs and preserves separate histories when multiple drills share target_skill across refreshes', async () => {
    const profile = makeProfile();
    const jobSpec = makeJobSpec();
    const matchAnalysis = evaluateCandidateJobMatch({ profile, jobSpec });

    const previousPlan: PreparationPlan = {
      version: 1,
      application_id: 'app-1',
      generated_at: '2026-12-05T00:00:00Z',
      source_requirements: ['PostgreSQL'],
      status_note: null,
      overall_progress: {
        total_drills: 2,
        practiced_count: 1,
        submitted_count: 1,
        demonstrated_count: 1,
        needs_work_count: 0,
        untested_count: 1,
        needs_reassessment_count: 0,
      },
      drills: [
        {
          id: 'drill-1-postgresql',
          title: 'PostgreSQL Indexing Strategy',
          target_skill: 'PostgreSQL',
          target_claim: null,
          source_requirement: 'PostgreSQL',
          source_candidate_evidence: null,
          reason: 'Optimize queries',
          task_description: 'Design composite B-tree index for event queries.',
          expected_demonstration: 'Explain EXPLAIN ANALYZE plan.',
          evaluation_criteria: ['Index selectivity'],
          practice_status: 'practiced',
          competency_status: 'demonstrated',
          user_attempt_note: 'Practiced indexing notes',
          artifact_url: null,
          verified_by_session_id: 'sess-1',
          evidence_summary: 'Demonstrated indexing',
          last_evaluated_at: '2026-12-05T01:00:00Z',
        },
        {
          id: 'drill-2-postgresql',
          title: 'PostgreSQL Connection Pooling',
          target_skill: 'PostgreSQL',
          target_claim: null,
          source_requirement: 'PostgreSQL',
          source_candidate_evidence: null,
          reason: 'Handle concurrency',
          task_description: 'Configure PgBouncer transaction pooling under load.',
          expected_demonstration: 'Explain pool saturation tradeoffs.',
          evaluation_criteria: ['Pool sizing'],
          practice_status: 'submitted',
          competency_status: 'untested',
          user_attempt_note: 'Submitted pooling config',
          artifact_url: 'https://github.com/example/pg-pool',
          verified_by_session_id: null,
          evidence_summary: null,
          last_evaluated_at: null,
        },
      ],
    };

    // Refresh returns the two existing PostgreSQL drills + a brand new third PostgreSQL drill
    mockGenerateJSON.mockResolvedValueOnce({
      drills: [
        {
          title: 'PostgreSQL Connection Pooling',
          target_skill: 'PostgreSQL',
          target_claim: null,
          source_requirement: 'PostgreSQL',
          source_candidate_evidence: null,
          reason: 'Handle concurrency',
          task_description: 'Configure PgBouncer transaction pooling under load.',
          expected_demonstration: 'Explain pool saturation tradeoffs.',
          evaluation_criteria: ['Pool sizing'],
        },
        {
          title: 'PostgreSQL Indexing Strategy',
          target_skill: 'PostgreSQL',
          target_claim: null,
          source_requirement: 'PostgreSQL',
          source_candidate_evidence: null,
          reason: 'Optimize queries',
          task_description: 'Design composite B-tree index for event queries.',
          expected_demonstration: 'Explain EXPLAIN ANALYZE plan.',
          evaluation_criteria: ['Index selectivity'],
        },
        {
          title: 'PostgreSQL Transaction Isolation',
          target_skill: 'PostgreSQL',
          target_claim: null,
          source_requirement: 'PostgreSQL',
          source_candidate_evidence: null,
          reason: 'Prevent race conditions',
          task_description: 'Demonstrate repeatable read vs serializable isolation.',
          expected_demonstration: 'Walk through phantom read prevention.',
          evaluation_criteria: ['Isolation levels'],
        },
      ],
    });

    const refreshed1 = await generatePreparationPlan({
      applicationId: 'app-1',
      profile,
      jobSpec,
      matchAnalysis,
      previousPlan,
    });

    const ids1 = refreshed1.drills.map((d) => d.id);
    expect(new Set(ids1).size).toBe(3);

    const pooling = refreshed1.drills.find((d) => d.title === 'PostgreSQL Connection Pooling')!;
    const indexing = refreshed1.drills.find((d) => d.title === 'PostgreSQL Indexing Strategy')!;
    const isolation = refreshed1.drills.find((d) => d.title === 'PostgreSQL Transaction Isolation')!;

    expect(pooling.id).toBe('drill-2-postgresql');
    expect(pooling.practice_status).toBe('submitted');
    expect(pooling.artifact_url).toBe('https://github.com/example/pg-pool');

    expect(indexing.id).toBe('drill-1-postgresql');
    expect(indexing.practice_status).toBe('practiced');
    expect(indexing.competency_status).toBe('demonstrated');
    expect(indexing.verified_by_session_id).toBe('sess-1');

    expect(isolation.id).not.toBe('drill-1-postgresql');
    expect(isolation.id).not.toBe('drill-2-postgresql');
    expect(isolation.practice_status).toBe('not_started');

    // Second refresh also maintains unique IDs
    mockGenerateJSON.mockResolvedValueOnce({
      drills: refreshed1.drills.map((d) => ({
        title: d.title,
        target_skill: d.target_skill,
        target_claim: d.target_claim,
        source_requirement: d.source_requirement,
        source_candidate_evidence: d.source_candidate_evidence,
        reason: d.reason,
        task_description: d.task_description,
        expected_demonstration: d.expected_demonstration,
        evaluation_criteria: d.evaluation_criteria,
      })),
    });

    const refreshed2 = await generatePreparationPlan({
      applicationId: 'app-1',
      profile,
      jobSpec,
      matchAnalysis,
      previousPlan: refreshed1,
    });

    expect(new Set(refreshed2.drills.map((d) => d.id)).size).toBe(3);
    expect(refreshed2.drills.map((d) => d.id)).toEqual(ids1);
  });

  it('normalizes comma-separated target_skill and enforces all-skill evidence for demonstrated status', () => {
    expect(parseTargetSkills(' typescript ;  python ')).toEqual(['TypeScript', 'Python']);
    expect(parseTargetSkills('CI/CD')).toEqual(['CI/CD']);

    const makeMultiSkillPlan = (targetSkill: string): PreparationPlan => ({
      version: 1,
      application_id: 'app-1',
      generated_at: '2026-12-05T00:00:00Z',
      source_requirements: ['TypeScript', 'Python'],
      status_note: null,
      overall_progress: {
        total_drills: 1,
        practiced_count: 0,
        submitted_count: 0,
        demonstrated_count: 0,
        needs_work_count: 0,
        untested_count: 1,
        needs_reassessment_count: 0,
      },
      drills: [
        {
          id: 'drill-multi',
          title: 'Multi-skill Telemetry Pipeline',
          target_skill: targetSkill,
          target_claim: null,
          source_requirement: targetSkill,
          source_candidate_evidence: null,
          reason: 'Verify both skills',
          task_description: 'Build and explain cross-language pipeline.',
          expected_demonstration: 'Walk through both components.',
          evaluation_criteria: ['Correctness'],
          practice_status: 'not_started',
          competency_status: 'untested',
          user_attempt_note: null,
          artifact_url: null,
          verified_by_session_id: null,
          evidence_summary: null,
          last_evaluated_at: null,
        },
      ],
    });

    // 1. Only TypeScript demonstrated -> NOT demonstrated, records partial evidence
    const partialRes = reconcilePrepWithEvaluation({
      plan: makeMultiSkillPlan('TypeScript, Python'),
      evaluation: {
        overall_score: 72,
        claim_defense_score: 85,
        gap_handling_score: 60,
        verified_strengths: ['Strong TypeScript router architecture.'],
        exposed_weaknesses: [],
        actionable_drills: [],
      },
      sessionId: 'sess-partial',
    });
    expect(partialRes.drills[0].competency_status).toBe('untested');
    expect(partialRes.drills[0].evidence_summary).toContain('Partial evidence');
    expect(partialRes.drills[0].evidence_summary).toContain('TypeScript demonstrated');
    expect(partialRes.drills[0].evidence_summary).toContain('unverified for: Python');

    // 2. Both TypeScript and Python demonstrated (with case/whitespace differences) -> demonstrated
    const bothRes = reconcilePrepWithEvaluation({
      plan: makeMultiSkillPlan(' typescript ;  python '),
      evaluation: {
        overall_score: 90,
        claim_defense_score: 90,
        gap_handling_score: 85,
        verified_strengths: [
          'Strong TypeScript router architecture.',
          'Clean Python async worker implementation.',
        ],
        exposed_weaknesses: [],
        actionable_drills: [],
      },
      sessionId: 'sess-both',
    });
    expect(bothRes.drills[0].competency_status).toBe('demonstrated');
    expect(bothRes.drills[0].verified_by_session_id).toBe('sess-both');

    // 3. TypeScript demonstrated + Python exposed as weakness -> needs_work
    const weakRes = reconcilePrepWithEvaluation({
      plan: makeMultiSkillPlan('TypeScript, Python'),
      evaluation: {
        overall_score: 65,
        claim_defense_score: 85,
        gap_handling_score: 40,
        verified_strengths: ['Strong TypeScript router architecture.'],
        exposed_weaknesses: ['Lacked production Python async experience.'],
        actionable_drills: [],
      },
      sessionId: 'sess-weak',
    });
    expect(weakRes.drills[0].competency_status).toBe('needs_work');

    // 4. Substring collision guard: "Go, Java" must NOT match "Google" or "JavaScript"
    const collisionRes = reconcilePrepWithEvaluation({
      plan: makeMultiSkillPlan('Go, Java'),
      evaluation: {
        overall_score: 88,
        claim_defense_score: 88,
        gap_handling_score: 80,
        verified_strengths: ['Deployed Google Cloud services with JavaScript.'],
        exposed_weaknesses: [],
        actionable_drills: [],
      },
      sessionId: 'sess-collision',
    });
    expect(collisionRes.drills[0].competency_status).toBe('untested');
  });
});
