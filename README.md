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

## Current behavior

- A room supports eight participants. The host can remove participants, lower hands, leave or end the room. A participant needs both the room invitation and access to the hosted website.
- Audio and video use WebRTC peer connections. Screen sharing replaces the outgoing camera track. Browser permission and a secure context are required. Only STUN is configured in this version. Networks requiring a TURN relay can use chat, captions and the optional low-frame-rate compatibility screen view. The latter temporarily stores the latest JPEG per presenter and clears it when sharing stops.
- Speech recognition, arbitrary text translation, speech synthesis and on-device meeting summaries depend on browser capabilities, language models and installed voices. The listener can enable a supported browser language pair, or explicitly install an OPUS-MT Hindi–English model for either direction. Predefined Hindi–English phrases work without model downloads. The browser plays captions using a matching system voice or the bundled eSpeak NG engine. Each speaker selects their source language and enables speech captions. Untranslated text is identified as the original.
- Signing participants can keep their camera visible, pin another signer or interpreter, and send captions. Common ISL terms include links to dictionary videos. ASL and BSL are saved preferences. Automatic sign recognition, sentence-level speech-to-sign animation and voice preservation remain future work.
- Text and connection signals are stored temporarily for room delivery. Room deletion cascades to its participant and event records. Rooms expire after twelve hours and expired records are purged on the next join or creation. Vanii does not create meeting recordings. Speech recognition can involve the browser vendor’s service.
- A participant can opt in to report export for their subsequent group messages and captions. Direct messages are excluded from reports. Reports are generated in the browser. Clearing history deletes device-local meeting metadata.
- Organizers can schedule, edit, cancel, start and export calendar invitations. Stored time is UTC and displays in the local time zone.
- The hosted platform provides sign-in and logout. Signed-in users can link or disconnect a verified Google identity. Register the deployed HTTPS origin for the web client in Google Auth Platform. The server validates Google ID tokens and a short-lived, single-use nonce and stores the Google subject and email. Display names and preferences can be set on each device. Guest entry depends on the website's audience settings.

## Remaining work from the brief

Validate conversational Hindi–English and ISL accuracy with speakers, Deaf signers and qualified interpreters. Add TURN, cross-network media testing, verified ISL recognition and avatar rendering, automatic spoken-language identification, broader validated language coverage, localized interfaces, waiting rooms, password-protected rooms, and cross-device profiles. Expand summaries, assignments, custom vocabulary and translation corrections as subsequent milestones.
