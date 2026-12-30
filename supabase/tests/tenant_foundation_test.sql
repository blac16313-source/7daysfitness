-- Manual pgTAP/integration test plan for the multi-tenant foundation.
-- Run only against a disposable Supabase development branch after migrations.
begin;
select plan(8);
select has_table('public','gyms','gym registry exists');
select has_table('public','gym_memberships','gym membership table exists');
select has_table('public','platform_admins','platform admin registry exists');
select has_table('public','saas_plans','SaaS plan catalogue exists');
select has_table('public','gym_subscriptions','gym subscription table exists');
select has_column('public','members','gym_id','members are tenant scoped');
select has_column('public','payments','gym_id','payments are tenant scoped');
select has_column('public','settings','gym_id','settings are tenant scoped');
select * from finish();
rollback;
