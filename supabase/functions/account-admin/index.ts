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
//   reveal_credentials { member_id } or { account_id }  (owner/super only)
//   list_member_credentials {}                          (owner/super only)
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

const USERNAME_RE = /^[A-Za-z0-9._-]{1,32}(@[A-Za-z0-9._-]{1,31})?$/;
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

async function listAccounts(admin: Admin, gymId: string) {
  const { data: accounts, error } = await admin
    .from("gym_accounts")
    .select(
      "id, gym_id, user_id, username, role, is_active, must_change_password, created_at",
    )
    .eq("gym_id", gymId)
    .order("created_at", { ascending: true });
  if (error) throw new Error("Could not list accounts");
  const rows = accounts ?? [];
  if (rows.length === 0) return [];
  const userIds = rows.map((a: Admin) => a.user_id);

  const [profilesRes, membersRes, staffRes] = await Promise.all([
    admin.from("profiles").select("id, full_name, email").in("id", userIds),
    admin.from("members").select("id, user_id, name")
      .eq("gym_id", gymId).in("user_id", userIds),
    admin.from("staff").select("id, user_id, name")
      .eq("gym_id", gymId).in("user_id", userIds),
  ]);
  const profileById = new Map(
    (profilesRes.data ?? []).map((p: Admin) => [p.id, p]),
  );
  const memberByUser = new Map(
    (membersRes.data ?? []).map((m: Admin) => [m.user_id, m]),
  );
  const staffByUser = new Map(
    (staffRes.data ?? []).map((s: Admin) => [s.user_id, s]),
  );

  return rows.map((a: Admin) => {
    const member = memberByUser.get(a.user_id);
    const staff = staffByUser.get(a.user_id);
    return {
      ...a,
      full_name: profileById.get(a.user_id)?.full_name ?? null,
      email: profileById.get(a.user_id)?.email ?? null,
      record: member
        ? { type: "member", id: member.id, name: member.name }
        : staff
        ? { type: "staff", id: staff.id, name: staff.name }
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
    if (!callerIsSuper && !callerIsOwner) {
      return json({ error: "Gym owner access required" }, 403);
    }

    const { data: gym } = await admin
      .from("gyms")
      .select("id, name, gym_code, status")
      .eq("id", gymId)
      .maybeSingle();
    if (!gym) return json({ error: "Gym not found" }, 404);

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
            profile_completed: role === "owner",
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
        // A gym owner must not reset/deactivate a super admin's login.
        if (!callerIsSuper) {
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
          const { error } = await admin.auth.admin.updateUserById(
            account.user_id,
            { password },
          );
          if (error) throw new Error("Could not reset the password");
          await admin.from("gym_accounts")
            .update({ must_change_password: true })
            .eq("id", account.id);
          // Keep an owner-visible copy of the password just set. If this
          // throws, the password WAS reset; retrying the reset re-stores.
          await storePasswordCopy(admin, account, password, "owner_reset");
          return json({
            ok: true,
            account_id: account.id,
            must_change_password: true,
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
        const accountId = asString(body.account_id);
        if (!memberId && !accountId) {
          return json({ error: "member_id or account_id is required" }, 400);
        }

        let member: Admin = null;
        let account: Admin = null;
        if (memberId) {
          const { data } = await admin
            .from("members")
            .select("id, user_id, username, gym_id")
            .eq("id", memberId)
            .eq("gym_id", gym.id)
            .maybeSingle();
          if (!data) {
            return json({ error: "Member not found in this gym" }, 404);
          }
          member = data;
          if (member.user_id) {
            const { data: acct } = await admin
              .from("gym_accounts")
              .select("id, gym_id, user_id, username, role, is_active")
              .eq("gym_id", gym.id)
              .eq("user_id", member.user_id)
              .maybeSingle();
            account = acct ?? null;
          }
        } else {
          const { data } = await admin
            .from("gym_accounts")
            .select("id, gym_id, user_id, username, role, is_active")
            .eq("id", accountId)
            .eq("gym_id", gym.id)
            .maybeSingle();
          if (!data) {
            return json({ error: "Account not found in this gym" }, 404);
          }
          account = data;
        }

        if (!account) {
          return json({
            member_id: member?.id ?? null,
            account_id: null,
            username: member?.username ?? null,
            has_login: false,
            password: null,
            password_state: "no_login" as PasswordState,
          });
        }
        // A gym owner must not reveal a super admin's password, nor
        // another owner's; super admin may reveal any gym account.
        if (!callerIsSuper) {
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
              error: "Owner passwords can only be revealed by a super admin",
            }, 403);
          }
        }

        const { data: cred } = await admin
          .from("account_credentials")
          .select("password_copy, source, updated_at")
          .eq("account_id", account.id)
          .maybeSingle();
        const state = passwordState(true, cred ?? null);
        return json({
          member_id: member?.id ?? null,
          account_id: account.id,
          username: account.username,
          role: account.role,
          is_active: account.is_active,
          has_login: true,
          password: state === "visible" ? cred.password_copy : null,
          password_state: state,
          source: cred?.source ?? null,
          updated_at: cred?.updated_at ?? null,
        });
      }

      case "list_member_credentials": {
        // Per-member login/password state for card rendering.
        // Owner/super only (gate above). NEVER includes passwords.
        const { data: members, error: membersError } = await admin
          .from("members")
          .select("id, user_id, username")
          .eq("gym_id", gym.id)
          .order("created_at", { ascending: true });
        if (membersError) throw new Error("Could not list members");
        const rows = members ?? [];
        const userIds = rows.map((m: Admin) => m.user_id).filter(Boolean);

        const accountByUser = new Map<string, Admin>();
        const credByAccount = new Map<string, Admin>();
        if (userIds.length > 0) {
          const { data: accounts } = await admin
            .from("gym_accounts")
            .select("id, user_id, username, role, is_active")
            .eq("gym_id", gym.id)
            .in("user_id", userIds);
          for (const a of accounts ?? []) accountByUser.set(a.user_id, a);
          const accountIds = (accounts ?? []).map((a: Admin) => a.id);
          if (accountIds.length > 0) {
            const { data: creds } = await admin
              .from("account_credentials")
              .select("account_id, password_copy, source")
              .in("account_id", accountIds);
            for (const c of creds ?? []) credByAccount.set(c.account_id, c);
          }
        }

        return json({
          credentials: rows.map((m: Admin) => {
            const account = m.user_id ? accountByUser.get(m.user_id) : null;
            const cred = account ? credByAccount.get(account.id) : null;
            return {
              member_id: m.id,
              account_id: account?.id ?? null,
              username: account?.username ?? m.username ?? null,
              has_login: !!account,
              is_active: account?.is_active ?? null,
              password_state: passwordState(!!account, cred ?? null),
            };
          }),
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
