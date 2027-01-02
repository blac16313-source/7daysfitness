// account-admin: gym-owner account management for the caller's CURRENT
// gym (from the JWT app_metadata stamped by gym-login / switch_gym).
//
// POST { action, ... } with Authorization: Bearer <user JWT>.
// Caller must be an active owner of the JWT gym, or an active super
// admin who has switched/logged into that gym. change_own_password is
// the only action open to any signed-in user.
//
// Actions:
//   list_accounts      {}
//   create_account     { username, password, full_name,
//                        role: owner|staff|member, record_id? }
//                      record_id links an unclaimed members/staff row in
//                      this gym (required shape matches the role).
//   reset_password     { account_id, password }
//   set_active         { account_id, is_active }
//   change_own_password{ current_password, password }
//   reveal_credentials { member_id|staff_id|account_id } (owner/super only)
//   list_member_credentials {}                          (owner/super only)
//   list_staff_credentials {}                           (owner/super only)
//   set_username       { account_id, username }         (owner/super only)
//   set_must_change    { account_id, must_change_password } (owner/super)
//   regenerate_default { account_id|member_id|staff_id } (owner/super)
//   bulk_member_logins { limit? }                       (owner/super only)
//   my_login_state     {}            (any signed-in user)
//   complete_first_login { username, password }  (must_change users)
//   change_own_username { username, current_password } (any signed-in)
//
// Default member login rule (bulk + regenerate): username =
// normalised full name (lowercase, letters/digits only) + "@" + last 4
// digits of the 10-digit phone; password = same normalised name + first
// 4 digits. Username collisions append the member-code digits.
// must_change_password is set, so the member sets their own username +
// password in the first-login popup; that clears the owner-visible copy.
//
// Owner-visible password copies: auth passwords are hashed and cannot be
// recovered, so when an owner/super SETS a password here (create_account
// -> source 'owner_set', reset_password -> 'owner_reset') a copy is kept
// in public.account_credentials (service-role only table: RLS on, no
// policies, no client grants) for reveal_credentials to return to the
// gym's owner/super. Staff can never reveal. When a user changes their
// OWN password (change_own_password) the stored copy is CLEARED
// (password_copy = null, source = 'changed_by_user_cleared') so the
// owner never sees a stale password; the owner must reset it to view a
// current one. Accounts created before this feature have no copy and
// report password_state 'reset_to_view'. Passwords are never logged.
// New/reset accounts must change password.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function escapeIlike(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

const USERNAME_RE = /^[A-Za-z0-9._-]{1,48}(@[A-Za-z0-9._-]{1,31})?$/;
const ROLES = ["owner", "staff", "member"];

// Synthetic login email: <username>@<gym_code sanitised>.local
function sanitiseLocal(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]/g, "-")
    .replace(/\.{2,}/g, ".").replace(/^[.-]+|[.-]+$/g, "");
}
function sanitiseDomain(value: string): string {
  return value.toLowerCase().replace(/@/g, ".")
    .replace(/[^a-z0-9.-]/g, "-").replace(/\.{2,}/g, ".")
    .replace(/^[.-]+|[.-]+$/g, "");
}
function syntheticEmail(username: string, gymCode: string): string {
  return `${sanitiseLocal(username)}@${sanitiseDomain(gymCode)}.local`;
}

// deno-lint-ignore no-explicit-any
type Admin = any;

async function uniqueSyntheticEmail(
  admin: Admin,
  username: string,
  gymCode: string,
): Promise<string> {
  const base = syntheticEmail(username, gymCode);
  const [local, domain] = base.split("@");
  let candidate = base;
  for (let n = 2; n < 100; n++) {
    const { data } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", escapeIlike(candidate))
      .maybeSingle();
    if (!data) return candidate;
    candidate = `${local}-${n}@${domain}`;
  }
  return candidate;
}

// --- Owner-visible password copies (public.account_credentials) ---
// Service-role only table; see header comment. Never log a password.

async function storePasswordCopy(
  admin: Admin,
  account: { id: string; gym_id: string; user_id: string },
  password: string,
  source: "owner_set" | "owner_reset",
): Promise<void> {
  const { error } = await admin.from("account_credentials").upsert({
    account_id: account.id,
    gym_id: account.gym_id,
    user_id: account.user_id,
    password_copy: password,
    source,
    updated_at: new Date().toISOString(),
  }, { onConflict: "account_id" });
  if (error) throw new Error("Could not store the password copy");
}

// The user changed their own password: clear every stored copy for them
// (upserting a cleared marker even where no copy existed, so the owner
// sees 'changed_by_member' rather than 'reset_to_view'). Best-effort:
// a failure here must not fail the password change itself, but it is
// attempted for every gym account the user holds.
async function clearPasswordCopies(admin: Admin, userId: string) {
  const { data: accounts } = await admin
    .from("gym_accounts")
    .select("id, gym_id, user_id")
    .eq("user_id", userId);
  for (const account of accounts ?? []) {
    await admin.from("account_credentials").upsert({
      account_id: account.id,
      gym_id: account.gym_id,
      user_id: userId,
      password_copy: null,
      source: "changed_by_user_cleared",
      updated_at: new Date().toISOString(),
    }, { onConflict: "account_id" }).then(() => {}, () => {});
  }
}

type PasswordState =
  | "visible"
  | "reset_to_view"
  | "changed_by_member"
  | "no_login";

function passwordState(
  hasLogin: boolean,
  cred: { password_copy: string | null; source: string } | null,
): PasswordState {
  if (!hasLogin) return "no_login";
  if (cred?.password_copy) return "visible";
  if (cred?.source === "changed_by_user_cleared") return "changed_by_member";
  return "reset_to_view";
}


// --- Default credentials + paging + username updates ---

