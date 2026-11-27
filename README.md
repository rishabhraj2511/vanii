# Vanii meeting studio

A browser-based multilingual meeting workspace built with React, Vinext, Cloudflare Workers and D1. The first release focuses on small meetings with independently selected speech, text and sign-language preferences.

## Running locally

Use Node 22.13 or later and install dependencies with the provided installation helper or `npm ci`. Run `npm run build` to produce the Worker configuration. Apply the D1 migrations in filename order before opening a room. On an existing development database apply only pending migrations.

```sh
for migration in drizzle/*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --config dist/server/wrangler.json --local --persist-to .wrangler/state --file "$migration" || exit 1
done
npm run dev
```

## GitHub Pages deployment

The private repository builds the React website with `npm run build:pages`. GitHub Actions publishes only the contents of `out/` to `https://rishabhraj2511.github.io/vanii/`. The meeting API and database run on the Vanii Worker. Set the repository Pages publishing source to GitHub Actions.

For Google sign-in, add `https://rishabhraj2511.github.io` and `https://vanii-meeting-studio.wholescone16.chatgpt.site` as authorized JavaScript origins on the configured Google web client. Use the External production audience for public access.

## Current behavior

- A room supports eight participants. The host can remove participants, lower hands, leave or end the room. Anyone can open the site and sign in with a verified Google account. Participants also need a meeting invitation.
- Audio and video use WebRTC peer connections. Screen sharing replaces the outgoing camera track. Browser permission and a secure context are required. Only STUN is configured in this version. Networks requiring a TURN relay can use chat, captions and the optional low-frame-rate compatibility screen view. The latter temporarily stores the latest JPEG per presenter and clears it when sharing stops.
- Speech recognition, arbitrary text translation, speech synthesis and on-device meeting summaries depend on browser capabilities, language models and installed voices. The listener can enable a supported browser language pair, or explicitly install an OPUS-MT Hindi–English model for either direction. Predefined Hindi–English phrases work without model downloads. The browser plays captions using a matching system voice or the bundled eSpeak NG engine. Each speaker selects their source language and enables speech captions. Untranslated text is identified as the original.
- Signing participants can keep their camera visible, pin another signer or interpreter, and send captions. Common ISL terms include links to dictionary videos. ASL and BSL are saved preferences. Automatic sign recognition, sentence-level speech-to-sign animation and voice preservation remain future work.
- Text and connection signals are stored temporarily for room delivery. Room deletion cascades to its participant and event records. Rooms expire after twelve hours and expired records are purged on the next join or creation. Vanii does not create meeting recordings. Speech recognition can involve the browser vendor’s service.
- A participant can opt in to report export for their subsequent group messages and captions. Direct messages are excluded from reports. Reports are generated in the browser. Clearing history deletes device-local meeting metadata.
- Organizers can schedule, edit, cancel, start and export calendar invitations. Stored time is UTC and displays in the local time zone.
- Google Identity Services handles account selection. Add the public site origin to the web client's Authorized JavaScript origins in Google Auth Platform. Use an external audience in production for public sign-in. Vanii verifies each Google ID token and browser-bound single-use challenge, then issues a revocable seven-day session. The Worker site uses a secure HttpOnly cookie. The GitHub Pages frontend uses a tab-scoped bearer token, allowing it to work with third-party cookies blocked. Schedules associated with a previously linked Google account remain available. Preferences and meeting history are scoped to the signed-in account on each device.

## Remaining work from the brief

Validate conversational Hindi–English and ISL accuracy with speakers, Deaf signers and qualified interpreters. Add TURN, cross-network media testing, verified ISL recognition and avatar rendering, automatic spoken-language identification, broader validated language coverage, localized interfaces, waiting rooms, password-protected rooms, and cross-device profiles. Expand summaries, assignments, custom vocabulary and translation corrections as subsequent milestones.
