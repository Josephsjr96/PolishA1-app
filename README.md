## Native Polish and learner modes

Choose **I'm a native Polish speaker** or **I'm learning Polish** in Pan Tutor or in the AI writing helper. Both controls stay synchronized, and the choice is saved on this device. Learner mode keeps A1 explanations and pronunciation help. Native mode requests natural Polish, adult discussion, context-sensitive usage and teaching support, with no unsolicited corrections or beginner exercises. Explicit proofreading remains available; changes still require Apply.

The native instructions live in [NATIVE_SPEAKERS.md](NATIVE_SPEAKERS.md). They distinguish genuine errors from dialect, register and style, require uncertainty when appropriate, and ask the model to reconsider teacher feedback. They are embedded in `native-guidance.js` and actually sent with each native chat, entry-check and saved-word-review request. After editing the Markdown, run `python tools/build-native-guidance.py`. The generated file allows offline and direct-file loading without fetching Markdown at runtime. The policy and bounded context fit the existing proxy's 2,500-character system-message limit.

Tutor histories are stored separately per mode; existing learner history is preserved. The writing helper also separates its in-session contexts. Replies arriving after a mode switch are ignored. The service worker caches the new profile/policy assets under a new cache version. Existing course lessons remain the A1 curriculum; native mode changes AI interaction, not the lesson syllabus or underlying model.

Validation: `node tests/speaker-mode.mjs` (install Playwright or set `PLAYWRIGHT_MODULE`) runs 12 browser workflows with mocked AI responses, including both chat paths, proofreading, delayed replies, preserved histories, mobile bounds and offline reload. See `tests/speaker-mode-results.json`. `tests/check-live-native.py` is an optional live smoke check using synthetic examples; it needs the configured proxy to accept the request. Prompt/UI checks do not prove linguistic accuracy. Live examples confirmed the native interaction style, but also exposed an inaccurate grammatical explanation; see `tests/live-native-results.json`. This is a mode and guidance improvement, not a claim of expert-level correctness.


---

A single-file Polish learning web app. No build step, no server, no accounts. Just open index.html and go.

Covers greetings, ordering coffee, directions, the alphabet, grammar notes, plus two tabs most apps skip: 💘 Flirt (real lines, and what the answer actually means) and 🤬 Street (swearing — for understanding, not speaking).

✨ Features
📖 Learn — daily conversations, alphabet, word list, lessons, 31 grammar notes

💘 Flirt — openers, compliments, and how Polish refusals really sound

🤬 Street — swearing by level, and how to tell if it's aimed at you

➕ My Polish — add your own words and dialogues, saved locally

🎮 Fun Mode — quizzes, points, badges, homework

🧪 Exam — 15-question test with saved scores

🔥 Ahwaz Mode — hidden easter egg

📲 Install as an app
Works as a PWA — installable and offline-capable on Android, iOS, and desktop.

Android — tap Install, or ⋮ → Add to Home screen

iOS — Share → Add to Home Screen

Desktop — install icon in the address bar

🔊 Sound
🎙 Voice messages: open **Pan Tutor** or the **AI Assistant** in My Polish. **Hold the microphone, speak, and release to send.** Slide left to cancel; slide up to lock recording, then tap the send arrow to finish. A quick tap also starts hands-free recording. Press Escape, the trash button, or close the tutor to cancel. There is no preview or confirmation step. Notes can be up to one minute / 2 MB; reaching the limit sends the note. Recordings are decoded locally and sent as mono 16 kHz PCM WAV after the recorder finishes saving its audio. Broken, silent and very short recordings are rejected before upload. Choose **Polski** (default) or **English** in the voice controls. The app sends this explicit language to transcription; native mode does not rely on automatic language detection. Type in the composer to switch from the microphone to the text Send button.

The browser records audio with MediaRecorder and uploads it on release (or when you finish a locked recording). The Cloudflare Worker transcribes it with Workers AI Whisper and passes the transcript to the DeepSeek tutor with conversation history. Both the transcript and reply appear in the chat. HTTPS or localhost and microphone permission are required. No extra API key is needed in the browser, and browser speech recognition is not used.

Audio is kept in memory for sending, retry after a failed upload, and playback in the current chat, and processed transiently on the backend. The app does not save audio to a server, localStorage, or the offline cache. Chat history stores text only; sent voice playback disappears when the chat rerenders or the page reloads. Closing the tutor or switching away cancels an active recording. Typed chat remains available if recording is unsupported. Tap bold Polish phrases in tutor replies to hear pronunciation.

Text-to-speech uses your browser's Polish voice — no audio files

Sound effects generated with the Web Audio API — zero kilobytes

Mute with the 🔊 button in the header

🗂 Structure
text
index.html      ← the entire app
manifest.json   ← PWA manifest
sw.js           ← service worker (offline)
icon-192.png
icon-512.png
sw.js and manifest.json are optional — the app works without them, minus offline mode and the install prompt.

🛠 Running it
Locally: just open index.html.

As a real PWA (needed for install + offline):

bash
python3 -m http.server 8000
Deploying: drop the files on GitHub Pages, Netlify, Vercel — anything static.

✍️ Adding content
In the app: use the ➕ My Polish tab. Saved to localStorage, never leaves your device.

In the code: content lives in constants near the top of the <script> block — DATA, ALPHABET, FLIRT_NOTES, STREET_NOTES, GRAMMAR_QUIZ, SLANG. Add to DATA and it becomes tappable, speakable, and quiz-ready automatically. Omit the letters field and a breakdown is auto-generated.

🔒 Privacy
No accounts, no server, no analytics. Only network request is Google Translate when you tap it. Clearing browser data deletes your entries — no cloud backup.

🤝 Contributing
PRs welcome — more content, better letter breakdowns, corrections, UI translations. In the Flirt and Street tabs, accuracy beats comfort: if a cultural note misleads, that's a bug.

📄 License
MIT

🙏 Credits
Made by Joe.

Powodzenia! 🇵🇱

## Voice reliability update · 6 December 2026

The recorder now waits for its final audio data before stopping microphone tracks, decodes the complete recording in the browser, and sends a consistent mono 16 kHz WAV file. Speech input defaults to Polish with an explicit English option. Voice-language preferences are separate per speaker mode; failed recordings cannot be retried under a different mode. Native conversations receive the chosen speech-language context and ask for clarification when a transcript is unclear.

AI scripts use a shared release query to prevent mixing old cached helpers with new profile modules. Older HTML can load missing profile dependencies before creating either AI interface. No main-page speaker selector was added.

`tests/voice-codec.cjs` covers WAV, AAC/M4A and WebM decoding plus malformed/silent rejection. The recording browser test covers actual MediaRecorder output, one-step send, retry, cancellation and both language/mode paths. Live tests with a public-domain Polish greeting returned HTTP 200 and “Dzień dobry.” from the existing voice service. These checks do not replace testing on a physical iPhone or establish the precise cause of every provider error.
