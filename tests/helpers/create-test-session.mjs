import { createClient } from '@supabase/supabase-js';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

export async function authenticateTestContext(
  page,
  baseUrl,
  email = 'trace-qa-fresher@example.com'
) {
  // 1. Ensure test user exists
  const { data: usersData } = await supabaseAdmin.auth.admin.listUsers();
  let user = usersData?.users?.find((u) => u.email === email);

  if (!user) {
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { full_name: 'QA Fresher Tester' },
    });
    if (error) throw error;
    user = created.user;
  }

  // 2. Reset profile to fresh onboarding state before each run
  await supabaseAdmin
    .from('profiles')
    .update({
      grad_year: null,
      branch: null,
      aggregate_pct: null,
      active_backlogs: 0,
      onboarding_completed: false,
      credits: 3,
    })
    .eq('id', user.id);

  // 3. Generate a 1-time magic link and navigate through /auth/callback
  const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
    type: 'magiclink',
    email,
    options: { redirectTo: `${baseUrl}/auth/callback` },
  });

  if (linkErr || !linkData?.properties?.action_link) {
    throw linkErr ?? new Error('Failed to generate magic link');
  }

  await page.goto(linkData.properties.action_link, { waitUntil: 'networkidle' });
}
