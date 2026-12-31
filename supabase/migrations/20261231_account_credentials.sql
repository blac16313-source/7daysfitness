-- 20261231_account_credentials.sql
-- Owner-visible member password copies for 7daysfitness.
--
-- Auth passwords are hashed and cannot be recovered, so when an owner
-- (or super admin) SETS a password through the account-admin / gym-admin
-- Edge Functions, a copy is stored here for the owner to view later.
-- When the user changes their own password (change_own_password), the
-- copy is cleared (password_copy = null, source =
-- 'changed_by_user_cleared') so the owner never sees a stale password;
-- the owner must reset it to view a current one.
--
-- SECURITY: this table holds plaintext password copies by design.
-- It is service-role only: RLS is enabled with NO policies and NO
-- grants to anon/authenticated/public, so no client session (member,
-- staff, owner, or anon key) can read or write it through PostgREST.
-- Only Edge Functions using the service role key touch it, and they
-- gate reads to the gym's owner / super admin. Never add a client
-- policy or grant to this table.
--
-- Idempotent: safe to re-run.

create table if not exists public.account_credentials (
  account_id    uuid primary key
                references public.gym_accounts (id) on delete cascade,
  gym_id        uuid not null
                references public.gyms (id) on delete cascade,
  user_id       uuid not null,
  password_copy text,
  source        text not null
                check (source in ('owner_set', 'owner_reset',
                                  'changed_by_user_cleared')),
  updated_at    timestamptz not null default now()
);

create index if not exists account_credentials_gym_id_idx
  on public.account_credentials (gym_id);
create index if not exists account_credentials_user_id_idx
  on public.account_credentials (user_id);

alter table public.account_credentials enable row level security;

-- No client access at all. Revoke anything a default-privilege rule may
-- have granted, then grant only the service role (which also bypasses
-- RLS). Deliberately no RLS policies: with RLS on and no policy, every
-- non-bypass role is denied even if a grant is added later by mistake.
revoke all on table public.account_credentials from public;
revoke all on table public.account_credentials from anon;
revoke all on table public.account_credentials from authenticated;
grant all on table public.account_credentials to service_role;

comment on table public.account_credentials is
  'Plaintext copy of owner-set account passwords so the gym owner can view them. Service-role only: RLS on, no policies, no client grants. Cleared when the user changes their own password.';
