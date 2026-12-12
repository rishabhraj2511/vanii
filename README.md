# Vanii Meeting Studio

Vanii is a browser-based meeting space for people who speak, type or sign. Each participant chooses a speaking language, a listening language and a caption language.

**[Open Vanii](https://rishabhraj2511.github.io/vanii/)**

## Your first meeting

1. Sign in with Google. Choose **Start a meeting** to create a room, **Join with a code** to use an invitation, or **Schedule a meeting** to reserve a time.
2. Set your display name. Open **Language & accessibility** to choose how you speak and how you want to follow other people.
3. Share the invitation. In the room, turn on your mic or camera when you are ready. Turning on the mic starts automatic speech captions. For example, choose English for listening and Hindi for captions to hear English and read Hindi. Chat stays in its own tab.

Rooms support up to eight participants. For a scheduled call, the host starts the room before others join. Scheduled times display in each participant’s local time zone.

## How the project fits together

| Part | Where to look | What it does |
| --- | --- | --- |
| Public website | `app/welcome.tsx`, `app/welcome.css` | Introduces Vanii, answers first-call questions and presents Google sign-in. |
| Meeting workspace | `app/page.tsx`, `app/schedule.tsx` | Handles invitations, upcoming meetings, preferences and device-local history. |
| Meeting room | `app/room.tsx`, `app/rtc.ts`, `app/screen-relay.ts` | Connects audio, cameras and shared screens using WebRTC. |
| Language tools | `app/studio.ts`, `app/local-translator.ts`, `app/voice.ts` | Provides captions, translation, quick phrases and spoken playback. |
| Meeting service | `worker/`, `app/api/`, `db/`, `drizzle/` | Runs Google sessions, rooms and scheduling on Cloudflare Workers and D1. |
| GitHub Pages | `github-pages/`, `scripts/build-pages.mjs` | Builds the public React frontend and connects it to the meeting service. |

## Local development

Use Node.js 22.13 or later. The GitHub Pages workflow uses Node 24.

```sh
npm ci --legacy-peer-deps
npm run build
```

For a **new local database**, apply the migrations in filename order. On an existing database, apply only pending migrations.

```sh
for migration in drizzle/*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --config dist/server/wrangler.json --local --persist-to .wrangler/state --file "$migration" || exit 1
done
npm run dev
```

Open the address printed by the dev server. To test Google sign-in locally, the Google web client must allow that exact origin. The client ID lives in `lib/google-identity.ts`.

## Publishing

`npm run build:pages` writes the static website to `out/` with the `/vanii/` base path. A push to `main` runs the Pages workflow and publishes the frontend. The meeting API and D1 database are deployed separately. The public frontend origin and service URL are defined in `lib/pages-origin.ts`.

## Browser support and privacy

- **Media.** Camera, microphone and screen sharing require browser permission. The room starts with the mic and camera off. Direct calls use WebRTC. When a direct connection is unavailable, short encrypted audio packets can travel via the meeting service. Only the receiving participant has the matching decryption key. Screen sharing also has an optional low-frame-rate relay.
- **Languages.** Turning on the microphone starts on-device voice activity detection and speech recognition. Silero detects speech before transcription. With English or Hindi selected, Shruti transcribes both languages on device. Captions update as you speak and short pauses allow translated audio to start before a long turn ends. Multilingual Whisper handles other speaking preferences and provides a fallback. Captions appear above the meeting controls and in the Captions tab. Translation uses an installed browser translator, bundled Hindi–English phrases or OPUS-MT language models downloaded on demand. The first download requires an internet connection and available device memory. Choose a listening language for spoken playback or select **Original voices** to hear the incoming microphone. Choose a caption language separately. Under **Languages**, use **Test speaker** to play two tones immediately through the meeting output. If those tones are silent, **Try other audio output** switches the entire call to the other playback route. The speaker test is also available before sign-in under **Help**. Where the browser exposes multiple speakers, you can select a headset or speaker there. **Replay translation** repeats the last translated phrase. Recognition and translation can lag on slower devices, especially during the first download. Each speaker has a separate live caption. A direct peer channel delivers captions during speech, with the room service as a fallback.
- **Signing in a call.** Choose **Sign language** or **Mixed** under **Communication mode**. Select **I sign in** for the camera and **Sign language to watch** for incoming words. Start your camera, then select **Recognize my signs**. With your upper body visible, sign one word at a time and lower your hands between words. Open **supported signs** to see the vocabulary loaded for your camera. There are 23 isolated signs in ISL, 35 in ASL and 30 in BSL. It compares short hand movements on the device, so camera angle, signer variation and lighting affect recognition. Use **Teach a sign for this call** to adapt a word to your movements or choose **Custom phrase** and give a new sign an English meaning. Only hand positions are used for matching and the example expires when recognition stops. Recognized words reach the other participants through their chosen audio and caption languages.
- **Watching signs.** Incoming phrases play as a sequence of available dictionary clips in the chosen sign language. Uncovered words appear as text. This supports a limited meeting vocabulary. Full signed sentences, facial grammar and unrestricted camera interpretation remain outside this feature. Video references come from [the Indian Sign Language dictionary dataset](https://huggingface.co/datasets/suneetpaul/Indian_Sign_Language_Data.gov_Rencoded), [ASL dictionary recordings indexed by WLASL](https://github.com/dxli94/WLASL) and [BSL SignBank at UCL](https://bslsignbank.ucl.ac.uk/). Vanii serves the ISLRTC clips as resized, muted WebM files for browser compatibility. The camera reader starts with TensorFlow.js hand tracking on WebAssembly and checks that it can process a frame before showing **Ready**. MediaPipe Hand Landmarker provides a second option. Each tracker uses hand movements measured from the linked dictionaries.
- **Meeting data.** Vanii does not create meeting recordings. The audio relay delivers only recent packets and clears expired packets during polling. Ending a room clears room data. Rooms also expire after 12 hours and expired data is purged on the next create or join. Reports include opted-in group text and captions. Direct messages are excluded. Meeting history is stored on the device.
