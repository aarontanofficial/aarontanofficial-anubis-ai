import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-anubis-device-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });

function readKey(envName: string, jsonName: string) {
  const direct = Deno.env.get(envName);
  if (direct) return direct;
  try { return JSON.parse(Deno.env.get(jsonName) ?? "{}").default ?? ""; }
  catch { return ""; }
}
async function hash(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = readKey("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS");
  const service = readKey("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");
  if (!url || !anon || !service) return json({ error: "Remote preview backend is not configured." }, 503);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
  const action = String(body.action ?? "");
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  const userId = async () => {
    const auth = req.headers.get("Authorization") ?? "";
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.getUser(match[1]);
    return error || !data.user ? null : data.user.id;
  };

  if (action === "status" || action === "frame") {
    const deviceToken = req.headers.get("x-anubis-device-token") ?? "";
    if (!/^[a-f0-9]{64}$/.test(deviceToken)) return json({ error: "Device authentication required." }, 401);
    const { data: device, error } = await admin.from("anubis_remote_devices")
      .select("id,device_name,preview_enabled,preview_viewer_seen_at").eq("token_hash", await hash(deviceToken))
      .is("revoked_at", null).maybeSingle();
    if (error || !device) return json({ error: "This device is not paired or has been revoked." }, 401);
    if (device.preview_enabled && (!device.preview_viewer_seen_at || Date.now() - new Date(device.preview_viewer_seen_at).getTime() > 12000)) {
      await admin.from("anubis_remote_devices").update({
        preview_enabled: false, preview_frame: null, preview_updated_at: null, preview_viewer_seen_at: null
      }).eq("id", device.id);
      return json({ preview_enabled: false });
    }
    if (action === "status") return json({ preview_enabled: device.preview_enabled === true });

    if (!device.preview_enabled) return json({ error: "Preview has not been enabled by the owner." }, 403);
    const frame = typeof body.frame === "string" ? body.frame : "";
    if (!frame || frame.length > 250000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(frame)) {
      return json({ error: "Preview frame is invalid or too large." }, 413);
    }
    let decoded: string;
    try { decoded = atob(frame); } catch { return json({ error: "Preview frame is not valid base64." }, 400); }
    if (decoded.length > 180000 || decoded.charCodeAt(0) !== 0xff || decoded.charCodeAt(1) !== 0xd8) {
      return json({ error: "Only compressed JPEG preview frames up to 180 KB are accepted." }, 413);
    }
    const now = new Date().toISOString();
    const { data: updated, error: updateError } = await admin.from("anubis_remote_devices")
      .update({ preview_frame: frame, preview_updated_at: now })
      .eq("id", device.id).eq("preview_enabled", true).select("id").maybeSingle();
    if (updateError || !updated) return json({ error: "Preview stopped or frame could not be saved." }, 409);
    return json({ uploaded: true, updated_at: now });
  }

  const ownerId = await userId();
  if (!ownerId) return json({ error: "Sign in to ANUBIS to manage screen preview." }, 401);
  const deviceId = String(body.device_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(deviceId)) return json({ error: "Choose a paired Windows PC." }, 400);
  const { data: device, error: deviceError } = await admin.from("anubis_remote_devices")
    .select("id,device_name,preview_enabled,preview_frame,preview_updated_at,preview_viewer_seen_at")
    .eq("id", deviceId).eq("owner_id", ownerId).is("revoked_at", null).maybeSingle();
  if (deviceError || !device) return json({ error: "Paired Windows PC not found or revoked." }, 404);

  if (action === "start" || action === "stop") {
    const enabled = action === "start";
    const now = new Date().toISOString();
    const { error } = await admin.from("anubis_remote_devices").update({
      preview_enabled: enabled, preview_frame: null, preview_updated_at: null,
      preview_viewer_seen_at: enabled ? now : null
    }).eq("id", device.id).eq("owner_id", ownerId);
    if (error) return json({ error: "Could not change screen preview state." }, 500);
    await admin.from("audit_events").insert({
      owner_id: ownerId,
      event_type: enabled ? "remote.preview.started" : "remote.preview.stopped",
      details: { device_id: device.id, device_name: device.device_name }
    });
    return json({ enabled, message: enabled ? "Preview enabled." : "Preview stopped." });
  }

  if (action === "get") {
    if (device.preview_enabled) {
      await admin.from("anubis_remote_devices").update({ preview_viewer_seen_at: new Date().toISOString() })
        .eq("id", device.id).eq("owner_id", ownerId).eq("preview_enabled", true);
    }
    return json({
      enabled: device.preview_enabled === true,
      frame: device.preview_enabled ? device.preview_frame : null,
      updated_at: device.preview_enabled ? device.preview_updated_at : null,
      device_name: device.device_name
    });
  }

  return json({ error: "Unknown preview action." }, 400);
});
