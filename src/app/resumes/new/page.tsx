import { createClient } from '@/lib/supabase/server';
import { ResumeStudio } from '@/components/resume-builder/ResumeStudio';
import type { ResumeTree } from '@trace/engine';

function createEmptyTree(): ResumeTree {
  return {
    contact: {
      name: '',
      email: '',
      phone: '',
      location: '',
      github: '',
      linkedin: '',
    },
    summary: '',
    sectionsOrder: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
    education: [],
    experience: [],
    projects: [],
    skills: [],
    certifications: [],
  };
}

export default async function NewResumePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let initialTree: ResumeTree = createEmptyTree();

  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, grad_year, branch, aggregate_pct')
      .eq('id', user.id)
      .single();

    initialTree = {
      ...initialTree,
      contact: {
        ...initialTree.contact,
        name: profile?.full_name ?? '',
        email: user.email ?? '',
      },
      education:
        profile?.branch || profile?.grad_year
          ? [
              {
                id: 'edu-onboarding-1',
                school: '',
                degree: profile?.branch ?? '',
                year: profile?.grad_year ? String(profile.grad_year) : '',
                gpa: profile?.aggregate_pct ? `${profile.aggregate_pct}%` : '',
              },
            ]
          : [],
    };
  }

  return <ResumeStudio initialTree={initialTree} />;
}
