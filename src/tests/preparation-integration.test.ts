import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  GET as prepGet,
  POST as prepPost,
  PATCH as prepPatch,
} from '@/app/api/applications/[id]/prep/route';
import { POST as evaluatePost } from '@/app/api/interview/evaluate/route';
import { executeJobAgentPipeline } from '@/lib/pipeline/runJobIngestionPipeline';
import { buildInterviewerPrompt } from '@/lib/prompts/interviewer';
import type { PreparationPlan } from '@/lib/schemas/ingest';

const APP_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';

const mockGetUser = vi.fn();
const mockAppSelectSingle = vi.fn();
const mockAppMaybeSingle = vi.fn();
const mockAppUpdate = vi.fn();
const mockSessionSelectSingle = vi.fn();
const mockSessionMaybeSingle = vi.fn();
const mockSessionUpdate = vi.fn();
const mockPipelineInsert = vi.fn();
const mockPipelineUpdate = vi.fn();
const mockStepInsert = vi.fn();
const mockGenerateJSON = vi.fn();
const mockGeminiGenerateContent = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: () => mockGetUser(),
    },
    from: (table: string) => {
      if (table === 'applications') {
        return {
          select: () => ({
            eq: (_col1: string, val1: string) => ({
              eq: (_col2: string, val2: string) => ({
                single: () => mockAppSelectSingle(val1, val2),
                maybeSingle: () => mockAppMaybeSingle(val1, val2),
              }),
            }),
          }),
          update: (payload: unknown) => ({
            eq: () => ({
              eq: () => mockAppUpdate(payload),
            }),
          }),
        };
      }
      if (table === 'interview_sessions') {
        return {
          select: () => ({
            eq: (_c1: string, v1: string) => ({
              eq: (_c2: string, v2: string) => ({
                eq: (_c3: string, v3: string) => ({
                  single: () => mockSessionSelectSingle(v1, v2, v3),
                }),
                not: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: () => mockSessionMaybeSingle(v1, v2),
                    }),
                  }),
                }),
              }),
            }),
          }),
          update: (payload: unknown) => ({
            eq: () => ({
              eq: () => ({
                is: () => mockSessionUpdate(payload),
              }),
            }),
          }),
        };
      }
      if (table === 'pipeline_runs') {
        return {
          insert: () => ({
            select: () => ({
              single: () => mockPipelineInsert(),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => mockPipelineUpdate(),
            }),
          }),
        };
      }
      if (table === 'pipeline_steps') {
        return {
          insert: (payload: unknown) => mockStepInsert(payload),
        };
      }
      return {};
    },
  }),
}));

vi.mock('@/lib/ai/provider', () => {
  const impl = (params: { task?: string; schema: { parse: (v: unknown) => unknown } }) => {
    if (params?.task === 'interview_evaluate') {
      return mockGeminiGenerateContent(params).then((res: { text: string }) =>
        params.schema.parse(JSON.parse(res.text))
      );
    }
    return mockGenerateJSON(params);
  };
  return {
    generateJSON: impl,
    callAI: impl,
    AIUnavailableError: class AIUnavailableError extends Error {},
  };
});

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = {
      generateContent: (...args: unknown[]) => mockGeminiGenerateContent(...args),
    };
  },
}));

