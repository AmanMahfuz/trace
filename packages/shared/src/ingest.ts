import { z } from 'zod';

export const ExtractionQualitySchema = z.object({
  confidence: z.enum(['high', 'medium', 'low']).default('medium'),
  missing_information: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
});

export const SkillCategoriesSchema = z.object({
  languages: z.array(z.string()).default([]),
  frameworks_libraries: z.array(z.string()).default([]),
  databases_infrastructure: z.array(z.string()).default([]),
  tools_platforms: z.array(z.string()).default([]),
});

export const CandidateProfileSchema = z.object({
  full_name: z.string(),
  headline: z.string().nullable().default(null),
  email: z.string().nullable().default(null),
  phone: z.string().nullable().default(null),
  location: z.string().nullable().default(null),
  links: z.array(z.string()).default([]),
  summary: z.string().nullable().default(null),
  skills: z.array(z.string()).default([]),
  skill_categories: SkillCategoriesSchema.default({
    languages: [],
    frameworks_libraries: [],
    databases_infrastructure: [],
    tools_platforms: [],
  }),
  explicit_skills: z.array(z.string()).default([]),
  demonstrated_skills: z
    .array(
      z.object({
        skill: z.string(),
        evidence_source: z.string(),
      })
    )
    .default([]),
  inferred_skills: z
    .array(
      z.object({
        skill: z.string(),
        rationale: z.string(),
      })
    )
    .default([]),
  experience: z
    .array(
      z.object({
        role: z.string(),
        company: z.string(),
        employment_type: z
          .enum(['full_time', 'internship', 'part_time', 'contract', 'unknown'])
          .default('unknown'),
        location: z.string().nullable().default(null),
        start_date: z.string().nullable().default(null),
        end_date: z.string().nullable().default(null),
        duration: z.string().nullable().default(null),
        responsibilities: z.array(z.string()).default([]),
        accomplishments: z.array(z.string()).default([]),
        bullets: z.array(z.string()).default([]),
        technologies: z.array(z.string()).default([]),
      })
    )
    .default([]),
  projects: z
    .array(
      z.object({
        name: z.string(),
        tech: z.array(z.string()).default([]),
        dates: z.string().nullable().default(null),
        bullets: z.array(z.string()).default([]),
        evidence_summary: z.string().nullable().default(null),
      })
    )
    .default([]),
  education: z
    .array(
      z.object({
        degree: z.string(),
        institution: z.string(),
        branch: z.string().nullable().default(null),
        start_date: z.string().nullable().default(null),
        end_date: z.string().nullable().default(null),
        dates: z.string().nullable().default(null),
        graduation_year: z.string().nullable().default(null),
        score: z.string().nullable().default(null),
      })
    )
    .default([]),
  certifications: z.array(z.string()).default([]),
  achievements: z.array(z.string()).default([]),
  evidence_references: z
    .array(
      z.object({
        claim: z.string(),
        source_section: z.string(),
        excerpt: z.string(),
      })
    )
    .default([]),
  extraction_quality: ExtractionQualitySchema.default({
    confidence: 'medium',
    missing_information: [],
    warnings: [],
  }),
});

export type CandidateProfile = z.infer<typeof CandidateProfileSchema>;

export const ExtractedRequirementSchema = z.object({
  id: z.string(),
  name: z.string(),
  level: z.enum(['must', 'nice']),
  aliases: z.array(z.string()).optional(),
  source_quote: z.string(),
});

export const JobSpecSchema = z.object({
  company_name: z.string().default('Unknown Company'),
  role_title: z.string().default('Unknown Role'),
  location: z.string().nullable().default(null),
  employment_type: z
    .enum(['full_time', 'internship', 'contract', 'part_time', 'unknown'])
    .default('unknown'),
  experience_range: z.string().nullable().default(null),
  seniority_level: z
    .enum(['intern', 'entry', 'mid', 'senior', 'lead', 'unknown'])
    .default('unknown'),
  required_skills: z.array(z.string()).default([]),
  preferred_skills: z.array(z.string()).default([]),
  requirements: z.array(ExtractedRequirementSchema).default([]),
  job_facts: z.array(z.string()).default([]),
  required_qualifications: z.array(z.string()).default([]),
  preferred_qualifications: z.array(z.string()).default([]),
  responsibilities: z.array(z.string()).default([]),
  tools_and_technologies: z.array(z.string()).default([]),
  domain_keywords: z.array(z.string()).default([]),
  soft_skills: z.array(z.string()).default([]),
  min_grad_year: z.number().nullable().default(null),
  max_grad_year: z.number().nullable().default(null),
  min_cgpa: z.number().nullable().default(null),
  zero_backlogs_required: z.boolean().default(false),
  eligibility_restrictions: z.array(z.string()).default([]),
  ghost_risk_signals: z.array(z.string()).default([]),
  evidence_excerpts: z
    .array(
      z.object({
        requirement: z.string(),
        category: z.enum([
          'must_have',
          'nice_to_have',
          'responsibility',
          'qualification',
          'eligibility',
        ]),
        excerpt: z.string(),
      })
    )
    .default([]),
  extraction_quality: ExtractionQualitySchema.default({
    confidence: 'medium',
    missing_information: [],
    warnings: [],
  }),
});

export type JobSpec = z.infer<typeof JobSpecSchema>;

export const DimensionScoreSchema = <W extends number>(weight: W) =>
  z.object({
    score: z.number().min(0).max(100).nullable(),
    weight: z.literal(weight),
    summary: z.string(),
  });