// PostgREST caps one response at 1000 rows; page through everything
// that can exceed it (members/accounts/profiles now do).
async function pageAll(makeQuery: () => Admin): Promise<Admin[]> {
  const PAGE = 1000;
  const rows: Admin[] = [];
  for (let from = 0;; from += PAGE) {
    const { data, error } = await makeQuery().range(from, from + PAGE - 1);
    if (error) throw new Error("Could not load records");
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

function nameBase(name: string): string {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function phone10(phone: string): string {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

// Default login for a member/staff record, or null when the record has
// no usable name / 10-digit phone. Never log the returned password.
function defaultCredentials(record: { name?: string; phone?: string }) {
  const base = nameBase(record?.name || "");
  const phone = phone10(record?.phone || "");
  if (!base || !/^[0-9]{10}$/.test(phone)) return null;
  return {
    base,
    phone,
    username: `${base}@${phone.slice(-4)}`,
    password: `${base}${phone.slice(0, 4)}`,
  };
}

// Deterministic collision handling: append the member-code digits to
// the whole username (name@1234 -> name@1234891), then a counter.
function resolveUsername(
  desired: string,
  taken: Set<string>,
  memberCode: string,
): { username: string; collision: boolean } {
  const want = desired.toLowerCase();
  if (!taken.has(want)) return { username: want, collision: false };
  const digits = String(memberCode || "").replace(/\D/g, "");
  let candidate = digits ? `${want}${digits}` : want;
  for (let n = 2; taken.has(candidate); n++) {
    candidate = `${want}${digits}${n}`;
  }
  return { username: candidate, collision: true };
}

async function takenUsernames(admin: Admin, gymId: string): Promise<Set<string>> {
  const [accounts, supers] = await Promise.all([
    pageAll(() =>
      admin.from("gym_accounts").select("username").eq("gym_id", gymId)
        .order("username", { ascending: true })
    ),
    pageAll(() =>
      admin.from("super_admin_accounts").select("username")
        .order("username", { ascending: true })
    ),
  ]);
  const taken = new Set<string>();
  for (const a of [...accounts, ...supers]) {
    if (a.username) taken.add(String(a.username).toLowerCase());
  }
  return taken;
}

// Username uniqueness for one account: unique inside the gym and not a
// super-admin username (gym-login resolves super usernames first).
async function usernameClash(
  admin: Admin,
  gymId: string,
  username: string,
  ownAccountId: string | null,
  ownSuperId: string | null,
): Promise<boolean> {
  const { data: clash } = await admin
    .from("gym_accounts")
    .select("id")
    .eq("gym_id", gymId)
    .ilike("username", escapeIlike(username))
    .maybeSingle();
  if (clash && clash.id !== ownAccountId) return true;
  const { data: superClash } = await admin
    .from("super_admin_accounts")
    .select("id")
    .ilike("username", escapeIlike(username))
    .maybeSingle();
  if (superClash && superClash.id !== ownSuperId) return true;
  return false;
}

// Apply a username change everywhere it is mirrored. gym-login resolves
// the account row first, so login works even if the synthetic auth
// email cannot be renamed; we still rename it when the new synthetic
// email is free. Returns the auth email to sign in with.
async function applyUsername(
  admin: Admin,
  gym: { id: string; gym_code: string },
  userId: string,
  username: string,
  extraMetadata: Record<string, unknown> = {},
): Promise<string> {
  await admin.from("gym_accounts").update({ username })
    .eq("gym_id", gym.id).eq("user_id", userId);
  await admin.from("members").update({ username })
    .eq("gym_id", gym.id).eq("user_id", userId);
  await admin.from("staff").update({ username })
    .eq("gym_id", gym.id).eq("user_id", userId);
  await admin.from("profiles").update({ username }).eq("id", userId);

  const { data: userData } = await admin.auth.admin.getUserById(userId);
  const authUser = userData?.user;
  const appMetadata = {
    ...(authUser?.app_metadata ?? {}),
    username,
    ...extraMetadata,
  };
  const wantedEmail = syntheticEmail(username, gym.gym_code);
  let email = authUser?.email ?? wantedEmail;
  if (authUser && wantedEmail.toLowerCase() !== String(email).toLowerCase()) {
    const { data: emailClash } = await admin
      .from("profiles").select("id")
      .ilike("email", escapeIlike(wantedEmail))
      .maybeSingle();
    if (!emailClash || emailClash.id === userId) {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        email: wantedEmail,
        email_confirm: true,
        app_metadata: appMetadata,
        user_metadata: { ...(authUser.user_metadata ?? {}), username },
      });
      if (!error) {
        email = wantedEmail;
        await admin.from("profiles").update({ email: wantedEmail })
          .eq("id", userId);
        return email;
      }
      // Fall through: metadata-only update; login still resolves via
      // the gym_accounts row to the existing auth email.
    }
  }
  await admin.auth.admin.updateUserById(userId, {
    app_metadata: appMetadata,
    user_metadata: { ...(authUser?.user_metadata ?? {}), username },
  });
  return email;
}

// Stamp must_change_password into app_metadata so a persisted session
// knows on reload (the frontend also re-checks via my_login_state).
async function stampMustChange(admin: Admin, userId: string, flag: boolean) {
  const { data: userData } = await admin.auth.admin.getUserById(userId);
  const authUser = userData?.user;
  if (!authUser) return;
  await admin.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...(authUser.app_metadata ?? {}),
      must_change_password: flag,
    },
  }).catch(() => {});
}

