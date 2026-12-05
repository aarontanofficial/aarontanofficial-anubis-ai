import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.117.2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...cors, "Content-Type": "application/json" } });
const admin = createClient(PROJECT_URL, SERVICE_KEY);
const unb64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
async function decryptToken(ciphertext: string, nonce: string) {
  const raw = unb64(Deno.env.get("GMAIL_TOKEN_ENCRYPTION_KEY") || "");
  if (raw.length !== 32) throw new Error("Gmail encryption key is not configured.");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(nonce) }, key, unb64(ciphertext));
  return new TextDecoder().decode(plain);
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Sign in to ANUBIS first." }, 401);
  const userClient = createClient(PROJECT_URL, ANON_KEY, { global: { headers: { Authorization: authorization } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Your ANUBIS session is invalid or expired." }, 401);
  const { data: accounts, error } = await admin.from("gmail_connections").select("email,encrypted_refresh_token,token_nonce").eq("owner_id", user.id).order("created_at");
  if (error) return json({ error: "Could not load connected Gmail accounts." }, 500);
  if (!accounts?.length) return json({ status: "not_connected", accounts: [], messages: [] });
  const messages: Array<Record<string, unknown>> = [];
  const accountStatus: Array<Record<string, unknown>> = [];
  for (const account of accounts) {
    try {
      const refreshToken = await decryptToken(account.encrypted_refresh_token, account.token_nonce);
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: refreshToken, grant_type: "refresh_token" }),
      });
      const token = await tokenRes.json();
      if (!tokenRes.ok || !token.access_token) {
        accountStatus.push({ email: account.email, status: "reauthorization_required", http_status: tokenRes.status, error_code: String(token.error || tokenRes.status), reason: String(token.error_description || token.error || "Google refresh-token request failed").slice(0, 180) });
        continue;
      }
      const listRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages?q=is%3Aunread%20is%3Aimportant&maxResults=8", { headers: { Authorization: "Bearer " + token.access_token } });
      const list = await listRes.json();
      if (!listRes.ok) {
        const apiError = list?.error || {};
        const reason = Array.isArray(apiError.errors) ? apiError.errors[0]?.reason : undefined;
        accountStatus.push({ email: account.email, status: "read_failed", http_status: listRes.status, error_code: String(apiError.code || listRes.status), reason: String(reason || apiError.status || apiError.message || "Gmail API request failed").slice(0, 180) });
        continue;
      }
      const items = await Promise.all((list.messages || []).slice(0, 8).map(async (item: any) => {
        const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/" + encodeURIComponent(item.id) + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date", { headers: { Authorization: "Bearer " + token.access_token } });
        if (!res.ok) return null;
        const msg = await res.json();
        const headers = msg.payload?.headers || [];
        const get = (name: string) => headers.find((h: any) => String(h.name).toLowerCase() === name.toLowerCase())?.value || "";
        return { id: msg.id, account: account.email, from: String(get("From")).slice(0, 240), subject: String(get("Subject") || "(No subject)").slice(0, 300), date: get("Date"), snippet: String(msg.snippet || "").slice(0, 700), unread: true, important: true };
      }));
      messages.push(...items.filter(Boolean) as Array<Record<string, unknown>>);
      accountStatus.push({ email: account.email, status: "connected", unread_important: items.filter(Boolean).length });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown account processing error";
      accountStatus.push({ email: account.email, status: "read_failed", reason: message.slice(0, 180) });
    }
  }
  return json({ status: "connected", accounts: accountStatus, messages: messages.slice(0, 24), scope: "gmail.readonly" });
});
