import { describe, it, expect } from 'vitest';
import type { PreparationDrill, PreparationPlan } from '@/lib/schemas/ingest';
import {
  buildPrepPatchPayload,
  computePrepOverviewStats,
  parsePrepApiResponse,
  sortDrillsByPriority,
} from '@/lib/intelligence/prep-ui';

function makeDrill(overrides: Partial<PreparationDrill> = {}): PreparationDrill {
  return {
    id: 'drill-1',
    title: 'Sample Drill',
    target_skill: 'TypeScript',
    target_claim: null,
    source_requirement: 'TypeScript',
    source_candidate_evidence: null,
    reason: 'Required skill',
    task_description: 'Explain TypeScript architecture.',
    expected_demonstration: 'Concrete walkthrough.',
    evaluation_criteria: ['Type safety'],
    practice_status: 'not_started',
    competency_status: 'untested',
    user_attempt_note: null,
    artifact_url: null,
    verified_by_session_id: null,
    evidence_summary: null,
    last_evaluated_at: null,
    ...overrides,
  };
}

function makePlan(drills: PreparationDrill[]): PreparationPlan {
  return {
    version: 1,
    application_id: '11111111-1111-4111-8111-111111111111',
    generated_at: '2026-12-06T00:00:00.000Z',
    source_requirements: ['TypeScript'],
    status_note: null,
    overall_progress: {
      total_drills: drills.length,
      practiced_count: drills.filter((d) => d.practice_status === 'practiced').length,
      submitted_count: drills.filter((d) => d.practice_status === 'submitted').length,
      demonstrated_count: drills.filter((d) => d.competency_status === 'demonstrated').length,
      needs_work_count: drills.filter((d) => d.competency_status === 'needs_work').length,
      untested_count: drills.filter((d) => d.competency_status === 'untested').length,
      needs_reassessment_count: drills.filter(
        (d) => d.competency_status === 'needs_reassessment'
      ).length,
    },
    drills,
  };
}

describe('Phase 4C Preparation UI Helpers & Contracts', () => {
  it('computes separate practice and competency overview counts without combining them', () => {
    const plan = makePlan([
      makeDrill({ id: 'd1', practice_status: 'submitted', competency_status: 'demonstrated' }),
      makeDrill({ id: 'd2', practice_status: 'practiced', competency_status: 'needs_work' }),
      makeDrill({ id: 'd3', practice_status: 'not_started', competency_status: 'untested' }),
      makeDrill({ id: 'd4', practice_status: 'submitted', competency_status: 'untested' }),
    ]);

    const stats = computePrepOverviewStats(plan);
    expect(stats.totalDrills).toBe(4);
    expect(stats.practice).toEqual({ notStarted: 1, practiced: 1, submitted: 2 });
    expect(stats.competency).toEqual({
      demonstrated: 1,
      needsWork: 1,
      untested: 2,
      needsReassessment: 0,
    });
    // Highest-priority next action is needs_work (d2)
    expect(stats.nextActionDrill?.id).toBe('d2');
  });

  it('handles null and empty plans cleanly', () => {
    const nullStats = computePrepOverviewStats(null);
    expect(nullStats.totalDrills).toBe(0);
    expect(nullStats.nextActionDrill).toBeNull();

    const emptyStats = computePrepOverviewStats(makePlan([]));
    expect(emptyStats.totalDrills).toBe(0);
    expect(emptyStats.nextActionDrill).toBeNull();
  });

  it('sorts drills in priority order: needs_work > needs_reassessment > untested > demonstrated', () => {
    const sorted = sortDrillsByPriority([
      makeDrill({ id: 'd-demo', practice_status: 'submitted', competency_status: 'demonstrated' }),
      makeDrill({ id: 'd-untested-sub', practice_status: 'submitted', competency_status: 'untested' }),
      makeDrill({ id: 'd-untested-new', practice_status: 'not_started', competency_status: 'untested' }),
      makeDrill({ id: 'd-needs-work', practice_status: 'practiced', competency_status: 'needs_work' }),
    ]);

    expect(sorted.map((d) => d.id)).toEqual([
      'd-needs-work',
      'd-untested-new',
      'd-untested-sub',
      'd-demo',
    ]);
  });

  it('builds strict PATCH payloads that never include competency_status or verified_by_session_id', () => {
    const payload = buildPrepPatchPayload({
      drillId: 'drill-1',
      practiceStatus: 'submitted',
      userAttemptNote: '  Explained B-tree composite index selectivity.  ',
      artifactUrl: '  ',
    });

    expect(payload).toEqual({
      drillId: 'drill-1',
      practice_status: 'submitted',
      user_attempt_note: 'Explained B-tree composite index selectivity.',
      artifact_url: null,
    });
    expect('competency_status' in payload).toBe(false);
    expect('verified_by_session_id' in payload).toBe(false);
  });

  it('validates API responses safely and rejects malformed prep plans', () => {
    expect(parsePrepApiResponse({ prepPlan: null })).toEqual({
      prepPlan: null,
      valid: true,
    });

    const validPlan = makePlan([makeDrill()]);
    const parsedValid = parsePrepApiResponse({ prepPlan: validPlan });
    expect(parsedValid.valid).toBe(true);
    expect(parsedValid.prepPlan?.drills).toHaveLength(1);

    const parsedInvalid = parsePrepApiResponse({ prepPlan: { invalid: true } });
    expect(parsedInvalid.valid).toBe(false);
    expect(parsedInvalid.prepPlan).toBeNull();
  });
});
