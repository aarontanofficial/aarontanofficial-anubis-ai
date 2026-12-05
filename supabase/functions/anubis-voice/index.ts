import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

// Conservative app-level guard below ElevenLabs' advertised free allowance.
// No paid fallback, overage, or automatic top-up is implemented.
const MONTHLY_CHARACTER_LIMIT = 8000;
const MAX_REQUEST_CHARACTERS = 1800;
const DEFAULT_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb"; // George — British masculine voice
const DEFAULT_MODEL_ID = "eleven_v4_turbo";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("ELEVENLABS_API_KEY");
  const authorization = req.headers.get("Authorization");
  if (!url || !anon || !serviceKey || !authorization) {
    return json({ error: "ANUBIS voice authentication is not configured." }, 503);
  }
  if (!apiKey) {
    return json({ error: "ElevenLabs is not connected yet. Add ELEVENLABS_API_KEY to Supabase Edge Function secrets." }, 503);
  }

  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: "Sign in to use ANUBIS neural voice." }, 401);

  let body: { text?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const rawText = String(body.text ?? "").replace(/\s+/g, " ").trim();
  if (!rawText) return json({ error: "There is no text to speak." }, 400);
  if (rawText.length > MAX_REQUEST_CHARACTERS) {
    return json({ error: "This reply is too long for one voice request. Ask ANUBIS to shorten it." }, 413);
  }

  // Expressive direction is kept server-side so all clients share one voice identity.
  const text = "[calm, confident] " + rawText;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: quota, error: quotaError } = await admin.rpc("consume_anubis_voice_characters", {
    p_user_id: user.id,
    p_characters: rawText.length,
    p_monthly_limit: MONTHLY_CHARACTER_LIMIT,
  });
  if (quotaError) {
    console.error("Voice quota check failed", quotaError.message);
    return json({ error: "ANUBIS could not verify the monthly voice allowance." }, 503);
  }
  const usage = Array.isArray(quota) ? quota[0] : quota;
  if (!usage?.allowed) {
    return json({
      code: "VOICE_MONTHLY_LIMIT",
      error: "The 8,000-character neural voice allowance has been reached for this month. ANUBIS can continue using the device voice until the allowance resets.",
      characters_used: usage?.characters_used ?? MONTHLY_CHARACTER_LIMIT,
      monthly_limit: MONTHLY_CHARACTER_LIMIT,
    }, 429);
  }

  const voiceId = Deno.env.get("ELEVENLABS_VOICE_ID") || DEFAULT_VOICE_ID;
  const modelId = Deno.env.get("ELEVENLABS_MODEL_ID") || DEFAULT_MODEL_ID;
  const response = await fetch(
    "https://api.elevenlabs.io/v1/text-to-speech/" + encodeURIComponent(voiceId) + "?output_format=mp3_44100_128",
    {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json", "Accept": "audio/mpeg" },
      body: JSON.stringify({
        text,
        model_id: modelId,
        // v4 Turbo uses stability and similarity; style/speaker_boost are not sent.
        voice_settings: { stability: 0.38, similarity_boost: 0.78 },
      }),
      signal: AbortSignal.timeout(25000),
    },
  );

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 400);
    console.error("ElevenLabs TTS failed", response.status, detail);
    return json({
      error: response.status === 401 || response.status === 403
        ? "ElevenLabs rejected the API key or voice access. Check the Supabase voice secrets."
        : response.status === 429
          ? "ElevenLabs is temporarily rate-limiting voice generation. Try again shortly."
          : "Neural voice generation failed. ANUBIS can use the device voice instead.",
    }, response.status === 429 ? 429 : 502);
  }

  const audio = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let i = 0; i < audio.length; i += 0x8000) {
    binary += String.fromCharCode(...audio.subarray(i, i + 0x8000));
  }
  return json({
    audio_base64: btoa(binary),
    mime_type: "audio/mpeg",
    provider: "elevenlabs",
    voice: "George",
    model: modelId,
    characters_used: usage.characters_used,
    monthly_limit: MONTHLY_CHARACTER_LIMIT,
    characters_remaining: Math.max(0, MONTHLY_CHARACTER_LIMIT - usage.characters_used),
  });
});
