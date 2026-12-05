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
