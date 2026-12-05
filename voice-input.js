/* Voice notes stay on this device until Send. Transcription runs on the Worker. */
(function () {
  const MAX_MS = 60000, MAX_BYTES = 2 * 1024 * 1024;
  let active = null;
  const style = document.createElement('style');
  style.textContent = `
    .pl-voice{padding:0 12px 10px;color:var(--text);font-size:.77rem;flex-shrink:0}
    .pl-v-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .pl-voice button,.pl-voice select{font:inherit;border:1px solid #657479;border-radius:20px;padding:8px 11px;background:var(--card);color:var(--text);cursor:pointer}
    .pl-voice .pl-v-mic,.pl-voice .pl-v-send{background:#087f72;color:#fff;border-color:#087f72;font-weight:600;touch-action:none;user-select:none;-webkit-user-select:none}
    .pl-voice button:disabled{opacity:.5;cursor:default}
    .pl-voice .pl-v-mic[aria-pressed="true"]{background:#a12636;border-color:#a12636}
    .pl-v-note{display:flex;align-items:center;gap:8px;background:var(--card2);border-radius:15px;padding:8px;margin:6px 0}
    .pl-v-preview{flex-wrap:wrap}.pl-v-preview audio{width:100%;height:34px;min-width:0}
    .pl-v-note canvas{flex:1;min-width:30px;width:100px;height:28px}
    .pl-v-dot{width:8px;height:8px;background:#e94759;border-radius:50%}
    .pl-v-time{font-variant-numeric:tabular-nums}
    .pl-v-status{color:var(--muted);font-size:.72rem;line-height:1.4;margin-top:5px}
    .pl-voice [hidden]{display:none!important}.ag-f input,.ai-in input{min-width:0}
    .pl-audio-note{display:block;width:100%;max-width:270px;height:36px;margin:5px 0}
    .pl-transcript-label{font-size:.7rem;opacity:.7;display:block;margin-top:6px}
    .ag-b{min-height:60px}.ag-q{flex-shrink:0}.ag-f{flex-shrink:0}
  `;
  document.head.appendChild(style);
  function clock(ms) { const sec = Math.floor(ms / 1000); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  window.PLVoice = {
    // Playback URLs live only for this page session; history persists text only.
    attachAudio(bubble, blob) {
      const audio = document.createElement('audio');
      audio.controls = true; audio.className = 'pl-audio-note'; audio.setAttribute('aria-label', 'Sent voice message');
      const url = URL.createObjectURL(blob); audio.src = url;
      bubble.prepend(audio);
      // Release resources when a chat is cleared or rerendered.
      const observer = new MutationObserver(() => {
        if (!bubble.isConnected) { audio.pause(); URL.revokeObjectURL(url); observer.disconnect(); }
      });
      observer.observe(bubble.parentNode, { childList: true });
    },
    mount({ input, before, sendButton, onSend }) {
      const box = document.createElement('div'); box.className = 'pl-voice';
      box.innerHTML = `<div class="pl-v-row"><button type="button" class="pl-v-mic" aria-label="Record voice message" aria-pressed="false">🎙 Voice message</button>
        <label>Language <select aria-label="Voice input language"><option value="auto">Auto</option><option value="pl">Polish</option><option value="en">English</option></select></label></div>
        <div class="pl-v-note pl-v-live" hidden><span class="pl-v-dot"></span><span class="pl-v-time">0:00</span><canvas width="240" height="56" aria-label="Microphone activity"></canvas><button type="button" class="pl-v-stop">Stop</button><button type="button" class="pl-v-cancel">Cancel</button></div>
        <div class="pl-v-note pl-v-preview" hidden><audio controls aria-label="Voice message preview"></audio><span class="pl-v-length"></span><button type="button" class="pl-v-delete">Delete</button><button type="button" class="pl-v-send">Send voice ➤</button></div>
        <div class="pl-v-status" role="status" aria-live="polite"></div>`;
      before.before(box);
      const $ = s => box.querySelector(s);
      const mic = $('.pl-v-mic'), language = $('select'), live = $('.pl-v-live'), preview = $('.pl-v-preview');
      const status = $('[role="status"]'), player = $('audio'), send = $('.pl-v-send');
      const available = !!(window.isSecureContext && navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
      let session = null, note = null, previewURL = null, uploading = false, pointer = null;
      const hint = 'Hold to record, release to preview. Or tap to start, then Stop. Up to 1 minute.';
      mic.disabled = !available;
      status.textContent = available ? hint : 'Microphone recording needs HTTPS and a supported browser. You can still type.';
      function release(s) {
        clearInterval(s.timer); cancelAnimationFrame(s.frame);
        s.stream?.getTracks().forEach(track => track.stop());
        if (s.context) s.context.close().catch(() => {});
      }
      function unlock(s) {
        input.readOnly = false; sendButton.disabled = s.sendDisabled;
        mic.disabled = !available; mic.setAttribute('aria-pressed', 'false'); language.disabled = false; live.hidden = true;
        if (active === suspend) active = null;
      }
      function discard() {
        if (uploading) return;
        player.pause(); player.removeAttribute('src'); player.load();
        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = null; note = null; preview.hidden = true; mic.disabled = !available; language.disabled = false;
        status.textContent = hint;
      }
      function cancel() {
        if (session) {
          const s = session; session = null; s.discard = true;
          if (s.recorder?.state !== 'inactive' && s.recorder) s.recorder.stop();
          release(s); unlock(s);
          status.textContent = 'Recording deleted.';
        }
      }
      function finish() {
        const s = session; if (!s) return;
        s.finish = true;
        if (s.recorder?.state === 'recording') {
          s.duration = Date.now() - s.started;
          s.recorder.stop(); release(s);
        }
      }
      function suspend() { if (session?.recorder) finish(); else cancel(); player.pause(); }
      async function start() {
        if (!available || session || note || uploading || sendButton.disabled) return;
        if (active) active();
        if (window.speechSynthesis) window.speechSynthesis.cancel();
        document.querySelectorAll('.pl-voice audio, .pl-audio-note').forEach(audio => audio.pause());
        const s = { sendDisabled: sendButton.disabled, chunks: [], bytes: 0 };
        session = s; active = suspend; live.hidden = false;
        input.readOnly = true; sendButton.disabled = true; language.disabled = true;
        mic.setAttribute('aria-pressed', 'true'); status.textContent = 'Allow microphone access to record…';
        $('.pl-v-time').textContent = '0:00';
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
          if (session !== s) { stream.getTracks().forEach(t => t.stop()); return; }
          s.stream = stream;
          const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
          s.recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
          s.recorder.ondataavailable = event => {
            if (s.discard || !event.data.size) return;
            s.bytes += event.data.size; s.chunks.push(event.data);
            if (s.bytes > MAX_BYTES) { cancel(); status.textContent = 'Recording is too large. Please record a shorter note.'; }
          };
          s.recorder.onerror = () => { if (session === s) { cancel(); status.textContent = 'Recording failed. Check your microphone and try again.'; } };
          s.recorder.onstop = () => {
            if (session !== s || s.discard) return;
            session = null; release(s); unlock(s);
            s.duration ??= Date.now() - s.started;
            const blob = new Blob(s.chunks, { type: s.recorder.mimeType });
            if (!blob.size || s.duration < 250) { status.textContent = 'That was too short. Record a voice message first.'; return; }
            note = { blob, language: language.value, duration: s.duration };
            previewURL = URL.createObjectURL(blob); player.src = previewURL; preview.hidden = false;
            $('.pl-v-length').textContent = 'Voice note · ' + clock(s.duration);
            mic.disabled = true; language.disabled = true;
            status.textContent = 'Listen back, delete, or send. Audio is uploaded only when you send.';
          };
          s.started = Date.now(); s.recorder.start(250);
          status.textContent = 'Recording… Release to preview, or press Stop. Slide left to cancel.';
          s.timer = setInterval(() => { $('.pl-v-time').textContent = clock(Date.now() - s.started); if (Date.now() - s.started >= MAX_MS) finish(); }, 200);
          // A live waveform from the microphone, with no audio routed to speakers.
          try {
            const AC = window.AudioContext || window.webkitAudioContext;
            s.context = new AC(); const analyser = s.context.createAnalyser(); analyser.fftSize = 256;
            s.context.createMediaStreamSource(stream).connect(analyser);
            const data = new Uint8Array(analyser.fftSize), canvas = $('canvas'), ctx = canvas.getContext('2d');
            function draw() {
              if (session !== s || s.finish) return;
              analyser.getByteTimeDomainData(data); ctx.clearRect(0, 0, canvas.width, canvas.height);
              ctx.strokeStyle = '#16a995'; ctx.lineWidth = 2; ctx.beginPath();
              data.forEach((v, i) => { const x = i * canvas.width / data.length, y = v * canvas.height / 256; if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
              ctx.stroke(); s.frame = requestAnimationFrame(draw);
            }
            draw();
          } catch (e) { /* Recording still works without a waveform. */ }
          if (s.finish) finish();
        } catch (e) {
          if (session !== s) return;
          session = null; release(s); unlock(s);
          status.textContent = ({ NotAllowedError: 'Microphone access denied. Allow it in your browser’s site settings, then retry.', NotFoundError: 'No microphone found. Connect one and retry.', NotReadableError: 'The microphone is busy or unavailable. Check your input device.' })[e.name] || 'Could not start recording. Please retry.';
        }
      }
      function toggle() { if (session) finish(); else start(); }
      mic.onpointerdown = event => {
        if (event.button !== 0 || mic.disabled) return;
        event.preventDefault(); mic.setPointerCapture(event.pointerId);
        pointer = { id: event.pointerId, x: event.clientX, time: Date.now(), wasRecording: !!session };
        toggle();
      };
      mic.onpointermove = event => { if (pointer && pointer.id === event.pointerId && pointer.x - event.clientX > 80) { pointer = null; cancel(); } };
      mic.onpointerup = event => {
        if (!pointer || pointer.id !== event.pointerId) return;
        const held = Date.now() - pointer.time >= 300, wasRecording = pointer.wasRecording; pointer = null;
        if (held && !wasRecording) finish();
      };
      mic.onpointercancel = () => { pointer = null; cancel(); };
      mic.onclick = event => { if (event.detail === 0) toggle(); };
      $('.pl-v-stop').onclick = finish; $('.pl-v-cancel').onclick = cancel; $('.pl-v-delete').onclick = discard;
      send.onclick = async () => {
        if (!note || uploading || sendButton.disabled) return;
        const current = note; uploading = true; send.disabled = true; $('.pl-v-delete').disabled = true; player.pause();
        status.textContent = 'Sending voice… The AI is transcribing and preparing a reply.';
        try {
          await onSend(current.blob, current.language);
          uploading = false; discard(); status.textContent = 'Voice message sent. Transcript and reply are in the chat.';
        } catch (e) { status.textContent = e.message || 'Could not send. Your recording is here—tap Send voice to retry.'; }
        finally { uploading = false; send.disabled = false; $('.pl-v-delete').disabled = false; }
      };
      document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
      window.addEventListener('pagehide', () => { cancel(); player.pause(); if (previewURL) URL.revokeObjectURL(previewURL); });
      return { cancel: suspend, recording: () => !!session || uploading };
    }
  };
})();
