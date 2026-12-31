// whatsapp-send: WhatsApp Cloud API sending for the caller's CURRENT gym
// (JWT app_metadata stamped by gym-login), plus credential management.
//
// POST { action, ... } with Authorization: Bearer <user JWT>, except
// send_queued / run_daily which also accept the service-role key as the
// bearer token (for an external scheduler; the key never leaves the server).
//
// Actions:
//   save_credentials  { phone_number_id, waba_id?, sender_number?,
//                       access_token? }   owner/super only. The token is
//                       written to wa_settings (service-role only table)
//                       and is NEVER returned by any action.
//   clear_credentials {}                   owner/super only.
//   connection_status {}                   owner/super only, masked.
//   verify_connection {}                   owner/super only; asks Meta
//                       about the phone number id with the stored token.
//   send_queued       { gym_id?, limit? }  owner/super, or service role
//                       (gym_id required for service role unless all_gyms).
//   run_daily         { gym_id?, date? }   generate + send. Owner/super for
//                       their gym; service role for one gym or all gyms.
//
// Sending honesty rules:
//  * No stored credentials -> messages stay 'queued', response says
//    not_connected. Nothing is ever marked sent without Meta accepting it.
//  * Meta WhatsApp Cloud API: free-form text messages only deliver inside
//    the 24-hour customer-service window (the member messaged the gym
//    number within the last 24h). Outside that window Meta rejects text
//    (error 131047) and an approved template message is required. So:
//    if the gym's wa_templates row has meta_template_name set, we send a
//    template message with template_params as body parameters; otherwise
//    we send rendered_text as a text message and record Meta's real
//    success/failure. Owners should create matching templates in Meta
//    Business Manager and fill meta_template_name for reliable delivery.
//  * Queued messages older than 3 days are failed as stale instead of
//    being sent late (e.g. a due reminder queued before connecting).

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

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// deno-lint-ignore no-explicit-any
type Admin = any;

function masked(value: string | null | undefined): string | null {
  if (!value) return null;
  return "..." + value.slice(-4);
}

async function connectionStatus(admin: Admin, gymId: string) {
  const { data: s } = await admin
    .from("wa_settings")
    .select(
      "gym_id, phone_number_id, waba_id, sender_number, is_connected, connected_at, last_error, access_token",
    )
    .eq("gym_id", gymId)
    .maybeSingle();
  return {
    gym_id: gymId,
    is_connected: Boolean(
      s?.is_connected && s?.access_token && s?.phone_number_id,
    ),
    has_token: Boolean(s?.access_token),
    phone_number_id_masked: masked(s?.phone_number_id),
    waba_id_masked: masked(s?.waba_id),
    sender_number: s?.sender_number ?? null,
    connected_at: s?.connected_at ?? null,
    last_error: s?.last_error ?? null,
  };
}

