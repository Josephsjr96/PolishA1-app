import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../deepseek-proxy-worker.js';

const origin = 'https://josephsjr96.github.io';
const audio = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]);
const baseEnv = () => ({ DEEPSEEK_KEY: 'test-secret', ALLOWED_ORIGINS: origin, AI: { run: async () => ({ text: 'Dzień dobry' }) } });
function upload({ language = 'auto', type = 'audio/webm', messages = '[{"role":"system","content":"Polish tutor"}]', file = audio, requestOrigin = origin } = {}) {
  const form = new FormData();
  form.append('audio', new Blob([file], { type }), 'voice.webm');
  form.append('language', language); form.append('messages', messages);
  return new Request('https://voice.test/voice', { method: 'POST', headers: { Origin: requestOrigin }, body: form });
}
test('real multipart audio reaches server transcription, then transcript reaches chat', async () => {
  const env = baseEnv(); let inputs, payload;
  env.AI.run = async (model, input) => { assert.equal(model, '@cf/openai/whisper-large-v3-turbo'); inputs = input; return { text: 'Dzień dobry' }; };
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { assert.equal(url, 'https://api.deepseek.com/chat/completions'); payload = JSON.parse(opts.body); return Response.json({ choices: [{ message: { content: 'Good morning!' } }] }); };
  try {
    const res = await worker.fetch(upload({ language: 'pl' }), env);
    assert.equal(res.status, 200); assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await res.json(), { transcript: 'Dzień dobry', reply: 'Good morning!' });
    assert.equal(inputs.language, 'pl'); assert.equal(inputs.task, 'transcribe');
    assert.deepEqual(new Uint8Array(Buffer.from(inputs.audio, 'base64')), audio);
    assert.deepEqual(payload.messages.at(-1), { role: 'user', content: 'Dzień dobry' });
    assert.equal(payload.messages[0].content, 'Polish tutor');
  } finally { globalThis.fetch = oldFetch; }
});
test('origin, format, language, conversation and size are validated before inference', async () => {
  const env = baseEnv(); env.AI.run = () => { throw new Error('inference must not run'); };
  for (const [options, status] of [
    [{ requestOrigin: 'https://evil.example' }, 403], [{ type: 'text/plain' }, 415],
    [{ language: 'bad' }, 400], [{ messages: '{}' }, 400], [{ messages: '{' }, 400],
    [{ file: '' }, 400], [{ file: new Uint8Array(2 * 1024 * 1024 + 1) }, 413]
  ]) assert.equal((await worker.fetch(upload(options), env)).status, status, JSON.stringify(options.language || status));
});
test('chunked uploads are bounded even without Content-Length', async () => {
  let cancelled = false;
  const body = new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(1024 * 1024)); }, cancel() { cancelled = true; } });
  const req = new Request('https://voice.test/voice', { method: 'POST', duplex: 'half', headers: { Origin: origin, 'Content-Type': 'multipart/form-data; boundary=test' }, body });
  assert.equal((await worker.fetch(req, baseEnv())).status, 413);
  assert.equal(cancelled, true);
});
test('configuration and rate limits fail safely', async () => {
  assert.equal((await worker.fetch(upload(), { ...baseEnv(), AI: undefined })).status, 503);
  assert.equal((await worker.fetch(upload(), { ...baseEnv(), VOICE_RL: { limit: async () => ({ success: false }) } })).status, 429);
});
test('transcription and no-speech failures return actionable errors', async () => {
  const env = baseEnv();
  env.AI.run = async () => { throw new Error('provider failed'); };
  assert.equal((await worker.fetch(upload(), env)).status, 502);
  env.AI.run = async () => ({ text: '  ' });
  assert.equal((await worker.fetch(upload(), env)).status, 422);
});
test('auto language is detected server-side and failed replies retain transcript', async () => {
  const env = baseEnv();
  env.AI.run = async (_, inputs) => { assert.equal('language' in inputs, false); return { text: 'Cześć' }; };
  const oldFetch = globalThis.fetch; globalThis.fetch = async () => new Response('', { status: 429 });
  try {
    const result = await worker.fetch(upload(), env);
    assert.equal(result.status, 429); assert.equal((await result.json()).transcript, 'Cześć');
  } finally { globalThis.fetch = oldFetch; }
});
test('CORS preflight allows voice uploads and diagnostics report configuration', async () => {
  const preflight = await worker.fetch(new Request('https://voice.test/voice', { method: 'OPTIONS', headers: { Origin: origin } }), baseEnv());
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Content-Type/);
  const status = await worker.fetch(new Request('https://voice.test'), baseEnv());
  assert.equal((await status.json()).voiceConfigured, true);
});
