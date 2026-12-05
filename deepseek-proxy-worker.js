/* Cloudflare Worker — keeps the DeepSeek key off your website and limits abuse.

   SETUP (dashboard):  Workers & Pages -> your worker -> Edit code -> paste this file -> Deploy.
   Then Settings -> Variables and secrets:
     DEEPSEEK_KEY     (type: Secret)  = your DeepSeek key
     ALLOWED_ORIGINS  (type: Text)    = your site origin, e.g. https://yourname.github.io
                                        (several: comma-separated; "*" = allow any site, testing only)
   Origin = scheme + host only. NO path, NO trailing slash:
     page  https://yourname.github.io/polish/   ->  origin  https://yourname.github.io

   Open the Worker URL in a browser to see a status page that tells you what is missing. */

const ALLOWED = ["https://YOUR-USERNAME.github.io"]; /* fallback if ALLOWED_ORIGINS is not set */
const MODEL = "deepseek-chat";  /* forced server-side */
const MAX_MESSAGES = 12;
const MAX_CHARS = 2500;
const MAX_TOKENS = 700;
const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const MAX_VOICE_BODY = MAX_AUDIO_BYTES + 64 * 1024;
const AUDIO_TYPES = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/mpeg"]);

async function readLimited(request, limit) {
  if (Number(request.headers.get("Content-Length")) > limit) throw Object.assign(new Error("Recording is too large."), { status: 413 });
  const reader = request.body?.getReader();
  if (!reader) throw Object.assign(new Error("Missing request body."), { status: 400 });
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw Object.assign(new Error("Recording is too large."), { status: 413 }); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

function cleanMessages(messages, limit = MAX_MESSAGES) {
  if (!Array.isArray(messages)) throw Object.assign(new Error("Invalid conversation."), { status: 400 });
  return messages.slice(-limit).map(m => ({
    role: ["system", "user", "assistant"].includes(m?.role) ? m.role : "user",
    content: String(m?.content || "").slice(0, MAX_CHARS)
  }));
}

async function voiceConversation(req, env, json) {
  if (!env.AI) return json(503, { error: "Voice transcription is not configured." });
  if (env.VOICE_RL) {
    const { success } = await env.VOICE_RL.limit({ key: req.headers.get("CF-Connecting-IP") || "unknown" });
    if (!success) return json(429, { error: "Too many voice messages. Please wait a minute." });
  }
  const contentType = req.headers.get("Content-Type") || "";
  if (!contentType.startsWith("multipart/form-data;")) return json(415, { error: "Send an audio recording as multipart form data." });
  let form;
  try {
    const bytes = await readLimited(req, MAX_VOICE_BODY);
    form = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
  } catch (e) { return json(e.status || 400, { error: e.status === 413 ? e.message : "Invalid audio upload." }); }
  const audio = form.get("audio");
  if (!audio || typeof audio.arrayBuffer !== "function" || !audio.size) return json(400, { error: "The recording is empty." });
  if (audio.size > MAX_AUDIO_BYTES) return json(413, { error: "Recording is too large. Keep voice notes under one minute." });
  if (!AUDIO_TYPES.has(audio.type.split(";")[0].toLowerCase())) return json(415, { error: "Unsupported audio format." });
  const language = form.get("language") || "auto";
  if (!["auto", "pl", "en"].includes(language)) return json(400, { error: "Choose Auto, Polish, or English." });
  let messages;
  try { messages = cleanMessages(JSON.parse(form.get("messages") || "[]"), MAX_MESSAGES - 1); }
  catch { return json(400, { error: "Invalid conversation." }); }
  let result;
  try {
    const bytes = new Uint8Array(await audio.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    result = await env.AI.run("@cf/openai/whisper-large-v3-turbo", {
      audio: btoa(binary), task: "transcribe", vad_filter: true,
      ...(language === "auto" ? {} : { language })
    });
  } catch (e) {
    console.error(JSON.stringify({ event: "voice_transcription_failed", name: e.name }));
    return json(502, { error: "Could not transcribe this recording. Please retry." });
  }
  const transcript = String(result?.text || "").trim();
  if (!transcript) return json(422, { error: "No speech was detected. Try recording again." });
  messages.push({ role: "user", content: transcript.slice(0, MAX_CHARS) });
  try {
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.DEEPSEEK_KEY },
      body: JSON.stringify({ model: MODEL, messages, temperature: 0.5, max_tokens: MAX_TOKENS }),
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) return json(response.status === 429 ? 429 : 502, { error: "Your recording was transcribed, but the tutor could not reply. Please retry.", transcript });
    const data = await response.json();
    const reply = data?.choices?.[0]?.message?.content?.trim();
    if (!reply) throw new Error("Empty reply");
    return json(200, { transcript, reply });
  } catch (e) {
    console.error(JSON.stringify({ event: "voice_reply_failed", name: e.name }));
    return json(502, { error: "Your recording was transcribed, but the tutor could not reply. Please retry.", transcript });
  }
}

