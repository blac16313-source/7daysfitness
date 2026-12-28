# 7DaysFitness — website + gym management software

Public website (home, classes, plans, trainers, free-trial visit) plus a
management app at `/app/` for the **owner, staff and members**, backed by
Supabase. Static HTML/CSS/JS — deploy the repo as-is (e.g. Vercel / GitHub Pages).

## What each role gets

- **Owner:** Google sign-in for the approved owner account; full gym cockpit, collections and expenses, member lifecycle, enquiries, attendance/QR, plans, training, store/POS, finance, staff, permissions, settings and migration.
- **Staff:** phone + 4-digit PIN sign-in. The owner creates staff records and issues/resets PINs. Each staff dashboard and data query follows its permissions; salary, P&L and other sensitive figures stay hidden unless explicitly granted.
- **Members:** phone + 4-digit PIN sign-in. Staff can issue/reset a PIN from an existing member record. Members see only their own membership, entry QR, training, body progress, payments, receipts, attendance and profile. They can update only their emergency contact/photo, add an initial height/weight baseline once, change their own PIN and request a membership freeze; protected identity and health fields remain gym-managed. Freeze requests require owner or authorised staff approval.
- **Trainer workflows:** authorised trainers can assign workout plans, diet plans and body measurements only to members assigned to their trainer profile. Members see those records in My Training.
- **Notifications:** expiry, payment due, renewal and birthday reminders use real records with ready WhatsApp/SMS links and a saved queue/log. Automatic sending needs a provider account; no automatic-send claim is made.
- **PWA:** only `/app/` is installable. Live gym data loads from Supabase; member/payment/attendance exports and receipts are available.
- **Public website:** plans, classes, trainers, notices and gym contact content are read from narrowly scoped public views.

Real authentication only — no demo bypass or public self-registration.

## One-time setup

1. **Database:** run all of `supabase/schema.sql` in Supabase SQL Editor. It is idempotent and includes the PIN credential store, owner-only Google OAuth trigger, granular staff permissions, trainer assignment policies, public-view hardening, and the existing gym modules. Do not expose or grant access to `gym_pin_credentials`.
2. **Authentication:** enable Google OAuth for the gym owner and keep the Email provider enabled for the server-side magic-link exchange used after PIN verification. The database trigger allows only the two configured owner email addresses to create Google sessions. Staff and members use phone + PIN. Keep public sign-up disabled. Owner can separately grant expired/frozen attendance override permission.
3. **Deploy the secure PIN function once:** from the linked Supabase project run:
   `supabase functions deploy create-gym-user --no-verify-jwt`
   The function accepts public PIN-login requests but verifies the caller's JWT and role before issuing/resetting PINs. It uses the server-side service-role key only inside the Edge Function. Never place that key in the website.
4. **Owner accounts:** the owner emails currently allowlisted in `handle_new_user()` are `blac16313@gmail.com` and `7daysfitnessclub22@gmail.com`. Change that allowlist in SQL if the gym owner account is different.
5. **Deploy the website once:** deploy the repository to Vercel. `app/config.js` contains only the Supabase URL and publishable/anon key.

### Login and PIN lifecycle

- Owner: Google sign-in.
- Staff: owner creates staff record, assigns role/permissions, then issues a random 4-digit PIN. The PIN is displayed once with Copy and WhatsApp-share actions.
- Member: front desk creates the member record first, then issues a random 4-digit PIN from the member directory.
- PINs are never stored in plaintext. The server stores a salted PBKDF2 hash, uses the server-only Supabase service key as a pepper, and temporarily locks login after five failed attempts. If the Supabase service-role key is rotated, reissue staff/member PINs so their hashes use the new key.
- PIN reset replaces the previous credential. Staff can issue/reset member PINs only with the Members permission; only the owner can issue staff PINs.
- Staff/member Google sessions are rejected by the app; the database trigger blocks new non-owner Google sign-ups.

## Input → saved → shown

| Input | Saved in | Shown |
|---|---|---|
| Free-trial form | `leads` | App → Leads (call / convert to member) |
| Member + photo/ID/plan/trainer | `members` | Members, profile/history, QR attendance, expiry alerts |
| Renewal / freeze / unfreeze | `members` + `membership_events` | Member history, expiry, dashboard |
| Payment / partial / refund | `payments` | Receipt, pending fees, daily/monthly collection, reports |
| QR / manual check-in/out | `attendance` | Today present, history, monthly report, last visit |
| Staff check-in/out | `staff_attendance` | Staff page, staff profile, CSV |
| Salary payment | `salary_payments` | Owner salary records; staff can see their own only if the owner enables salary permission |
| Staff role/permissions | `staff.permissions` | Staff navigation/access (owner-controlled) |
| Reminder queued/sent | `notifications` | Notification queue/log, member notifications |
| Class + trainer | `classes` | Website schedule, member booking |
| Class booking | `class_bookings` | Member bookings, staff booked count |
| Plan (public) | `plans` | Website Plans page, member forms |
| Trainer (public) | `staff` via `public_trainers` view | Website Trainers page |
| Notice | `notices` | Member/staff app, website if public |
| Task | `tasks` | Staff tasks |
| Operating expense | `expenses` | Owner finance reports; staff read only with Financials permission |
| Inventory item | `inventory_items` | Owner stock management; POS staff see active products only |
| POS checkout | `pos_sales` + `pos_sale_items` via `record_pos_sale()` | Stock-safe counter invoice and own staff sales |
| GGMS CSV import | `members` + optional `payments` | Existing members and payment balances migrated from CSV |
| Gym settings | `settings` via `public_settings` view | Website contact/hours, app header |
| Member profile update | `members` | Owner/authorised staff edit; member portal is view-only for protected details |

Public views use invoker rights, column-level grants and RLS. Public visitors cannot read staff salaries, member records or private staff contact details.

## Current boundaries

- Workout plans, diet plans and body measurements have member and trainer interfaces. Trainer writes are restricted to members assigned to that trainer.
- Progress-photo storage exists in the schema but its full upload/history workflow is still pending.
- WhatsApp automation requires a provider account/API. Today the app prepares messages and opens WhatsApp for staff to send manually.
- Biometric/RFID/turnstile attendance requires compatible hardware. The app currently supports QR and manual attendance.
- Multi-branch schema hooks exist; the current UI is configured for one gym.

## Public website Menu button

Owner → Settings → **Public website Menu button** can show/hide the Menu button (with **Gym Management** login) on the public website. The choice is saved in `settings.show_management_menu` and exposed only as a boolean through `public_settings`; direct `/app/` access always remains available. Run the updated `supabase/schema.sql` (or `supabase/20261226_public_menu_visibility.sql`) once.


## Website Editor
Owner login → **Website Editor**: edit plans (price/features/Popular/order), trainers (name/role/bio/photo upload), classes, notices, hero headline/subtext/image, trial text, contact/address/hours and Menu visibility. Staff can use it only if owner enables **Website Editor** permission for them. Run updated `supabase/schema.sql` once — it creates the public `website-images` Storage bucket + policies. Public pages read live Supabase views and fall back to built-in content until data/SQL is ready.
