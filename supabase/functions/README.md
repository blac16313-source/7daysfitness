# Supabase Edge Functions — multi-gym backend

Backend for the multi-gym takeover. Companion migration:
`supabase/migrations/20261230_multigym_takeover.sql` (run that first; it is
idempotent and does not delete data). Nothing here is deployed by writing
these files — deployment is a separate, explicit step.

| Function | Caller | Purpose |
| --- | --- | --- |
| `gym-login` | anyone (not signed in) | Gym code + username + password login. Returns session tokens, role, gym, `must_change_password`. |
| `gym-admin` | super admin only | List/create/update gyms, create owners, reset any password, list a gym's accounts, switch gym. |
| `account-admin` | gym owner (or super admin in that gym) | List/create/reset/deactivate accounts in the caller's current gym; any signed-in user can change their own password. |

Each function is a single self-contained `index.ts` (no shared module),
uses `https://esm.sh/@supabase/supabase-js@2`, sends CORS headers, and
keeps the service-role key server-side only. Passwords are never returned;
the only tokens ever returned are the caller's own from `gym-login`.

## Deploy

```bash
supabase functions deploy gym-login --no-verify-jwt
supabase functions deploy gym-admin
supabase functions deploy account-admin
```

- `gym-login` needs `--no-verify-jwt`: callers have no session yet. It
  still only ever returns tokens after a successful password sign-in.
- `gym-admin` / `account-admin` keep the platform JWT check on, and
  additionally verify the JWT and the caller's account row server-side
  (super admin for `gym-admin`; active owner of the JWT gym, or super
  admin, for `account-admin`). `app_metadata` alone is never trusted.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are
  injected by the platform; do not add them to the frontend or the repo.

### Delete the old function

After the migration has run, these functions are deployed, and login is
verified end-to-end on a phone, delete the legacy owner-activation
function so it cannot be used as a side door:

```bash
supabase functions delete gym-owner-activate
```

## How login context works

1. Frontend posts `{ gym_id, username, password }` to `gym-login`, where
   `gym_id` is the gym **code** the user typed (e.g. `7daysfitness@863`;
   a gym uuid also works). Codes and usernames are case-insensitive.
   Legacy aliases `…@683` and `…@783` are normalised to `…@863`.
2. The gym must exist and be `active`. A `super_admin_accounts` username
   logs into any active gym as `super_admin`; otherwise an active
   `gym_accounts` row for that username in that gym decides the role
   (`owner` / `staff` / `member`). All failures return the same generic
   `401 Invalid gym, username or password`.
3. The function stamps `app_metadata {gym_id, gym_code, role, username,
   super_admin}` on the auth user **before** `signInWithPassword`, so the
   issued JWT already carries the gym context that RLS reads via
   `current_gym_id()` / `jwt_role()`. Frontend stores the returned
   tokens as the Supabase session (e.g. `supabase.auth.setSession(...)`).
4. If `must_change_password` is true, the frontend must force the
   change-password screen (`account-admin` → `change_own_password`,
   which verifies the current password) before anything else.
5. Super admin switching gyms: `gym-admin` → `switch_gym`, then the
   frontend **must** call `supabase.auth.refreshSession()` so the new
   JWT picks up the switched `app_metadata`. Until then the old JWT
   still points at the previous gym.

Deactivating an account (`set_active`) blocks new logins immediately and
also cuts RLS access for an already-issued JWT, because `is_owner()` /
`is_staff_or_owner()` / `staff_permission()` re-check the account row.

## Accounts and synthetic emails

Auth users get a synthetic email
`<username>@<gym_code sanitised>.local`
(e.g. `owner@7daysfitness.863.local`); a numeric suffix is added if that
email is already taken. Usernames are unique per gym (case-insensitive)
and may not collide with a super-admin username, since `gym-login`
resolves super admins first. The same username can exist in different
gyms as different auth users. Passwords must be at least 8 characters;
accounts created or reset by an admin/super admin get
`must_change_password = true`.

`create_account` with `record_id` links an unclaimed `members`/`staff`
row **in the same gym** to the new login (sets `user_id` + `username`);
an already-claimed or other-gym record is rejected and nothing is
created. Owner accounts are not linked to a record. A gym must always
keep at least one active owner, and nobody can deactivate themselves.

## Bootstrap / one-time setup

1. Run `20261230_multigym_takeover.sql`. Existing data lands in the
   default gym `7daysfitness@863`; existing owner/staff/member profiles
   are backfilled into `gym_accounts` so current passwords keep working.
   Do **not** run `202612300001_multi_gym_foundation.sql` after it (it
   would create a second gym row); `…0002_same_gym_foreign_keys.sql` may
   run after it.
2. Create the super admin's auth user (dashboard or API) with a password,
   then insert one row — no super admin is created by the migration and
   no email is hardcoded anywhere:
   `insert into public.super_admin_accounts(user_id, username) values ('<auth user id>', '<username>');`
3. Deploy the three functions (above), verify login / switch / account
   creation on a phone, then delete `gym-owner-activate`.

## Known limits

- Public anon read policies (published plans/classes/trainers/notices)
  are unchanged so the public website keeps working; published rows of
  every gym are anon-readable, so public pages must filter by `gym_id`,
  and `public_settings` still returns the `id = 1` row.
- `record_pos_sale`, `attendance_toggle`, `staff_visible_members` and
  `request_member_freeze` are `SECURITY DEFINER` RPCs that resolve
  records by id without a gym check. Scope them before onboarding a gym
  whose staff should not be trusted with other gyms' record ids.
- `members.user_id` / `staff.user_id` are still globally unique: one
  auth user can be linked to one member (and one staff) record overall.
  That matches the per-gym synthetic-email account model above.
- Changing a gym's `gym_code` does not rename existing synthetic emails;
  logins keep working because accounts are looked up by username + gym,
  not by email. Users must type the new code from then on.
