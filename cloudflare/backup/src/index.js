const json = (body, status = 200) => new Response(JSON.stringify(body, null, 2), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, OPTIONS",
        "access-control-allow-headers": "content-type, authorization"
      }});
    }
    if (request.method !== "GET") return json({ ok: false, error: "method_not_allowed" }, 405);
    if (url.pathname === "/health" || url.pathname === "/") {
      try {
        const migration = await env.ANUBIS_BACKUP_DB
          .prepare("SELECT version, applied_at FROM schema_migrations ORDER BY version DESC LIMIT 1")
          .first();
        const state = await env.ANUBIS_BACKUP_DB
          .prepare("SELECT source, status, last_success_at FROM sync_state ORDER BY source")
          .all();
        return json({
          ok: true,
          service: "ANUBIS Backup Metadata API",
          storage: "Cloudflare D1",
          schema_version: migration?.version ?? 0,
          schema_applied_at: migration?.applied_at ?? null,
          sources: state.results ?? [],
          backup_payload_storage: "not_configured",
          paid_services_enabled: false
        });
      } catch {
        return json({ ok: false, service: "ANUBIS Backup Metadata API", error: "database_not_ready" }, 503);
      }
    }
    return json({ ok: false, error: "not_found" }, 404);
  }
};
