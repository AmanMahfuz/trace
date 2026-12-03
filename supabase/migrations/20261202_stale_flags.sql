ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS needs_followup BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_nudged_at TIMESTAMPTZ;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Run every day at 09:00 UTC
SELECT cron.schedule(
  'flag-stale-applications-daily',
  '0 9 * * *',
  $$
  SELECT net.http_post(
    url := current_setting('app.settings.edge_function_url') || '/flag-stale-applications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key')
    ),
    body := '{}'::jsonb
  );
  $$
);