export const MatchAnalysisSchema = z.object({
  // Backwards-compatible canonical gap arrays
  matched_required: z.array(z.string()).default([]),
  framing_gaps: z.array(z.string()).default([]),
  true_gaps: z.array(z.string()).default([]),

  // Phase 3 Matching Intelligence fields
  overall_score: z.number().min(0).max(100).nullable(),
  score_band: z.enum(['strong', 'fair', 'weak', 'insufficient_data']),
  dimensions: z.object({
    skill_demonstration: DimensionScoreSchema(0.45),
    experience_relevance: DimensionScoreSchema(0.3),
    qualification_fit: DimensionScoreSchema(0.15),
    preferred_alignment: DimensionScoreSchema(0.1),
  }),
  eligibility: z.object({
    overall: z.enum(['eligible', 'ineligible', 'unknown']),
    conditions: z.array(
      z.object({
        condition: z.string(),
        status: z.enum(['eligible', 'ineligible', 'unknown']),
        jd_requirement: z.string().nullable(),
        candidate_value: z.string().nullable(),
        reason: z.string(),
      })
    ),
  }),
  skill_matches: z.array(
    z.object({
      skill: z.string(),
      requirement_type: z.enum(['required', 'preferred']),
      match_strength: z.enum(['demonstrated', 'explicit_only', 'inferred', 'missing']),
      candidate_evidence: z.string().nullable(),
      jd_evidence: z.string().nullable(),
    })
  ),
  gaps: z.object({
    missing_required: z.array(z.string()),
    missing_preferred: z.array(z.string()),
    weak_evidence_skills: z.array(z.string()),
    missing_qualifications: z.array(z.string()),
    experience_gaps: z.array(z.string()),
    unverified_eligibility: z.array(z.string()),
  }),
  preparation_priorities: z.array(
    z.object({
      priority: z.enum(['high', 'medium', 'low']),
      category: z.enum(['eligibility', 'tailoring', 'skill_gap', 'proof_defense']),
      title: z.string(),
      action: z.string(),
      evidence_basis: z.string(),
    })
  ),
  confidence: z.enum(['high', 'medium', 'low']),
});

export type MatchAnalysis = z.infer<typeof MatchAnalysisSchema>;

export const ProbeVerdictSchema = z.object({
  probe_id: z.string().min(1),
  kind: z
    .enum(['verified_gap', 'metric', 'listed_skill', 'true_gap', 'claim'])
    .optional(),
  target: z.string().optional(),
  where: z.string().optional(),
  verdict: z.enum(['defended', 'partial', 'failed', 'not_asked']),
  candidate_quote: z.string().default(''),
  reason: z.string().default(''),
});

export type ProbeVerdict = z.infer<typeof ProbeVerdictSchema>;

export const InterviewEvaluationSchema = z.object({
  overall_score: z.number().min(0).max(100),
  claim_defense_score: z.number().min(0).max(100),
  gap_handling_score: z.number().min(0).max(100),
  verified_strengths: z.array(z.string()),
  exposed_weaknesses: z.array(z.string()),
  actionable_drills: z.array(
    z.object({
      question_asked: z.string(),
      critique: z.string(),
      stronger_framing: z.string(),
    })
  ),
  probe_verdicts: z.array(ProbeVerdictSchema).optional(),
  answered_turns: z.number().int().nonnegative().optional(),
  is_early_read: z.boolean().optional(),
  claims_defended_count: z.number().int().nonnegative().optional(),
  claims_evaluated_count: z.number().int().nonnegative().optional(),
  evaluated_resume_updated_at: z.string().optional(),
});

export type InterviewEvaluation = z.infer<typeof InterviewEvaluationSchema>;

export const PracticeStatusSchema = z.enum(['not_started', 'practiced', 'submitted']);
export type PracticeStatus = z.infer<typeof PracticeStatusSchema>;

export const CompetencyStatusSchema = z.enum([
  'untested',
  'needs_work',
  'demonstrated',
  'needs_reassessment',
]);
export type CompetencyStatus = z.infer<typeof CompetencyStatusSchema>;

export const PreparationDrillSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  target_skill: z.string().nullable().default(null),
  target_claim: z.string().nullable().default(null),
  source_requirement: z.string().min(1),
  source_candidate_evidence: z.string().nullable().default(null),
  reason: z.string().min(1),
  task_description: z.string().min(1),
  expected_demonstration: z.string().min(1),
  evaluation_criteria: z.array(z.string().min(1)).min(1),
  practice_status: PracticeStatusSchema.default('not_started'),
  competency_status: CompetencyStatusSchema.default('untested'),
  user_attempt_note: z.string().nullable().default(null),
  artifact_url: z.string().nullable().default(null),
  verified_by_session_id: z.string().nullable().default(null),
  evidence_summary: z.string().nullable().default(null),
  last_evaluated_at: z.string().nullable().default(null),
});

export type PreparationDrill = z.infer<typeof PreparationDrillSchema>;

export const PreparationPlanSchema = z.object({
  version: z.number().int().default(1),
  application_id: z.string().min(1),
  generated_at: z.string().min(1),
  source_requirements: z.array(z.string()).default([]),
  drills: z.array(PreparationDrillSchema).default([]),
  overall_progress: z.object({
    total_drills: z.number().int().min(0),
    practiced_count: z.number().int().min(0),
    submitted_count: z.number().int().min(0),
    demonstrated_count: z.number().int().min(0),
    needs_work_count: z.number().int().min(0),
    untested_count: z.number().int().min(0),
    needs_reassessment_count: z.number().int().min(0),
  }),
  status_note: z.string().nullable().default(null),
});

export type PreparationPlan = z.infer<typeof PreparationPlanSchema>;
