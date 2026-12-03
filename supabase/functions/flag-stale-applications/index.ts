import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (req) => {
  const authHeader = req.headers.get('Authorization');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  if (authHeader !== `Bearer ${serviceKey}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

  const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

  // Flag applications stuck in 'applied' for > 14 days without an update
  const { data, error } = await supabase
    .from('applications')
    .update({
      needs_followup: true,
      last_nudged_at: new Date().toISOString(),
    })
    .eq('status', 'applied')
    .eq('needs_followup', false)
    .lt('updated_at', fourteenDaysAgo)
    .select('id, user_id, company_name, role_title');

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  return new Response(
    JSON.stringify({
      flagged_count: data?.length ?? 0,
      flagged_applications: data ?? [],
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});
