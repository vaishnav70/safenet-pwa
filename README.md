# SafeNet PWA — web + installable app

**Your voice. Your safety. Help on the way.**

SafeNet is an AI-powered women-safety system: guardian circle, Guardian Call
voice check, Safe Journey, L1–L4 incident coordination, safety zones, safe
points, evidence vault, duress/decoy mode and the iris control panel.
Other apps send an alert; SafeNet coordinates the response until she is safe.

This is the functional PWA (web + installable app) build for the final round.
It runs in any modern browser and installs on Android Chrome like a native
app. The native Kotlin Android app continues separately.

> SafeNet is **not** a replacement for **112**. Call 112 is visible before
> sign-in and inside the app. Free for the girl: no subscription, no ads,
> location never sold.

## Run locally

```bash
cd safenet-app
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (vitest)
npm run build      # production build -> dist/
npm run preview    # serve the production build
```

GPS and microphone need HTTPS or localhost.

## Install on Android (PWA)

1. Open the deployed SafeNet URL in **Chrome on Android**.
2. Tap **Install app** in SafeNet, or Chrome menu **⋮ → Install app /
   Add to Home screen**.
3. SafeNet opens full-screen from the home-screen icon, with offline shell.
4. Allow location (and microphone for voice trigger) when asked.

iPhone: Safari → Share → **Add to Home Screen**.

## App updates (no reinstall)

SafeNet updates itself in place — you never reinstall the app:

1. When a new version is deployed, open SafeNet while online. A
   **“SafeNet update available — Update now”** banner appears at the top
   of the app (it can take a few seconds, or appear next time you open
   SafeNet).
2. Tap **Update now**. SafeNet reloads once with the new version.
   Your sign-in, guardians, settings and downloaded offline maps stay
   exactly as they were.
3. Not a good moment? Tap **Later** — the banner returns next time you
   open SafeNet. If an incident is active, always tap Later and update
   only after you are safe.
4. To check your version: **Settings → About SafeNet** (also shown in
   the footer). Current version: **1.1.1**.

Maintainers: on every release bump the version in all three places —
`APP_VERSION` in `src/lib/version.ts`, `"version"` in `package.json`,
and `VERSION` in `public/sw.js` (its versioned shell cache
`safenet-shell-v<version>` purges the old shell; the offline-map tile
cache is kept). The new service worker waits instead of activating
immediately, so users are never reloaded mid-incident.

## Account & cloud sync (Supabase)

- **Google sign-in**, **Phone OTP** and **Email** sign-in are wired to the
  SafeNet Supabase project. Only the publishable key is in the client;
  row-level security protects every table. No service-role key, database
  password or provider secret is ever in this app.
- Signed-in data syncs: profile, guardians, safety zones, journeys,
  incidents + timeline events, location points (active journey/incident
  only), acknowledgements (read), audit log and support queries to iris.
- Everything also works on-device without an account; offline changes queue
  and sync automatically when back online and signed in.
- Phone OTP goes live when the SMS provider (MSG91 + DLT) is enabled in
  Supabase Auth; until then the app says so honestly and Google/email work.
- Google sign-in returns to the site origin. Before first use on a new
  domain, add that origin (e.g. `https://safenet-pwa.vercel.app/`) to
  Supabase → Authentication → URL Configuration → Redirect URLs.
  Google consent is in Testing mode, so only added test users can sign in
  until it is published with a privacy policy.

## Deploy to Vercel

Deployment is done from this folder (project `safenet-pwa`):

- Framework preset: **Vite**
- Build command: `npm run build`
- Output directory: `dist`
- No environment variables are required (publishable Supabase config ships
  with the app; `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` can
  override it — see `.env.example`). Never add server secrets here.
- `vercel.json` already contains the SPA rewrite.

