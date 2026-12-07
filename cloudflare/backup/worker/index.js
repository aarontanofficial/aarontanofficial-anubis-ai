const json = (body, status = 200) => new Response(JSON.stringify(body, null, 2), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer"
  }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method !== "GET") {
      return json({ ok: false, error: "method_not_allowed" }, 405);
    }

    if (url.pathname !== "/health" && url.pathname !== "/") {
      return json({ ok: false, error: "not_found" }, 404);
    }

    try {
      const migration = await env.ANUBIS_BACKUP_DB
        .prepare("SELECT version, applied_at FROM schema_migrations ORDER BY version DESC LIMIT 1")
        .first();
      const state = await env.ANUBIS_BACKUP_DB
        .prepare("SELECT source, status, last_success_at, detail FROM sync_state ORDER BY source")
        .all();
      const restore = await env.ANUBIS_BACKUP_DB
        .prepare("SELECT event_type, outcome, occurred_at FROM recovery_events WHERE event_type IN ('restore_completed', 'restore_failed') ORDER BY occurred_at DESC LIMIT 1")
        .first();

      return json({
        ok: true,
        service: "ANUBIS Backup Metadata API",
        storage: "Cloudflare D1",
        schema_version: migration?.version ?? 0,
        schema_applied_at: migration?.applied_at ?? null,
        sources: state.results ?? [],
        backup_payload_storage: "github_release_public_ciphertext",
        backup_restore_drill: restore?.event_type === "restore_completed" && restore?.outcome === "ok" ? "passed" : restore ? "failed" : "pending",
        backup_restore_verified_at: restore?.event_type === "restore_completed" && restore?.outcome === "ok" ? restore.occurred_at : null,
        live_replication: false,
        excluded_from_backup: [
          "Supabase Auth identities",
          "Supabase Storage objects",
          "Gmail OAuth credentials",
          "ANUBIS remote-device credentials"
        ],
        paid_services_enabled: false
      });
    } catch {
      return json({
        ok: false,
        service: "ANUBIS Backup Metadata API",
        error: "database_not_ready"
      }, 503);
    }
  }
};
