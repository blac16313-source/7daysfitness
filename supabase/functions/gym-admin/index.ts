// gym-admin: super-admin only gym management.
//
// POST { action, ... } with Authorization: Bearer <user JWT>.
// The JWT is verified server-side and the caller must have an ACTIVE
// super_admin_accounts row; app_metadata alone is never trusted.
//
// Actions:
//   list_gyms     {}                                            -> gyms + member/owner counts
//   create_gym    { name, gym_code, owner:{username,password,full_name} }
//   update_gym    { gym_id, name?, gym_code?, status? }
//   create_owner  { gym_id, username, password, full_name }
//   reset_password{ user_id, password }        (super admin only)
//   list_accounts { gym_id }
//   switch_gym    { gym_id }  -> stamps app_metadata; frontend must then
//                                call supabase.auth.refreshSession()
//
// Passwords are never returned. New accounts get must_change_password.
//
// Owner-visible password copies: when a password is SET here
// (create_gym/create_owner -> source 'owner_set', reset_password ->
// 'owner_reset') a copy is kept in public.account_credentials
// (service-role only: RLS on, no policies, no client grants) so the
// gym owner can view it via account-admin reveal_credentials. When the
// user changes their own password, account-admin clears the copy.
// Super-admin accounts have no gym_accounts row, so a super admin's
// password is never copied. Passwords are never logged.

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
const GYM_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9@._-]{1,63}$/;
const GYM_STATUSES = ["active", "suspended", "pending"];

// Synthetic login email: <username>@<gym_code sanitised>.local
// e.g. owner + 7daysfitness@863 -> owner@7daysfitness.863.local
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

async function usernameTakenInGym(
  admin: Admin,
  gymId: string,
  username: string,
): Promise<boolean> {
  const { data } = await admin
    .from("gym_accounts")
    .select("id")
    .eq("gym_id", gymId)
    .ilike("username", escapeIlike(username))
    .maybeSingle();
  return !!data;
}

async function isSuperAdminUsername(
  admin: Admin,
  username: string,
): Promise<boolean> {
  // gym-login resolves super-admin usernames first, so a gym account with
  // the same username could never log in as itself. Refuse to create one.
  const { data } = await admin
    .from("super_admin_accounts")
    .select("id")
    .ilike("username", escapeIlike(username))
    .maybeSingle();
  return !!data;
}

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

