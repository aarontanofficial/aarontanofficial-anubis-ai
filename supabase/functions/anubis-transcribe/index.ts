import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply({ error: "Sign in to ANUBIS first." }, 401);

  const groqKey = Deno.env.get("GROQ_API_KEY");
  if (!groqKey) return reply({ error: "GROQ_API_KEY is not configured in Supabase Edge Function secrets." }, 503);

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return reply({ error: "Choose a meeting audio file first." }, 400);
    const allowed = new Set(["audio/webm", "video/webm", "audio/mp4", "video/mp4", "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/ogg", "audio/mp4", "audio/x-m4a"]);
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!allowed.has(file.type) && !["webm", "mp4", "mp3", "wav", "ogg", "m4a", "mpeg", "mpga"].includes(ext)) {
      return reply({ error: "Unsupported audio format. Use WEBM, MP4, MP3, WAV, OGG or M4A." }, 415);
    }
    if (file.size < 1024) return reply({ error: "The audio file is empty or too short." }, 400);
    if (file.size > 20 * 1024 * 1024) return reply({ error: "This upload exceeds ANUBIS's 20 MB limit. Use a shorter recording or compress it before uploading." }, 413);

    const outgoing = new FormData();
    outgoing.append("file", file, file.name || "meeting-audio.webm");
    outgoing.append("model", "whisper-large-v3-turbo");
    outgoing.append("response_format", "verbose_json");
    outgoing.append("temperature", "0");
    const language = String(form.get("language") ?? "").trim();
    if (language && /^[a-z]{2}$/i.test(language)) outgoing.append("language", language);
    const prompt = String(form.get("prompt") ?? "").trim().slice(0, 900);
    if (prompt) outgoing.append("prompt", prompt);

    const transcribe = async (forcedLanguage?: string) => {
      const attempt = new FormData();
      attempt.append("file", file, file.name || "voice-command.wav");
      attempt.append("model", "whisper-large-v3-turbo");
      attempt.append("response_format", "verbose_json");
      attempt.append("temperature", "0");
      if (forcedLanguage) attempt.append("language", forcedLanguage);
      if (prompt) attempt.append("prompt", prompt);
      const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: "Bearer " + groqKey },
        body: attempt,
        signal: AbortSignal.timeout(120000),
      });
      const data = await response.json().catch(() => ({}));
      return { response, data };
    };

    let { response, data } = await transcribe(language || undefined);
    if (!response.ok) {
      const message = typeof data?.error?.message === "string" ? data.error.message : "The transcription provider rejected the audio.";
      return reply({ error: message }, response.status >= 500 ? 502 : response.status);
    }

    // Whisper occasionally misidentifies short Filipino/Taglish commands as an
    // unrelated language. Retry only those cases with Tagalog as a language
    // hint; ordinary English/Tagalog detections incur no second provider call.
    const detected = String(data?.language ?? "").toLowerCase();
    const supportedSpeech = /^(en|english|tl|tagalog|filipino|fil)$/i.test(detected);
    let retriedWithTagalog = false;
    if (!language && detected && !supportedSpeech) {
      const retry = await transcribe("tl");
      if (retry.response.ok && typeof retry.data?.text === "string" && retry.data.text.trim()) {
        response = retry.response;
        data = retry.data;
        retriedWithTagalog = true;
      }
    }
    return reply({
      text: typeof data?.text === "string" ? data.text : "",
      language: typeof data?.language === "string" ? data.language : null,
      segments: Array.isArray(data?.segments) ? data.segments : [],
      model: "whisper-large-v3-turbo",
      duration: typeof data?.duration === "number" ? data.duration : null,
      retriedWithTagalog,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transcription failed.";
    return reply({ error: message }, 500);
  }
});