async function sendQueuedForGym(
  admin: Admin,
  gymId: string,
  limit: number,
): Promise<Record<string, unknown>> {
  const { data: settings } = await admin
    .from("wa_settings")
    .select("phone_number_id, access_token, is_connected")
    .eq("gym_id", gymId)
    .maybeSingle();

  const nowIso = new Date().toISOString();
  const { count: queuedCount } = await admin
    .from("wa_messages")
    .select("id", { count: "exact", head: true })
    .eq("gym_id", gymId)
    .eq("status", "queued")
    .lte("scheduled_for", nowIso);

  if (!settings?.access_token || !settings?.phone_number_id) {
    return {
      gym_id: gymId,
      ok: false,
      error: "not_connected",
      queued: queuedCount ?? 0,
      sent: 0,
      failed: 0,
      note: "No Meta credentials saved for this gym; messages stay queued.",
    };
  }

  const { data: messages, error: msgError } = await admin
    .from("wa_messages")
    .select(
      "id, member_id, lead_id, template_id, template_key, phone, rendered_text, template_params, scheduled_for, attempts",
    )
    .eq("gym_id", gymId)
    .eq("status", "queued")
    .lte("scheduled_for", nowIso)
    .order("scheduled_for", { ascending: true })
    .limit(limit);
  if (msgError) throw new Error("Could not load the WhatsApp queue");

  // Template lookup for Meta template names.
  const templateIds = [...new Set((messages ?? []).map((m: Admin) => m.template_id).filter(Boolean))];
  const templateById = new Map<string, Admin>();
  if (templateIds.length > 0) {
    const { data: templates } = await admin
      .from("wa_templates")
      .select("id, meta_template_name, meta_language")
      .in("id", templateIds);
    for (const t of templates ?? []) templateById.set(t.id, t);
  }

  let sent = 0;
  let failed = 0;
  let stale = 0;
  const staleBefore = Date.now() - 3 * 24 * 60 * 60 * 1000;

  for (const m of messages ?? []) {
    if (new Date(m.scheduled_for).getTime() < staleBefore) {
      stale++;
      await admin.from("wa_messages").update({
        status: "failed",
        error: "stale_queued_expired",
        attempts: (m.attempts ?? 0) + 1,
      }).eq("id", m.id);
      await admin.from("notifications").update({ status: "Failed" })
        .eq("wa_message_id", m.id);
      continue;
    }

    const tpl = m.template_id ? templateById.get(m.template_id) : null;
    const payload: Record<string, unknown> = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: m.phone,
    };
    if (tpl?.meta_template_name) {
      const params = Array.isArray(m.template_params)
        ? m.template_params.map((p: unknown) => ({
          type: "text",
          text: String(p ?? ""),
        }))
        : [];
      payload.type = "template";
      payload.template = {
        name: tpl.meta_template_name,
        language: { code: tpl.meta_language || "en" },
        ...(params.length > 0
          ? { components: [{ type: "body", parameters: params }] }
          : {}),
      };
    } else {
      // Free-form text: only delivers inside Meta's 24h window (see header).
      payload.type = "text";
      payload.text = { preview_url: false, body: m.rendered_text };
    }

    let providerId: string | null = null;
    let sendError: string | null = null;
    try {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${settings.phone_number_id}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${settings.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.messages?.[0]?.id) {
        providerId = data.messages[0].id;
      } else {
        const e = data?.error ?? {};
        sendError = `meta_${res.status}_${e.code ?? "error"}: ${
          String(e.message ?? "send failed").slice(0, 300)
        }`;
      }
    } catch (err) {
      sendError = `network_error: ${
        err instanceof Error ? err.message.slice(0, 300) : "unknown"
      }`;
    }

    if (providerId) {
      sent++;
      await admin.from("wa_messages").update({
        status: "sent",
        sent_at: new Date().toISOString(),
        provider_message_id: providerId,
        error: null,
        attempts: (m.attempts ?? 0) + 1,
      }).eq("id", m.id);
      await admin.from("notifications").update({
        status: "Sent",
        sent_at: new Date().toISOString(),
      }).eq("wa_message_id", m.id);
      // Honest CRM history: only on an actual send.
      await admin.from("communication_log").insert({
        gym_id: gymId,
        member_id: m.member_id,
        lead_id: m.lead_id,
        channel: "WhatsApp",
        note: `WhatsApp ${m.template_key ?? "message"} sent: ${m.rendered_text}`,
      });
    } else {
      failed++;
      await admin.from("wa_messages").update({
        status: "failed",
        error: sendError,
        attempts: (m.attempts ?? 0) + 1,
      }).eq("id", m.id);
      await admin.from("notifications").update({ status: "Failed" })
        .eq("wa_message_id", m.id);
      await admin.from("wa_settings").update({ last_error: sendError })
        .eq("gym_id", gymId);
    }
  }

  const { count: remaining } = await admin
    .from("wa_messages")
    .select("id", { count: "exact", head: true })
    .eq("gym_id", gymId)
    .eq("status", "queued");

  return {
    gym_id: gymId,
    ok: true,
    sent,
    failed,
    stale_failed: stale,
    queued_remaining: remaining ?? 0,
  };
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

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Not signed in" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const action = asString(body.action);

  try {
    // Service-role caller (scheduler): send/run only, never credentials.
    const isServiceCaller = token === serviceKey;
    let callerGymId = "";
    let callerIsOwnerOrSuper = false;

    if (!isServiceCaller) {
      const { data: callerData, error: callerError } = await admin.auth
        .getUser(token);
      const caller = callerData?.user;
      if (callerError || !caller) return json({ error: "Not signed in" }, 401);

      callerGymId = asString(caller.app_metadata?.gym_id);
      const jwtRole = asString(caller.app_metadata?.role);
      if (!callerGymId) {
        return json({ error: "No gym context; please log in again" }, 403);
      }
      if (body.gym_id !== undefined && asString(body.gym_id) !== callerGymId) {
        return json(
          { error: "WhatsApp can only be managed for your current gym" },
          403,
        );
      }

      const { data: superAccount } = await admin
        .from("super_admin_accounts")
        .select("id")
        .eq("user_id", caller.id)
        .eq("is_active", true)
        .maybeSingle();
      let callerIsOwner = false;
      if (jwtRole === "owner") {
        const { data: ownerAccount } = await admin
          .from("gym_accounts")
          .select("id")
          .eq("gym_id", callerGymId)
          .eq("user_id", caller.id)
          .eq("role", "owner")
          .eq("is_active", true)
          .maybeSingle();
        callerIsOwner = Boolean(ownerAccount);
      }
      callerIsOwnerOrSuper = Boolean(superAccount) || callerIsOwner;
      if (!callerIsOwnerOrSuper) {
        return json({ error: "Gym owner access required" }, 403);
      }
    }

    switch (action) {
      case "save_credentials": {
        if (isServiceCaller) {
          return json({ error: "Owner login required" }, 403);
        }
        const phoneNumberId = asString(body.phone_number_id);
        const wabaId = asString(body.waba_id) || null;
        const senderNumber = asString(body.sender_number) || null;
        const accessToken = typeof body.access_token === "string"
          ? body.access_token.trim()
          : "";
        if (!phoneNumberId) {
          return json({ error: "phone_number_id is required" }, 400);
        }
        if (!/^\d{5,30}$/.test(phoneNumberId)) {
          return json(
            { error: "phone_number_id should be the numeric ID from Meta" },
            400,
          );
        }
        const { data: existing } = await admin
          .from("wa_settings")
          .select("access_token, connected_at")
          .eq("gym_id", callerGymId)
          .maybeSingle();
        const finalToken = accessToken || existing?.access_token || null;
        const { error } = await admin.from("wa_settings").upsert({
          gym_id: callerGymId,
          phone_number_id: phoneNumberId,
          waba_id: wabaId,
          sender_number: senderNumber,
          access_token: finalToken,
          is_connected: Boolean(finalToken && phoneNumberId),
          connected_at: finalToken
            ? (existing?.connected_at ?? new Date().toISOString())
            : null,
          last_error: null,
        }, { onConflict: "gym_id" });
        if (error) throw new Error("Could not save WhatsApp credentials");
        return json({
          ok: true,
          connection: await connectionStatus(admin, callerGymId),
        });
      }

      case "clear_credentials": {
        if (isServiceCaller) {
          return json({ error: "Owner login required" }, 403);
        }
        const { error } = await admin.from("wa_settings").upsert({
          gym_id: callerGymId,
          phone_number_id: null,
          waba_id: null,
          sender_number: null,
          access_token: null,
          is_connected: false,
          connected_at: null,
          last_error: null,
        }, { onConflict: "gym_id" });
        if (error) throw new Error("Could not clear WhatsApp credentials");
        return json({
          ok: true,
          connection: await connectionStatus(admin, callerGymId),
        });
      }

      case "connection_status": {
        if (isServiceCaller) {
          return json({ error: "Owner login required" }, 403);
        }
        return json({
          connection: await connectionStatus(admin, callerGymId),
        });
      }

      case "verify_connection": {
        if (isServiceCaller) {
          return json({ error: "Owner login required" }, 403);
        }
        const { data: settings } = await admin
          .from("wa_settings")
          .select("phone_number_id, access_token")
          .eq("gym_id", callerGymId)
          .maybeSingle();
        if (!settings?.access_token || !settings?.phone_number_id) {
          return json({ ok: false, error: "not_connected" });
        }
        const res = await fetch(
          `https://graph.facebook.com/v21.0/${settings.phone_number_id}?fields=display_phone_number,verified_name,quality_rating`,
          { headers: { Authorization: `Bearer ${settings.access_token}` } },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const message = String(data?.error?.message ?? "Meta rejected the credentials")
            .slice(0, 300);
          await admin.from("wa_settings").update({ last_error: message })
            .eq("gym_id", callerGymId);
          return json({ ok: false, error: "meta_rejected", detail: message });
        }
        await admin.from("wa_settings").update({
          is_connected: true,
          last_error: null,
          sender_number: data.display_phone_number ?? undefined,
        }).eq("gym_id", callerGymId);
        return json({
          ok: true,
          display_phone_number: data.display_phone_number ?? null,
          verified_name: data.verified_name ?? null,
          quality_rating: data.quality_rating ?? null,
          connection: await connectionStatus(admin, callerGymId),
        });
      }

      case "send_queued": {
        const limit = Math.min(
          Math.max(Number(body.limit ?? 50) || 50, 1),
          200,
        );
        if (isServiceCaller) {
          if (body.all_gyms === true) {
            const { data: gyms } = await admin.from("gyms").select("id")
              .eq("status", "active");
            const results = [];
            for (const g of gyms ?? []) {
              results.push(await sendQueuedForGym(admin, g.id, limit));
            }
            return json({ ok: true, results });
          }
          const gymId = asString(body.gym_id);
          if (!gymId) {
            return json({ error: "gym_id or all_gyms is required" }, 400);
          }
          return json(await sendQueuedForGym(admin, gymId, limit));
        }
        return json(await sendQueuedForGym(admin, callerGymId, limit));
      }

      case "run_daily": {
        const limit = Math.min(
          Math.max(Number(body.limit ?? 100) || 100, 1),
          200,
        );
        const date = asString(body.date) || undefined;
        const runForGym = async (gymId: string) => {
          const { data: generated, error } = await admin.rpc(
            "generate_wa_messages",
            { p_gym_id: gymId, ...(date ? { p_date: date } : {}) },
          );
          if (error) throw new Error(`Generate failed: ${error.message}`);
          const sent = await sendQueuedForGym(admin, gymId, limit);
          return { gym_id: gymId, generated, send: sent };
        };
        if (isServiceCaller) {
          if (body.all_gyms === true) {
            const { data: gyms } = await admin.from("gyms").select("id")
              .eq("status", "active");
            const results = [];
            for (const g of gyms ?? []) results.push(await runForGym(g.id));
            return json({ ok: true, results });
          }
          const gymId = asString(body.gym_id);
          if (!gymId) {
            return json({ error: "gym_id or all_gyms is required" }, 400);
          }
          return json({ ok: true, ...(await runForGym(gymId)) });
        }
        return json({ ok: true, ...(await runForGym(callerGymId)) });
      }

      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Request failed";
    return json({ error: message }, 500);
  }
});
