// 7DaysFitness secure phone + 4-digit PIN authentication and owner/staff PIN issuance.
// Deploy with verify_jwt=false: login is public, while issue_pin verifies the caller's JWT and role.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const normalizePhone = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "").replace(/^0(?=\d{10}$)/, "");
const loginEmail = (phone: string) => `${phone}@7daysfitness.local`;
const loginUsername = (phone: string) => `${phone}@7daysfitness`;
const bytesToHex = (v: Uint8Array) => [...v].map(x => x.toString(16).padStart(2, "0")).join("");
const hexToBytes = (v: string) => new Uint8Array((v.match(/.{1,2}/g) ?? []).map(x => parseInt(x, 16)));
const randomHex = (size: number) => { const b = new Uint8Array(size); crypto.getRandomValues(b); return bytesToHex(b); };
const randomPin = () => { const b = new Uint32Array(1); crypto.getRandomValues(b); return String(b[0] % 10000).padStart(4, "0"); };
const randomPassword = () => randomHex(32);

async function pinHash(pin: string, salt: string, pepper: string) {
  const material = new TextEncoder().encode(`${pin}:${pepper}`);
  const key = await crypto.subtle.importKey("raw", material, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt: hexToBytes(salt), iterations: 180000, hash: "SHA-256",
  }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    if (!url || !serviceKey || !anonKey) return json({ error: "Authentication service is not configured." }, 503);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();

    if (body.action === "login") {
      const phone = normalizePhone(body.phone), pin = String(body.pin ?? "");
      if (!/^\d{10}$/.test(phone) || !/^\d{4}$/.test(pin)) return json({ error: "Enter a valid 10-digit phone number and 4-digit PIN." }, 400);
      const { data: credential, error: lookupError } = await admin.from("gym_pin_credentials")
        .select("user_id,phone,pin_hash,pin_salt,failed_attempts,locked_until").eq("phone", phone).maybeSingle();
      if (lookupError) throw lookupError;
      if (!credential) return json({ error: "Phone number or PIN is incorrect." }, 401);
      if (credential.locked_until && new Date(credential.locked_until).getTime() > Date.now())
        return json({ error: "Too many incorrect attempts. Please try again after the temporary lock expires." }, 429);

      const candidate = await pinHash(pin, credential.pin_salt, serviceKey);
      if (!safeEqual(candidate, credential.pin_hash)) {
        const failed = Number(credential.failed_attempts || 0) + 1;
        const lockedUntil = failed >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
        await admin.from("gym_pin_credentials").update({
          failed_attempts: lockedUntil ? 0 : failed, locked_until: lockedUntil, updated_at: new Date().toISOString(),
        }).eq("phone", phone);
        return json({ error: lockedUntil ? "Too many incorrect attempts. Login is locked for 15 minutes." : "Phone number or PIN is incorrect." }, 401);
      }

      const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(credential.user_id);
      if (authUserError || !authUser.user) return json({ error: "This login is inactive. Please contact the gym owner." }, 403);
      const { data: profile } = await admin.from("profiles").select("role").eq("id", credential.user_id).maybeSingle();
      if (profile?.role === "staff") {
        const { data: staff } = await admin.from("staff").select("id,status").eq("user_id", credential.user_id).maybeSingle();
        if (!staff || staff.status !== "Active") return json({ error: "This staff login is inactive. Contact the gym owner." }, 403);
      } else if (profile?.role === "member") {
        const { data: member } = await admin.from("members").select("id").eq("user_id", credential.user_id).maybeSingle();
        if (!member) return json({ error: "This member login is no longer linked. Contact the front desk." }, 403);
      } else {
        return json({ error: "This account must use the owner sign-in method." }, 403);
      }
      const { data: link, error: linkError } = await admin.auth.admin.generateLink({
        type: "magiclink", email: authUser.user.email!,
      });
      if (linkError) throw linkError;
      const tokenHash = link.properties?.hashed_token;
      if (!tokenHash) throw new Error("Could not create a secure login session.");
      await admin.from("gym_pin_credentials").update({
        failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
      }).eq("phone", phone);
      return json({ ok: true, token_hash: tokenHash, verification_type: "magiclink" });
    }

    if (body.action === "change_pin") {
      const pinAuthHeader = req.headers.get("Authorization") ?? "";
      const pinCallerClient = createClient(url, anonKey, { global: { headers: { Authorization: pinAuthHeader } }, auth: { persistSession: false } });
      const { data: { user: pinCaller }, error: pinCallerError } = await pinCallerClient.auth.getUser();
      if (pinCallerError || !pinCaller) return json({ error: "Sign in before changing your PIN." }, 401);
      const { data: pinProfile } = await admin.from("profiles").select("role").eq("id", pinCaller.id).maybeSingle();
      if (!pinProfile || !["staff", "member"].includes(pinProfile.role)) return json({ error: "Only staff and member accounts use a PIN." }, 403);
      if (pinProfile.role === "staff") {
        const { data: staff } = await admin.from("staff").select("status").eq("user_id", pinCaller.id).maybeSingle();
        if (!staff || staff.status !== "Active") return json({ error: "This staff account is inactive." }, 403);
      } else {
        const { data: member } = await admin.from("members").select("id").eq("user_id", pinCaller.id).maybeSingle();
        if (!member) return json({ error: "No active member login is linked to this account." }, 403);
      }
      const oldPin = String(body.old_pin ?? ""), newPin = String(body.new_pin ?? "");
      if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin)) return json({ error: "Enter your current PIN and a new 4-digit PIN." }, 400);
      if (oldPin === newPin) return json({ error: "Choose a different PIN." }, 400);
      const { data: credential, error: credentialError } = await admin.from("gym_pin_credentials")
        .select("phone,pin_hash,pin_salt,failed_attempts,locked_until").eq("user_id", pinCaller.id).maybeSingle();
      if (credentialError) throw credentialError;
      if (!credential) return json({ error: "No PIN is set for this account. Contact the front desk." }, 404);
      if (credential.locked_until && new Date(credential.locked_until).getTime() > Date.now())
        return json({ error: "PIN changes are locked temporarily after failed attempts." }, 429);
      const candidate = await pinHash(oldPin, credential.pin_salt, serviceKey);
      if (!safeEqual(candidate, credential.pin_hash)) {
        const failed = Number(credential.failed_attempts || 0) + 1;
        const lockedUntil = failed >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
        await admin.from("gym_pin_credentials").update({
          failed_attempts: lockedUntil ? 0 : failed, locked_until: lockedUntil, updated_at: new Date().toISOString(),
        }).eq("user_id", pinCaller.id);
        return json({ error: lockedUntil ? "Too many incorrect attempts. PIN changes are locked for 15 minutes." : "Current PIN is incorrect." }, 401);
      }
      const salt = randomHex(16), hash = await pinHash(newPin, salt, serviceKey);
      const { error: updatePinError } = await admin.from("gym_pin_credentials").update({
        pin_hash: hash, pin_salt: salt, failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
      }).eq("user_id", pinCaller.id);
      if (updatePinError) throw updatePinError;
      return json({ ok: true, message: "Your login PIN has been changed." });
    }

    if (body.action !== "issue_pin") return json({ error: "Unknown action." }, 400);
    const authHeader = req.headers.get("Authorization") ?? "";
    const callerClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
    const { data: { user: caller }, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !caller) return json({ error: "Sign in before issuing a PIN." }, 401);
    const { data: callerProfile, error: profileError } = await admin.from("profiles").select("role").eq("id", caller.id).maybeSingle();
    if (profileError || !callerProfile) return json({ error: "Account profile not found." }, 403);

    const kind = body.kind === "staff" ? "staff" : "member";
    if (kind === "staff" && callerProfile.role !== "owner") return json({ error: "Only the owner can create staff logins." }, 403);
    if (kind === "member" && callerProfile.role !== "owner") {
      if (callerProfile.role !== "staff") return json({ error: "Only authorised staff can issue member PINs." }, 403);
      const { data: staff } = await admin.from("staff").select("permissions").eq("user_id", caller.id).maybeSingle();
      const p = staff?.permissions ?? {};
      if (p.can_manage_members !== true && p.members !== true) return json({ error: "Member-management permission is required to issue PINs." }, 403);
    }

    const phone = normalizePhone(body.phone), name = String(body.name ?? "").trim();
    if (!/^\d{10}$/.test(phone) || !name) return json({ error: "A name and valid 10-digit phone number are required." }, 400);
    const table = kind === "staff" ? "staff" : "members";
    let record: Record<string, any> | null = null;
    if (body.record_id) {
      const { data, error } = await admin.from(table).select("*").eq("id", body.record_id).maybeSingle();
      if (error) throw error;
      record = data;
      if (!record) return json({ error: "The selected gym record could not be found." }, 404);
    } else if (kind === "staff") {
      const [memberMatches, staffMatches] = await Promise.all([
        admin.from("members").select("id").eq("phone", phone),
        admin.from("staff").select("id").eq("phone", phone),
      ]);
      if (memberMatches.error) throw memberMatches.error;
      if (staffMatches.error) throw staffMatches.error;
      if ((memberMatches.data ?? []).length || (staffMatches.data ?? []).length)
        return json({ error: "This mobile number is already attached to a gym record. Open that record and issue its PIN instead." }, 409);
      const { data, error } = await admin.from("staff").insert({
        name, phone, username: loginUsername(phone), email: loginEmail(phone),
        role: String(body.staff_role || "Front Desk"), salary: body.salary ?? null,
        permissions: body.permissions ?? {}, status: "Active",
      }).select("*").single();
      if (error) throw error;
      record = data;
    } else {
      const { data, error } = await admin.from("members").select("*").eq("phone", phone).maybeSingle();
      if (error) throw error;
      record = data;
      if (!record) return json({ error: "Create the member record first, then issue their PIN from the member directory." }, 404);
    }

    const existingUserId = String(record.user_id ?? "");
    const email = loginEmail(phone);
    const username = loginUsername(phone);
    const { data: existingCredential, error: credentialError } = await admin.from("gym_pin_credentials")
      .select("user_id").eq("phone", phone).maybeSingle();
    if (credentialError) throw credentialError;
    if (existingCredential?.user_id && existingUserId && existingCredential.user_id !== existingUserId)
      return json({ error: "This phone number is already linked to another gym login." }, 409);
    const linkedUserId = existingUserId || existingCredential?.user_id || "";
    if (linkedUserId) {
      const { data: linkedProfile } = await admin.from("profiles").select("role").eq("id", linkedUserId).maybeSingle();
      if (linkedProfile && linkedProfile.role !== kind) return json({ error: "This phone login is already assigned to a different gym role. Ask the owner to resolve the account first." }, 409);
    }

    const [sameMembers, sameStaff] = await Promise.all([
      admin.from("members").select("id,user_id").eq("phone", phone),
      admin.from("staff").select("id,user_id").eq("phone", phone),
    ]);
    if (sameMembers.error) throw sameMembers.error;
    if (sameStaff.error) throw sameStaff.error;
    const duplicateMember = (sameMembers.data ?? []).some((x: { id: string; user_id: string | null }) => !(kind === "member" && x.id === record!.id) && (!existingUserId || x.user_id !== existingUserId));
    const duplicateStaff = (sameStaff.data ?? []).some((x: { id: string; user_id: string | null }) => !(kind === "staff" && x.id === record!.id) && (!existingUserId || x.user_id !== existingUserId));
    if (duplicateMember || duplicateStaff) return json({ error: "This mobile number is already attached to another gym record. Resolve the duplicate before issuing a login." }, 409);

    const { error: prelinkError } = await admin.from(table).update({ phone, username }).eq("id", record.id);
    if (prelinkError) throw prelinkError;

    let userId = linkedUserId;
    if (!userId) {
      const { data: created, error } = await admin.auth.admin.createUser({
        email, password: randomPassword(), email_confirm: true,
        user_metadata: { full_name: name, phone, role: kind },
      });
      if (error) {
        const { data: listed, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        if (listError) throw error;
        const match = listed.users.find((u) => (u.email ?? "").toLowerCase() === email.toLowerCase());
        if (!match) throw error;
        userId = match.id;
      } else userId = created.user.id;
    }

    const pin = randomPin(), salt = randomHex(16), hash = await pinHash(pin, salt, serviceKey);
    const profilePayload = {
      id: userId, email, phone, full_name: name, role: kind, profile_completed: true,
    };
    const { error: upsertProfileError } = await admin.from("profiles").upsert(profilePayload, { onConflict: "id" });
    if (upsertProfileError) throw upsertProfileError;

    const patch: Record<string, unknown> = { name, phone, username, user_id: userId, status: "Active" };
    if (kind === "staff") {
      patch.role = String(body.staff_role || record.role || "Front Desk");
      patch.joining_date = record.joining_date || new Date().toISOString().slice(0, 10);
      patch.salary = body.salary === undefined ? record.salary : (body.salary === "" ? null : Number(body.salary));
      patch.permissions = body.permissions ?? record.permissions ?? {};
      patch.is_trainer = patch.role === "Trainer";
    }
    const { error: saveRecordError } = await admin.from(table).update(patch).eq("id", record.id);
    if (saveRecordError) throw saveRecordError;
    const { error: savePinError } = await admin.from("gym_pin_credentials").upsert({
      user_id: userId, phone, pin_hash: hash, pin_salt: salt, failed_attempts: 0, locked_until: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (savePinError) throw savePinError;
    return json({ ok: true, kind, name, phone, pin, record_id: record.id, action: existingUserId ? "reset" : "created" });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});
