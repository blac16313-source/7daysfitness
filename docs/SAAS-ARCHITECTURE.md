# 7Days Fitness SaaS architecture

## Product direction
Turn the existing single-gym management app into one multi-tenant gym-management SaaS. 7 Days Fitness is the first tenant and the reference implementation. New gyms use the same deployed application and database, but receive isolated workspaces and records.

## Tenant model
- `gyms`: one row per customer gym; slug, display name, logo, theme, contact details, subscription status and timestamps.
- `gym_memberships`: maps authenticated users to gyms with a gym-scoped role (owner, manager, staff, trainer, member) and permissions.
- Every gym-owned business record carries a non-null `gym_id`: members, staff, plans, branches, payments, attendance, leads, classes, bookings, notices, tasks, expenses, inventory/POS, training, measurements, notifications, events, settings and related records.
- Enforce isolation in Postgres with RLS membership checks. Client-side filtering is an additional safeguard, never the security boundary.
- Platform administrators are separate from gym roles. They can provision gyms and manage SaaS subscriptions; ordinary gym users cannot access platform administration.

## Workspace experience
- One app deployment, with a gym selection/workspace context after sign-in when a user belongs to more than one gym.
- Gym-specific branding, logo, timezone, currency and contact settings.
- Staff access is scoped to a gym and follows that gym's permissions.
- Each gym can export its own records. No tenant can query another tenant's records.

## Commercial model
- Subscription plans and trial periods are platform-level records.
- Gym subscription state: trial, active, past_due, suspended, cancelled.
- Start with manual activation and billing status management; add payment gateway automation after the core product is stable.
- Never suspend or delete a gym's business records when its subscription lapses.

## Safe migration plan
1. Keep current production app and data working. Build SaaS changes on this branch.
2. Add the tenant tables and nullable `gym_id` columns in a migration; backfill all existing 7 Days Fitness records to one gym.
3. Add gym membership rows for the verified existing 7 Days Fitness owner accounts and migrate role checks to gym-scoped membership helpers.
4. Replace every existing single-gym RLS policy and review every security-definer RPC, trigger, view, and storage policy for tenant scope.
5. Update the app to resolve the active gym and include its `gym_id` in every read/write.
6. Add automated cross-tenant tests: Gym A cannot read, insert, update, or delete Gym B data; members and staff remain limited to their own gym and permissions.
7. Deploy only after schema, app, auth, and RLS tests pass together.

## Important constraints
- Do not simply add `gym_id` columns and leave the old `is_owner()` policies in place: the current app is single-tenant and those policies are not tenant isolation.
- The current `settings` table is a singleton (`id = 1`); it must become gym-scoped before multiple gyms can safely use settings.
- Preserve existing 7 Days Fitness records. Do not delete test/member records or unrelated project data as part of the SaaS conversion.
- Do not change LocoSpin or Vishakha Footwears.
