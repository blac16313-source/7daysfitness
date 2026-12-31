// gym-login: username + password + gym code login for the multi-gym app.
//
// POST { gym_id, username, password }
//   gym_id is the gym CODE the user types (e.g. "7daysfitness@863");
//   a gym uuid is also accepted. Legacy aliases ...@683 and ...@783 are
//   normalised to ...@863. Username and gym code are case-insensitive.
//
// A super_admin_accounts username can log into any active gym as
// super_admin; otherwise the username must have an active gym_accounts
// row in that gym (owner/staff/member). The auth user's app_metadata
// {gym_id, gym_code, role, username, super_admin} is stamped BEFORE
// signInWithPassword so the issued JWT already carries the gym context
// that RLS (current_gym_id() / jwt_role()) reads.
//
// Deploy with --no-verify-jwt (callers are not signed in yet).
// All credential failures return the same generic 401.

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

const GENERIC_ERROR = "Invalid gym, username or password";

function escapeIlike(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

// Legacy gym-code aliases: ...@683 and ...@783 mean ...@863.
function normaliseGymCode(raw: string): string {
  return raw.trim().toLowerCase().replace(/@(683|783)$/, "@863");
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  // Service role stays server-side; the anon client only performs the
  // password sign-in that mints the user's own tokens.
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const anon = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: GENERIC_ERROR }, 400);
  }
  const gymInput = typeof body.gym_id === "string" ? body.gym_id.trim() : "";
  const username = typeof body.username === "string"
    ? body.username.trim()
    : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!gymInput || !username || !password) {
    return json({ error: GENERIC_ERROR }, 400);
  }

  try {
    // 1. Gym must exist and be active.
    let gymQuery = admin
      .from("gyms")
      .select("id, name, gym_code, status");
    gymQuery = UUID_RE.test(gymInput)
      ? gymQuery.eq("id", gymInput)
      : gymQuery.ilike("gym_code", escapeIlike(normaliseGymCode(gymInput)));
    const { data: gym } = await gymQuery.maybeSingle();
    if (!gym || gym.status !== "active") {
      return json({ error: GENERIC_ERROR }, 401);
    }

    // 2. Resolve the account: super admin first (any gym), else the
    //    gym-scoped account. Inactive accounts cannot log in.
    let userId: string | null = null;
    let role: string | null = null;
    let storedUsername = username;
    let mustChangePassword = false;
    let isSuperAdmin = false;

    const { data: superAccount } = await admin
      .from("super_admin_accounts")
      .select("user_id, username, is_active, must_change_password")
      .ilike("username", escapeIlike(username))
      .maybeSingle();

    if (superAccount?.is_active) {
      userId = superAccount.user_id;
      role = "super_admin";
      storedUsername = superAccount.username;
      mustChangePassword = !!superAccount.must_change_password;
      isSuperAdmin = true;
    } else {
      const { data: account } = await admin
        .from("gym_accounts")
        .select("user_id, username, role, is_active, must_change_password")
        .eq("gym_id", gym.id)
        .ilike("username", escapeIlike(username))
        .maybeSingle();
      if (
        !account?.is_active ||
        !["owner", "staff", "member"].includes(account.role)
      ) {
        return json({ error: GENERIC_ERROR }, 401);
      }
      userId = account.user_id;
      role = account.role;
      storedUsername = account.username;
      mustChangePassword = !!account.must_change_password;
    }

    // 3. Auth user behind the account (synthetic email lives there).
    const { data: userData, error: userError } = await admin.auth.admin
      .getUserById(userId!);
    const authUser = userData?.user;
    if (userError || !authUser?.email) {
      return json({ error: GENERIC_ERROR }, 401);
    }

    // 4. Stamp gym context into app_metadata BEFORE signing in, so the
    //    JWT issued below already carries gym_id/role for RLS. Values are
    //    derived from the account rows above, never from the request.
    const appMetadata = {
      ...(authUser.app_metadata ?? {}),
      gym_id: gym.id,
      gym_code: gym.gym_code,
      role,
      username: storedUsername,
      super_admin: isSuperAdmin,
      must_change_password: mustChangePassword,
    };
    const { error: metaError } = await admin.auth.admin.updateUserById(
      authUser.id,
      { app_metadata: appMetadata },
    );
    if (metaError) {
      return json({ error: "Login failed, please try again" }, 500);
    }

    // 5. Keep the profile in sync for owner / super admin (staff/member
    //    profiles keep their own completion flow).
    if (role === "owner" || role === "super_admin") {
      const { data: profile } = await admin
        .from("profiles")
        .select("full_name")
        .eq("id", authUser.id)
        .maybeSingle();
      await admin.from("profiles").upsert({
        id: authUser.id,
        email: authUser.email,
        full_name: profile?.full_name ??
          authUser.user_metadata?.full_name ?? storedUsername,
        username: storedUsername,
        role,
        gym_id: gym.id,
        profile_completed: true,
      }, { onConflict: "id" });
    }

    // 6. Password check + token minting.
    const { data: sessionData, error: signInError } = await anon.auth
      .signInWithPassword({ email: authUser.email, password });
    if (signInError || !sessionData.session) {
      return json({ error: GENERIC_ERROR }, 401);
    }
    const session = sessionData.session;

    return json({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      token_type: session.token_type,
      expires_in: session.expires_in,
      expires_at: session.expires_at,
      user: { id: authUser.id, email: authUser.email },
      role,
      username: storedUsername,
      must_change_password: mustChangePassword,
      gym: { id: gym.id, code: gym.gym_code, name: gym.name },
    });
  } catch (_err) {
    return json({ error: "Login failed, please try again" }, 500);
  }
});