const originList = env => {
  const l = (env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim().replace(/\/+$/, "")).filter(Boolean);
  return l.length ? l : ALLOWED;
};

export default {
  async fetch(req, env) {
    const list = originList(env);
    const origin = req.headers.get("Origin") || "";
    const any = list.includes("*");
    const ok = any || list.includes(origin);
    const cors = {
      "Access-Control-Allow-Origin": ok ? (any ? "*" : origin) : list[0],
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Vary": "Origin"
    };
    const json = (status, obj, c) => new Response(JSON.stringify(obj), { status, headers: { ...(c || cors), "Content-Type": "application/json", "Cache-Control": "no-store" } });

    /* Status / diagnostics (no secrets). CORS open so the app's "Test connection" button can read it. */
    if (req.method === "GET") {
      return json(200, {
        status: "ok",
        keyConfigured: !!env.DEEPSEEK_KEY,
        voiceConfigured: !!env.AI,
        rateLimit: !!env.RL,
        allowedOrigins: list,
        yourOrigin: origin || "(none — opened directly in the browser)",
        yourOriginAllowed: ok,
        hint: !env.DEEPSEEK_KEY ? "Add the DEEPSEEK_KEY secret." : (!ok && origin ? "Set ALLOWED_ORIGINS to " + origin : "Looks good.")
      }, { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" });
    }
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST") return json(405, { error: "method not allowed" });
    if (!ok) return json(403, { error: "origin not allowed", yourOrigin: origin });
    if (!env.DEEPSEEK_KEY) return json(500, { error: "DEEPSEEK_KEY secret is not set" });

    if (env.RL) {
      const ip = req.headers.get("CF-Connecting-IP") || "unknown";
      const { success } = await env.RL.limit({ key: ip });
      if (!success) return json(429, { error: "rate limited" });
    }

    if (new URL(req.url).pathname === "/voice") return voiceConversation(req, env, json);

    let body;
    try { body = await req.json(); } catch (e) { return json(400, { error: "bad json" }); }
    if (!Array.isArray(body.messages) || !body.messages.length) return json(400, { error: "no messages" });

    const messages = body.messages.slice(-MAX_MESSAGES).map(m => ({
      role: ["system", "user", "assistant"].includes(m.role) ? m.role : "user",
      content: String(m.content || "").slice(0, MAX_CHARS)
    }));
    const payload = {
      model: MODEL,
      messages,
      temperature: Math.min(Math.max(Number(body.temperature) || 0.5, 0), 1),
      max_tokens: Math.min(Number(body.max_tokens) || MAX_TOKENS, MAX_TOKENS)
    };
    if (body.response_format && body.response_format.type === "json_object") payload.response_format = { type: "json_object" };

    const r = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.DEEPSEEK_KEY },
      body: JSON.stringify(payload)
    });
    return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
  }
};
