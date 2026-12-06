# Fix "Couldn't reach the AI" — 3 steps (dashboard, no command line)

**Cause:** the Worker you deployed still has the placeholder `https://YOUR-USERNAME.github.io` as its allowed site.
It therefore refuses your real site, and the browser reports that as a network/CORS failure.

## 1. Update the Worker code
Cloudflare dashboard → Workers & Pages → `flat-waterfall-436c` → **Edit code** → select all →
paste the new `deepseek-proxy-worker.js` → **Deploy**.

## 2. Set two variables
Worker → **Settings → Variables and secrets** → Add:

| Name | Type | Value |
|---|---|---|
| `DEEPSEEK_KEY` | **Secret** | your NEW DeepSeek key (revoke the one pasted in chat) |
| `ALLOWED_ORIGINS` | Text | your site origin, e.g. `https://yourname.github.io` |

Origin = scheme + host only. Page `https://yourname.github.io/polish/` → origin `https://yourname.github.io`
(no `/polish`, no trailing slash). Several sites: separate with commas. Save/Deploy again.

## 3. Check it
- Open `https://flat-waterfall-436c.josephsanjari1996.workers.dev` in a browser → you should see
  `"keyConfigured": true`.
- Open your site with `#aidev` on the end (`https://yourname.github.io/polish/#aidev`) →
  My Polish → ⚙ Settings → **🩺 Test connection**. It says exactly what is missing.
- Visitors (no `#aidev`) just see the chat — no key box, no settings.

Upload to the site repo: `a1polish.html`, `ai-helper.js` (Worker URL is already set inside), and the other `.js` files.
Never put the DeepSeek key in any file.


## Backend voice messages

`POST /voice` on the same Worker accepts multipart `audio`, `language` (`auto`, `pl`, or `en`), and JSON `messages`. It returns `{ "transcript": "…", "reply": "…" }`. The existing JSON text-chat endpoint is unchanged.

Add a **Workers AI binding** named `AI` to `flat-waterfall-436c`. It runs `@cf/openai/whisper-large-v3-turbo`; the existing `DEEPSEEK_KEY` is used for tutor replies. Preserve existing secrets and `ALLOWED_ORIGINS` when deploying. No OpenAI API key is used. Add a Rate Limiting binding `VOICE_RL` with 8 requests per 60 seconds (namespace 1042), enable Worker logs and traces, and deploy the updated `deepseek-proxy-worker.js` before the frontend files. Do not log request audio or transcripts.

The server bounds uploads to 2 MB of audio plus 64 KB form overhead, rejects unsupported content types and origins, and returns explicit errors for rate limits, empty speech, and unavailable providers. Notes are not persisted by the Worker. Cloudflare Workers AI usage is billed or limited according to your account plan. Diagnostics at the Worker URL should report both `keyConfigured: true` and `voiceConfigured: true`.

Checks: `node tests/voice-worker.test.mjs` runs backend contract tests. `node tests/voice-browser.cjs` runs browser integration checks with Playwright installed and Chromium available; `PLAYWRIGHT_MODULE` and `CHROMIUM_PATH` can override their paths. It uses a simulated microphone with native MediaRecorder, intercepted AI responses, and no browser SpeechRecognition. The browser checks cover immediate upload on release, slide-left cancellation, swipe-up locking, retry, keyboard controls, microphone cleanup, and mobile layout. Live backend transcription was also verified using a seven-second public Whisper audio fixture converted to WebM/Opus.

## Explicit speech language and portable audio

The frontend defaults to `language=pl`, with an explicit English choice (`en`) inside both AI voice controls. Recordings are normalized locally to 16 kHz, mono, signed 16-bit PCM WAV. The existing Worker already accepts this format and language hint, so this frontend fix does not require replacing the deployed Worker or changing its bindings/secrets. Preserve support for legacy `auto` clients until they update.

Run `node tests/voice-codec.cjs` with Playwright available to exercise public-domain fixtures in WAV, AAC and WebM, plus local rejection of broken and silent recordings. `tests/fixtures/README.txt` records the source. Versioned AI script URLs and the new service-worker cache prevent old/new dependency mismatches.