async function listAccounts(admin: Admin, gymId: string) {
  const rows = await pageAll(() =>
    admin.from("gym_accounts")
      .select(
        "id, gym_id, user_id, username, role, is_active, must_change_password, created_at",
      )
      .eq("gym_id", gymId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
  );
  if (rows.length === 0) return [];

  const [members, staff] = await Promise.all([
    pageAll(() =>
      admin.from("members").select("id, user_id, name")
        .eq("gym_id", gymId).not("user_id", "is", null)
        .order("created_at", { ascending: true }).order("id", { ascending: true })
    ),
    pageAll(() =>
      admin.from("staff").select("id, user_id, name")
        .eq("gym_id", gymId).not("user_id", "is", null)
        .order("created_at", { ascending: true }).order("id", { ascending: true })
    ),
  ]);
  // Profiles by id in chunks (.in with 1000+ ids makes an over-long URL).
  const profileById = new Map<string, Admin>();
  const userIds = rows.map((a: Admin) => a.user_id);
  for (let i = 0; i < userIds.length; i += 200) {
    const { data } = await admin.from("profiles")
      .select("id, full_name, email")
      .in("id", userIds.slice(i, i + 200));
    for (const p of data ?? []) profileById.set(p.id, p);
  }
  const memberByUser = new Map(members.map((m: Admin) => [m.user_id, m]));
  const staffByUser = new Map(staff.map((m: Admin) => [m.user_id, m]));

  return rows.map((a: Admin) => {
    const member = memberByUser.get(a.user_id);
    const staffRow = staffByUser.get(a.user_id);
    return {
      ...a,
      full_name: profileById.get(a.user_id)?.full_name ?? null,
      email: profileById.get(a.user_id)?.email ?? null,
      record: member
        ? { type: "member", id: member.id, name: member.name }
        : staffRow
        ? { type: "staff", id: staffRow.id, name: staffRow.name }
        : null,
    };
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json({ error: "Server is not configured" }, 500);
  }
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const anon = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Not signed in" }, 401);
  const { data: callerData, error: callerError } = await admin.auth.getUser(
    token,
  );
  const caller = callerData?.user;
  if (callerError || !caller) return json({ error: "Not signed in" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const action = asString(body.action);

  try {
    // Any signed-in user may change their own password (current password
    // is verified by an actual sign-in attempt; its tokens are discarded).
    if (action === "change_own_password") {
      const currentPassword = typeof body.current_password === "string"
        ? body.current_password
        : "";
      const newPassword = typeof body.password === "string" ? body.password : "";
      if (!currentPassword || newPassword.length < 8) {
        return json({
          error: "Current password and a new password of at least 8 characters are required",
        }, 400);
      }
      if (newPassword === currentPassword) {
        return json({ error: "New password must be different" }, 400);
      }
      if (!caller.email) return json({ error: "Account has no login email" }, 400);
      const { error: verifyError } = await anon.auth.signInWithPassword({
        email: caller.email,
        password: currentPassword,
      });
      if (verifyError) {
        return json({ error: "Current password is incorrect" }, 401);
      }
      const { error } = await admin.auth.admin.updateUserById(caller.id, {
        password: newPassword,
        app_metadata: {
          ...(caller.app_metadata ?? {}),
          must_change_password: false,
        },
      });
      if (error) throw new Error("Could not change the password");
      const gymId = asString(caller.app_metadata?.gym_id);
      if (gymId) {
        await admin.from("gym_accounts")
          .update({ must_change_password: false })
          .eq("user_id", caller.id).eq("gym_id", gymId);
      } else {
        await admin.from("gym_accounts")
          .update({ must_change_password: false })
          .eq("user_id", caller.id);
      }
      await admin.from("super_admin_accounts")
        .update({ must_change_password: false })
        .eq("user_id", caller.id);
      // The owner must never see a stale password: clear any stored
      // owner-visible copy for this user (see header comment).
      await clearPasswordCopies(admin, caller.id);
      // Updating the password revokes every existing session, including
      // the caller's — their JWT then fails getUser with "Not signed in"
      // on the next request. Mint a fresh session (app_metadata gym
      // context is already stamped on the user) and return it so the
      // frontend can setSession and stay signed in.
      const { data: fresh, error: freshError } = await anon.auth
        .signInWithPassword({ email: caller.email, password: newPassword });
      if (freshError || !fresh.session) {
        return json({ ok: true, must_change_password: false, session_expired: true });
      }
      return json({
        ok: true,
        must_change_password: false,
        access_token: fresh.session.access_token,
        refresh_token: fresh.session.refresh_token,
      });
    }


    // Login state for the signed-in user: the frontend re-checks this on
    // every app open so a forced first-login change cannot be bypassed
    // by closing/reopening the PWA (sessionStorage does not survive).
    if (action === "my_login_state") {
      const gymId = asString(caller.app_metadata?.gym_id);
      const { data: superAccount } = await admin
        .from("super_admin_accounts")
        .select("id, username, is_active, must_change_password")
        .eq("user_id", caller.id)
        .maybeSingle();
      let account: Admin = null;
      if (gymId) {
        const { data } = await admin
          .from("gym_accounts")
          .select("id, username, role, is_active, must_change_password")
          .eq("gym_id", gymId)
          .eq("user_id", caller.id)
          .maybeSingle();
        account = data ?? null;
      }
      const isSuper = !!superAccount?.is_active;
      return json({
        username: isSuper
          ? superAccount.username
          : account?.username ??
            asString(caller.app_metadata?.username) ?? null,
        role: isSuper ? "super_admin" : account?.role ?? null,
        must_change_password: !!(
          (isSuper && superAccount.must_change_password) ||
          account?.must_change_password
        ),
        account_id: account?.id ?? null,
      });
    }

    // First-login popup: a must_change_password user sets their OWN
    // username + password. Username uniqueness is checked server-side,
    // the flag clears, the owner-visible copy is cleared (the owner
    // must never see the member's own password), and a fresh session
    // is returned because the password update revokes the old one.
    if (action === "complete_first_login") {
      const gymId = asString(caller.app_metadata?.gym_id);
      if (!gymId) return json({ error: "No gym context; please log in again" }, 403);
      const username = asString(body.username).toLowerCase();
      const newPassword = typeof body.password === "string" ? body.password : "";
      if (!USERNAME_RE.test(username)) {
        return json({ error: "Username must be letters, numbers, dots, dashes or underscores, optionally with one @ (like name@1234)" }, 400);
      }
      if (newPassword.length < 8) {
        return json({ error: "Password must be at least 8 characters" }, 400);
      }
      const { data: gym } = await admin
        .from("gyms").select("id, name, gym_code, status")
        .eq("id", gymId).maybeSingle();
      if (!gym) return json({ error: "Gym not found" }, 404);
      const { data: superAccount } = await admin
        .from("super_admin_accounts")
        .select("id, username, is_active, must_change_password")
        .eq("user_id", caller.id).maybeSingle();
      const { data: account } = await admin
        .from("gym_accounts")
        .select("id, username, role, is_active, must_change_password")
        .eq("gym_id", gymId).eq("user_id", caller.id).maybeSingle();
      const mustChange = !!(
        (superAccount?.is_active && superAccount.must_change_password) ||
        account?.must_change_password
      );
      if (!mustChange) {
        return json({ error: "Your login is already set up. Use My Profile to change it." }, 400);
      }
      if (
        await usernameClash(
          admin, gymId, username,
          account?.id ?? null, superAccount?.id ?? null,
        )
      ) {
        return json({ error: "That username is already taken in this gym. Choose another." }, 409);
      }
      if (!caller.email) return json({ error: "Account has no login email" }, 400);
      // The new password must differ from the temporary one: if it
      // signs in right now, it IS the current password.
      const { data: sameCheck } = await anon.auth.signInWithPassword({
        email: caller.email,
        password: newPassword,
      });
      if (sameCheck?.session) {
        return json({ error: "Choose a password different from the temporary one" }, 400);
      }
      // Username first (temp password still works if this fails), then
      // password, then clear flags + owner copy, then fresh session.
      const email = await applyUsername(admin, gym, caller.id, username, {
        must_change_password: false,
      });
      if (superAccount?.is_active) {
        await admin.from("super_admin_accounts")
          .update({ username, must_change_password: false })
          .eq("id", superAccount.id);
      }
      const { error: pwError } = await admin.auth.admin.updateUserById(
        caller.id,
        {
          password: newPassword,
          app_metadata: {
            ...(caller.app_metadata ?? {}),
            username,
            must_change_password: false,
          },
        },
      );
      if (pwError) throw new Error("Could not set your password. Please try again.");
      await admin.from("gym_accounts")
        .update({ must_change_password: false })
        .eq("user_id", caller.id).eq("gym_id", gymId);
      await clearPasswordCopies(admin, caller.id);
      const { data: fresh, error: freshError } = await anon.auth
        .signInWithPassword({ email, password: newPassword });
      if (freshError || !fresh.session) {
        return json({
          ok: true, username, must_change_password: false,
          session_expired: true,
        });
      }
      return json({
        ok: true,
        username,
        must_change_password: false,
        access_token: fresh.session.access_token,
        refresh_token: fresh.session.refresh_token,
      });
    }

    // Change own username later (My Profile): current password proves
    // it is really the account holder. Session stays valid; the
    // frontend refreshes it to pick up the new username claim.
    if (action === "change_own_username") {
      const gymId = asString(caller.app_metadata?.gym_id);
      if (!gymId) return json({ error: "No gym context; please log in again" }, 403);
      const username = asString(body.username).toLowerCase();
      const currentPassword = typeof body.current_password === "string"
        ? body.current_password : "";
      if (!USERNAME_RE.test(username)) {
        return json({ error: "Username must be letters, numbers, dots, dashes or underscores, optionally with one @ (like name@1234)" }, 400);
      }
      if (!currentPassword || !caller.email) {
        return json({ error: "Enter your current password to change your username" }, 400);
      }
      const { error: verifyError } = await anon.auth.signInWithPassword({
        email: caller.email,
        password: currentPassword,
      });
      if (verifyError) return json({ error: "Current password is incorrect" }, 401);
      const { data: gym } = await admin
        .from("gyms").select("id, name, gym_code, status")
        .eq("id", gymId).maybeSingle();
      if (!gym) return json({ error: "Gym not found" }, 404);
      const { data: superAccount } = await admin
        .from("super_admin_accounts")
        .select("id, is_active")
        .eq("user_id", caller.id).maybeSingle();
      const { data: account } = await admin
        .from("gym_accounts")
        .select("id, role")
        .eq("gym_id", gymId).eq("user_id", caller.id).maybeSingle();
      if (
        await usernameClash(
          admin, gymId, username,
          account?.id ?? null, superAccount?.id ?? null,
        )
      ) {
        return json({ error: "That username is already taken in this gym. Choose another." }, 409);
      }
      const email = await applyUsername(admin, gym, caller.id, username);
      if (superAccount?.is_active) {
        await admin.from("super_admin_accounts")
          .update({ username }).eq("id", superAccount.id);
      }
      // Member/staff changing their own credentials: clear the
      // owner-visible copy so the owner never sees stale credentials.
      if (!superAccount?.is_active &&
          (account?.role === "member" || account?.role === "staff")) {
        await clearPasswordCopies(admin, caller.id);
      }
      // Renaming the auth email can revoke the caller's session; mint a
      // fresh one (same password) so they stay logged in.
      const { data: fresh } = await anon.auth.signInWithPassword({
        email, password: currentPassword,
      });
      return json({
        ok: true, username,
        access_token: fresh?.session?.access_token ?? null,
        refresh_token: fresh?.session?.refresh_token ?? null,
        session_expired: !fresh?.session,
      });
    }

    // Everything else: owner of the JWT gym, or super admin in that gym.
    const gymId = asString(caller.app_metadata?.gym_id);
    const jwtRole = asString(caller.app_metadata?.role);
    if (!gymId) {
      return json({ error: "No gym context; please log in again" }, 403);
    }
    if (body.gym_id !== undefined && asString(body.gym_id) !== gymId) {
      return json({ error: "Accounts can only be managed for your current gym" }, 403);
    }

    const { data: superAccount } = await admin
      .from("super_admin_accounts")
      .select("id")
      .eq("user_id", caller.id)
      .eq("is_active", true)
      .maybeSingle();
    const callerIsSuper = !!superAccount;

    let callerIsOwner = false;
    if (jwtRole === "owner") {
      const { data: ownerAccount } = await admin
        .from("gym_accounts")
        .select("id")
        .eq("gym_id", gymId)
        .eq("user_id", caller.id)
        .eq("role", "owner")
        .eq("is_active", true)
        .maybeSingle();
      callerIsOwner = !!ownerAccount;
    }
    // Renewal auto-create: staff with the Members permission may
    // trigger regenerate_default ONLY to create a first login for an
    // unlinked member (enforced inside the case). Everything else
    // stays owner/super only; staff can never reveal/set credentials.
    let callerCanRenewCreate = false;
    if (!callerIsSuper && !callerIsOwner && action === "regenerate_default") {
      const { data: staffAccount } = await admin
        .from("gym_accounts")
        .select("id")
        .eq("gym_id", gymId).eq("user_id", caller.id)
        .eq("role", "staff").eq("is_active", true)
        .maybeSingle();
      if (staffAccount) {
        const { data: staffRecord } = await admin
          .from("staff")
          .select("permissions")
          .eq("gym_id", gymId).eq("user_id", caller.id)
          .maybeSingle();
        const perms = staffRecord?.permissions ?? {};
        callerCanRenewCreate = perms.can_manage_members === true ||
          perms.members === true;
      }
    }
    if (!callerIsSuper && !callerIsOwner && !callerCanRenewCreate) {
      return json({ error: "Gym owner access required" }, 403);
    }

    const { data: gym } = await admin
      .from("gyms")
      .select("id, name, gym_code, status")
      .eq("id", gymId)
      .maybeSingle();
    if (!gym) return json({ error: "Gym not found" }, 404);

    // Credential controls (reveal / set username / set or regenerate
    // password / force change): a gym owner manages member + staff
    // logins and their own, never a super admin's or another owner's.
    // Super admin manages any gym account. Staff never reach here.
    const guardCredentialTarget = async (account: Admin) => {
      if (callerIsSuper) return null;
      const { data: targetSuper } = await admin
        .from("super_admin_accounts")
        .select("id")
        .eq("user_id", account.user_id)
        .maybeSingle();
      if (targetSuper) {
        return json({ error: "That account cannot be managed here" }, 403);
      }
      if (account.role === "owner" && account.user_id !== caller.id) {
        return json({
          error: "Owner logins can only be managed by a super admin",
        }, 403);
      }
      return null;
    };
    const fetchAccount = async (accountId: string) => {
      const { data } = await admin
        .from("gym_accounts")
        .select("id, gym_id, user_id, username, role, is_active, must_change_password")
        .eq("id", accountId)
        .eq("gym_id", gym.id)
        .maybeSingle();
      return data ?? null;
    };

    switch (action) {
      case "list_accounts": {
        return json({
          gym: { id: gym.id, code: gym.gym_code, name: gym.name },
          accounts: await listAccounts(admin, gym.id),
        });
      }

      case "create_account": {
        const username = asString(body.username);
        const password = typeof body.password === "string" ? body.password : "";
        const fullName = asString(body.full_name) || username;
        const role = asString(body.role);
        const recordId = asString(body.record_id) || null;
        if (!USERNAME_RE.test(username)) {
          return json({ error: "Username must be letters, numbers, dots, dashes or underscores, optionally with one @ (like name@owner1)" }, 400);
        }
        if (password.length < 8) {
          return json({ error: "Password must be at least 8 characters" }, 400);
        }
        if (!ROLES.includes(role)) {
          return json({ error: "Role must be owner, staff or member" }, 400);
        }
        if (role === "owner" && recordId) {
          return json({ error: "Owner accounts are not linked to a member/staff record" }, 400);
        }

        const { data: clash } = await admin
          .from("gym_accounts")
          .select("id")
          .eq("gym_id", gym.id)
          .ilike("username", escapeIlike(username))
          .maybeSingle();
        if (clash) {
          return json({ error: "That username is already used in this gym" }, 409);
        }
        // gym-login resolves super-admin usernames first; such an account
        // could never log in as itself.
        const { data: superClash } = await admin
          .from("super_admin_accounts")
          .select("id")
          .ilike("username", escapeIlike(username))
          .maybeSingle();
        if (superClash) {
          return json({ error: "That username is reserved" }, 409);
        }

        // Validate the record link before creating anything.
        const recordTable = role === "member"
          ? "members"
          : role === "staff"
          ? "staff"
          : null;
        if (recordId && recordTable) {
          const { data: record } = await admin
            .from(recordTable)
            .select("id, user_id, gym_id")
            .eq("id", recordId)
            .maybeSingle();
          if (!record || record.gym_id !== gym.id) {
            return json({ error: "Record not found in this gym" }, 404);
          }
          if (record.user_id) {
            return json({ error: "That record already has a login" }, 409);
          }
        }

        const email = await uniqueSyntheticEmail(admin, username, gym.gym_code);
        const { data: created, error: createError } = await admin.auth.admin
          .createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: { full_name: fullName, username },
            app_metadata: {
              gym_id: gym.id,
              gym_code: gym.gym_code,
              role,
              username,
              super_admin: false,
              must_change_password: true,
            },
          });
        if (createError || !created?.user) {
          throw new Error("Could not create the login");
        }
        const userId = created.user.id;

        try {
          const { error: profileError } = await admin.from("profiles").upsert({
            id: userId,
            email,
            full_name: fullName,
            username,
            role,
            gym_id: gym.id,
            profile_completed: role === "owner" || !!recordId,
          }, { onConflict: "id" });
          if (profileError) throw new Error("Could not create the profile");

          const { data: account, error: accountError } = await admin
            .from("gym_accounts")
            .insert({
              gym_id: gym.id,
              user_id: userId,
              username,
              role,
              is_active: true,
              must_change_password: true,
            })
            .select("id, gym_id, user_id, username, role, is_active, must_change_password, created_at")
            .single();
          if (accountError || !account) {
            throw new Error("Could not create the account");
          }

          let record = null;
          if (recordId && recordTable) {
            const { data: linked, error: linkError } = await admin
              .from(recordTable)
              .update({ user_id: userId, username })
              .eq("id", recordId)
              .eq("gym_id", gym.id)
              .is("user_id", null)
              .select("id, name")
              .maybeSingle();
            if (linkError || !linked) {
              throw new Error("Could not link the record; account rolled back");
            }
            record = { type: role, id: linked.id, name: linked.name };
          }

          // Keep an owner-visible copy of the password just set.
          await storePasswordCopy(admin, account, password, "owner_set");

          return json({
            account: { ...account, full_name: fullName, record },
          }, 201);
        } catch (err) {
          // Roll back the auth user (profile/account cascade with it).
          await admin.auth.admin.deleteUser(userId).catch(() => {});
          throw err;
        }
      }

      case "reset_password":
      case "set_active": {
        const accountId = asString(body.account_id);
        if (!accountId) return json({ error: "account_id is required" }, 400);
        const { data: account } = await admin
          .from("gym_accounts")
          .select("id, gym_id, user_id, username, role, is_active")
          .eq("id", accountId)
          .eq("gym_id", gym.id)
          .maybeSingle();
        if (!account) {
          return json({ error: "Account not found in this gym" }, 404);
        }
        // A gym owner must not reset a super admin's or another
        // owner's login (deactivation keeps its own last-owner guard).
        if (action === "reset_password") {
          const blocked = await guardCredentialTarget(account);
          if (blocked) return blocked;
        } else if (!callerIsSuper) {
          const { data: targetSuper } = await admin
            .from("super_admin_accounts")
            .select("id")
            .eq("user_id", account.user_id)
            .maybeSingle();
          if (targetSuper) {
            return json({ error: "That account cannot be managed here" }, 403);
          }
        }

        if (action === "reset_password") {
          const password = typeof body.password === "string"
            ? body.password
            : "";
          if (password.length < 8) {
            return json({ error: "Password must be at least 8 characters" }, 400);
          }
          // Owner chooses whether the holder must change it on next
          // login (default: yes, as before).
          const mustChange = body.must_change_password !== false;
          const { data: targetData } = await admin.auth.admin
            .getUserById(account.user_id);
          const { error } = await admin.auth.admin.updateUserById(
            account.user_id,
            {
              password,
              app_metadata: {
                ...(targetData?.user?.app_metadata ?? {}),
                must_change_password: mustChange,
              },
            },
          );
          if (error) throw new Error("Could not reset the password");
          await admin.from("gym_accounts")
            .update({ must_change_password: mustChange })
            .eq("id", account.id);
          // Keep an owner-visible copy of the password just set. If this
          // throws, the password WAS reset; retrying the reset re-stores.
          await storePasswordCopy(admin, account, password, "owner_reset");
          return json({
            ok: true,
            account_id: account.id,
            must_change_password: mustChange,
          });
        }

        // set_active
        if (typeof body.is_active !== "boolean") {
          return json({ error: "is_active must be true or false" }, 400);
        }
        const isActive = body.is_active;
        if (!isActive && account.user_id === caller.id) {
          return json({ error: "You cannot deactivate your own account" }, 400);
        }
        if (!isActive && account.role === "owner" && account.is_active) {
          const { count } = await admin
            .from("gym_accounts")
            .select("id", { count: "exact", head: true })
            .eq("gym_id", gym.id)
            .eq("role", "owner")
            .eq("is_active", true);
          if ((count ?? 0) <= 1) {
            return json({ error: "A gym must keep at least one active owner" }, 400);
          }
        }
        const { data: updated, error } = await admin
          .from("gym_accounts")
          .update({ is_active: isActive, updated_at: new Date().toISOString() })
          .eq("id", account.id)
          .select("id, gym_id, user_id, username, role, is_active, must_change_password")
          .single();
        if (error || !updated) throw new Error("Could not update the account");
        return json({ account: updated });
      }

      case "reveal_credentials": {
        // Owner/super only (gate above; staff never reach here).
        const memberId = asString(body.member_id);
        const staffId = asString(body.staff_id);
        const accountId = asString(body.account_id);
        if (!memberId && !staffId && !accountId) {
          return json({ error: "member_id, staff_id or account_id is required" }, 400);
        }

        let record: Admin = null;
        let recordType: string | null = null;
        let account: Admin = null;
        const recordTable = memberId ? "members" : staffId ? "staff" : null;
        if (recordTable) {
          recordType = memberId ? "member" : "staff";
          const { data } = await admin
            .from(recordTable)
            .select("id, user_id, username, gym_id")
            .eq("id", memberId || staffId)
            .eq("gym_id", gym.id)
            .maybeSingle();
          if (!data) {
            return json({ error: "Record not found in this gym" }, 404);
          }
          record = data;
          if (record.user_id) {
            const { data: acct } = await admin
              .from("gym_accounts")
              .select("id, gym_id, user_id, username, role, is_active, must_change_password")
              .eq("gym_id", gym.id)
              .eq("user_id", record.user_id)
              .maybeSingle();
            account = acct ?? null;
          }
        } else {
          account = await fetchAccount(accountId);
          if (!account) {
            return json({ error: "Account not found in this gym" }, 404);
          }
        }

        if (!account) {
          return json({
            member_id: recordType === "member" ? record?.id ?? null : null,
            staff_id: recordType === "staff" ? record?.id ?? null : null,
            record_type: recordType,
            account_id: null,
            username: record?.username ?? null,
            has_login: false,
            must_change_password: null,
            password: null,
            password_state: "no_login" as PasswordState,
          });
        }
        const blocked = await guardCredentialTarget(account);
        if (blocked) return blocked;

        const { data: cred } = await admin
          .from("account_credentials")
          .select("password_copy, source, updated_at")
          .eq("account_id", account.id)
          .maybeSingle();
        const state = passwordState(true, cred ?? null);
        return json({
          member_id: recordType === "member" ? record?.id ?? null : null,
          staff_id: recordType === "staff" ? record?.id ?? null : null,
          record_type: recordType,
          account_id: account.id,
          username: account.username,
          role: account.role,
          is_active: account.is_active,
          has_login: true,
          must_change_password: !!account.must_change_password,
          password: state === "visible" ? cred.password_copy : null,
          password_state: state,
          source: cred?.source ?? null,
          updated_at: cred?.updated_at ?? null,
        });
      }

      case "list_member_credentials":
      case "list_staff_credentials": {
        // Per-record login/password state for card rendering.
        // Owner/super only (gate above). NEVER includes passwords.
        // Paged: members exceed the 1000-row PostgREST cap.
        const table = action === "list_member_credentials"
          ? "members" : "staff";
        const rows = await pageAll(() =>
          admin.from(table)
            .select("id, user_id, username")
            .eq("gym_id", gym.id)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
        );
        const accountByUser = new Map<string, Admin>();
        const credByAccount = new Map<string, Admin>();
        const accounts = await pageAll(() =>
          admin.from("gym_accounts")
            .select("id, user_id, username, role, is_active, must_change_password")
            .eq("gym_id", gym.id)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
        );
        for (const a of accounts) accountByUser.set(a.user_id, a);
        const accountIds = accounts.map((a: Admin) => a.id);
        for (let i = 0; i < accountIds.length; i += 200) {
          const { data: creds } = await admin
            .from("account_credentials")
            .select("account_id, password_copy, source")
            .in("account_id", accountIds.slice(i, i + 200));
          for (const c of creds ?? []) credByAccount.set(c.account_id, c);
        }
        return json({
          credentials: rows.map((m: Admin) => {
            const account = m.user_id ? accountByUser.get(m.user_id) : null;
            const cred = account ? credByAccount.get(account.id) : null;
            return {
              member_id: table === "members" ? m.id : null,
              staff_id: table === "staff" ? m.id : null,
              account_id: account?.id ?? null,
              username: account?.username ?? m.username ?? null,
              has_login: !!account,
              is_active: account?.is_active ?? null,
              must_change_password: account
                ? !!account.must_change_password : null,
              password_state: passwordState(!!account, cred ?? null),
            };
          }),
        });
      }

      case "set_username": {
        // Owner/super manually sets a member/staff username. Relogin
        // with the new username works (gym_accounts + mirrors + auth
        // metadata/email updated). The holder's current session stays
        // valid; the new username applies from their next login.
        const accountId = asString(body.account_id);
        const username = asString(body.username).toLowerCase();
        if (!accountId) return json({ error: "account_id is required" }, 400);
        if (!USERNAME_RE.test(username)) {
          return json({ error: "Username must be letters, numbers, dots, dashes or underscores, optionally with one @ (like name@1234)" }, 400);
        }
        const account = await fetchAccount(accountId);
        if (!account) return json({ error: "Account not found in this gym" }, 404);
        const blocked = await guardCredentialTarget(account);
        if (blocked) return blocked;
        if (await usernameClash(admin, gym.id, username, account.id, null)) {
          return json({ error: "That username is already used in this gym" }, 409);
        }
        await applyUsername(admin, gym, account.user_id, username);
        return json({ ok: true, account_id: account.id, username });
      }

      case "set_must_change": {
        // Force (or un-force) the first-login popup on next app open.
        const accountId = asString(body.account_id);
        if (!accountId) return json({ error: "account_id is required" }, 400);
        if (typeof body.must_change_password !== "boolean") {
          return json({ error: "must_change_password must be true or false" }, 400);
        }
        const account = await fetchAccount(accountId);
        if (!account) return json({ error: "Account not found in this gym" }, 404);
        const blocked = await guardCredentialTarget(account);
        if (blocked) return blocked;
        const flag = body.must_change_password;
        await admin.from("gym_accounts")
          .update({ must_change_password: flag })
          .eq("id", account.id);
        await stampMustChange(admin, account.user_id, flag);
        return json({ ok: true, account_id: account.id, must_change_password: flag });
      }

      case "regenerate_default": {
        // Reset (or create) a member/staff login to the default rule:
        // username name@last4, password name+first4, must change on
        // first login, owner-visible copy stored.
        const memberId = asString(body.member_id);
        const staffId = asString(body.staff_id);
        const accountId = asString(body.account_id);
        let record: Admin = null;
        let recordType: string | null = null;
        let account: Admin = null;
        if (memberId || staffId) {
          recordType = memberId ? "member" : "staff";
          const { data } = await admin
            .from(memberId ? "members" : "staff")
            .select(memberId
              ? "id, name, phone, member_code, user_id, username, gym_id"
              : "id, name, phone, user_id, username, gym_id")
            .eq("id", memberId || staffId)
            .eq("gym_id", gym.id)
            .maybeSingle();
          if (!data) return json({ error: "Record not found in this gym" }, 404);
          record = data;
          if (record.user_id) {
            const { data: acct } = await admin
              .from("gym_accounts")
              .select("id, gym_id, user_id, username, role, is_active, must_change_password")
              .eq("gym_id", gym.id)
              .eq("user_id", record.user_id)
              .maybeSingle();
            account = acct ?? null;
          }
        } else if (accountId) {
          account = await fetchAccount(accountId);
          if (!account) return json({ error: "Account not found in this gym" }, 404);
          for (const [table, type] of [["members", "member"], ["staff", "staff"]] as const) {
            const { data } = await admin
              .from(table)
              .select(table === "members"
                ? "id, name, phone, member_code, user_id, username, gym_id"
                : "id, name, phone, user_id, username, gym_id")
              .eq("gym_id", gym.id)
              .eq("user_id", account.user_id)
              .maybeSingle();
            if (data) { record = data; recordType = type; break; }
          }
          if (!record) {
            return json({ error: "This login is not linked to a member/staff record, so it has no default credentials" }, 400);
          }
        } else {
          return json({ error: "member_id, staff_id or account_id is required" }, 400);
        }
        if (account) {
          const blocked = await guardCredentialTarget(account);
          if (blocked) return blocked;
        }
        if (!callerIsSuper && !callerIsOwner) {
          // Staff renewal path: first login for a member only.
          if (account || recordType !== "member") {
            return json({ error: "Gym owner access required" }, 403);
          }
        }
        const defaults = defaultCredentials(record);
        if (!defaults) {
          return json({ error: "This record needs a name and a valid 10-digit phone number for default credentials" }, 400);
        }
        const taken = await takenUsernames(admin, gym.id);
        if (account) taken.delete(String(account.username).toLowerCase());
        const { username, collision } = resolveUsername(
          defaults.username, taken, record.member_code || "",
        );

        if (!account) {
          // Create the login with the default credentials.
          const email = await uniqueSyntheticEmail(admin, username, gym.gym_code);
          const { data: created, error: createError } = await admin.auth.admin
            .createUser({
              email,
              password: defaults.password,
              email_confirm: true,
              user_metadata: { full_name: record.name, username },
              app_metadata: {
                gym_id: gym.id, gym_code: gym.gym_code,
                role: recordType, username, super_admin: false,
                must_change_password: true,
              },
            });
          if (createError || !created?.user) {
            throw new Error("Could not create the login");
          }
          const userId = created.user.id;
          try {
            const { error: profileError } = await admin.from("profiles").upsert({
              id: userId, email, full_name: record.name, username,
              role: recordType, gym_id: gym.id, profile_completed: true,
            }, { onConflict: "id" });
            if (profileError) throw new Error("Could not create the profile");
            const { data: newAccount, error: accountError } = await admin
              .from("gym_accounts")
              .insert({
                gym_id: gym.id, user_id: userId, username,
                role: recordType, is_active: true,
                must_change_password: true,
              })
              .select("id, gym_id, user_id, username, role, is_active, must_change_password")
              .single();
            if (accountError || !newAccount) {
              throw new Error("Could not create the account");
            }
            const { data: linked, error: linkError } = await admin
              .from(recordType === "member" ? "members" : "staff")
              .update({ user_id: userId, username })
              .eq("id", record.id).eq("gym_id", gym.id)
              .is("user_id", null)
              .select("id").maybeSingle();
            if (linkError || !linked) {
              throw new Error("Could not link the record; account rolled back");
            }
            await storePasswordCopy(admin, newAccount, defaults.password, "owner_set");
            return json({
              ok: true, created: true, collision,
              account_id: newAccount.id, username,
              must_change_password: true,
            }, 201);
          } catch (err) {
            await admin.auth.admin.deleteUser(userId).catch(() => {});
            throw err;
          }
        }

        // Existing login: username + password back to the default.
        // Password update revokes the holder's sessions.
        await applyUsername(admin, gym, account.user_id, username, {
          must_change_password: true,
        });
        const { data: targetData } = await admin.auth.admin
          .getUserById(account.user_id);
        const { error: pwError } = await admin.auth.admin.updateUserById(
          account.user_id,
          {
            password: defaults.password,
            app_metadata: {
              ...(targetData?.user?.app_metadata ?? {}),
              username,
              must_change_password: true,
            },
          },
        );
        if (pwError) throw new Error("Could not regenerate the password");
        await admin.from("gym_accounts")
          .update({ must_change_password: true })
          .eq("id", account.id);
        await storePasswordCopy(admin, account, defaults.password, "owner_reset");
        return json({
          ok: true, created: false, collision,
          account_id: account.id, username,
          must_change_password: true,
        });
      }

      case "bulk_member_logins": {
        // Idempotent + resumable: each call creates logins for the
        // next chunk of LIVE/ACTIVE members (status Active, not
        // deleted/blocked) who have none and a valid 10-digit phone,
        // using the default rule. Expired members are NOT bulk-created:
        // they get a default login automatically on renewal, or the
        // owner creates one manually anytime. Already-linked members
        // are skipped, invalid phones counted and skipped, username
        // collisions append member-code digits. Call until
        // remaining_eligible is 0. Passwords are never returned/logged.
        const limit = Math.max(1, Math.min(60,
          Number(body.limit) || 40));
        const members = await pageAll(() =>
          admin.from("members")
            .select("id, name, phone, member_code, user_id, status, deleted_at, is_blocked, created_at")
            .eq("gym_id", gym.id)
            .order("member_code", { ascending: true, nullsFirst: false })
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
        );
        const liveMembers = members.filter((m: Admin) =>
          m.status === "Active" && !m.deleted_at && !m.is_blocked);
        const unlinked = liveMembers.filter((m: Admin) => !m.user_id);
        const eligible: { record: Admin; defaults: Admin }[] = [];
        let invalidPhone = 0;
        for (const m of unlinked) {
          const defaults = defaultCredentials(m);
          if (defaults) eligible.push({ record: m, defaults });
          else invalidPhone++;
        }
        const chunk = eligible.slice(0, limit);
        const taken = await takenUsernames(admin, gym.id);
        const profiles = await pageAll(() =>
          admin.from("profiles").select("email")
            .order("email", { ascending: true })
        );
        const takenEmails = new Set(
          profiles.map((p: Admin) => String(p.email || "").toLowerCase()),
        );
        // Pre-assign usernames/emails sequentially (deterministic),
        // then create auth users with small concurrency.
        let collisions = 0;
        const jobs = chunk.map(({ record, defaults }) => {
          const resolved = resolveUsername(
            defaults.username, taken, record.member_code || "",
          );
          if (resolved.collision) collisions++;
          taken.add(resolved.username);
          let email = syntheticEmail(resolved.username, gym.gym_code);
          if (takenEmails.has(email.toLowerCase())) {
            const [local, domain] = email.split("@");
            for (let n = 2; takenEmails.has(email.toLowerCase()); n++) {
              email = `${local}-${n}@${domain}`;
            }
          }
          takenEmails.add(email.toLowerCase());
          return { record, defaults, username: resolved.username, email };
        });

        let created = 0;
        const failedCodes: string[] = [];
        const queue = [...jobs];
        const worker = async () => {
          for (;;) {
            const job = queue.shift();
            if (!job) return;
            const { record, defaults, username, email } = job;
            let userId: string | null = null;
            try {
              const { data: createdUser, error: createError } =
                await admin.auth.admin.createUser({
                  email,
                  password: defaults.password,
                  email_confirm: true,
                  user_metadata: { full_name: record.name, username },
                  app_metadata: {
                    gym_id: gym.id, gym_code: gym.gym_code,
                    role: "member", username, super_admin: false,
                    must_change_password: true,
                  },
                });
              if (createError || !createdUser?.user) {
                throw new Error("create failed");
              }
              userId = createdUser.user.id;
              const { error: profileError } = await admin.from("profiles")
                .upsert({
                  id: userId, email, full_name: record.name, username,
                  role: "member", gym_id: gym.id,
                  profile_completed: true,
                }, { onConflict: "id" });
              if (profileError) throw new Error("profile failed");
              const { data: account, error: accountError } = await admin
                .from("gym_accounts")
                .insert({
                  gym_id: gym.id, user_id: userId, username,
                  role: "member", is_active: true,
                  must_change_password: true,
                })
                .select("id, gym_id, user_id")
                .single();
              if (accountError || !account) throw new Error("account failed");
              const { data: linked, error: linkError } = await admin
                .from("members")
                .update({ user_id: userId, username })
                .eq("id", record.id).eq("gym_id", gym.id)
                .is("user_id", null)
                .select("id").maybeSingle();
              if (linkError || !linked) throw new Error("link failed");
              await storePasswordCopy(
                admin, account, defaults.password, "owner_set",
              );
              created++;
            } catch (_err) {
              if (userId) {
                await admin.auth.admin.deleteUser(userId).catch(() => {});
              }
              failedCodes.push(record.member_code || record.id);
            }
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(6, jobs.length) }, () => worker()),
        );
        return json({
          ok: true,
          created,
          collisions,
          failed: failedCodes.length,
          failed_codes: failedCodes,
          skipped_invalid_phone: invalidPhone,
          already_linked: liveMembers.length - unlinked.length,
          skipped_not_active: members.length - liveMembers.length,
          live_members: liveMembers.length,
          remaining_eligible: eligible.length - created,
          total_members: members.length,
        });
      }

      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Request failed";
    return json({ error: message }, 500);
  }
});
