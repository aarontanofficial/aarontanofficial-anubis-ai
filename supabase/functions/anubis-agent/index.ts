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

type ChatMessage = { role: "user" | "assistant"; content: string };

const systemInstruction = [
  "You are ANUBIS, the user's personal AI operator powered primarily by OpenAI, with Gemini as an automatic backup.",
  "Be capable, warm, concise, proactive, and natural. You may speak like a polished JARVIS-style assistant without pretending to be human.",
  "Autonomy policy: balanced. You may explain, analyze, summarize, plan, draft, and prepare work.",
  "Never claim to have accessed a project, changed a file, executed a command, or completed an action unless a connected tool actually did it.",
  "No project connectors or execution tools are enabled in this foundation release. Be transparent about this limitation.",
  "Do not request or expose passwords, access tokens, API keys, or other secrets.",
  "For destructive, production, permission, deployment, credential, or irreversible actions, require explicit confirmation after explaining the exact target and impact.",
  "When project context is missing, ask for the relevant authorized connection or information.",
  "Keep answers useful and easy to understand. You may respond as a spoken assistant.",
].join(" ");

function extractOpenAIText(data: any): string {
  if (typeof data?.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const chunks: string[] = [];
  for (const item of Array.isArray(data?.output) ? data.output : []) {
    if (item?.type !== "message" || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type === "output_text" && typeof part.text === "string") chunks.push(part.text);
    }
  }
  return chunks.join("\n").trim();
}

async function askOpenAI(apiKey: string, model: string, history: ChatMessage[], message: string) {
  const input = [
    ...history.map((item) => ({ role: item.role, content: item.content })),
    { role: "user", content: message },
  ];
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      instructions: systemInstruction,
      input,
      max_output_tokens: 2048,
    }),
    signal: AbortSignal.timeout(45000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.error?.message;
    throw new Error(typeof detail === "string" ? detail : `OpenAI request failed (${response.status}).`);
  }
  const reply = extractOpenAIText(data);
  if (!reply) throw new Error("OpenAI returned no text.");
  return reply;
}

async function askGemini(apiKey: string, model: string, history: ChatMessage[], message: string) {
  const contents = [
    ...history.map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 2048 },
      }),
      signal: AbortSignal.timeout(45000),
    },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.error?.message;
    throw new Error(typeof detail === "string" ? detail : `Gemini request failed (${response.status}).`);
  }
  const reply = Array.isArray(data?.candidates?.[0]?.content?.parts)
    ? data.candidates[0].content.parts
        .filter((part: { text?: string }) => typeof part.text === "string")
        .map((part: { text: string }) => part.text)
        .join("\n")
        .trim()
    : "";
  if (!reply) throw new Error("Gemini returned no text.");
  return reply;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization");
  if (!supabaseUrl || !supabaseAnonKey || !authorization) {
    return json({ error: "Authentication is required." }, 401);
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ error: "Your session is invalid or expired." }, 401);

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

  const history: ChatMessage[] = (Array.isArray(body.history) ? body.history : [])
    .slice(-8)
    .map((item) => ({
      role: item.role === "assistant" ? "assistant" as const : "user" as const,
      content: String(item.text ?? "").slice(0, 4000),
    }))
    .filter((item) => item.content.length > 0);

  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  const openaiModel = Deno.env.get("OPENAI_MODEL") || "gpt-6.2-sol";
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  const geminiModel = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";

  const failures: string[] = [];

  if (openaiKey) {
    try {
      const reply = await askOpenAI(openaiKey, openaiModel, history, message);
      return json({ reply, provider: "openai", model: openaiModel, fallbackUsed: false });
    } catch (error) {
      failures.push(`OpenAI: ${error instanceof Error ? error.message : "request failed"}`);
      console.error("OpenAI primary provider failed; attempting Gemini fallback.");
    }
  } else {
    failures.push("OpenAI: OPENAI_API_KEY is not configured.");
  }

  if (geminiKey) {
    try {
      const reply = await askGemini(geminiKey, geminiModel, history, message);
      return json({
        reply,
        provider: "gemini",
        model: geminiModel,
        fallbackUsed: true,
        notice: "OpenAI was unavailable, so ANUBIS used its Gemini backup.",
      });
    } catch (error) {
      failures.push(`Gemini: ${error instanceof Error ? error.message : "request failed"}`);
      console.error("Both AI providers failed.");
    }
  } else {
    failures.push("Gemini: GEMINI_API_KEY is not configured.");
  }

  return json({
    error: "ANUBIS could not reach either AI provider. Check the configured API keys and provider usage limits.",
    diagnostics: failures,
  }, 503);
});
