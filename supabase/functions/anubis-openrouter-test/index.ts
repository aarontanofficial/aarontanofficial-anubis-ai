import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEM = "You are ANUBIS, a capable, warm, concise personal AI assistant. This is a controlled provider evaluation. Do not claim access to personal data, tools, files, or systems. Answer the user's request directly and naturally. Match the language used by the user. For Taglish, use natural Filipino-English code-switching.";
const MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free";
const URL = "https://openrouter.ai/api/v1/chat/completions";

async function callModel(apiKey: string, messages: Array<{role: string; content: string}>, tools?: unknown) {
  const started = Date.now();
  const payload: Record<string, unknown> = {
    model: MODEL,
    messages,
    temperature: 0.2,
    max_tokens: 220,
    stream: false,
  };
  if (tools) {
    payload.tools = tools;
    payload.tool_choice = "required";
  }
  const response = await fetch(URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://aarontanofficial.github.io/aarontanofficial-anubis-ai/",
      "X-Title": "ANUBIS Provider Evaluation",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45000),
  });
  const latencyMs = Date.now() - started;
  const raw = await response.text();
  let data: any;
  try { data = JSON.parse(raw); } catch { data = null; }
  if (!response.ok) {
    const message = typeof data?.error?.message === "string" ? data.error.message : "OpenRouter returned an error.";
    return { ok: false, http_status: response.status, error: message.slice(0, 350), latency_ms: latencyMs };
  }
  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  const reply = typeof content === "string" ? content : Array.isArray(content)
    ? content.map((part: any) => typeof part?.text === "string" ? part.text : "").join("")
    : "";
  return {
    ok: true,
    model: data?.model ?? null,
    reply,
    tool_calls: Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [],
    finish_reason: choice?.finish_reason ?? null,
    usage: data?.usage ? {
      prompt_tokens: data.usage.prompt_tokens ?? null,
      completion_tokens: data.usage.completion_tokens ?? null,
      total_tokens: data.usage.total_tokens ?? null,
      cost: data.usage.cost ?? null,
    } : null,
    latency_ms: latencyMs,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return json({ ok: false, stage: "authentication", error: "A signed-in Supabase user session is required." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  let supabaseKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!supabaseKey) {
    try {
      const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
      supabaseKey = keys.default ?? "";
    } catch { /* no publishable key available */ }
  }
  if (!supabaseUrl || !supabaseKey) {
    return json({ ok: false, stage: "authentication", error: "Supabase Auth verification is not configured for this test function." }, 503);
  }
  const authClient = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData?.user) {
    return json({ ok: false, stage: "authentication", error: "The Supabase user session is invalid or expired. Sign in again and retry." }, 401);
  }

  const apiKey = Deno.env.get("OPENROUTER_API_KEY");
  if (!apiKey) {
    return json({ ok: false, stage: "configuration", error: "OPENROUTER_API_KEY is not available to this Edge Function. Confirm the secret name in Supabase Edge Function Secrets." }, 503);
  }

  const tests: Array<{name: string; messages: Array<{role: string; content: string}>; tools?: unknown}> = [
    {
      name: "english",
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: "In two short sentences, explain how you would help me review a project without pretending you already accessed its files." }],
    },
    {
      name: "filipino",
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: "May tatlong pending task ako ngayon. Paano mo ako matutulungan na unahin ang pinakamahalaga? Sagutin mo sa natural na Filipino." }],
    },
    {
      name: "taglish",
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: "ANUBIS, paki-check kung ano ang best next step sa project ko. Wala ka pang project data, so ask me what you need. Natural Taglish please." }],
    },
    {
      name: "conversation_context",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: "Project Orion is currently in testing. Remember that." },
        { role: "assistant", content: "Understood. Project Orion is currently in testing." },
        { role: "user", content: "Which project is in testing, and what is its status?" },
      ],
    },
    {
      name: "tool_selection",
      messages: [
        { role: "system", content: SYSTEM + " When an available function is needed, call it with valid arguments. Do not invent its result." },
        { role: "user", content: "Check the current system health using the available system status function." },
      ],
      tools: [{
        type: "function",
        function: {
          name: "get_system_status",
          description: "Retrieve the current status and health of the ANUBIS test service.",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      }],
    },
  ];

  const results = [];
  let toolSelectionPassed = false;
  for (const test of tests) {
    try {
      const result = await callModel(apiKey, test.messages, test.tools);
      let passed = result.ok;
      if (test.name === "tool_selection") {
        const calls = Array.isArray(result.tool_calls) ? result.tool_calls : [];
        toolSelectionPassed = calls.some((call: any) => {
          if (call?.function?.name !== "get_system_status") return false;
          try {
            const args = typeof call.function.arguments === "string"
              ? JSON.parse(call.function.arguments)
              : call.function.arguments;
            return args !== null && typeof args === "object" && !Array.isArray(args);
          } catch { return false; }
        });
        passed = result.ok && toolSelectionPassed;
      }
      results.push({ test: test.name, ...result, passed });
    } catch (error) {
      results.push({
        test: test.name,
        ok: false,
        passed: false,
        error: error instanceof Error && error.name === "TimeoutError" ? "OpenRouter request timed out." : "Network or response parsing failure while contacting OpenRouter.",
      });
    }
  }

  const successes = results.filter((r: any) => r.ok).length;
  const modelIds = [...new Set(results.filter((r: any) => r.ok && r.model).map((r: any) => r.model))];
  return json({
    ok: successes === tests.length && toolSelectionPassed,
    stage: "openrouter_evaluation",
    provider: "openrouter",
    requested_model: MODEL,
    actual_models_used: modelIds,
    test_count: tests.length,
    passed_requests: successes,
    tool_selection_passed: toolSelectionPassed,
    manual_review_required: ["english", "filipino", "taglish", "conversation_context"],
    results,
    billing_safeguard: "Pinned to the explicit :free model ID. No automatic fallback, paid model, or credit purchase is configured; an unavailable or rate-limited endpoint fails the test.",
    production_changed: false,
    note: "Tool selection is evaluated only; no tool is executed. Natural-language quality and context behavior require human review.",
  });
});