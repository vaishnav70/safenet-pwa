# SafeNet — Real App Roadmap

From simulation prototype to a real product girls can rely on. Guiding rules: free for the girl (no subscription, no ads, never sell location); complement 112, never pretend to replace it; honest claims only (no "AI detects assault", no encryption claims before they are real).

## Core requirement — Iris heads the control panel

Vaishnav does not want a different AI in SafeNet. **Iris** is head of the control panel team, managing the whole circle (user, guardians, responders, employees) and guarding against employee data leaks. Encrypted data/codes: owner + iris-when-needed only. Iris connects through a secure backend with scoped tools, approval gates and immutable audit — never owner credentials/master keys in the app. Full architecture: **`IRIS_CONTROL_PANEL_SECURITY.md`** (zero-trust RBAC, masking, break-glass, envelope encryption/KMS, DPDP, leak response, and **Iris Suspicious Activity Watch**: route deviation/unexpected stop/overdue/duress/offline-in-incident + insider signals like bulk viewing/export attempts, with log → risk score → ask user/alert owner → limit/revoke → escalate-by-rule ladder; consented signals only, false alarms checked first). Honest line: no zero-leak guarantee; leaks must be very hard, limited and immediately detectable.

## Phase A — This PWA + Android shell (done, v1)

Real browser app: guardians, GPS/map, Guardian Call voice loop, L1–L4 incidents, Safe Journey, zones, duress/audit, safe points, evidence notes, offline queue, PWA install. Limits: local-only data, user-confirmed messages, no background listening/location, guardian ack is preview.

**Android shell added (18 Dec 2026):** Capacitor Android project (`com.vaishnav.safenet`), permissions for location/mic/notifications/vibrate, Iris Control Panel tab. Vaishnav tests on Android via USB/APK — see `ANDROID_USB_TESTING.md`. Deployment to Vercel is paused at his request.

**Next in Phase A:** Vaishnav phone test checklist (GPS, Guardian Call voice, madad/main-theek-hoon, journey, offline); fix voice/GPS quirks; Hindi UI polish; test on 2–3 real phones.

## Phase B — Backend (the step that makes alerts automatic)

### Recommendation: Supabase first, custom later if needed

| Option | Pros | Cons |
|---|---|---|
| **Supabase** (Postgres + Auth + Realtime + Edge Functions) — **recommended** | Fast to build, generous free tier, realtime location/incident updates, row-level security, SQL you can migrate away from | Some vendor lock-in in Auth/Realtime; India region availability/pricing to verify |
| Firebase | Excellent push (FCM) + realtime, easy mobile SDKs | NoSQL modelling for incidents/guardians gets messy; costs can surprise; data residency questions |
| Custom NestJS + Postgres | Full control, no lock-in | Slowest; you run auth, websockets, scaling, security yourself — too much for a student team now |

Start Supabase; keep business logic in plain TypeScript so migration stays possible.

### Phase B build list

1. **Auth**: phone OTP login (Supabase Auth + SMS provider). Guardian invite links (no app install needed to acknowledge).
2. **Data model**: users, guardians (priority, sharing consent), incidents, incident_events (timeline), location_points (trail, retention-limited), journeys, zones, audit_log, devices.
3. **Guardian acknowledgement**: push/SMS/WhatsApp link → "I am coming / I called her / Escalate" → ownership visible to all guardians; no-ack in X minutes auto-escalates to next priority, then all.
4. **Push**: FCM for Android/web push; APNs via FCM for iOS later.
5. **SMS/voice (India)**: evaluate MSG91, Exotel, Twilio India, Gupshup — **verify current pricing, DLT registration, sender ID, and emergency-use terms before choosing**. Voice call with Hindi TTS to guardians is a differentiator when SMS is ignored. Budget per alert, not per user, to keep it free for girls (institutions/CSR pay).
6. **Realtime location**: incident-only streaming (privacy + battery), guardian live map link with expiry, auto-stop on stand-down.
7. **Iris Automated Control Center**: iris continuously monitors incidents, tracking freshness, journeys, Guardian Call outcomes, escalation/ack timers, safe points, device health, user queries, employee access, suspicious activity and system health — auto-log/prioritise, remind/retry/escalate by approved rules, routine queries by template, drafts for human approval. Small-team model: owner + iris + few trained responders on on-call rota with SLA timers and iris handover summaries; iris never sole emergency responder (112/direct guardian alerts + SMS/manual failover remain); metrics dashboard (active incidents, unacknowledged, ack time, overdue journeys, suspicious events, query backlog, uptime). See `IRIS_CONTROL_PANEL_SECURITY.md` §7.
8. **Iris Control Panel + Command Center**: iris agent service with scoped tools (see `IRIS_CONTROL_PANEL_SECURITY.md`), web dashboard for campus/community pilots — active incidents, ack status, timeline, immutable audit, anomaly alerts to owner+iris; strict RBAC, masking, break-glass with owner approval, instant employee revoke.
9. **Evidence Vault v2**: client-side encryption (WebCrypto, PIN-derived key) before upload; access log; export for police/family with user consent.
10. **Safety/privacy**: DPDP Act 2023 compliance (consent, purpose limitation, deletion, grievance contact), data minimisation, location retention policy (e.g. delete trails after N days), encryption in transit/at rest, rate limiting, abuse/false-alarm handling without punishing genuine users.

