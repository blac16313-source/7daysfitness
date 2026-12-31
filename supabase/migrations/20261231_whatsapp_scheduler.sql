-- WhatsApp daily generation scheduler (applied live 2026-12-31).
-- pg_cron was not installed; `create extension` worked via SQL on this
-- project (pg_cron 1.6.4). Job runs 04:30 UTC = 10:00 IST daily and only
-- GENERATES the queue for all active gyms. It does not send: sending needs
-- the whatsapp-send Edge Function, and calling it from pg_cron would need
-- pg_net plus the service-role key stored in the DB (vault) — deliberately
-- not done here. Until that is set up, sending happens when the owner taps
-- "Send queued" / "Run daily" in the app (Edge Function actions
-- send_queued / run_daily), or an external scheduler POSTs run_daily
-- {all_gyms:true} with the service-role key as bearer token.
-- Queued messages older than 3 days are failed as stale at send time, so
-- an unconnected gym does not accumulate messages that send late.

create extension if not exists pg_cron;

select cron.unschedule(jobid) from cron.job where jobname = 'wa-generate-daily';

select cron.schedule(
  'wa-generate-daily',
  '30 4 * * *',
  $$select public.wa_generate_all_gyms()$$
);
