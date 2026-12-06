/* Hold to record; release to send. Audio is transcribed on the backend. */
(function () {
  const MAX_MS = 60000, MAX_BYTES = 2 * 1024 * 1024;
  let active = null;
  const micIcon = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></svg>';
  const sendIcon = '<svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true"><path d="M3 3.5 22 12 3 20.5l2-7 10-1.5L5 10.5z"/></svg>';
  const trashIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg>';
  const style = document.createElement('style');
  style.textContent = `
    .pl-voice{padding:0 12px;color:var(--text);font-size:.76rem;flex-shrink:0}
    .pl-v-live{display:flex;align-items:center;gap:7px;min-width:0;flex:1;min-height:40px}
    .pl-recording .ag-q{display:none}
    .pl-v-live canvas{flex:1;min-width:20px;width:60px;height:24px}
    .pl-v-dot{width:7px;height:7px;background:#e94759;border-radius:50%;flex-shrink:0}
    .pl-v-time{font-variant-numeric:tabular-nums}
    .pl-v-hint{color:var(--muted);font-size:.7rem;white-space:nowrap}
    .pl-v-cancel,.pl-v-retry,.pl-v-discard{display:inline-flex;align-items:center;justify-content:center;min-width:36px;min-height:36px;padding:5px;border:0;border-radius:50%;background:transparent;color:var(--text);cursor:pointer}
    .pl-v-language{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:.72rem;padding:3px 0}.pl-v-language select{font:inherit;color:var(--text);background:var(--card);border:1px solid var(--muted);border-radius:6px;padding:3px 6px}
    .pl-v-status{color:var(--muted);font-size:.74rem;line-height:1.4;padding:4px 0}
    .pl-v-error{display:flex;align-items:center;gap:6px;padding-bottom:4px}
    .pl-v-retry{border-radius:16px;padding:5px 12px;background:var(--card2)}
    .ag-f .pl-v-mic,.ai-in .pl-v-mic{display:inline-flex;align-items:center;justify-content:center;flex:0 0 40px;width:40px;height:40px;padding:0;border:0;border-radius:50%;background:#087f72;color:#fff;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}
    .pl-v-mic:disabled{opacity:.5;cursor:default}
    .pl-v-mic[aria-pressed="true"]{box-shadow:0 0 0 5px #087f7228}
    .pl-voice [hidden],.ag-f [hidden],.ai-in [hidden]{display:none!important}
    .ag-f input,.ai-in input{min-width:0}
    .pl-audio-note{display:block;width:100%;max-width:270px;height:36px;margin:5px 0}
    .pl-transcript-label{font-size:.7rem;opacity:.7;display:block;margin-top:6px}
    .ag-b{min-height:60px}.ag-q,.ag-f{flex-shrink:0}
  `;
  document.head.appendChild(style);
  function clock(ms) { const sec = Math.floor(ms / 1000); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  // Send a complete, browser-decoded PCM file rather than device-specific AAC/Opus containers.
  async function normalizeAudio(blob) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('This browser cannot prepare voice audio. Open the app in Safari or Chrome, or type your message.');
    const decoder = new AC();
    try {
      const audio = await decoder.decodeAudioData(await blob.arrayBuffer());
      if (audio.duration < 0.35) throw new Error('The recording is too short. Hold the microphone and speak for a little longer.');
      if (audio.duration > 61) throw new Error('Keep voice notes under one minute.');
      const channels = Array.from({length:audio.numberOfChannels}, (_,i)=>audio.getChannelData(i));
      const count = Math.floor(Math.min(60,audio.duration)*16000), wav = new ArrayBuffer(44+count*2), out=new DataView(wav);
      const string=(at,text)=>{for(let i=0;i<text.length;i++)out.setUint8(at+i,text.charCodeAt(i));};
      string(0,'RIFF');out.setUint32(4,36+count*2,true);string(8,'WAVE');string(12,'fmt ');out.setUint32(16,16,true);
      out.setUint16(20,1,true);out.setUint16(22,1,true);out.setUint32(24,16000,true);out.setUint32(28,32000,true);
      out.setUint16(32,2,true);out.setUint16(34,16,true);string(36,'data');out.setUint32(40,count*2,true);
      let peak=0;
      for(let i=0;i<count;i++){
        const from=Math.floor(i*audio.sampleRate/16000),to=Math.min(audio.length,Math.max(from+1,Math.floor((i+1)*audio.sampleRate/16000)));
        let sample=0;for(const channel of channels)for(let k=from;k<to;k++)sample+=channel[k];
        sample=Math.max(-1,Math.min(1,sample/((to-from)*channels.length)));peak=Math.max(peak,Math.abs(sample));
        out.setInt16(44+i*2,sample<0?sample*32768:sample*32767,true);
      }
      if (peak<0.0001) throw new Error('The microphone recorded silence. Check microphone access and record again.');
      return new Blob([wav],{type:'audio/wav'});
    } catch(e) {
      if (e.name==='EncodingError' || e.name==='NotSupportedError') throw new Error('This recording could not be read. Record again, or open the app in Safari or Chrome rather than an in-app browser.');
      throw e;
    } finally { await decoder.close().catch(()=>{}); }
  }
  window.PLVoice = {
    normalizeAudio,
    attachAudio(bubble, blob) {
      const audio = document.createElement('audio');
      audio.controls = true; audio.className = 'pl-audio-note'; audio.setAttribute('aria-label', 'Sent voice message');
      const url = URL.createObjectURL(blob); audio.src = url; bubble.prepend(audio);
      const observer = new MutationObserver(() => {
        if (!bubble.isConnected) { audio.pause(); URL.revokeObjectURL(url); observer.disconnect(); }
      });
      observer.observe(bubble.parentNode, { childList: true });
    },
    mount({ input, before, sendButton, onSend }) {
      const box = document.createElement('div'); box.className = 'pl-voice';
      box.innerHTML = `<div class="pl-v-live" hidden><button type="button" class="pl-v-cancel" aria-label="Cancel recording">${trashIcon}</button><span class="pl-v-dot"></span><span class="pl-v-time">0:00</span><canvas width="240" height="56" aria-label="Microphone activity"></canvas><span class="pl-v-hint">← Cancel</span></div>
        <label class="pl-v-language">Voice language <select aria-label="Voice language"><option value="pl">Polski</option><option value="en">English</option></select></label>
        <div class="pl-v-status" role="status" aria-live="polite" hidden></div>
        <div class="pl-v-error" hidden><button type="button" class="pl-v-retry">Retry</button><button type="button" class="pl-v-discard" aria-label="Discard failed voice message">${trashIcon}</button></div>`;
      before.before(box);
      const mic = document.createElement('button'); mic.type = 'button'; mic.className = 'pl-v-mic';
      mic.title = 'Hold to record, release to send. Slide left to cancel.';
      before.appendChild(mic);
      const $ = s => box.querySelector(s) || before.querySelector(s), live = $('.pl-v-live'), status = $('[role="status"]'), error = $('.pl-v-error');
      before.insertBefore(live, sendButton);
      const root = before.closest('#ag-panel') || before.parentElement;
      live.title = 'Slide left to cancel; slide up to lock recording.';
      const available = !!(window.isSecureContext && navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
      let session = null, uploading = false, failedNote = null, pointer = null, epoch = 0;
      const language = box.querySelector('select');
      const languageKey = () => 'pl_voice_language_' + (window.PLProfile?.get() || 'learner');
      function loadLanguage() { try { language.value = localStorage.getItem(languageKey()) === 'en' ? 'en' : 'pl'; } catch { language.value = 'pl'; } }
      loadLanguage();
      language.onchange=()=>{try{localStorage.setItem(languageKey(),language.value);}catch{}};
      function message(text = '') { status.textContent = text; status.hidden = !text; }
      function update() {
        const recording = !!session, locked = recording && session.locked;
        language.disabled=recording || uploading;
        input.hidden = recording; root.classList.toggle('pl-recording', recording);
        mic.hidden = !recording && !!input.value.trim();
        sendButton.hidden = recording || !input.value.trim();
        mic.disabled = !available || uploading || !!failedNote || (!recording && sendButton.disabled) || !!session?.finish;
        mic.setAttribute('aria-pressed', String(recording));
        mic.setAttribute('aria-label', locked ? 'Send voice message' : 'Record voice message');
        mic.innerHTML = locked ? sendIcon : micIcon;
        live.hidden = !recording;
        $('.pl-v-hint').textContent = locked ? 'Recording…' : '← Cancel';
        error.hidden = !failedNote || uploading;
      }
      function release(s) {
        clearInterval(s.timer); cancelAnimationFrame(s.frame);
        s.stream?.getTracks().forEach(track => track.stop());
        if (s.context) s.context.close().catch(() => {});
      }
      function restore(s) {
        input.readOnly = false; sendButton.disabled = s.sendDisabled;
        if (active === cancel) active = null;
        update();
      }
      function cancel() {
        if (!session) return;
        const s = session; session = null; pointer = null; s.discard = true;
        if (s.recorder && s.recorder.state !== 'inactive') s.recorder.stop();
        release(s); restore(s); message();
      }
      async function upload(note) {
        const generation=epoch;
        uploading = true; failedNote = null; update(); message('Preparing voice…');
        try {
          note.ready ||= await normalizeAudio(note.blob);
          if(generation!==epoch)return;
          message('Sending voice…');
          await onSend(note.ready,note.language);
          if(generation===epoch)message();
        } catch (e) {
          if(generation!==epoch)return;
          // Retry only usable audio. Broken/empty recordings need a new recording.
          failedNote = note.ready ? note : null;
          message(e.message || 'Could not send your voice message. Tap Retry.');
        } finally { uploading = false; update(); }
      }
      function finish() {
        const s = session; if (!s || s.finish) return;
        s.finish = true; update();
        if (s.recorder?.state === 'recording') {
          s.duration = Date.now() - s.started; s.recorder.stop(); // Wait for final dataavailable/onstop before releasing microphone tracks.
        }
      }
      async function start(locked = false) {
        if (!available || session || failedNote || uploading || sendButton.disabled) return;
        if (active) active();
        if (window.speechSynthesis) window.speechSynthesis.cancel();
        document.querySelectorAll('.pl-audio-note').forEach(audio => audio.pause());
        const s = { sendDisabled: sendButton.disabled, chunks: [], bytes: 0, locked, language:language.value };
        session = s; active = cancel;
        input.readOnly = true; sendButton.disabled = true; update(); message('Starting microphone…');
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
            if (s.bytes > MAX_BYTES) { cancel(); message('Recording is too large. Please record a shorter note.'); }
          };
          s.recorder.onerror = () => { if (session === s) { cancel(); message('Recording failed. Check your microphone and try again.'); } };
          s.recorder.onstop = () => {
            if (session !== s || s.discard) return;
            session = null; release(s); restore(s);
            s.duration ??= Date.now() - s.started;
            const blob = new Blob(s.chunks, { type: s.recorder.mimeType });
            if (!blob.size || s.duration < 250) { message('Hold the microphone a little longer to record.'); return; }
            // Releasing the microphone is the send action; there is no review step.
            upload({ blob, language:s.language });
          };
          s.started = Date.now(); s.recorder.start(250); message();
          s.timer = setInterval(() => { $('.pl-v-time').textContent = clock(Date.now() - s.started); if (Date.now() - s.started >= MAX_MS) finish(); }, 200);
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
          if (s.finish) { s.finish = false; finish(); }
        } catch (e) {
          if (session !== s) return;
          session = null; release(s); restore(s);
          message(({ NotAllowedError: 'Microphone access denied. Allow it in your browser’s site settings, then retry.', NotFoundError: 'No microphone found. Connect one and retry.', NotReadableError: 'The microphone is busy or unavailable. Check your input device.' })[e.name] || 'Could not start recording. Please retry.');
        }
      }
      mic.onpointerdown = event => {
        if (event.button !== 0 || mic.disabled) return;
        event.preventDefault(); mic.setPointerCapture(event.pointerId);
        pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, time: Date.now(), wasRecording: !!session };
        if (session) finish(); else start();
      };
      mic.onpointermove = event => {
        if (!pointer || pointer.id !== event.pointerId || pointer.wasRecording || !session) return;
        if (pointer.x - event.clientX > 80) { cancel(); return; }
        if (pointer.y - event.clientY > 65) { session.locked = true; update(); }
      };
      mic.onpointerup = event => {
        if (!pointer || pointer.id !== event.pointerId) return;
        const held = Date.now() - pointer.time >= 300, wasRecording = pointer.wasRecording; pointer = null;
        if (!session || wasRecording) return;
        if (held && !session.locked) finish();
        else { session.locked = true; update(); }
      };
      mic.onpointercancel = cancel;
      mic.onclick = event => { if (event.detail === 0) { if (session) finish(); else start(true); } };
      $('.pl-v-cancel').onclick = cancel;
      $('.pl-v-retry').onclick = () => { if (failedNote && !uploading && !sendButton.disabled) upload(failedNote); };
      $('.pl-v-discard').onclick = () => { failedNote = null; message(); update(); };
      input.addEventListener('input', update);
      new MutationObserver(update).observe(sendButton, { attributes: true, attributeFilter: ['disabled'] });
      document.addEventListener('pl-profile-change',()=>{epoch++;cancel();failedNote=null;message();loadLanguage();update();});
      document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
      document.addEventListener('keydown', event => { if (event.key === 'Escape') cancel(); });
      window.addEventListener('pagehide', cancel);
      update();
      if (!available) message('Voice recording is unavailable. You can still type.');
      return { cancel, recording: () => !!session || uploading };
    }
  };
})();
