import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-anubis-device-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function readKey(envName: string, jsonName: string) {
  const direct = Deno.env.get(envName);
  if (direct) return direct;
  try {
    const keys = JSON.parse(Deno.env.get(jsonName) ?? "{}");
    return keys.default ?? "";
  } catch { return ""; }
}
function randomHex(bytes: number) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function hash(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
const allowedApps = new Set(["edge", "chrome", "spotify", "notepad", "calculator", "explorer", "vscode"]);
const allowedSites = new Set(["chatgpt", "facebook", "content_tracker", "youtube", "google", "sky_posting_chat"]);

function normalizeCommand(input: any) {
  if (!input || typeof input !== "object") throw new Error("Invalid remote command.");
  if (input.type === "launch_app" && allowedApps.has(String(input.app ?? ""))) {
    return { type: "launch_app", app: String(input.app) };
  }
  if (input.type === "open_site" && allowedSites.has(String(input.site ?? ""))) {
    const site = String(input.site);
    const query = typeof input.query === "string" ? input.query.trim() : "";
    if (query && site !== "youtube") throw new Error("Search terms are only supported for YouTube.");
    if (query.length > 200 || /[\u0000-\u001f\u007f]/.test(query)) {
      throw new Error("YouTube search query is invalid or too long.");
    }
    return query ? { type: "open_site", site, query } : { type: "open_site", site };
  }
  const fileOps = new Set(["file_list","file_scan","file_organize","file_mkdir","file_move","file_rename","file_delete"]);
  if (fileOps.has(String(input.type ?? ""))) {
    const type = String(input.type);
    const path = typeof input.app === "string" ? input.app.trim() : "";
    const destination = typeof input.site === "string" ? input.site.trim() : "";
    const name = typeof input.query === "string" ? input.query.trim() : "";
    if (path.length > 1024 || destination.length > 1024 || name.length > 255) {
      throw new Error("File path or name is too long.");
    }
    if (type !== "file_list" && !path) throw new Error("A file or folder path is required.");
    if (type === "file_move" && !destination) throw new Error("A destination path is required.");
    if (type === "file_rename" && !name) throw new Error("A new file or folder name is required.");
    if (type !== "file_move" && destination) throw new Error("Unexpected destination path.");
    if (type !== "file_rename" && name) throw new Error("Unexpected new name.");
    return { type, ...(path ? { app: path } : {}), ...(destination ? { site: destination } : {}), ...(name ? { query: name } : {}) };
  }
  throw new Error("This remote action is not on the approved allowlist.");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = readKey("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS");
  const service = readKey("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");
  if (!url || !anon || !service) return json({ error: "Remote control backend is not configured." }, 503);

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

  if (action === "pair") {
    const code = String(body.code ?? "").trim().toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(code)) return json({ error: "Pairing code is invalid." }, 400);
    const codeHash = await hash(code);
    const { data: pairing, error: lookupError } = await admin.from("anubis_remote_pairing_codes")
      .select("id,owner_id,expires_at,used_at").eq("code_hash", codeHash).is("used_at", null)
      .gt("expires_at", new Date().toISOString()).maybeSingle();
    if (lookupError || !pairing) return json({ error: "Pairing code is invalid, expired, or already used. Generate a new code in ANUBIS." }, 401);
    const now = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin.from("anubis_remote_pairing_codes")
      .update({ used_at: now }).eq("id", pairing.id).is("used_at", null).gt("expires_at", now)
      .select("id,owner_id").maybeSingle();
    if (claimError || !claimed) return json({ error: "Pairing code was already used. Generate a new code." }, 409);
    const token = randomHex(32);
    const hostname = String(body.device_name ?? "Windows PC").replace(/[^a-zA-Z0-9 ._-]/g, "").slice(0, 80) || "Windows PC";
    const { data: device, error: insertError } = await admin.from("anubis_remote_devices").insert({
      owner_id: claimed.owner_id, device_name: hostname, token_hash: await hash(token)
    }).select("id,device_name,created_at").single();
    if (insertError) return json({ error: "Could not register this device. Generate a new pairing code and retry." }, 500);
    await admin.from("audit_events").insert({ owner_id: claimed.owner_id, event_type: "remote.device.paired", details: { device_id: device.id, device_name: device.device_name } });
    return json({ paired: true, device, device_token: token });
  }

  if (["poll", "result"].includes(action)) {
    const deviceToken = req.headers.get("x-anubis-device-token") ?? "";
    if (!/^[a-f0-9]{64}$/.test(deviceToken)) return json({ error: "Device authentication required." }, 401);
    const { data: device, error: deviceError } = await admin.from("anubis_remote_devices")
      .select("id,owner_id,device_name").eq("token_hash", await hash(deviceToken)).is("revoked_at", null).maybeSingle();
    if (deviceError || !device) return json({ error: "This device is not paired or has been revoked." }, 401);
    await admin.from("anubis_remote_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", device.id);

    if (action === "poll") {
      const staleBefore = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      await admin.from("anubis_remote_commands").update({ status: "failed", result: { success: false, message: "Command expired after 24 hours without execution." }, completed_at: new Date().toISOString() }).eq("device_id", device.id).eq("status", "pending").lt("created_at", staleBefore);
      const { data: pending, error: pollError } = await admin.from("anubis_remote_commands")
        .select("id,command,created_at").eq("device_id", device.id).eq("status", "pending")
        .order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (pollError) return json({ error: "Could not read the command queue." }, 500);
      if (!pending) return json({ command: null, device: device.device_name });
      const { data: claimed, error: claimError } = await admin.from("anubis_remote_commands")
        .update({ status: "running", started_at: new Date().toISOString() })
        .eq("id", pending.id).eq("status", "pending").select("id,command").maybeSingle();
      if (claimError) return json({ error: "Could not claim the queued command." }, 500);
      return json({ command: claimed ?? null });
    }

    const commandId = String(body.command_id ?? "");
    const success = body.success === true;
    const message = String(body.message ?? "").slice(0, 500);
    if (!/^[0-9a-f-]{36}$/i.test(commandId)) return json({ error: "Invalid command ID." }, 400);
    const { data: updated, error: updateError } = await admin.from("anubis_remote_commands")
      .update({
        status: success ? "completed" : "failed",
        result: { success, message },
        completed_at: new Date().toISOString()
      }).eq("id", commandId).eq("device_id", device.id).eq("status", "running")
      .select("id,owner_id,status").maybeSingle();
    if (updateError || !updated) return json({ error: "Command was not found or is no longer running." }, 404);
    await admin.from("audit_events").insert({
      owner_id: updated.owner_id, event_type: success ? "remote.command.completed" : "remote.command.failed",
      details: { command_id: updated.id, message }
    });
    return json({ acknowledged: true, status: updated.status });
  }

  const ownerId = await userId();
  if (!ownerId) return json({ error: "Sign in to ANUBIS to manage remote devices." }, 401);

  if (action === "create_pairing_code") {
    await admin.from("anubis_remote_pairing_codes").delete().eq("owner_id", ownerId).is("used_at", null);
    const code = randomHex(16);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { error } = await admin.from("anubis_remote_pairing_codes").insert({
      owner_id: ownerId, code_hash: await hash(code), expires_at: expiresAt
    });
    if (error) return json({ error: "Could not create a pairing code." }, 500);
    return json({ code, expires_at: expiresAt, expires_in_seconds: 600 });
  }

  if (action === "enqueue") {
    const deviceId = String(body.device_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(deviceId)) return json({ error: "Choose a paired Windows device." }, 400);
    let command: any;
    try { command = normalizeCommand(body.command); } catch (e) { return json({ error: e instanceof Error ? e.message : "Invalid command." }, 400); }
    const { data: device, error: deviceError } = await admin.from("anubis_remote_devices")
      .select("id").eq("id", deviceId).eq("owner_id", ownerId).is("revoked_at", null).maybeSingle();
    if (deviceError || !device) return json({ error: "That Windows device is not paired or is offline/revoked." }, 404);
    const { data, error } = await admin.from("anubis_remote_commands").insert({
      owner_id: ownerId, device_id: deviceId, command, status: "pending"
    }).select("id,status,command,created_at").single();
    if (error) return json({ error: "Could not add the command to the remote queue." }, 500);
    await admin.from("audit_events").insert({ owner_id: ownerId, event_type: "remote.command.queued", details: { command_id: data.id, command } });
    return json({ queued: true, command: data });
  }

  if (action === "list") {
    const [{ data: devices, error: devicesError }, { data: commands, error: commandsError }] = await Promise.all([
      admin.from("anubis_remote_devices").select("id,device_name,created_at,last_seen_at,revoked_at").eq("owner_id", ownerId).order("created_at", { ascending: false }),
      admin.from("anubis_remote_commands").select("id,device_id,command,status,result,created_at,completed_at").eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(12)
    ]);
    if (devicesError || commandsError) return json({ error: "Could not load remote device status." }, 500);
    return json({ devices: devices ?? [], commands: commands ?? [] });
  }

  if (action === "revoke_device") {
    const deviceId = String(body.device_id ?? "");
    const { data, error } = await admin.from("anubis_remote_devices").update({ revoked_at: new Date().toISOString(), preview_enabled: false, preview_frame: null, preview_updated_at: null, preview_viewer_seen_at: null })
      .eq("id", deviceId).eq("owner_id", ownerId).is("revoked_at", null).select("id").maybeSingle();
    if (error || !data) return json({ error: "Device not found or already revoked." }, 404);
    await admin.from("anubis_remote_commands").update({ status: "cancelled", completed_at: new Date().toISOString() })
      .eq("device_id", deviceId).eq("status", "pending");
    await admin.from("audit_events").insert({ owner_id: ownerId, event_type: "remote.device.revoked", details: { device_id: deviceId } });
    return json({ revoked: true });
  }

  return json({ error: "Unknown remote-control action." }, 400);
});
