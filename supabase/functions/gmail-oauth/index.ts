import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.117.2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID")!;
const CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET")!;
const REDIRECT_URI = PROJECT_URL + "/functions/v1/gmail-oauth";
const APP_URL = "https://aarontanofficial.github.io/aarontanofficial-anubis-ai/";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...cors, "Content-Type": "application/json" } });
const admin = createClient(PROJECT_URL, SERVICE_KEY);
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
async function sha(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function encryptToken(token: string) {
  const raw = unb64(Deno.env.get("GMAIL_TOKEN_ENCRYPTION_KEY") || "");
  if (raw.length !== 32) throw new Error("GMAIL_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, new TextEncoder().encode(token));
  return { encrypted_refresh_token: b64(new Uint8Array(cipher)), token_nonce: b64(nonce) };
}
function redirect(status: string) {
  return new Response(null, { status: 302, headers: { Location: APP_URL + "?gmail=" + encodeURIComponent(status) } });
}
async function authenticatedUser(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const userClient = createClient(PROJECT_URL, ANON_KEY, { global: { headers: { Authorization: authorization } } });
  const { data: { user } } = await userClient.auth.getUser();
  return user;
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.has("error")) return redirect("denied");
  if (req.method === "GET" && url.searchParams.has("code")) {
    const code = url.searchParams.get("code")!;
    const state = url.searchParams.get("state") || "";
    if (!state || url.searchParams.has("error")) return redirect("error");
    const stateHash = await sha(state);
    const { data: pending } = await admin.from("gmail_oauth_states").select("owner_id,expires_at").eq("state_hash", stateHash).maybeSingle();
    if (!pending || new Date(pending.expires_at).getTime() < Date.now()) return redirect("expired");
    await admin.from("gmail_oauth_states").delete().eq("state_hash", stateHash);
    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT_URI, grant_type: "authorization_code" }),
      });
      const tokens = await tokenRes.json();
      if (!tokenRes.ok || !tokens.refresh_token) return redirect("token_error");
      const profileRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } });
      const profile = await profileRes.json();
      if (!profileRes.ok || !profile.email) return redirect("profile_error");
      const encrypted = await encryptToken(tokens.refresh_token);
      const { error } = await admin.from("gmail_connections").upsert({
        owner_id: pending.owner_id, email: String(profile.email).toLowerCase(),
        ...encrypted, scopes: ["https://www.googleapis.com/auth/gmail.readonly"], updated_at: new Date().toISOString(),
      }, { onConflict: "owner_id,email" });
      if (error) return redirect("save_error");
      return redirect("connected");
    } catch { return redirect("error"); }
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const user = await authenticatedUser(req);
  if (!user) return json({ error: "Sign in to ANUBIS first." }, 401);
  let body: { action?: string; email?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (body.action === "start") {
    if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: "Google OAuth credentials are not configured." }, 500);
    const state = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const { error } = await admin.from("gmail_oauth_states").insert({ state_hash: await sha(state), owner_id: user.id, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
    if (error) return json({ error: "Could not start secure Google authorization." }, 500);
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.search = new URLSearchParams({
      client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/gmail.readonly",
      access_type: "offline", prompt: "consent select_account", state,
    }).toString();
    return json({ authUrl: authUrl.toString() });
  }
  if (body.action === "disconnect") {
    const email = String(body.email || "").toLowerCase().trim();
    if (!email) return json({ error: "Choose an email account to disconnect." }, 400);
    const { error } = await admin.from("gmail_connections").delete().eq("owner_id", user.id).eq("email", email);
    if (error) return json({ error: "Could not disconnect this Gmail account." }, 500);
    return json({ ok: true });
  }
  if (body.action === "status") {
    const { data, error } = await admin.from("gmail_connections").select("email,created_at").eq("owner_id", user.id).order("created_at");
    if (error) return json({ error: "Could not load Gmail connections." }, 500);
    return json({ accounts: data || [] });
  }
  return json({ error: "Unknown action." }, 400);
});
