/* One explicit speaker preference shared by the tutor, assistant and writing checks. */
(function () {
  const KEY = 'pl_speaker_mode_v1';
  const read = () => { try { return localStorage.getItem(KEY) === 'native' ? 'native' : 'learner'; } catch (_) { return 'learner'; } };
  let mode = read(), revision = 0;
  const pickers = [];
  const native = () => mode === 'native';
  const help = () => native()
    ? 'Rozmowa po polsku, bez lekcji podstaw i nieproszonych poprawek.'
    : 'Beginner-friendly explanations and pronunciation help. You can switch anytime.';
  function sync() {
    document.documentElement.dataset.speakerMode = mode;
    pickers.forEach(box => {
      box.querySelectorAll('[data-speaker-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.speakerMode === mode)));
      box.querySelector('.speaker-hint').textContent = help();
    });
    document.querySelectorAll('.brand-level').forEach(el => { el.textContent = native() ? 'Native' : 'A1'; });
  }
  function change(next, persist = true) {
    if (!['native','learner'].includes(next) || mode === next) return;
    mode = next; revision++;
    if (persist) { try { localStorage.setItem(KEY, mode); } catch (_) {} }
    sync();
    document.dispatchEvent(new CustomEvent('pl-profile-change', { detail: { mode, revision } }));
  }
  function mount(host, compact = false) {
    const box = document.createElement('section');
    box.className = 'speaker-picker' + (compact ? ' compact' : '');
    box.setAttribute('aria-label', 'How should the AI speak with you?');
    box.innerHTML = `<div class="speaker-options" role="group" aria-label="Polish speaker mode">
      <button type="button" data-speaker-mode="learner">I'm learning Polish${compact ? '' : '<small>Uczę się polskiego</small>'}</button>
      <button type="button" data-speaker-mode="native">I'm a native Polish speaker${compact ? '' : '<small>Polski jest moim językiem ojczystym</small>'}</button>
      </div><p class="speaker-hint" role="status" aria-live="polite"></p>`;
    box.addEventListener('click', event => { const button = event.target.closest('[data-speaker-mode]'); if (button) change(button.dataset.speakerMode); });
    host.appendChild(box); pickers.push(box); sync(); return box;
  }
  const tasks = {
    chat: '\nTask: converse as Pan Tutor, a Polish language discussion partner. Use at most 120 words unless the user asks for depth; finish the answer within the token budget. In native mode bold is ordinary emphasis, not a pronunciation cue.',
    check: '\nTask: the user explicitly requests proofreading. Return ONE JSON object only: {"ok":true,"corrected":"original or objectively corrected Polish","english":"natural translation","type":"word or sentence","pronunciation":"","grammar":"","tip":"brief Polish explanation","issues":[]}. Set ok=false and list only clear errors in Polish. Leave valid text unchanged, and pronunciation/grammar empty. No optional style rewrite as an error.',
    review: '\nTask: explicitly requested proofreading of saved entries. Return ONE JSON object only: {"items":[{"i":0,"ok":false,"pl":"corrected Polish","en":"corrected English","note":"brief Polish reason"}]}. Include only clear errors or wrong translations. Leave valid colloquial, regional and stylistic variants unchanged. If uncertain, do not flag it. Return {"items":[]} if none.'
  };
  window.PLProfile = {
    get: () => mode, native, revision: () => revision, set: change, mount, sync,
    historyKey: base => native() ? base + '_native' : base,
    prompt: (task, learnerPrompt) => native()
      ? (window.PL_NATIVE_GUIDANCE || 'The user is a native Polish speaker. Converse in natural Polish as a competent peer. No unsolicited corrections or beginner lessons. Acknowledge uncertainty; preserve valid usage.') + tasks[task]
      : learnerPrompt
  };
  const style = document.createElement('style');
  style.textContent = `
    .speaker-picker{margin:0 0 22px;padding:14px;border:1px solid #dedbd4;border-radius:12px;background:var(--card)}
    .speaker-options{display:flex;gap:8px;flex-wrap:wrap}
    .speaker-options button{flex:1;min-width:145px;border:1px solid #dedbd4;border-radius:9px;padding:10px 12px;background:var(--card2);color:var(--text);font:inherit;font-size:13px;line-height:1.4;cursor:pointer;white-space:normal;text-align:left}
    .speaker-options button[aria-pressed="true"]{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent);background:var(--card);color:var(--accent)}
    .speaker-options small{display:block;color:var(--muted);font-size:11px;margin-top:3px}
    .speaker-hint{margin:9px 0 0;color:var(--muted);font-size:12px;line-height:1.4}
    .speaker-picker.compact{margin:8px 12px;padding:8px;flex-shrink:0}
    .compact .speaker-options button{padding:7px 8px;min-width:115px;font-size:12px}
    .compact .speaker-hint{font-size:11px}
    #ag-body{min-height:0}#ag-panel>.pl-voice{flex-shrink:0}
  `;
  document.head.appendChild(style);
  const strip = document.querySelector('.tabs');
  if (strip) { const host = document.createElement('div'); host.id = 'speaker-profile'; strip.before(host); mount(host); }
  sync();
  window.addEventListener('load', sync);
  window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) change(read(), false); });
})();
