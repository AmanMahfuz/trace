import { z } from 'zod';

export type BuilderStepId = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const cleanUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (!val) return true;
      const normalized = /^https?:\/\//i.test(val) ? val : `https://${val}`;
      try {
        const u = new URL(normalized);
        return u.hostname.includes('.') && !u.hostname.includes('localhost');
      } catch {
        return false;
      }
    },
    { message: 'Enter a valid public URL (e.g., github.com/username)' }
  );

const dateTokenRegex = /^(0[1-9]|1[0-2])\/\d{4}$|^\d{4}$|^present$/i;

// Step 0: You
export const Step0Schema = z.object({
  title: z.string().trim().min(2, 'Give this resume a short label').max(80, 'Keep label under 80 characters'),
  target_role: z.string().trim().min(2, 'Enter a target role'),
  summary: z.string().trim().max(320, 'Keep your summary concise (under 320 characters / 2–3 lines)'),
});

// Step 1: Contact
export const Step1Schema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, 'Full name is required')
    .max(60, 'Name is too long')
    .regex(/^[a-zA-Z\s.'-]+$/, 'Name should only contain letters, spaces, dots, or hyphens'),
  city_state: z.string().trim().min(2, 'City and state are required (e.g., Kochi, Kerala)'),
  phone: z
    .string()
    .trim()
    .refine((val) => val.replace(/\D/g, '').length >= 10 && val.replace(/\D/g, '').length <= 15, {
      message: 'Enter a valid 10–15 digit phone number',
    }),
  email: z.string().trim().email('Enter a valid email address'),
  github_url: cleanUrlSchema,
  linkedin_url: cleanUrlSchema,
  portfolio_url: cleanUrlSchema,
});

// Step 2: Education
export const Step2Schema = z.object({
  education: z
    .array(
      z
        .object({
          id: z.string(),
          degree: z.string().trim().min(2, 'Degree or course name is required'),
          institution: z.string().trim().min(2, 'College or university name is required'),
          start_year: z
            .string()
            .trim()
            .refine((v) => !v || /^\d{4}$/.test(v), 'Use 4-digit year (e.g., 2025)'),
          graduation_year: z
            .string()
            .trim()
            .regex(/^\d{4}$/, 'Graduation year (YYYY) is required for eligibility checks'),
          score_label: z
            .string()
            .trim()
            .refine((v) => {
              if (!v) return true;
              const numMatch = v.match(/(\d+(\.\d+)?)/);
              if (!numMatch) return false;
              const num = parseFloat(numMatch[1]);
              if (v.includes('%')) return num > 0 && num <= 100;
              return num > 0 && num <= 100;
            }, 'Enter a valid CGPA (e.g., 8.5 / 10) or percentage (e.g., 84%)'),
        })
        .refine(
          (edu) =>
            !edu.start_year ||
            !edu.graduation_year ||
            Number(edu.start_year) <= Number(edu.graduation_year),
          {
            message: 'Start year cannot be after graduation year',
            path: ['start_year'],
          }
        )
    )
    .min(1, 'Add at least one degree or qualification'),
});

const FactBulletSchema = z.object({
  id: z.string(),
  action_built: z.string().trim().min(10, 'Describe what you built or owned (at least 10 characters)'),
  tools_used: z.string().trim(),
  outcome_metric: z.string().trim(),
});

// Step 3: Experience (Optional for freshers, strict when an entry is added)
export const Step3Schema = z.object({
  experience: z.array(
    z.object({
      id: z.string(),
      role: z.string().trim().min(2, 'Role title is required'),
      company: z.string().trim().min(2, 'Company or organization name is required'),
      location: z.string().trim(),
      start_date: z
        .string()
        .trim()
        .regex(dateTokenRegex, 'Use MM/YYYY or YYYY (e.g., 06/2026)'),
      end_date: z
        .string()
        .trim()
        .refine((v) => !v || dateTokenRegex.test(v), 'Use MM/YYYY, YYYY, or Present'),
      fact_bullets: z.array(FactBulletSchema).min(1, 'Add at least 1 fact bullet for this role'),
    })
  ),
});

// Step 4: Projects (Required if experience is empty)
export const Step4Schema = z
  .object({
    experience: z.array(z.any()),
    projects: z.array(
      z.object({
        id: z.string(),
        name: z.string().trim().min(2, 'Project name is required'),
        live_url: cleanUrlSchema,
        github_url: cleanUrlSchema,
        tech_stack: z.string().trim().min(2, 'List at least 1 technology used'),
        fact_bullets: z.array(FactBulletSchema).min(1, 'Add at least 1 fact bullet for this project'),
      })
    ),
  })
  .refine((data) => data.experience.length > 0 || data.projects.length > 0, {
    message: 'Add at least 1 technical project since you have no experience entries',
    path: ['projects'],
  });

// Step 5: Skills & Extras
export const Step5Schema = z
  .object({
    skill_groups: z.object({
      languages: z.string(),
      frameworks: z.string(),
      databases_cloud: z.string(),
      tools_ai: z.string(),
    }),
  })
  .refine(
    (data) => {
      const tokens = Object.values(data.skill_groups)
        .join(',')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return tokens.length >= 4 && tokens.length <= 35;
    },
    {
      message: 'List between 4 and 35 total skills across your categories',
      path: ['skill_groups'],
    }
  );

export type FieldErrorMap = Record<string, string>;

export function validateBuilderStep(
  step: BuilderStepId,
  draft: Record<string, unknown>
): { valid: boolean; errors: FieldErrorMap } {
  const schemaMap: Record<number, z.ZodTypeAny> = {
    0: Step0Schema,
    1: Step1Schema,
    2: Step2Schema,
    3: Step3Schema,
    4: Step4Schema,
    5: Step5Schema,
  };

  const schema = schemaMap[step];
  if (!schema) return { valid: true, errors: {} };

  const result = schema.safeParse(draft);
  if (result.success) {
    return { valid: true, errors: {} };
  }

  const errors: FieldErrorMap = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.');
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return { valid: false, errors };
}
