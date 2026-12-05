import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { AudioLines, Bell, CalendarDays, CloudSun, ExternalLink, Github, ListChecks, Newspaper, RefreshCw, ShieldCheck, Sparkles, FolderGit2 } from "lucide-react";

type BriefRecord = { id: string; briefing_date: string; city: string; brief: string; briefing_data: any; status: string; generated_at: string | null; read_at?: string | null };
type Props = { onSpeak: (text: string) => void };
const manilaDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const fmt = (value: unknown) => value ? new Date(String(value)).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }) : "No due date";

export default function MorningBrief({ onSpeak }: Props) {
  const [city, setCity] = useState(() => localStorage.getItem("anubis-morning-city") || "Quezon City, Philippines");
  const [record, setRecord] = useState<BriefRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("Daily preparation · 07:00 Asia/Manila");
  const [permission, setPermission] = useState(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  const [gmail, setGmail] = useState<any>(null);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailError, setGmailError] = useState("");

  const generate = useCallback(async (notify = true) => {
    if (!supabase || loading) return;
    setLoading(true); setError(""); setNote("Gathering weather, tasks, project activity, AHBA and news…");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("morning-brief", { body: { city } });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      const saved = data?.brief as BriefRecord | undefined;
      if (!saved) throw new Error("ANUBIS did not return a saved briefing.");
      setRecord(saved);
      setGmail(saved.briefing_data?.gmail ?? null);
      setNote("Briefing ready · " + fmt(saved.generated_at));
      if (notify && typeof Notification !== "undefined" && Notification.permission === "granted") {
        const key = "anubis-morning-notified-" + saved.briefing_date;
        if (localStorage.getItem(key) !== saved.id) {
          void navigator.serviceWorker.ready.then(reg => reg.showNotification("ANUBIS Morning Brief is ready", { body: "Your detailed briefing is ready. Open ANUBIS to listen.", icon: "/aarontanofficial-anubis-ai/anubis-icon.jpg", tag: "anubis-morning-" + saved.briefing_date, data: { url: "/aarontanofficial-anubis-ai/?brief=1" } }));
          localStorage.setItem(key, saved.id);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not prepare the morning brief.");
      setNote("Briefing could not be refreshed.");
    } finally { setLoading(false); }
  }, [city, loading]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!supabase) { setError("ANUBIS cloud service is not configured."); return; }
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || cancelled) return;
      const { data, error: readError } = await supabase.from("morning_briefs")
        .select("id,briefing_date,city,brief,briefing_data,status,generated_at,read_at")
        .eq("briefing_date", manilaDate()).maybeSingle();
      if (cancelled) return;
      if (readError) { setError(readError.message); return; }
      if (data) {
        setRecord(data as BriefRecord);
        setGmail((data as BriefRecord).briefing_data?.gmail ?? null);
        setNote(data.status === "ready" ? "Today's briefing · " + fmt(data.generated_at) : "Scheduled briefing queued · preparing live sources…");
      }
      const manilaTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
      const gmailCallback = new URLSearchParams(window.location.search).get("gmail");
      if (gmailCallback) {
        window.history.replaceState({}, "", window.location.pathname);
        if (gmailCallback === "connected") { setNote("Gmail connected. Refreshing your briefing…"); void generate(false); }
        else setGmailError("Google connection did not complete (" + gmailCallback + "). Please try again.");
      }
      if (data && data.status !== "ready") void generate(false);
      else if (!data && manilaTime >= "07:00") void generate(false);
      else if (!data) setNote("Next briefing scheduled for 07:00 Asia/Manila.");
      else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        const key = "anubis-morning-notified-" + data.briefing_date;
        if (localStorage.getItem(key) !== data.id) {
          void navigator.serviceWorker.ready.then(reg => reg.showNotification("ANUBIS Morning Brief is ready", { body: "Your detailed briefing is ready. Open ANUBIS to listen.", icon: "/aarontanofficial-anubis-ai/anubis-icon.jpg", tag: "anubis-morning-" + data.briefing_date, data: { url: "/aarontanofficial-anubis-ai/?brief=1" } }));
          localStorage.setItem(key, data.id);
        }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, []);

  const data = record?.briefing_data ?? {};
  const tasks = useMemo(() => Array.isArray(data.tasks) ? data.tasks : [], [data]);
  const projects = useMemo(() => Array.isArray(data.projects) ? data.projects : [], [data]);
  const articles = useMemo(() => Array.isArray(data.news?.articles) ? data.news.articles : [], [data]);
  const ahbaRows = useMemo(() => Array.isArray(data.ahba?.reports) ? data.ahba.reports : [], [data]);
  const weather = data.weather ?? {};

  const connectGmail = async () => {
    if (!supabase || gmailBusy) return;
    setGmailBusy(true); setGmailError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("gmail-oauth", { body: { action: "start" } });
      if (invokeError) throw invokeError;
      if (!data?.authUrl) throw new Error(data?.error || "Google authorization URL was not returned.");
      window.location.assign(data.authUrl);
    } catch (e) {
      setGmailError(e instanceof Error ? e.message : "Could not start Gmail connection.");
      setGmailBusy(false);
    }
  };

  const disconnectGmail = async (email: string) => {
    if (!supabase || !window.confirm("Disconnect " + email + " from ANUBIS?")) return;
    setGmailBusy(true); setGmailError("");
    try {
      const { error: invokeError } = await supabase.functions.invoke("gmail-oauth", { body: { action: "disconnect", email } });
      if (invokeError) throw invokeError;
      const { data } = await supabase.functions.invoke("gmail-inbox", { body: {} });
      setGmail(data ?? { status: "not_connected", accounts: [], messages: [] });
    } catch (e) { setGmailError(e instanceof Error ? e.message : "Could not disconnect Gmail."); }
    finally { setGmailBusy(false); }
  };

  const enableNotifications = async () => {
    if (typeof Notification === "undefined") { setPermission("unsupported"); return; }
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted") setNote("Browser notifications enabled on this device.");
    else setNote("Notifications were not enabled. You can change this in browser settings.");
  };

  return <section className="morning-brief-page">
    <div className="morning-brief-hero">
      <div>
        <span className="eyebrow">PERSONAL INTELLIGENCE · EVERY DAY</span>
        <h2>Good morning, <em>Sir.</em></h2>
        <p>Your 07:00 Manila briefing brings together the day ahead, active work, and important developments.</p>
        <small className="morning-brief-note">{note}</small>
      </div>
      <div className="morning-brief-mark"><Sparkles size={34}/><b>07:00</b><small>MANILA</small></div>
    </div>

    <div className="morning-brief-controls card">
      <label>Weather location<input className="compactinput" value={city} onChange={e => setCity(e.target.value)} onBlur={() => localStorage.setItem("anubis-morning-city", city)} placeholder="City, country"/></label>
      <div className="morning-brief-actions">
        <button className="wideaction" onClick={() => void generate(true)} disabled={loading}><RefreshCw size={14}/>{loading ? "Preparing…" : "Refresh briefing"}</button>
        <button className="wideaction" onClick={enableNotifications} disabled={permission === "granted" || permission === "unsupported"}><Bell size={14}/>{permission === "granted" ? "Notifications enabled" : "Enable notifications"}</button>
        <button className="wideaction morning-play" onClick={() => record?.brief && onSpeak(record.brief)} disabled={!record?.brief}><AudioLines size={15}/>Listen to briefing</button>
      </div>
      {error && <small className="formnote morning-error">{error}</small>}
      <small className="hint">Notifications appear while ANUBIS is open. Background push delivery requires additional push-service credentials; spoken playback starts only after you tap Listen.</small>
    </div>

    <div className="morning-brief-grid">
      <article className="card morning-source-card">
        <div className="cardhead"><b>WEATHER</b><CloudSun size={17}/></div>
        <h3>{weather.location || city}</h3>
        {weather.status === "live" && weather.current ? <>
          <div className="weather-temp">{Math.round(weather.current.temperature_2m)}°C</div>
          <p>Feels like {Math.round(weather.current.apparent_temperature)}°C · humidity {weather.current.relative_humidity_2m}% · wind {weather.current.wind_speed_10m} km/h</p>
          {weather.today && <small>Today · high {weather.today.high}° / low {weather.today.low}° · rain chance {weather.today.rain_probability ?? "—"}%</small>}
        </> : <p>Live weather unavailable for this location.</p>}
      </article>
      <article className="card morning-source-card">
        <div className="cardhead"><b>CALENDAR & MEETINGS</b><CalendarDays size={17}/></div>
        <h3>{data.calendar?.status === "connected" ? "Calendar connected" : "Google Calendar not connected"}</h3>
        <p>{data.calendar?.note || "Connect Google Calendar to include today's meetings and appointments."}</p>
        <small>Calendar events are never invented or inferred.</small>
      </article>
      <article className="card morning-source-card morning-email-card">
        <div className="cardhead"><b>GMAIL · IMPORTANT & UNREAD</b><ShieldCheck size={17}/></div>
        <h3>{(gmail?.accounts || []).length} connected account{(gmail?.accounts || []).length === 1 ? "" : "s"}</h3>
        <div className="morning-brief-actions">
          <button className="wideaction" onClick={() => void connectGmail()} disabled={gmailBusy}><ExternalLink size={14}/>{gmailBusy ? "Connecting…" : "Connect Gmail account"}</button>
        </div>
        {(gmail?.accounts || []).map((a: any) => <div className="morning-list-row" key={a.email}>
          <b>{a.email}</b><small>{a.status === "connected" ? (a.unread_important || 0) + " important unread" : a.status.replace(/_/g, " ")}</small>
          {a.status === "read_failed" && <small className="formnote morning-error">Gmail API {a.http_status || ""} · {a.reason || "Request failed"}</small>}
          {a.status === "reauthorization_required" && <small className="formnote morning-error">Google authorization expired or was revoked. Disconnect and reconnect this account.</small>}
          <button className="wideaction" onClick={() => void disconnectGmail(a.email)} disabled={gmailBusy}>Disconnect</button>
        </div>)}
        {(gmail?.messages || []).length ? gmail.messages.map((email: any) => <div className="morning-list-row" key={email.account + email.id}>
          <b>{email.subject}</b><small>{email.from} · {email.account}</small><p>{email.snippet}</p>
        </div>) : <p>{gmail?.note || "No important unread messages found, or Gmail is not connected."}</p>}
        <small>Read-only: ANUBIS cannot send, delete, archive, mark read, or modify messages.</small>
        {gmailError && <small className="formnote morning-error">{gmailError}</small>}
      </article>
      <article className="card morning-source-card">
        <div className="cardhead"><b>TASKS & DEADLINES</b><ListChecks size={17}/></div>
        <h3>{tasks.length} active reminders</h3>
        {tasks.length ? tasks.slice(0, 6).map((t: any) => <div className="morning-list-row" key={t.id}><b>{t.title}</b><small>{fmt(t.due_at)}</small></div>) : <p>No active reminders were found in your workspace.</p>}
      </article>
      <article className="card morning-source-card">
        <div className="cardhead"><b>ANUBIS PROJECTS & GITHUB</b><FolderGit2 size={17}/></div>
        <h3>{projects.length} active projects</h3>
        {projects.slice(0, 5).map((p: any) => <div className="morning-list-row" key={p.id}><b>{p.name}</b><small>{p.source_type} · updated {fmt(p.updated_at)}</small></div>)}
        {data.github?.repositories?.length ? data.github.repositories.slice(0, 4).map((r: any, i: number) => <div className="morning-list-row" key={r.name + i}><b>{r.name}</b><small>{r.open_issues} open issues · pushed {fmt(r.pushed_at)}</small>{(r.recent_commits || []).slice(0, 2).map((c: any, j: number) => <small key={j}>Commit: {c.message}</small>)}</div>) : <p>GitHub snapshots are unavailable or no GitHub projects are registered.</p>}
      </article>
      <article className="card morning-source-card">
        <div className="cardhead"><b>AHBA WORK REPORTS</b><ShieldCheck size={17}/></div>
        <h3>{data.ahba?.status === "connected" ? "Shared Workspace connected" : "AHBA report unavailable"}</h3>
        {ahbaRows.length ? ahbaRows.map((r: any) => <div className="morning-list-row" key={r.report_date}><b>{r.report_date} · {r.leonardo_updated ? "Leonardo updated" : "No Leonardo update detected"}</b><small>{r.imported_rows} imports · {r.manual_corrections} manual corrections</small></div>) : <p>{data.ahba?.note || "No AHBA report is available yet."}</p>}
      </article>
      <article className="card morning-source-card">
        <div className="cardhead"><b>IMPORTANT NEWS</b><Newspaper size={17}/></div>
        <h3>Philippines headlines</h3>
        {articles.length ? articles.map((a: any, i: number) => <div className="morning-list-row" key={a.url || i}><a href={a.url} target="_blank" rel="noreferrer">{a.title} <ExternalLink size={12}/></a><small>{a.source || "News source"} · {a.published_at || "Publication time unavailable"}</small></div>) : <p>Current headlines are unavailable.</p>}
      </article>
    </div>

    {record?.brief && <article className="card morning-brief-script">
      <div className="cardhead"><b>ANUBIS DAILY ASSESSMENT</b><AudioLines size={17}/></div>
      <pre>{record.brief}</pre>
      <button className="wideaction morning-play" onClick={() => onSpeak(record.brief)}><AudioLines size={15}/>Listen to full morning brief</button>
    </article>}
  </section>;
}
