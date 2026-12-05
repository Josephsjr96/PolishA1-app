/* Optional speech input. Audio is handled by the browser's speech service;
   only the reviewed transcript is sent through the existing AI chat. */
(function () {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let active = null;
  const style = document.createElement('style');
  style.textContent = `
    .pl-voice{padding:0 12px 10px;font-size:.78rem;color:var(--muted)}
    .pl-voice-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px}
    .pl-voice button,.pl-voice select{font:inherit;padding:7px 10px;border:1px solid var(--muted);border-radius:8px;background:var(--card);color:var(--text)}
    .pl-voice button{cursor:pointer}.pl-voice button[aria-pressed="true"]{background:#a12636;color:white}
    .pl-voice button:disabled{opacity:.5;cursor:default}
    .pl-voice [hidden]{display:none!important}.ag-f input,.ai-in input{min-width:0}
  `;
  document.head.appendChild(style);

  window.PLVoice = {
    mount({ input, before, sendButton }) {
      const box = document.createElement('div');
      box.className = 'pl-voice';
      box.innerHTML = `<div class="pl-voice-controls">
        <button type="button" aria-pressed="false">🎙 Record voice</button>
        <label>Speaking <select aria-label="Voice input language"><option value="pl-PL">Polish</option><option value="en-US">English</option></select></label>
        <button type="button" hidden>Cancel</button>
        </div><div role="status" aria-live="polite"></div>
        <small>Your browser may send audio to its speech service. Review the text, then send it to the AI.</small>`;
      before.before(box);
      const [record, cancel] = box.querySelectorAll('button');
      const language = box.querySelector('select');
      const status = box.querySelector('[role="status"]');
      let session = null;
      const available = !!Recognition && window.isSecureContext;
      record.disabled = !available;
      status.textContent = available ? 'Record a message, then review and send.' :
        !window.isSecureContext ? 'Voice needs HTTPS or localhost. You can still type.' :
        'Voice recognition is unavailable in this browser. Try Chrome or Edge, or type your message.';

      function reset(s) {
        if (session !== s) return;
        clearTimeout(s.timer);
        session = null;
        if (active === stop) active = null;
        record.textContent = '🎙 Record voice';
        record.setAttribute('aria-pressed', 'false');
        record.disabled = !available;
        cancel.hidden = true;
        language.disabled = false;
        input.readOnly = false;
        sendButton.disabled = s.sendDisabled;
      }
      function stop() {
        if (!session) return;
        const s = session;
        input.value = s.original;
        reset(s);
        s.recognition.abort();
        status.textContent = 'Recording cancelled. Your previous draft is unchanged.';
      }
      record.onclick = () => {
        if (session) {
          record.disabled = true;
          status.textContent = 'Finishing transcription…';
          session.recognition.stop();
          return;
        }
        if (sendButton.disabled) return;
        if (active) active();
        if (window.speechSynthesis) window.speechSynthesis.cancel();
        const recognition = new Recognition();
        const s = { recognition, original: input.value, sendDisabled: sendButton.disabled, heard: false, error: false };
        session = s;
        active = stop;
        recognition.lang = language.value;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = event => {
          if (session !== s) return;
          const words = Array.from(event.results, result => result[0].transcript).join(' ').trim();
          s.heard = !!words;
          input.value = [s.original.trim(), words].filter(Boolean).join(' ');
        };
        recognition.onstart = () => {
          if (session === s) status.textContent = 'Listening… Speak now, then press Stop.';
        };
        recognition.onerror = event => {
          if (session !== s) return;
          s.error = true;
          status.textContent = ({
            'not-allowed': 'Microphone access was denied. Allow it in your browser’s site settings, then retry.',
            'service-not-allowed': 'The browser’s speech service is unavailable. Try Chrome or Edge, or type instead.',
            'audio-capture': 'No microphone is available. Check your input device.',
            'no-speech': 'No speech detected. Try recording again.',
            'network': 'Speech recognition could not connect. Check your connection or type instead.',
            'language-not-supported': 'This speech service does not support the selected language.'
          })[event.error] || 'Voice recognition stopped. You can retry or type your message.';
          reset(s);
          recognition.abort();
        };
        recognition.onend = () => {
          if (session !== s) return;
          reset(s);
          if (!s.error) status.textContent = s.heard ? 'Review your message below, then press Send or Ask.' : 'No speech detected. Try recording again.';
          input.focus();
        };
        record.textContent = '■ Stop';
        record.setAttribute('aria-pressed', 'true');
        cancel.hidden = false;
        language.disabled = true;
        input.readOnly = true;
        sendButton.disabled = true;
        status.textContent = 'Starting microphone…';
        s.timer = setTimeout(() => { if (session === s) recognition.stop(); }, 60000);
        try { recognition.start(); }
        catch (e) { reset(s); status.textContent = 'Could not start voice recognition. Try again or type instead.'; }
      };
      cancel.onclick = stop;
      document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
      window.addEventListener('pagehide', stop);
      return { cancel: stop, recording: () => !!session };
    }
  };
})();