## Phase C — Android app (background reality)

React Native vs Flutter: choose based on team skill; React Native reuses this codebase's TypeScript/React knowledge (**lean React Native/Expo**, verify background-location support and eject needs). Must-haves: foreground-service location during journey/incident, persistent notification, quick-settings tile / power-button pattern where OS allows, FCM high-priority alerts, offline queue sync. Honest limits: Android restricts background mic — always-on voice trigger is battery/privacy/policy-hard; design around discreet hardware/tap triggers + Guardian Call, and check Play Store policy for location/SMS/call permissions (declaration forms, prominent disclosure, no covert recording). iOS later (stricter background rules).

## Phase D — BLE pendant/ring

Phone-connected wearable: squeeze/tap trigger, haptic feedback, mic/speaker for Guardian Call auto-answer. Prototype with off-the-shelf BLE dev boards first; test trigger reliability, false alarms, battery, water resistance, cost. This is the patent-candidate loop — file before public disclosure (see patent candidate sheet).

## Phase E — Independent cellular / campus LoRa

Cellular+GNSS pendant for phone-free operation; LoRa/RF gateways for campus pilots (college controls infrastructure). Requires RF/regulatory review in India (WPC/DoT equipment approval), SIM/eSIM costs, carrier coverage testing. Only after Phase B/C pilot proves demand.

## Pilot plan (before scaling claims)

- **10–20 users** (friends/family/college volunteers, informed consent, guardians briefed), 4 weeks.
- Metrics: Guardian Call completion rate, false-alarm rate, time-to-first-ack, journey check-in compliance, GPS accuracy, battery drain, user trust score (survey), incidents where 112/guardians were actually needed.
- Safety protocol: test alerts clearly labelled; real danger = 112 first; weekly feedback call; kill-switch and data deletion on request.
- Success gate to Phase B spend: users keep it installed and guardians respond.

## Cost estimate ranges (estimates only — verify before committing)

- Phase A: ₹0 (Vercel/Supabase free tiers, OSM).
- Phase B pilot: roughly ₹0–2,000/month infra + SMS/voice per alert (paise–few rupees per message/call depending on provider/DLT) — verify quotes.
- Domain: ~₹800–1,500/year. Google Play developer account: one-time US$25 (verify current fee).
- Phase C: mostly time; test devices if needed.
- Phase D prototype: a few thousand rupees per dev-board unit; production hardware is a separate funded phase.

Revenue without charging girls: institution licences (college/hostel command center), device margin, CSR/government distribution, licensing the escalation engine. Never ads, never location data.

## Decisions Vaishnav must make

1. **Phone testing**: Android USB/APK first (chosen 18 Dec); Vercel deploy later if wanted.
2. **Backend**: Supabase (recommended) vs Firebase vs custom?
3. **Pilot group**: who are the first 10–20 users + guardians?
4. **Budget**: monthly cap for SMS/voice/domain?
5. **Accounts**: GitHub repo, Vercel project, Supabase project, Play developer account, domain name — in whose name?
6. **Patent timing**: file provisional before publishing Guardian Call details publicly?
