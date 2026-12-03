import { z } from 'zod';

export const CandidateProfileSchema = z.object({
  full_name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  location: z.string().nullable(),
  links: z.array(z.string()),
  summary: z.string().nullable(),
  skills: z.array(z.string()),
  experience: z.array(
    z.object({
      role: z.string(),
      company: z.string(),
      start_date: z.string().nullable(),
      end_date: z.string().nullable(),
      bullets: z.array(z.string()),
    })
  ),
  projects: z.array(
    z.object({
      name: z.string(),
      tech: z.array(z.string()),
      bullets: z.array(z.string()),
    })
  ),
  education: z.array(
    z.object({
      degree: z.string(),
      institution: z.string(),
      graduation_year: z.string().nullable(),
    })
  ),
});

export const JobSpecSchema = z.object({
  company_name: z.string(),
  role_title: z.string(),
  experience_range: z.string().nullable(),
  must_have_skills: z.array(z.string()),
  nice_to_have_skills: z.array(z.string()),
  domain_keywords: z.array(z.string()),
});
