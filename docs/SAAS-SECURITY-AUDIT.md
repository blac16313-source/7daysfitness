# Multi-gym security audit

**Scope:** Read-only inspection of the connected 7 Days Fitness Supabase project on 2026-12-30. No database objects, policies, data, or production deployment were changed by this audit.

## Current decision

The project is **not ready for a second gym**. Migration 001 adds tenant identity and membership records, and migration 002 adds same-gym relational integrity, but neither replaces the legacy authorization model. Do not run either migration against production yet, and do not expose tenant switching.

## Business-table RLS findings

The 26 gym-owned tables still have policies that rely on global single-gym helpers such as `is_owner()`, `staff_permission()`, `staff_can_any()`, `current_app_role()`, `my_member_id()` and `my_staff_id()`.

The audit confirmed these policy families remain in place:

- Owner-wide policies on the gym's operational tables, including members, staff, plans, payments, settings, attendance, POS, inventory, expenses and reports.
- Staff policies that authorize through a global staff record and global permission JSON.
- Member self-access policies that identify a member by the current user's linked record, without a gym membership context.
- Public lead insertion on `leads`, which currently validates basic name/phone lengths but does not bind the submission to an explicitly selected gym.
- Broad `settings_read` policy with `USING (true)`, which is incompatible with multi-gym settings isolation.
- Public/member read policies on classes, plans and notices that need a deliberate gym website/public-tenant model.

Because PostgreSQL permissive policies are OR-combined, adding a new gym-aware policy without removing or replacing the legacy policy is not sufficient. The old global owner/staff policies could continue to grant cross-tenant access.

## SECURITY DEFINER RPC findings

The following existing public functions are SECURITY DEFINER and require tenant-aware redesign or explicit proof that they are safe before multi-gym launch:

- `current_app_role()`, `is_owner()`, `is_staff_or_owner()`
- `staff_permission(text)`, `staff_can_any(text[])`
- `my_member_id()`, `my_staff_id()`
- `book_class(uuid,date)`
- `record_pos_sale(jsonb,text,uuid,numeric)`
- `request_member_freeze(date,date,text)`, `review_member_freeze_request(uuid,boolean,text)`
- `owner_list_staff()`, `owner_appoint_staff(uuid)`, `owner_revoke_staff(uuid)`
- `save_website_trainer(...)`, `list_website_trainers()`, `member_assigned_trainer()`

Concrete risks seen in the current definitions:

1. `my_member_id()` and `my_staff_id()` select by `auth.uid()` with `LIMIT 1`, not by a selected gym. A user associated with multiple gyms could resolve the wrong record.
2. `is_owner()` reads the global `profiles.role`; the SaaS role must come from an active `gym_memberships` row in a specific gym.
3. `staff_permission(text)` reads the global `staff` row and permission JSON without a gym argument.
4. `book_class` looks up a class and counts bookings by class ID without validating the class, member and booking gym context.
5. `record_pos_sale` validates member and inventory IDs without checking they belong to the same active gym context; it also needs to bind the sale to the caller's authorized gym.
6. Owner staff management RPCs update global profile roles, which cannot represent different roles for the same user across gyms.
7. Public website trainer listing is authorized through the current signed-in staff context rather than a public gym slug or safe public tenant identifier.

SECURITY DEFINER functions bypass ordinary RLS when executing with their owner's privileges. Each function must validate `auth.uid()`, resolve an explicit/verified gym context, check membership and permission, and validate all referenced records belong to that gym. Use a pinned minimal search_path and revoke default PUBLIC execution where appropriate.

## Views and storage

The earlier schema inventory identified these public views for review:

- `public_classes`
- `public_notices`
- `public_plans`
- `public_settings`
- `public_trainers`
- `staff_directory`
- `staff_self`

The old `public_settings` definition was noted to select `settings.id=1`, which cannot represent per-gym settings. Views need either invoker security with tenant-aware underlying RLS or a narrowly scoped public projection keyed by a gym slug. Do not assume views inherit RLS: ordinary views can bypass it unless configured appropriately.

The `website-images` storage bucket was previously identified as public-read, with writes authorized through global website staff permission and deletes through global owner permission. Storage object paths and policies must be tenant-scoped (for example, a verified gym UUID prefix); public read must not expose private member or staff images.

## Required migration 003 work

1. Define trusted helper functions that take a `gym_id` and resolve active gym membership/role/permissions. Do not trust a client-supplied gym ID by itself.
2. Replace every policy on all 26 tenant tables, preserving required member self-access and permission-specific staff access, while adding the gym boundary to both `USING` and `WITH CHECK`.
3. Make public website access explicitly gym-scoped and prevent anonymous users from enumerating private gym data.
4. Rework every SECURITY DEFINER RPC listed above; add gym parameters only where the server can verify the caller's membership and the target row's gym.
5. Rebuild public views with safe invoker or explicit public projection semantics.
6. Tenant-scope storage object paths, read/write/delete policies and image exposure.
7. Add automated cross-tenant tests for SELECT, INSERT, UPDATE, DELETE, RPC calls, views and storage. Tests must include a user who belongs to more than one gym.
8. Only after these pass, update the frontend to resolve the user's gym membership and send a verified gym context with every query/write.

## Safety note

This document is an audit record, not a migration. No SQL in this document should be pasted into production. The next implementation step is to design migration 003 from the complete live policy, RPC, view and storage inventory, then validate it in an isolated database before production rollout.
