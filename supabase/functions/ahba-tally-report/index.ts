import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: cors });

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    const token = authorization.replace(/^Bearer\\s+/i, "");
    if (!token) return new Response(JSON.stringify({ error: "Sign in to ANUBIS first." }), { status: 401, headers: cors });

    const anubisAuth = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error: authError } = await anubisAuth.auth.getUser(token);
    if (authError || !user) return new Response(JSON.stringify({ error: "ANUBIS session is invalid." }), { status: 401, headers: cors });
    if ((user.email ?? "").toLowerCase() !== "aarontan.official@gmail.com") {
      return new Response(JSON.stringify({ error: "This report is restricted to the ANUBIS owner account." }), { status: 403, headers: cors });
    }

    const workspaceKey = Deno.env.get("WORKSPACE_SUPABASE_SERVICE_ROLE_KEY");
    if (!workspaceKey) return new Response(JSON.stringify({
      error: "AHBA report connection is not configured yet. Add WORKSPACE_SUPABASE_SERVICE_ROLE_KEY to ANUBIS Supabase Edge Function secrets.",
      setup_required: true,
    }), { status: 503, headers: cors });

    const workspace = createClient("https://vduphuzjmhcgrsxyrvzt.supabase.co", workspaceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await workspace.from("installation_tally_monitor_reports")
      .select("report_date,last_activity_at,last_activity_by,imported_rows,manual_corrections,leonardo_updated,checked_at")
      .order("report_date", { ascending: false }).limit(14);
    if (error) throw error;
    return new Response(JSON.stringify({ reports: data ?? [], timezone: "Asia/Manila", schedule: "Daily at 18:00" }), { status: 200, headers: cors });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Could not load the AHBA report." }), { status: 500, headers: cors });
  }
});