// Creates auth user + profile + gym_account for an owner. Caller has
// already validated inputs and username availability. Throws on failure
// after best-effort cleanup of anything it created.
async function createOwnerAccount(
  admin: Admin,
  gym: { id: string; gym_code: string },
  username: string,
  password: string,
  fullName: string,
): Promise<{ user_id: string; account_id: string }> {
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
        role: "owner",
        username,
        super_admin: false,
      },
    });
  if (createError || !created?.user) {
    throw new Error("Could not create the owner login");
  }
  const userId = created.user.id;
  try {
    const { error: profileError } = await admin.from("profiles").upsert({
      id: userId,
      email,
      full_name: fullName,
      username,
      role: "owner",
      gym_id: gym.id,
      profile_completed: true,
    }, { onConflict: "id" });
    if (profileError) throw new Error("Could not create the owner profile");

    const { data: account, error: accountError } = await admin
      .from("gym_accounts")
      .insert({
        gym_id: gym.id,
        user_id: userId,
        username,
        role: "owner",
        is_active: true,
        must_change_password: true,
      })
      .select("id")
      .single();
    if (accountError || !account) {
      throw new Error("Could not create the owner account");
    }
    // Keep an owner-visible copy of the password just set.
    await storePasswordCopy(
      admin,
      { id: account.id, gym_id: gym.id, user_id: userId },
      password,
      "owner_set",
    );
    return { user_id: userId, account_id: account.id };
  } catch (err) {
    await admin.auth.admin.deleteUser(userId).catch(() => {});
    throw err;
  }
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
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "Server is not configured" }, 500);
  }
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Verify the caller's JWT, then require an active super-admin row.
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Not signed in" }, 401);
  const { data: callerData, error: callerError } = await admin.auth.getUser(
    token,
  );
  const caller = callerData?.user;
  if (callerError || !caller) return json({ error: "Not signed in" }, 401);

  const { data: superAccount } = await admin
    .from("super_admin_accounts")
    .select("id, username, is_active")
    .eq("user_id", caller.id)
    .eq("is_active", true)
    .maybeSingle();
  if (!superAccount) {
    return json({ error: "Super admin access required" }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const action = asString(body.action);

  try {
    switch (action) {
      case "list_gyms": {
        const { data: gyms, error } = await admin
          .from("gyms")
          .select("id, name, gym_code, status, created_at")
          .order("created_at", { ascending: true });
        if (error) throw new Error("Could not list gyms");
        const withCounts = await Promise.all(
          (gyms ?? []).map(async (gym: Admin) => {
            const [members, owners, accounts] = await Promise.all([
              admin.from("members").select("id", { count: "exact", head: true })
                .eq("gym_id", gym.id),
              admin.from("gym_accounts")
                .select("id", { count: "exact", head: true })
                .eq("gym_id", gym.id).eq("role", "owner").eq("is_active", true),
              admin.from("gym_accounts")
                .select("id", { count: "exact", head: true })
                .eq("gym_id", gym.id),
            ]);
            return {
              ...gym,
              member_count: members.count ?? 0,
              owner_count: owners.count ?? 0,
              account_count: accounts.count ?? 0,
            };
          }),
        );
        return json({ gyms: withCounts });
      }

      case "create_gym": {
        const name = asString(body.name);
        const gymCode = asString(body.gym_code);
        const owner = (body.owner ?? {}) as Record<string, unknown>;
        const ownerUsername = asString(owner.username);
        const ownerPassword = typeof owner.password === "string"
          ? owner.password
          : "";
        const ownerName = asString(owner.full_name) || ownerUsername;
        if (!name || !GYM_CODE_RE.test(gymCode)) {
          return json({ error: "A gym name and valid gym code are required" }, 400);
        }
        if (!USERNAME_RE.test(ownerUsername)) {
          return json({ error: "Owner username must be letters, numbers, dots, dashes or underscores, optionally with one @ (like name@owner1)" }, 400);
        }
        if (ownerPassword.length < 8) {
          return json({ error: "Owner password must be at least 8 characters" }, 400);
        }
        const { data: existingGym } = await admin
          .from("gyms")
          .select("id")
          .ilike("gym_code", escapeIlike(gymCode))
          .maybeSingle();
        if (existingGym) {
          return json({ error: "That gym code is already in use" }, 409);
        }
        if (await isSuperAdminUsername(admin, ownerUsername)) {
          return json({ error: "That username is reserved" }, 409);
        }

        const { data: gym, error: gymError } = await admin
          .from("gyms")
          .insert({ name, gym_code: gymCode, status: "active" })
          .select("id, name, gym_code, status, created_at")
          .single();
        if (gymError || !gym) throw new Error("Could not create the gym");

        try {
          // One settings row per gym; non-fatal if the table shape differs,
          // but surfaced as a warning instead of silently skipped.
          const warnings: string[] = [];
          const { error: settingsError } = await admin.from("settings")
            .insert({ gym_id: gym.id, gym_name: name });
          if (settingsError) {
            warnings.push("Gym created but its settings row could not be created");
          }
          const ownerAccount = await createOwnerAccount(
            admin,
            gym,
            ownerUsername,
            ownerPassword,
            ownerName,
          );
          return json({
            gym,
            owner: {
              user_id: ownerAccount.user_id,
              account_id: ownerAccount.account_id,
              username: ownerUsername,
              role: "owner",
              must_change_password: true,
            },
            ...(warnings.length ? { warnings } : {}),
          }, 201);
        } catch (err) {
          // Roll the gym back so a half-created tenant is never left behind.
          await admin.from("settings").delete().eq("gym_id", gym.id)
            .then(() => {}, () => {});
          await admin.from("gyms").delete().eq("id", gym.id)
            .then(() => {}, () => {});
          throw err;
        }
      }

      case "update_gym": {
        const gymId = asString(body.gym_id);
        if (!gymId) return json({ error: "gym_id is required" }, 400);
        const patch: Record<string, unknown> = {};
        if (body.name !== undefined) {
          const name = asString(body.name);
          if (!name) return json({ error: "Gym name cannot be empty" }, 400);
          patch.name = name;
        }
        if (body.gym_code !== undefined) {
          const gymCode = asString(body.gym_code);
          if (!GYM_CODE_RE.test(gymCode)) {
            return json({ error: "Invalid gym code" }, 400);
          }
          const { data: clash } = await admin
            .from("gyms")
            .select("id")
            .ilike("gym_code", escapeIlike(gymCode))
            .neq("id", gymId)
            .maybeSingle();
          if (clash) {
            return json({ error: "That gym code is already in use" }, 409);
          }
          patch.gym_code = gymCode;
        }
        if (body.status !== undefined) {
          const status = asString(body.status);
          if (!GYM_STATUSES.includes(status)) {
            return json({
              error: `Status must be one of: ${GYM_STATUSES.join(", ")}`,
            }, 400);
          }
          patch.status = status;
        }
        if (Object.keys(patch).length === 0) {
          return json({ error: "Nothing to update" }, 400);
        }
        patch.updated_at = new Date().toISOString();
        const { data: gym, error } = await admin
          .from("gyms")
          .update(patch)
          .eq("id", gymId)
          .select("id, name, gym_code, status, created_at")
          .maybeSingle();
        if (error) throw new Error("Could not update the gym");
        if (!gym) return json({ error: "Gym not found" }, 404);
        return json({ gym });
      }

      case "create_owner": {
        const gymId = asString(body.gym_id);
        const username = asString(body.username);
        const password = typeof body.password === "string" ? body.password : "";
        const fullName = asString(body.full_name) || username;
        if (!gymId) return json({ error: "gym_id is required" }, 400);
        if (!USERNAME_RE.test(username)) {
          return json({ error: "Username must be letters, numbers, dots, dashes or underscores, optionally with one @ (like name@owner1)" }, 400);
        }
        if (password.length < 8) {
          return json({ error: "Password must be at least 8 characters" }, 400);
        }
        const { data: gym } = await admin
          .from("gyms")
          .select("id, name, gym_code, status")
          .eq("id", gymId)
          .maybeSingle();
        if (!gym) return json({ error: "Gym not found" }, 404);
        if (await usernameTakenInGym(admin, gym.id, username)) {
          return json({ error: "That username is already used in this gym" }, 409);
        }
        if (await isSuperAdminUsername(admin, username)) {
          return json({ error: "That username is reserved" }, 409);
        }
        const ownerAccount = await createOwnerAccount(
          admin,
          gym,
          username,
          password,
          fullName,
        );
        return json({
          owner: {
            user_id: ownerAccount.user_id,
            account_id: ownerAccount.account_id,
            username,
            role: "owner",
            gym_id: gym.id,
            must_change_password: true,
          },
        }, 201);
      }

      case "reset_password": {
        const userId = asString(body.user_id);
        const password = typeof body.password === "string" ? body.password : "";
        if (!userId) return json({ error: "user_id is required" }, 400);
        if (password.length < 8) {
          return json({ error: "Password must be at least 8 characters" }, 400);
        }
        const { data: targetData, error: targetError } = await admin.auth
          .admin.getUserById(userId);
        if (targetError || !targetData?.user) {
          return json({ error: "User not found" }, 404);
        }
        const { error } = await admin.auth.admin.updateUserById(userId, {
          password,
        });
        if (error) throw new Error("Could not reset the password");
        // Force a change at next login wherever this user has an account.
        await admin.from("gym_accounts")
          .update({ must_change_password: true })
          .eq("user_id", userId);
        await admin.from("super_admin_accounts")
          .update({ must_change_password: true })
          .eq("user_id", userId);
        // Keep an owner-visible copy for each gym account this user
        // holds (none for a pure super admin, by design). If this
        // throws, the password WAS reset; retrying re-stores the copy.
        const { data: userAccounts } = await admin
          .from("gym_accounts")
          .select("id, gym_id, user_id")
          .eq("user_id", userId);
        for (const acct of userAccounts ?? []) {
          await storePasswordCopy(admin, acct, password, "owner_reset");
        }
        return json({ ok: true, user_id: userId, must_change_password: true });
      }

      case "list_accounts": {
        const gymId = asString(body.gym_id);
        if (!gymId) return json({ error: "gym_id is required" }, 400);
        const { data: gym } = await admin
          .from("gyms").select("id").eq("id", gymId).maybeSingle();
        if (!gym) return json({ error: "Gym not found" }, 404);
        return json({ accounts: await listAccounts(admin, gymId) });
      }

      case "switch_gym": {
        const gymId = asString(body.gym_id);
        if (!gymId) return json({ error: "gym_id is required" }, 400);
        const { data: gym } = await admin
          .from("gyms")
          .select("id, name, gym_code, status")
          .eq("id", gymId)
          .maybeSingle();
        if (!gym) return json({ error: "Gym not found" }, 404);
        const { error } = await admin.auth.admin.updateUserById(caller.id, {
          app_metadata: {
            ...(caller.app_metadata ?? {}),
            gym_id: gym.id,
            gym_code: gym.gym_code,
            role: "super_admin",
            username: superAccount.username,
            super_admin: true,
          },
        });
        if (error) throw new Error("Could not switch gym");
        await admin.from("profiles").upsert({
          id: caller.id,
          email: caller.email,
          username: superAccount.username,
          role: "super_admin",
          gym_id: gym.id,
          profile_completed: true,
        }, { onConflict: "id" });
        // The current JWT still carries the old gym; the frontend must
        // refresh the session to pick up the new app_metadata.
        return json({
          ok: true,
          role: "super_admin",
          username: superAccount.username,
          gym: { id: gym.id, code: gym.gym_code, name: gym.name, status: gym.status },
          next: "refresh_session",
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
