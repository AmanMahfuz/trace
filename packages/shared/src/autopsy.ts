import { z } from 'zod';

export const AutopsyStageSchema = z.enum([
  'resume_screen',
  'oa_test',
  'technical_round',
  'founder_culture',
  'ghosted',
]);

export const AutopsyRequestSchema = z.object({
  stageReached: AutopsyStageSchema.default('resume_screen'),
  recruiterFeedback: z.string().max(2000).optional(),
  selfReflection: z.string().max(2000).optional(),
});

export const AutopsyDriverSchema = z.enum([
  'eligibility_cutoff',
  'true_skill_gap',
  'resume_framing',
  'interview_depth',
  'ghost_or_pipeline_freeze',
]);

export const AutopsyOutputSchema = z.object({
  primary_failure_driver: AutopsyDriverSchema,
  root_cause_summary: z.string(),
  evidence_points: z.array(z.string()).min(1).max(4),
  carry_over_weak_areas: z.array(z.string()).min(1).max(4),
  next_arena_drill_focus: z.string(),
});

export const SavedAutopsySchema = AutopsyOutputSchema.extend({
  stage_reached: AutopsyStageSchema.optional(),
  recruiter_feedback: z.string().nullable().optional(),
  self_reflection: z.string().nullable().optional(),
  created_at: z.string().optional(),
});

export const AutopsyApplicationSummarySchema = z.object({
  id: z.string().uuid(),
  company_name: z.string().nullable(),
  role_title: z.string().nullable(),
  outcome: z.string().nullable(),
  baseline_ats_score: z.number().nullable(),
  tailored_ats_score: z.number().nullable(),
});

export const AutopsyApiResponseSchema = z.object({
  autopsy: SavedAutopsySchema.nullable(),
  application: AutopsyApplicationSummarySchema,
  hasEvaluation: z.boolean(),
  latestSessionId: z.string().uuid().nullable(),
});

export type AutopsyResult = z.infer<typeof SavedAutopsySchema>;
export type AutopsyApplicationSummary = z.infer<typeof AutopsyApplicationSummarySchema>;
export type AutopsyApiResponse = z.infer<typeof AutopsyApiResponseSchema>;
