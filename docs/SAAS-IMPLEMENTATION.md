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

### Important safety boundary
This is only the additive foundation. The current application still uses global `profiles.role`, `is_owner()` and other single-gym policies. Those old policies are not safe for multiple tenants. Migration 001 deliberately leaves them untouched so the current 7 Days Fitness app is not unexpectedly locked out.

**Do not onboard a second gym or expose tenant switching yet.**

### Next phases
1. Migration 002: replace every business-table policy with gym-aware policies; add cross-tenant foreign-key/trigger safeguards; scope views, RPCs, storage buckets and background jobs.
2. App tenant context: resolve selected gym from the signed-in user's memberships; send `gym_id` on every insert; scope every query; use gym-scoped role and permission helpers.
3. Platform owner console: provision gyms, invite first owner, configure trials/plans, activate/suspend accounts and inspect subscription status.
4. Gym workspace: branding, logo, branch support and settings isolated by gym.
5. Tests: prove Gym A cannot read/write Gym B records for every table and every operation before release.

### Security references
- Supabase recommends a shared schema with a tenant key on every tenant-owned table and RLS on every query: https://supabase.com/kb/faqs/database/multi-tenant-isolation
- Secure every exposed table with RLS, operation-specific policies, least-privilege grants and tests: https://supabase.com/docs/guides/database/postgres/row-level-security
