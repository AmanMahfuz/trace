import {
  PreparationPlanSchema,
  type CompetencyStatus,
  type PracticeStatus,
  type PreparationDrill,
  type PreparationPlan,
} from '@/lib/schemas/ingest';

export interface PrepOverviewStats {
  totalDrills: number;
  practice: {
    notStarted: number;
    practiced: number;
    submitted: number;
  };
  competency: {
    demonstrated: number;
    needsWork: number;
    untested: number;
    needsReassessment: number;
  };
  nextActionDrill: PreparationDrill | null;
}

const COMPETENCY_RANK: Record<CompetencyStatus, number> = {
  needs_work: 0,
  needs_reassessment: 1,
  untested: 2,
  demonstrated: 3,
};

const PRACTICE_RANK: Record<PracticeStatus, number> = {
  not_started: 0,
  practiced: 1,
  submitted: 2,
};

export function sortDrillsByPriority(drills: PreparationDrill[]): PreparationDrill[] {
  return [...drills].sort((a, b) => {
    const compDiff =
      COMPETENCY_RANK[a.competency_status] - COMPETENCY_RANK[b.competency_status];
    if (compDiff !== 0) return compDiff;
    return PRACTICE_RANK[a.practice_status] - PRACTICE_RANK[b.practice_status];
  });
}

export function computePrepOverviewStats(
  plan: PreparationPlan | null
): PrepOverviewStats {
  if (!plan) {
    return {
      totalDrills: 0,
      practice: { notStarted: 0, practiced: 0, submitted: 0 },
      competency: {
        demonstrated: 0,
        needsWork: 0,
        untested: 0,
        needsReassessment: 0,
      },
      nextActionDrill: null,
    };
  }

  const drills = plan.drills;
  const notStarted = drills.filter((d) => d.practice_status === 'not_started').length;
  const practiced = drills.filter((d) => d.practice_status === 'practiced').length;
  const submitted = drills.filter((d) => d.practice_status === 'submitted').length;

  const demonstrated = drills.filter(
    (d) => d.competency_status === 'demonstrated'
  ).length;
  const needsWork = drills.filter((d) => d.competency_status === 'needs_work').length;
  const untested = drills.filter((d) => d.competency_status === 'untested').length;
  const needsReassessment = drills.filter(
    (d) => d.competency_status === 'needs_reassessment'
  ).length;

  const prioritized = sortDrillsByPriority(drills);
  const nextActionDrill =
    prioritized.find((d) => d.competency_status !== 'demonstrated') ?? null;

  return {
    totalDrills: drills.length,
    practice: { notStarted, practiced, submitted },
    competency: { demonstrated, needsWork, untested, needsReassessment },
    nextActionDrill,
  };
}

export function buildPrepPatchPayload(input: {
  drillId: string;
  practiceStatus: 'practiced' | 'submitted';
  userAttemptNote?: string;
  artifactUrl?: string;
}) {
  const trimmedNote = input.userAttemptNote?.trim() ?? '';
  const trimmedUrl = input.artifactUrl?.trim() ?? '';

  return {
    drillId: input.drillId,
    practice_status: input.practiceStatus,
    user_attempt_note: trimmedNote.length > 0 ? trimmedNote : null,
    artifact_url: trimmedUrl.length > 0 ? trimmedUrl : null,
  };
}

export function parsePrepApiResponse(payload: unknown): {
  prepPlan: PreparationPlan | null;
  valid: boolean;
} {
  if (!payload || typeof payload !== 'object') {
    return { prepPlan: null, valid: false };
  }
  const obj = payload as Record<string, unknown>;
  if (obj.prepPlan === null) {
    return { prepPlan: null, valid: true };
  }
  const parsed = PreparationPlanSchema.safeParse(obj.prepPlan);
  if (!parsed.success) {
    return { prepPlan: null, valid: false };
  }
  return { prepPlan: parsed.data, valid: true };
}