function makeBasePlan(): PreparationPlan {
  return {
    version: 1,
    application_id: APP_ID,
    generated_at: '2026-12-06T00:00:00.000Z',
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
        id: 'drill-1-typescript',
        title: 'Defend TypeScript TelemetryRouter',
        target_skill: 'TypeScript',
        target_claim: 'TelemetryRouter',
        source_requirement: 'TypeScript',
        source_candidate_evidence: 'Project: TelemetryRouter',
        reason: 'Defend claim',
        task_description: 'Explain TypeScript router architecture and error handling.',
        expected_demonstration: 'Concrete architecture walkthrough.',
        evaluation_criteria: ['Type safety', 'Backpressure handling'],
        practice_status: 'not_started',
        competency_status: 'untested',
        user_attempt_note: null,
        artifact_url: null,
        verified_by_session_id: null,
        evidence_summary: null,
        last_evaluated_at: null,
      },
      {
        id: 'drill-2-postgresql',
        title: 'PostgreSQL Indexing Drill',
        target_skill: 'PostgreSQL',
        target_claim: null,
        source_requirement: 'PostgreSQL',
        source_candidate_evidence: null,
        reason: 'Weak evidence',
        task_description: 'Design a composite index for time-series queries.',
        expected_demonstration: 'Explain EXPLAIN ANALYZE plan.',
        evaluation_criteria: ['Index selectivity'],
        practice_status: 'not_started',
        competency_status: 'untested',
        user_attempt_note: null,
        artifact_url: null,
        verified_by_session_id: null,
        evidence_summary: null,
        last_evaluated_at: null,
      },
      {
        id: 'drill-3-python',
        title: 'Python Async Endpoint',
        target_skill: 'Python',
        target_claim: null,
        source_requirement: 'Python',
        source_candidate_evidence: null,
        reason: 'Missing required skill',
        task_description: 'Build a FastAPI async endpoint with retries.',
        expected_demonstration: 'Code walkthrough.',
        evaluation_criteria: ['Async concurrency'],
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
}

describe('Phase 4B Preparation API, Pipeline, Interviewer & Evaluation Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-a' } } });
    mockAppUpdate.mockResolvedValue({ error: null });
    mockSessionUpdate.mockResolvedValue({ error: null });
    mockSessionMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockPipelineInsert.mockResolvedValue({ data: { id: 'run-1' }, error: null });
    mockPipelineUpdate.mockResolvedValue({ error: null });
    mockStepInsert.mockResolvedValue({ error: null });
  });

  it('rejects unauthenticated requests with 401 across GET, POST, PATCH', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    const params = Promise.resolve({ id: APP_ID });

    const r1 = await prepGet(new Request('http://localhost/api/applications/x/prep'), { params });
    const r2 = await prepPost(new Request('http://localhost/api/applications/x/prep', { method: 'POST' }), { params });
    const r3 = await prepPatch(
      new Request('http://localhost/api/applications/x/prep', {
        method: 'PATCH',
        body: JSON.stringify({ drillId: 'd1', practice_status: 'practiced' }),
      }),
      { params }
    );

    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(401);
  });

  it('denies cross-user access with 404 on GET and PATCH', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-b' } } });
    mockAppSelectSingle.mockResolvedValue({ data: null, error: { message: 'Not found' } });
    const params = Promise.resolve({ id: APP_ID });

    const g = await prepGet(new Request('http://localhost/api/applications/x/prep'), { params });
    const p = await prepPatch(
      new Request('http://localhost/api/applications/x/prep', {
        method: 'PATCH',
        body: JSON.stringify({ drillId: 'drill-1-typescript', practice_status: 'practiced' }),
      }),
      { params }
    );

    expect(g.status).toBe(404);
    expect(p.status).toBe(404);
  });

  it('returns null cleanly on GET when prep_plan_json is NULL', async () => {
    mockAppSelectSingle.mockResolvedValueOnce({
      data: { id: APP_ID, prep_plan_json: null },
      error: null,
    });
    const res = await prepGet(new Request('http://localhost/api/applications/x/prep'), {
      params: Promise.resolve({ id: APP_ID }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.prepPlan).toBeNull();
  });

  it('allows authenticated owner to generate (POST) and preserve drill IDs/history on refresh', async () => {
    const existingPlan = makeBasePlan();
    existingPlan.drills[0].practice_status = 'practiced';
    existingPlan.drills[0].user_attempt_note = 'Completed local notes';

    mockAppSelectSingle.mockResolvedValueOnce({
      data: {
        id: APP_ID,
        locked_resume_snapshot: null,
        canonical_profiles: {
          parsed_json: {
            full_name: 'Jordan Patel',
            skills: ['TypeScript'],
            demonstrated_skills: [{ skill: 'TypeScript', evidence_source: 'Project: TelemetryRouter' }],
            projects: [{ name: 'TelemetryRouter', tech: ['TypeScript'], bullets: ['Built router'] }],
            experience: [],
            education: [],
          },
        },
        parsed_jd_json: {
          company_name: 'Acme',
          role_title: 'Backend Engineer',
          required_skills: ['TypeScript'],
          preferred_skills: [],
          responsibilities: ['Build APIs'],
          required_qualifications: [],
        },
        gap_analysis_json: null,
        prep_plan_json: existingPlan,
      },
      error: null,
    });

    mockGenerateJSON.mockResolvedValueOnce({
      drills: [
        {
          title: 'Defend TypeScript TelemetryRouter',
          target_skill: 'TypeScript',
          target_claim: 'TelemetryRouter',
          source_requirement: 'TypeScript',
          source_candidate_evidence: 'Project: TelemetryRouter',
          reason: 'Defend claim',
          task_description: 'Explain TypeScript router architecture and error handling.',
          expected_demonstration: 'Concrete architecture walkthrough.',
          evaluation_criteria: ['Type safety'],
        },
      ],
    });

    const res = await prepPost(
      new Request('http://localhost/api/applications/x/prep', { method: 'POST' }),
      { params: Promise.resolve({ id: APP_ID }) }
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.prepPlan.drills[0].id).toBe('drill-1-typescript');
    expect(json.prepPlan.drills[0].practice_status).toBe('practiced');
    expect(json.prepPlan.drills[0].user_attempt_note).toBe('Completed local notes');
    expect(mockAppUpdate).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid PATCH payloads and blocks client from setting competency_status', async () => {
    const params = Promise.resolve({ id: APP_ID });

    const rInvalid = await prepPatch(
      new Request('http://localhost/api/applications/x/prep', {
        method: 'PATCH',
        body: JSON.stringify({ drillId: '', practice_status: 'unknown' }),
      }),
      { params }
    );
    expect(rInvalid.status).toBe(400);

    const rCompetency = await prepPatch(
      new Request('http://localhost/api/applications/x/prep', {
        method: 'PATCH',
        body: JSON.stringify({
          drillId: 'drill-1-typescript',
          practice_status: 'submitted',
          competency_status: 'demonstrated',
        }),
      }),
      { params }
    );
    expect(rCompetency.status).toBe(400);
  });

  it('updates practice_status on PATCH without awarding demonstrated competency', async () => {
    mockAppSelectSingle.mockResolvedValueOnce({
      data: { id: APP_ID, prep_plan_json: makeBasePlan() },
      error: null,
    });

    const res = await prepPatch(
      new Request('http://localhost/api/applications/x/prep', {
        method: 'PATCH',
        body: JSON.stringify({
          drillId: 'drill-2-postgresql',
          practice_status: 'submitted',
          user_attempt_note: 'Wrote composite index migration.',
          artifact_url: 'https://github.com/example/pg-index-demo',
        }),
      }),
      { params: Promise.resolve({ id: APP_ID }) }
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    const pgDrill = json.prepPlan.drills.find((d: { id: string }) => d.id === 'drill-2-postgresql');
    expect(pgDrill.practice_status).toBe('submitted');
    expect(pgDrill.competency_status).toBe('untested');
  });

  it('injects active preparation context into buildInterviewerPrompt without leaking raw JSON', () => {
    const prompt = buildInterviewerPrompt(
      { full_name: 'Jordan' },
      { company_name: 'Acme', role_title: 'Backend Engineer' },
      ['Python'],
      'technical_lead',
      [],
      {
        weak_evidence_skills: ['PostgreSQL'],
        active_untested_drills: [
          {
            id: 'drill-3-python',
            title: 'Python Async Endpoint',
            target_skill: 'Python',
            target_claim: null,
            expected_demonstration: 'Explain async retries',
          },
        ],
        needs_work_drills: [
          {
            id: 'drill-2-postgresql',
            title: 'PostgreSQL Indexing Drill',
            target_skill: 'PostgreSQL',
            target_claim: null,
            evidence_summary: 'Missed index selectivity',
          },
        ],
        demonstrated_claims_to_defend: [],
      }
    );

    expect(prompt).toContain('WEAK-EVIDENCE SKILLS');
    expect(prompt).toContain('PostgreSQL');
    expect(prompt).toContain('NEEDS-WORK FOCUS AREAS');
    expect(prompt).toContain('UNTESTED TARGETS');
    expect(prompt).toContain('Never expose internal diagnostic labels');
  });

  it('reconciles only skill-specific drills on evaluation, ignores high overall_score for unrelated skills, and blocks duplicate evaluation', async () => {
    const basePlan = makeBasePlan();

    mockSessionSelectSingle.mockResolvedValueOnce({
      data: {
        id: SESSION_ID,
        application_id: APP_ID,
        transcript_json: [
          { role: 'interviewer', text: 'Tell me about TelemetryRouter.' },
          { role: 'user', text: 'I built TelemetryRouter in TypeScript using strict union types.' },
          { role: 'interviewer', text: 'How did you index PostgreSQL?' },
          { role: 'user', text: 'I tried adding an index on created_at without checking selectivity.' },
        ],
        evaluation_json: null,
      },
      error: null,
    });
    mockAppSelectSingle.mockResolvedValueOnce({
      data: {
        locked_resume_snapshot: { full_name: 'Jordan' },
        parsed_jd_json: { company_name: 'Acme', role_title: 'Backend Engineer' },
        gap_analysis_json: { true_gaps: ['Python'] },
        prep_plan_json: basePlan,
        canonical_profile_id: null,
      },
      error: null,
    });
    mockGeminiGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overall_score: 94,
        claim_defense_score: 92,
        gap_handling_score: 70,
        verified_strengths: ['Clearly defended TypeScript routing in TelemetryRouter.'],
        exposed_weaknesses: ['Could not explain PostgreSQL composite index selectivity.'],
        actionable_drills: [],
      }),
    });

    const req = new Request('http://localhost/api/interview/evaluate', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: SESSION_ID,
        applicationId: APP_ID,
        transcript: [{ role: 'user', text: 'I built TelemetryRouter in TypeScript.' }],
      }),
    });

    const evalRes = await evaluatePost(req);
    expect(evalRes.status).toBe(200);
    expect(mockAppUpdate).toHaveBeenCalledTimes(1);
    const persistedPlan = mockAppUpdate.mock.calls[0][0].prep_plan_json as PreparationPlan;
    expect(persistedPlan.drills.find((d) => d.id === 'drill-1-typescript')?.competency_status).toBe('demonstrated');
    expect(persistedPlan.drills.find((d) => d.id === 'drill-2-postgresql')?.competency_status).toBe('needs_work');
    // Unrelated Python remains untested despite overall_score: 94
    expect(persistedPlan.drills.find((d) => d.id === 'drill-3-python')?.competency_status).toBe('untested');

    // Duplicate evaluation returns 409 and does not re-update prep_plan_json
    mockSessionSelectSingle.mockResolvedValueOnce({
      data: { id: SESSION_ID, application_id: APP_ID, evaluation_json: { overall_score: 94 } },
      error: null,
    });
    mockAppSelectSingle.mockResolvedValueOnce({
      data: {
        locked_resume_snapshot: { full_name: 'Jordan' },
        parsed_jd_json: {},
        gap_analysis_json: {},
        prep_plan_json: persistedPlan,
        canonical_profile_id: null,
      },
      error: null,
    });

    const dupRes = await evaluatePost(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          transcript: [{ role: 'user', text: 'Duplicate' }],
        }),
      })
    );
    expect(dupRes.status).toBe(409);
    expect(mockAppUpdate).toHaveBeenCalledTimes(1);
  });

  it('does not invalidate a saved evaluation if prep reconciliation fails', async () => {
    mockSessionSelectSingle.mockResolvedValueOnce({
      data: {
        id: SESSION_ID,
        application_id: APP_ID,
        transcript_json: [
          { role: 'interviewer', text: 'Tell me about your backend work.' },
          { role: 'user', text: 'I built TypeScript REST services with PostgreSQL connection pooling.' },
          { role: 'interviewer', text: 'How did you test failover?' },
          { role: 'user', text: 'We simulated primary failover and verified retry backoff behavior.' },
        ],
        evaluation_json: null,
      },
      error: null,
    });
    mockAppSelectSingle.mockResolvedValueOnce({
      data: {
        locked_resume_snapshot: { full_name: 'Jordan' },
        parsed_jd_json: {},
        gap_analysis_json: {},
        prep_plan_json: makeBasePlan(),
        canonical_profile_id: null,
      },
      error: null,
    });
    mockGeminiGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overall_score: 80,
        claim_defense_score: 80,
        gap_handling_score: 75,
        verified_strengths: [],
        exposed_weaknesses: [],
        actionable_drills: [],
      }),
    });
    mockAppUpdate.mockResolvedValueOnce({ error: { message: 'Prep DB timeout' } });

    const res = await evaluatePost(
      new Request('http://localhost/api/interview/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: SESSION_ID,
          applicationId: APP_ID,
          transcript: [{ role: 'user', text: 'Answer' }],
        }),
      })
    );

    expect(res.status).toBe(200);
  });

  it('completes ingestion pipeline even if best-effort prep generation fails', async () => {
    mockAppMaybeSingle.mockResolvedValueOnce({ data: { prep_plan_json: null }, error: null });
    mockGenerateJSON.mockRejectedValueOnce(new Error('Gemini rate limit'));

    const result = await executeJobAgentPipeline({
      userId: 'user-a',
      applicationId: APP_ID,
      canonicalProfile: {
        id: 'prof-1',
        parsed_json: {
          full_name: 'Jordan',
          skills: ['TypeScript'],
          experience: [],
          projects: [],
          education: [],
        },
      },
      parsedJd: {
        company_name: 'Acme',
        role_title: 'Backend Engineer',
        required_skills: ['TypeScript', 'Python'],
        preferred_skills: [],
        responsibilities: ['Build APIs'],
        required_qualifications: [],
      },
      baselineAtsScore: 85,
      framingGaps: [],
      trueGaps: ['Python'],
    });

    expect(result.status).toBe('completed');
    expect(result.prepSeeded).toBe(false);
    expect(mockStepInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        step_name: 'seed_prep_context',
        status: 'completed',
        output: expect.objectContaining({ skipped: true, reason: 'deferred_from_ingest' }),
      })
    );
  });
});