CLI alternative (only with Vaishnav's approval):

```bash
npx vercel --prod
```

After deploying, add the production origin to Supabase redirect URLs
(above), then test Google sign-in and PWA install on the phone.

## Separate GitHub repository

This source is packaged repo-ready for a dedicated **`safenet-pwa`**
repository (separate from the native Android repo). Create the private repo
on GitHub, select it for Muse access, and the source can be pushed as-is;
Vercel can then deploy from that repo on every push.

## What works

- Opening splash with SafeNet logo, installable PWA, offline app shell and
  offline sync queue.
- **PWA auto-update**: the service worker detects a newly deployed
  version and shows a “SafeNet update available — Update now” banner;
  tapping it activates the waiting worker and reloads once onto the new
  version (no reinstall, no reload loop, never forced mid-incident).
  Version shown in Settings → About SafeNet and the footer.
- Sign-in (Google / Phone OTP / Email), session persistence + refresh,
  profile sync, sign out. Call 112 before sign-in.
- Guardian CRUD with priority, relation, Indian mobile validation, sharing
  revoke/restore, invite status, WhatsApp/SMS/call alert links with live
  location, test alert.
- Real GPS with accuracy + map (Leaflet/OpenStreetMap), incident trail,
  Google Maps share link, location points synced during journey/incident.
- Guardian Call: Hindi/English TTS reassurance, speech recognition where
  supported, Madad / Main-theek-hoon tap fallback, silence escalation,
  safe-word/PIN stand-down. Voice help listening (this tab only): explicit microphone enable/test,
  continuous interim recognition with alternatives and auto-restart,
  visible listening status/last-heard, Hindi (hi-IN)/English (en-IN)
  toggle, and fuzzy matching for the configurable phrase plus
  madad/help/bachao variants.
- L1 Check → L2 Silent SOS → L3 Emergency → L4 Critical incidents with
  timeline, escalation, stand-down reason, history + JSON export, guardian
  acknowledgements read from cloud.
- Safe Journey countdown, overdue voice prompt + cloud overdue marking,
  arrival, extend, escalate, cancel.
- Safety zones CRUD + inside/outside; safe points via OpenStreetMap
  (police/hospital/pharmacy/fuel) with directions.
- Evidence vault notes + location snapshots + export (on-device, labelled).
- Duress PIN decoy screen + anti-stalking audit log (synced when signed in).
- Iris control panel: circle status, who-can-see-what, automated control
  center, suspicious activity watch, support queries to iris.
- Privacy controls, large text, high contrast, Hindi/English voice.
- **Offline maps**: "Download current area" caches OpenStreetMap tiles
  (zoom 13–16, ~196 tiles, hard-capped; service-worker cache capped at
  800 tiles, oldest evicted) around the current location. Cached-tile
  count/size, clear-cache, and offline trail/zones/safe-point markers on
  the map. Downloaded areas survive app updates.
- **Iris auto-call dispatch**: every L2+ incident queues the guardian
  sequence in priority order as `incident_events` records
  (`event_type=dispatch_requested`, one per guardian) plus an audit
  entry. The active-incident card walks the sequence — queued → next to
  call → calling → no-answer/fallback (WhatsApp/SMS) → next guardian —
  with Call/WhatsApp/SMS buttons; a cloud acknowledgement completes it.
  Labelled honestly: telephony provider activation pending, no call is
  auto-connected yet.
- **Continuous location watch** during incidents/journeys with proper
  cleanup on stand-down/arrival, throttled trail + 30 s cloud sync, and
  a permissions onboarding card (location / microphone / notifications).
- **Fall/impact detection** (Settings consent toggle, iOS motion
  permission): free-fall + impact (or crash-level impact) starts a
  20-second "Main theek hoon / I am safe" countdown with vibration and
  voice prompt, then a Guardian Call; silence there escalates to L3
  dispatch. "Help now" jumps straight to L3.
- **Continuous voice wake** (Settings consent toggle): listens for the
  configurable trigger phrase while SafeNet is in the foreground,
  auto-restarting recognition, and starts a Guardian Call on match.

## Activating the standout features

1. **Offline maps** — nothing to activate. On the phone: Home → Get my
   location → **Download current area** before travelling. Repeat in a
   new area; clear from the same card. Downloads are user-initiated and
   bounded per the OpenStreetMap tile usage policy — do not raise the
   caps in `src/lib/features.ts` into bulk downloading; use a tile
   provider with an offline licence for large-area packs.
2. **Iris auto-call dispatch (provider phase)** — the queue records
   already sync. To make calls automatic: (a) finish MSG91/DLT (SMS +
   voice) or an equivalent telephony provider (Exotel/Twilio) account;
   (b) add a Supabase Edge Function worker (service-role key stays
   server-side) that consumes new `incident_events` rows with
   `event_type=dispatch_requested` in priority order, places the voice
   call with the alert + location, and on no-answer writes the outcome
   back and moves to the next guardian, stopping on acknowledgement or
   stand-down; (c) provider status webhooks update the same records;
   (d) only then change the UI label from "provider activation pending".
   Never put provider secrets in this client.
3. **Permissions** — Home shows the onboarding card until location, mic
   and notifications are granted. GPS/mic/motion need HTTPS (the
   deployed PWA) or localhost.
4. **Fall detection** — Settings → Fall / impact detection ON (iPhone:
   accept the motion prompt). Test by dropping the phone onto a bed from
   ~1 m with SafeNet open; cancel with "I am safe". Tune thresholds in
   `src/lib/features.ts` only with real-device test data.
5. **Voice wake** — Home → **Enable microphone** → **Test voice**, then
   say "madad", "help", "bachao" or the trigger phrase and check
   "Last heard" / "Voice test passed". Choose Hindi (hi-IN) or English
   (en-IN) to match how you speak. Then Settings → Continuous voice
   wake ON. Keep SafeNet open in the foreground; it pauses in the
   background by design.


## Voice help troubleshooting (v1.1.1)

If calling out "madad / help / bachao" is not heard:

1. Open the **deployed HTTPS** SafeNet link in **Chrome on Android**.
   Microphone/speech recognition does not work on plain HTTP, in many
   in-app browsers, or while the PWA is locked/backgrounded.
2. Home → **Enable microphone** and tap **Allow**. If Chrome says the
   microphone is blocked: tap the tune/lock icon beside the address →
   **Permissions → Microphone → Allow**. For the installed app:
   long-press the SafeNet icon → **App info → Permissions →
   Microphone → Allow**. Return to SafeNet and tap **Test voice**.
3. Keep SafeNet open in the foreground with internet on. Chrome speech
   recognition usually needs a network connection. Speak close to the
   phone and watch the green **Listening now** status and **Last heard**
   text. Last heard is shown only on the phone — it is not stored or
   synced.
4. Pick the language you are speaking: **Hindi (hi-IN)** for
   madad/bachao/Hinglish, **English (en-IN)** for English. SafeNet also
   checks recognition alternatives and similar pronunciations
   (for example "maddad", "bachaao", "safe net madad", Devanagari
   मदद/बचाओ).
5. Recognition sessions that end from silence/network automatically
   restart with backoff; the status line says when it is restarting,
   blocked, paused or unsupported.
6. Guardian Call listening starts after the spoken prompt (so SafeNet
   does not hear itself), keeps restarting during the answer window,
   and the **Madad / Help** and **Main theek hoon / I am safe** tap
   buttons always remain visible. In real danger, tap Emergency or
   call **112** — do not wait for voice.
7. A PWA cannot listen on the lock screen or in the background. For
   hands-free while not using the app, use native Android Guardian
   Mode (foreground service) or the future ring/pendant.

## Honest limits

- Automatic SMS/voice/push dispatch needs the provider phase (MSG91/DLT,
  Firebase, Edge Functions). Until then Iris queues the dispatch
  sequence and guardians are alerted by user-confirmed
  WhatsApp/SMS/call links; incident/location data already syncs to the
  cloud. The app never claims a call connected when it was not.
- Browsers cannot listen for the voice wake phrase, detect falls, or
  track location in the background / on the lock screen. Keep SafeNet
  open during a journey; the native Android app covers
  foreground-service background work. Fall detection also needs the
  phone on her body and SafeNet open, and can false-alarm on hard drops
  — the 20-second cancel + Guardian Call check exist for that.
- Offline maps cover the downloaded area at zoom 13–16 only; outside it
  (or zoomed further) tiles need internet. OSM data can be incomplete.
- Evidence vault is on-device and not encrypted yet; encryption comes
  before any cloud upload.
- Safe points are OpenStreetMap data, not institution-verified yet.
- Guardian invite acceptance (matching a signed-in guardian by phone) is a
  backend Edge Function step; invite status is tracked in the cloud.

Stack: Vite + React + TypeScript, Leaflet/OpenStreetMap, Web Speech,
Supabase Auth + PostgREST, PWA service worker.
