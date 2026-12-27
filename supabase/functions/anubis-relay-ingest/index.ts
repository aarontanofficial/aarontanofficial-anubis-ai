import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const REPO = "aarontanofficial/anubis-ai-relay";
const ALLOWED_TYPES = new Set(["campaign_brief","campaign_update","acknowledgement","question","approval_request","status_report","system_notice","test"]);
const ALLOWED_STATUSES = new Set(["submitted","acknowledged","processing","completed","needs_clarification","rejected"]);
const ALLOWED_KEYS = new Set(["schema_version","message_id","sender","recipient","message_type","created_at","status","subject","body","campaign_id","in_reply_to","supersedes","attachments","metadata"]);

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

function validMessage(m: any): string | null {
  if (!m || typeof m !== "object" || Array.isArray(m)) return "Message must be a JSON object";
  if (Object.keys(m).some((k) => !ALLOWED_KEYS.has(k))) return "Message contains unsupported fields";
  for (const k of ["schema_version","message_id","sender","recipient","message_type","created_at","status","subject","body"]) {
    if (!(k in m)) return `Missing required field: ${k}`;
  }
  if (m.schema_version !== "1.0") return "Unsupported schema_version";
  if (typeof m.message_id !== "string" || !/^[A-Z0-9][A-Z0-9._-]{5,79}$/.test(m.message_id)) return "Invalid message_id";
  if (m.sender !== "company_chatgpt" || m.recipient !== "personal_anubis") return "Unexpected sender or recipient";
  if (!ALLOWED_TYPES.has(m.message_type) || !ALLOWED_STATUSES.has(m.status)) return "Invalid message_type or status";
  if (typeof m.created_at !== "string" || !Number.isFinite(Date.parse(m.created_at))) return "Invalid created_at";
  if (typeof m.subject !== "string" || m.subject.length < 1 || m.subject.length > 180) return "Invalid subject";
  if (typeof m.body !== "string" || m.body.length < 1 || m.body.length > 12000) return "Invalid body";
  if (m.campaign_id !== undefined && (typeof m.campaign_id !== "string" || !/^[A-Z0-9][A-Z0-9._-]{3,79}$/.test(m.campaign_id))) return "Invalid campaign_id";
  if (m.attachments !== undefined && (!Array.isArray(m.attachments) || m.attachments.length > 20)) return "Invalid attachments";
  if (m.metadata !== undefined && (typeof m.metadata !== "object" || m.metadata === null || Array.isArray(m.metadata))) return "Invalid metadata";
  return null;
}

async function githubFetch(url: string, token: string): Promise<Response> {
  return fetch(url, {
    headers: {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "ANUBIS-Relay"
    }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const githubToken = req.headers.get("x-github-token") || "";
  if (!githubToken || githubToken.length > 4096) return json({ error: "Missing GitHub workflow token" }, 401);

  let payload: any;
  try {
    const raw = await req.text();
    if (raw.length > 16384) return json({ error: "Request too large" }, 413);
    payload = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  if (payload?.repository !== REPO || typeof payload?.sha !== "string" || !/^[a-f0-9]{40}$/.test(payload.sha)) {
    return json({ error: "Repository or commit SHA not allowed" }, 400);
  }

  const commitRes = await githubFetch(`https://api.github.com/repos/${REPO}/commits/${payload.sha}`, githubToken);
  if (!commitRes.ok) return json({ error: "GitHub could not verify repository commit", github_status: commitRes.status }, 403);
  const commit = await commitRes.json();
  if (commit.sha !== payload.sha || !Array.isArray(commit.files)) return json({ error: "Invalid GitHub commit response" }, 422);

  const paths = commit.files
    .map((f: any) => f.filename)
    .filter((p: string) => typeof p === "string" && /^messages\/company-to-anubis\/[A-Za-z0-9._-]+\.json$/.test(p));

  if (paths.length === 0) return json({ ok: true, received: 0, note: "No incoming message JSON files in this commit" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Supabase function environment is incomplete" }, 500);

  const results: Array<Record<string, unknown>> = [];
  for (const path of paths.slice(0, 20)) {
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const fileRes = await githubFetch(`https://api.github.com/repos/${REPO}/contents/${encodedPath}?ref=${payload.sha}`, githubToken);
    if (!fileRes.ok) {
      results.push({ path, status: "rejected", reason: "Could not read message file", github_status: fileRes.status });
      continue;
    }
    const file = await fileRes.json();
    if (file.encoding !== "base64" || typeof file.content !== "string") {
      results.push({ path, status: "rejected", reason: "Unsupported GitHub file encoding" });
      continue;
    }

    let message: any;
    try {
      const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, "")), (c) => c.charCodeAt(0));
      message = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      results.push({ path, status: "rejected", reason: "Message file is not valid JSON" });
      continue;
    }

    const invalid = validMessage(message);
    if (invalid) {
      results.push({ path, status: "rejected", reason: invalid });
      continue;
    }

    const row = {
      message_id: message.message_id,
      schema_version: message.schema_version,
      sender: message.sender,
      recipient: message.recipient,
      message_type: message.message_type,
      subject: message.subject,
      body: message.body,
      campaign_id: message.campaign_id ?? null,
      in_reply_to: message.in_reply_to ?? null,
      supersedes: message.supersedes ?? null,
      attachments: message.attachments ?? [],
      metadata: message.metadata ?? {},
      original_status: message.status,
      message_created_at: message.created_at,
      source_repository: REPO,
      source_commit_sha: payload.sha,
      source_path: path,
      source_url: `https://github.com/${REPO}/blob/${payload.sha}/${path}`,
      raw_message: message
    };

    const insertUrl = `${supabaseUrl}/rest/v1/anubis_relay_inbox?on_conflict=message_id`;
    const insertRes = await fetch(insertUrl, {
      method: "POST",
      headers: {
        "apikey": serviceKey,
        "Authorization": `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        "Prefer": "resolution=ignore-duplicates,return=representation"
      },
      body: JSON.stringify(row)
    });
    if (!insertRes.ok) {
      results.push({ path, message_id: message.message_id, status: "failed", database_status: insertRes.status });
      continue;
    }
    const inserted = await insertRes.json();
    results.push({ path, message_id: message.message_id, status: inserted.length ? "received" : "duplicate" });
  }

  return json({ ok: true, repository: REPO, commit: payload.sha, received: results.filter((r) => r.status === "received").length, results });
});
