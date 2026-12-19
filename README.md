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
- Sign-in (Google / Phone OTP / Email), session persistence + refresh,
  profile sync, sign out. Call 112 before sign-in.
- Guardian CRUD with priority, relation, Indian mobile validation, sharing
  revoke/restore, invite status, WhatsApp/SMS/call alert links with live
  location, test alert.
- Real GPS with accuracy + map (Leaflet/OpenStreetMap), incident trail,
  Google Maps share link, location points synced during journey/incident.
- Guardian Call: Hindi/English TTS reassurance, speech recognition where
  supported, Madad / Main-theek-hoon tap fallback, silence escalation,
  safe-word/PIN stand-down. Voice trigger phrase listening (this tab only).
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

## Honest limits

- Automatic SMS/voice/push dispatch needs the provider phase (MSG91/DLT,
  Firebase, Edge Functions). Until then guardians are alerted by
  user-confirmed WhatsApp/SMS/call links; incident/location data already
  syncs to the cloud.
- Browsers cannot listen for the voice trigger or track location in the
  background. Keep SafeNet open during a journey; the native Android app
  covers foreground-service background work.
- Evidence vault is on-device and not encrypted yet; encryption comes
  before any cloud upload.
- Safe points are OpenStreetMap data, not institution-verified yet.
- Guardian invite acceptance (matching a signed-in guardian by phone) is a
  backend Edge Function step; invite status is tracked in the cloud.

Stack: Vite + React + TypeScript, Leaflet/OpenStreetMap, Web Speech,
Supabase Auth + PostgREST, PWA service worker.
