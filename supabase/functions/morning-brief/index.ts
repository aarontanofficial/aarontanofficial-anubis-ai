import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.117.2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors });
const safeArray = (value: unknown) => Array.isArray(value) ? value : [];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon || !authorization) return json({ error: "Sign in to ANUBIS first." }, 401);

  const db = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return json({ error: "Your ANUBIS session is invalid or expired." }, 401);

  let body: { city?: string };
  try { body = await req.json(); } catch { body = {}; }
  const city = String(body.city ?? "Quezon City, Philippines").trim().slice(0, 100) || "Quezon City, Philippines";
  const now = new Date();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

  const [remindersResult, projectsResult, actionsResult] = await Promise.all([
    db.from("reminders").select("id,title,details,due_at,recurrence,status").eq("status", "active").order("due_at", { ascending: true }).limit(40),
    db.from("projects").select("id,name,description,repository_url,status,source_type,updated_at").eq("status", "active").order("updated_at", { ascending: false }).limit(30),
    db.from("action_requests").select("id,summary,risk_level,status,created_at").in("status", ["pending","awaiting_approval"]).order("created_at", { ascending: false }).limit(15),
  ]);
  if (remindersResult.error || projectsResult.error || actionsResult.error) {
    return json({ error: "Could not load your ANUBIS workspace data." }, 500);
  }
  const reminders = safeArray(remindersResult.data);
  const projects = safeArray(projectsResult.data);
  const actions = safeArray(actionsResult.data);

  let weather: Record<string, unknown> = { status: "unavailable", location: city };
  try {
    const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
    geoUrl.searchParams.set("name", city.replace(/,.*$/, ""));
    geoUrl.searchParams.set("count", "1");
    geoUrl.searchParams.set("language", "en");
    geoUrl.searchParams.set("format", "json");
    const geoRes = await fetch(geoUrl);
    const geo = await geoRes.json();
    const place = geo.results?.[0];
    if (place) {
      const forecastUrl = new URL("https://api.open-meteo.com/v1/forecast");
      forecastUrl.searchParams.set("latitude", String(place.latitude));
      forecastUrl.searchParams.set("longitude", String(place.longitude));
      forecastUrl.searchParams.set("current", "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m");
      forecastUrl.searchParams.set("daily", "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max");
      forecastUrl.searchParams.set("timezone", "Asia/Manila");
      forecastUrl.searchParams.set("forecast_days", "2");
      const fRes = await fetch(forecastUrl);
      const f = await fRes.json();
      weather = { status: "live", location: [place.name, place.admin1, place.country].filter(Boolean).join(", "), current: f.current, today: f.daily?.time?.[0] ? {
        date: f.daily.time[0], weather_code: f.daily.weather_code?.[0],
        high: f.daily.temperature_2m_max?.[0], low: f.daily.temperature_2m_min?.[0],
        rain_probability: f.daily.precipitation_probability_max?.[0],
      } : null };
    } else weather = { status: "not_found", location: city };
  } catch { weather = { status: "unavailable", location: city }; }

  let news: Array<Record<string, unknown>> = [];
  let newsStatus = "unavailable";
  try {
    const newsUrl = new URL("https://api.gdeltproject.org/api/v2/doc/doc");
    newsUrl.searchParams.set("query", "Philippines");
    newsUrl.searchParams.set("mode", "ArtList");
    newsUrl.searchParams.set("format", "json");
    newsUrl.searchParams.set("maxrecords", "6");
    newsUrl.searchParams.set("sort", "HybridRel");
    const nRes = await fetch(newsUrl);
    const n = await nRes.json();
    news = safeArray(n.articles).slice(0, 6).map((a: any) => ({
      title: String(a.title ?? "").slice(0, 300),
      url: String(a.url ?? ""),
      source: String(a.domain ?? ""),
      published_at: a.seendate ?? null,
    }));
    newsStatus = news.length ? "live" : "no_results";
  } catch { newsStatus = "unavailable"; }

  let github: Array<Record<string, unknown>> = [];
  const githubToken = Deno.env.get("GITHUB_TOKEN");
  let githubStatus = githubToken ? "connected" : "not_configured";
  if (githubToken) {
    try {
      const repos = projects.filter((p: any) => p.source_type === "github" && p.repository_url).slice(0, 6);
      github = await Promise.all(repos.map(async (p: any) => {
        const match = String(p.repository_url).match(/github\.com\/([^/]+\/[^/?#]+)/i);
        if (!match) return { name: p.name, status: "invalid_repository_url" };
        const slug = match[1].replace(/\.git$/i, "");
        const headers = { Authorization: "Bearer " + githubToken, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
        const [repoRes, commitsRes, issuesRes] = await Promise.all([
          fetch("https://api.github.com/repos/" + slug, { headers }),
          fetch("https://api.github.com/repos/" + slug + "/commits?per_page=3", { headers }),
          fetch("https://api.github.com/repos/" + slug + "/issues?state=open&per_page=5", { headers }),
        ]);
        if (!repoRes.ok) return { name: p.name, status: "read_failed" };
        const r = await repoRes.json();
        const commits = commitsRes.ok ? await commitsRes.json() : [];
        const issues = issuesRes.ok ? await issuesRes.json() : [];
        return {
          name: r.full_name, updated_at: r.updated_at, pushed_at: r.pushed_at,
          open_issues: safeArray(issues).filter((i: any) => !i.pull_request).length,
          recent_commits: safeArray(commits).slice(0, 3).map((c: any) => ({
            message: String(c.commit?.message ?? "").split("\n")[0].slice(0, 180),
            date: c.commit?.author?.date ?? null,
          })),
        };
      }));
    } catch { githubStatus = "request_failed"; }
  }

  let ahba: Record<string, unknown> = { status: "not_connected", note: "AHBA report connection could not be checked." };
  try {
    const ahbaRes = await fetch(url + "/functions/v1/ahba-tally-report", {
      method: "POST",
      headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
      body: "{}",
    });
    const a = await ahbaRes.json();
    if (ahbaRes.ok && Array.isArray(a.reports)) ahba = { status: "connected", reports: a.reports.slice(0, 3) };
    else ahba = { status: "setup_required", note: String(a.error ?? "AHBA report unavailable.") };
  } catch { ahba = { status: "unavailable", note: "AHBA report could not be reached." }; }

  let gmail: Record<string, unknown> = { status: "not_connected", accounts: [], messages: [], note: "Connect one or more Gmail accounts to include important unread messages." };
  try {
    const gmailRes = await fetch(url + "/functions/v1/gmail-inbox", {
      method: "POST",
      headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
      body: "{}",
    });
    const g = await gmailRes.json();
    if (gmailRes.ok) gmail = g;
    else gmail = { status: "unavailable", accounts: [], messages: [], note: String(g.error ?? "Gmail could not be read.") };
  } catch { gmail = { status: "unavailable", accounts: [], messages: [], note: "Gmail could not be reached." }; }

  const data = {
    date: day, timezone: "Asia/Manila", city, weather, gmail,
    calendar: { status: "not_connected", note: "Google Calendar OAuth has not been connected to this ANUBIS deployment yet." },
    tasks: reminders, pending_actions: actions, projects,
    github: { status: githubStatus, repositories: github },
    ahba, news: { status: newsStatus, articles: news },
    generated_at: now.toISOString(),
  };

  let brief = "";
  const groqKey = Deno.env.get("GROQ_API_KEY");
  if (groqKey) {
    try {
      const prompt = [
        "You are ANUBIS, a calm, precise personal AI operator speaking to Sir.",
        "Write a detailed 3–5 minute morning briefing for today. Use Asia/Manila dates and times.",
        "Cover these headings in this order: Weather; Calendar and meetings; Important unread emails; Tasks and deadlines; ANUBIS projects and GitHub; AHBA work reports; Important news; Recommended priorities.",
        "Be clear about missing integrations and unavailable data. Do not invent calendar events, email content, weather facts, task deadlines, GitHub activity, AHBA results, or news. If a section has no verified data, say it is not connected or unavailable.",
        "Summarize only the supplied important unread email sender, subject and snippet; never send, delete, archive, mark read, or modify email. Highlight overdue or near-term tasks and pending approvals. For news, summarize only the supplied headlines and include source names. End with the top three recommended priorities.",
        "Keep it natural for spoken delivery. Avoid markdown tables and avoid saying that you completed actions.",
        "DATA: " + JSON.stringify(data).slice(0, 24000),
      ].join("\n\n");
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + groqKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "openai/gpt-oss-20b",
          messages: [{ role: "user", content: prompt }],
          temperature: 0.25,
          max_tokens: 1200,
        }),
      });
      if (response.ok) {
        const result = await response.json();
        brief = String(result.choices?.[0]?.message?.content ?? "").trim();
      }
    } catch { /* deterministic fallback below */ }
  }
  if (!brief) {
    const due = reminders.filter((r: any) => r.due_at).slice(0, 8).map((r: any) => "- " + r.title + " · " + new Date(r.due_at).toLocaleString("en-PH", { timeZone: "Asia/Manila" })).join("\n");
    const headlines = news.map((n: any) => "- " + n.title + (n.source ? " (" + n.source + ")" : "")).join("\n");
    brief = [
      "Good morning, Sir. Here is your ANUBIS briefing for " + day + ".",
      "Weather: " + (weather.status === "live" ? JSON.stringify(weather) : "Live weather is currently unavailable for " + city + "."),
      "Calendar and meetings: Google Calendar is not connected yet, so I cannot verify today's events.",
      "Important unread emails: " + (Array.isArray(gmail.messages) && gmail.messages.length ? JSON.stringify(gmail.messages) : "No connected Gmail accounts or no important unread emails were found."),
      "Tasks and deadlines: " + (due || "No dated active reminders were found.") + (actions.length ? "\nPending approvals: " + actions.length : ""),
      "ANUBIS projects and GitHub: " + projects.length + " active projects are registered. GitHub status: " + githubStatus + ".",
      "AHBA work reports: " + (ahba.status === "connected" ? JSON.stringify(ahba.reports) : String(ahba.note)),
      "Important news: " + (headlines || "No current headlines were retrieved."),
      "Recommended priorities: review due reminders, check pending approvals, and confirm your calendar before beginning the day.",
    ].join("\n\n");
  }

  const { data: saved, error: saveError } = await db.from("morning_briefs").upsert({
    owner_id: user.id, briefing_date: day, city, brief, briefing_data: data,
    status: "ready", generated_at: now.toISOString(), updated_at: now.toISOString(),
  }, { onConflict: "owner_id,briefing_date" }).select("id,briefing_date,city,brief,briefing_data,status,generated_at,read_at").single();
  if (saveError) return json({ error: "Briefing was generated but could not be saved: " + saveError.message }, 500);
  return json({ brief: saved, data });
});
