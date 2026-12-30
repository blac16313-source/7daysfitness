# Multi-gym SaaS implementation status

## Current phase: tenant foundation (branch only)

The SaaS work is isolated on branch `saas-foundation`. Production's live database and the `main` deployment have not been changed.

### Implemented in migration 001
- Central `gyms` registry with a stable slug, branding, timezone, currency and lifecycle status.
- `gym_memberships` for user-to-gym relationships and gym-scoped roles.
- Platform administrator registry.
- SaaS plan and gym subscription records.
- A `gym_id` on all existing gym-owned tables, with existing records backfilled to the 7 Days Fitness tenant.
- Private, schema-qualified tenant helper functions with pinned empty search paths.
- RLS on the new platform/tenant registry tables.

### Implemented in migration 002 (file only; not applied)
- Adds a composite unique key on `(gym_id, id)` for each gym-owned table.
- Replaces 27 gym-owned foreign keys with composite foreign keys that require the child and parent rows to share the same `gym_id`.
- Preserves the original delete behavior, including nullable relationship columns for `SET NULL`.
- Leaves global Auth user references unchanged.

This closes an important relational-integrity gap: even if an application bug supplies a record ID from another gym, the database relationship cannot silently connect the two tenants.

### Important safety boundary
This is still not a complete multi-tenant application. The current application uses global `profiles.role`, `is_owner()` and other single-gym policies. Migration 001 leaves those old policies untouched, and migration 002 only hardens foreign-key relationships.

**Do not onboard a second gym or expose tenant switching yet.** No migration in this branch has been applied to the live database.

### Next phases
1. Tenant RLS: replace every business-table policy with gym-aware policies while preserving member self-access, staff permissions, public website access and platform-admin operations.
2. RPC/view/storage audit: scope every `SECURITY DEFINER` RPC, public view, storage object path/policy and scheduled job to a gym.
3. App tenant context: resolve the selected gym from the signed-in user's memberships; include `gym_id` on every insert; scope every query; use gym-scoped role and permission helpers.
4. Platform owner console: provision gyms, invite first owner, configure trials/plans, activate/suspend accounts and inspect subscription status.
5. Gym workspace: branding, logo, branch support and settings isolated by gym.
6. Tests: prove Gym A cannot read/write Gym B records for every table and every operation before release.

### Audit notes
The live schema audit found existing owner policies based on a global `is_owner()` check, plus staff and member policies that also depend on global role/profile helpers. These must be replaced as a complete policy set, not patched table-by-table while tenant onboarding is enabled. Existing foreign keys and their delete actions were inspected before preparing migration 002.

### Security references
- Supabase recommends a shared schema with a tenant key on every tenant-owned table and RLS on every query: https://supabase.com/kb/faqs/database/multi-tenant-isolation
- Secure every exposed table with RLS, operation-specific policies, least-privilege grants and tests: https://supabase.com/docs/guides/database/postgres/row-level-security
- Views need invoker security when underlying RLS should apply: https://supabase.com/docs/guides/database/views
