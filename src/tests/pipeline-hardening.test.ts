import { describe, it, expect, vi, beforeEach } from 'vitest';
import { executeJobAgentPipeline } from '@/lib/pipeline/runJobIngestionPipeline';
import * as schemasModule from '@/lib/schemas';
import * as preparationModule from '@/lib/intelligence/preparation';

const mockFrom = vi.fn();
const mockStepInsert = vi.fn();
const mockRunUpdate = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: mockFrom,
  })),
}));

vi.mock('@/lib/schemas', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/schemas')>();
  return {
    ...actual,
    planApplicationTailoring: vi.fn(),
  };
});

vi.mock('@/lib/intelligence/preparation', () => ({
  generatePreparationPlan: vi.fn(),
}));

const BASE_PARAMS = {
  userId: 'user-1',
  applicationId: 'app-1',
  canonicalProfile: {
    id: 'prof-1',
    parsed_json: { skills: ['TypeScript'], experience: [] },
  },
  parsedJd: {
    company_name: 'Acme',
    role_title: 'Backend Engineer',
    required_skills: ['TypeScript'],
  },
  baselineAtsScore: 65,
  framingGaps: ['Highlight TypeScript'],
  trueGaps: ['Kubernetes'],
};

function setupSupabase(options?: {
  failStepOnName?: string;
  failCompleteUpdate?: boolean;
  failCatchStepInsert?: boolean;
  failCatchRunUpdate?: boolean;
}) {
  mockStepInsert.mockImplementation(async (row: { step_name: string; status: string }) => {
    if (options?.failStepOnName && row.step_name === options.failStepOnName && row.status === 'completed') {
      throw new Error(`DB failure on ${row.step_name}`);
    }
    if (options?.failCatchStepInsert && row.status === 'failed') {
      throw new Error('Secondary step insert failure');
    }
    return { error: null };
  });

  mockRunUpdate.mockImplementation((payload: { status: string }) => ({
    eq: vi.fn().mockReturnValue({
      eq: vi.fn().mockImplementation(async () => {
        if (payload.status === 'completed' && options?.failCompleteUpdate) {
          return { error: { message: 'Completion update failed' } };
        }
        if (payload.status === 'failed' && options?.failCatchRunUpdate) {
          return { error: { message: 'Failed-status update failed' } };
        }
        return { error: null };
      }),
    }),
  }));

  mockFrom.mockImplementation((table: string) => {
    if (table === 'pipeline_runs') {
      return {
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: { id: 'run-1' }, error: null }),
          }),
        }),
        update: mockRunUpdate,
      };
    }
    if (table === 'pipeline_steps') {
      return { insert: mockStepInsert };
    }
    if (table === 'tailoring_diffs') {
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    }
    if (table === 'applications') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: { prep_plan_json: null }, error: null }),
            }),
          }),
        }),
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ error: null }),
          }),
        }),
      };
    }
    return {};
  });
}

describe('executeJobAgentPipeline (Phase 6C.3.1)', () => {
  const mockGenerateDiffs = vi.mocked(schemasModule.planApplicationTailoring);
  const mockGeneratePrep = vi.mocked(preparationModule.generatePreparationPlan);

  beforeEach(() => {
    vi.clearAllMocks();
    setupSupabase();
    mockGenerateDiffs.mockReturnValue({
      requirements: [],
      score: 75,
      fit: {
        band: 'moderate',
        score: 75,
        mustCoverage: 75,
        headline: 'Moderate fit',
        strengths: [],
        missingMustHaves: [],
        advice: [],
      },
      suggestions: [],
      emphasis: {},
      summaryFacts: [],
      trimCandidates: [],
      dbDiffs: [],
    });
    mockGeneratePrep.mockResolvedValue({
      drills: [],
      status_note: 'ok',
    } as unknown as Awaited<ReturnType<typeof preparationModule.generatePreparationPlan>>);
  });

  it('completes successfully when all mandatory steps and completion write succeed', async () => {
    const res = await executeJobAgentPipeline(BASE_PARAMS);
    expect(res.status).toBe('completed');
    expect(res.pipelineRunId).toBe('run-1');
    expect(mockRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'completed', current_step: 'seed_prep_context' })
    );
  });

  it('attributes parse_jd failure to parse_jd rather than generate_diffs', async () => {
    setupSupabase({ failStepOnName: 'parse_jd' });

    await expect(executeJobAgentPipeline(BASE_PARAMS)).rejects.toThrow('DB failure on parse_jd');
    expect(mockStepInsert).toHaveBeenCalledWith(
      expect.objectContaining({ step_name: 'parse_jd', status: 'failed' })
    );
    expect(mockRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', current_step: 'parse_jd' })
    );
  });

  it('attributes match_and_eligibility failure to match_and_eligibility', async () => {
    setupSupabase({ failStepOnName: 'match_and_eligibility' });

    await expect(executeJobAgentPipeline(BASE_PARAMS)).rejects.toThrow(
      'DB failure on match_and_eligibility'
    );
    expect(mockStepInsert).toHaveBeenCalledWith(
      expect.objectContaining({ step_name: 'match_and_eligibility', status: 'failed' })
    );
    expect(mockRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', current_step: 'match_and_eligibility' })
    );
  });

  it('attributes generate_diffs failure to generate_diffs', async () => {
    mockGenerateDiffs.mockImplementationOnce(() => {
      throw new Error('Diffs AI timeout');
    });

    await expect(executeJobAgentPipeline(BASE_PARAMS)).rejects.toThrow('Diffs AI timeout');
    expect(mockStepInsert).toHaveBeenCalledWith(
      expect.objectContaining({ step_name: 'generate_diffs', status: 'failed' })
    );
    expect(mockRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', current_step: 'generate_diffs' })
    );
  });

  it('keeps seed_prep_context failure best-effort while completing pipeline', async () => {
    mockGeneratePrep.mockRejectedValueOnce(new Error('Prep AI error'));

    const res = await executeJobAgentPipeline(BASE_PARAMS);
    expect(res.status).toBe('completed');
    expect(res.prepSeeded).toBe(false);
    expect(mockStepInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        step_name: 'seed_prep_context',
        status: 'completed',
        output: expect.objectContaining({ skipped: true, reason: 'deferred_from_ingest' }),
      })
    );
  });

  it('preserves original error when failure-status or failure-step persistence fails', async () => {
    setupSupabase({ failCatchStepInsert: true, failCatchRunUpdate: true });
    mockGenerateDiffs.mockImplementationOnce(() => {
      throw new Error('Primary diffs failure');
    });

    await expect(executeJobAgentPipeline(BASE_PARAMS)).rejects.toThrow('Primary diffs failure');
  });

  it('never reports completed when mandatory completion write fails', async () => {
    setupSupabase({ failCompleteUpdate: true });

    await expect(executeJobAgentPipeline(BASE_PARAMS)).rejects.toThrow(
      /Failed to mark pipeline run completed/
    );
    expect(mockRunUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', current_step: 'seed_prep_context' })
    );
  });
});
