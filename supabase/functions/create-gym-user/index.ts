// Owner-only account creation for 7DaysFitness.
// Deploy: supabase functions deploy create-gym-user
// SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.
// The service-role key never reaches the browser.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function cleanUsername(v: unknown) {
  return String(v ?? "").trim().toLowerCase().replace(/\s+/g, "");
}
function usernameToEmail(v: unknown) {
  const u = cleanUsername(v);
  if (!u) return "";
  if (!u.includes("@")) return `${u}@7daysfitness.local`;
  if (u.endsWith("@7daysfitness")) return `${u}.local`;
  return u;
}
function displayUsername(v: unknown) {
  const u = cleanUsername(v);
  return u.endsWith("@7daysfitness.local") ? u.slice(0, -6) : u;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const callerClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user: caller }, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !caller) return json({ error: "Sign in as owner first." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: profile } = await admin.from("profiles").select("role").eq("id", caller.id).maybeSingle();
    if (profile?.role !== "owner") return json({ error: "Only the gym owner can create or reset logins." }, 403);

    const body = await req.json();
    const kind = body.kind === "staff" ? "staff" : "member";
    const username = displayUsername(body.username);
    const email = usernameToEmail(body.username);
    const password = String(body.password ?? "");
    if (!username || !email.includes("@")) return json({ error: "Enter a username like z@7daysfitness." }, 400);
    if (password.length < 8) return json({ error: "Password must be at least 8 characters." }, 400);
    if (!String(body.name ?? "").trim() || !String(body.phone ?? "").trim()) {
      return json({ error: "Name and mobile number are required." }, 400);
    }

    const table = kind === "staff" ? "staff" : "members";
    let record: Record<string, unknown> | null = null;
    if (body.record_id) {
      const { data } = await admin.from(table).select("*").eq("id", body.record_id).maybeSingle();
      record = data;
    }

    let userId = (record?.user_id as string | null) ?? null;
    if (body.action === "reset_password" && userId) {
      const { error } = await admin.auth.admin.updateUserById(userId, { password, email_confirm: true });
      if (error) throw error;
    } else if (!userId) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: body.name, username, role: kind },
      });
      if (error) throw error;
      userId = data.user.id;
    } else {
      const { error } = await admin.auth.admin.updateUserById(userId, { password, email_confirm: true });
      if (error) throw error;
    }

    await admin.from("profiles").upsert({
      id: userId, email, username, full_name: body.name, phone: body.phone, role: kind,
    }, { onConflict: "id" });

    const patch: Record<string, unknown> = {
      name: body.name, phone: body.phone, username, email, user_id: userId, status: "Active",
    };
    if (kind === "staff") {
      patch.role = body.staff_role || "Front Desk";
      patch.salary = body.salary ?? null;
      patch.permissions = body.permissions ?? {};
      patch.is_trainer = patch.role === "Trainer";
    }
    let saved;
    if (record?.id) {
      const { data, error } = await admin.from(table).update(patch).eq("id", record.id).select().single();
      if (error) throw error;
      saved = data;
    } else {
      if (kind === "member") {
        patch.join_date = new Date().toISOString().slice(0, 10);
        patch.start_date = patch.join_date;
      }
      const { data, error } = await admin.from(table).insert(patch).select().single();
      if (error) throw error;
      saved = data;
    }
    return json({ ok: true, username, email, role: kind, record: saved });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});
