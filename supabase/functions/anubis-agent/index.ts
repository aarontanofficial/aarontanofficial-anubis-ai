import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization");
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  const model = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";

  if (!supabaseUrl || !supabaseAnonKey || !authorization) {
    return json({ error: "Authentication is required." }, 401);
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return json({ error: "Your session is invalid or expired." }, 401);
  }
  if (!geminiKey) {
    return json({ error: "Gemini is not configured. Add GEMINI_API_KEY to Supabase Edge Function secrets." }, 503);
  }

  let body: { message?: string; history?: Array<{ role: string; text: string }> };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON request." }, 400);
  }

  const message = String(body.message ?? "").trim();
  if (!message || message.length > 8000) {
    return json({ error: "Message must contain 1–8000 characters." }, 400);
  }

  const history = (Array.isArray(body.history) ? body.history : [])
    .slice(-8)
    .map((item) => ({
      role: item.role === "user" ? "user" : "model",
      parts: [{ text: String(item.text ?? "").slice(0, 4000) }],
    }))
    .filter((item) => item.parts[0].text.length > 0);

  const systemInstruction = [
    "You are ANUBIS, a capable, warm, concise personal AI operator.",
    "Autonomy policy: balanced. You may explain, analyze, summarize, plan, and prepare work.",
    "Never claim to have accessed a project, changed a file, executed a command, or completed an action unless a connected tool actually did it.",
    "No project connectors or execution tools are enabled in this foundation release. Be transparent about this limitation.",
    "Do not request or expose passwords, access tokens, API keys, or other secrets.",
    "For destructive, production, permission, deployment, credential, or irreversible actions, require explicit confirmation after explaining the exact target and impact.",
    "When project context is missing, ask for the relevant authorized connection or information.",
    "Keep answers natural and helpful. You may respond as a spoken assistant.",
  ].join(" ");

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [...history, { role: "user", parts: [{ text: message }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: 2048 },
        }),
      },
    );

    const data = await response.json();
    if (!response.ok) {
      const providerMessage = data?.error?.message;
      return json(
        { error: typeof providerMessage === "string" ? providerMessage : "Gemini request failed." },
        502,
      );
    }

    const reply = Array.isArray(data?.candidates?.[0]?.content?.parts)
      ? data.candidates[0].content.parts
          .filter((part: { text?: string }) => typeof part.text === "string")
          .map((part: { text: string }) => part.text)
          .join("\n")
      : "";

    return json({
      reply: reply || "I received that, but Gemini returned no text. Please try rephrasing.",
    });
  } catch {
    return json({ error: "Could not reach Gemini. Please try again." }, 502);
  }
});
