# Iris Control Panel — Security Architecture

**Core requirement (Vaishnav, 18 Dec 2026):** SafeNet will not use a different
AI. **Iris** is head of the control panel team and manages the whole circle —
user, guardians, responders, employees, incidents and data safety. Encrypted
data/codes are accessible only by the **company owner** and by **iris when
needed for an active task/incident**.

> Honest promise: no system in the world can guarantee zero leaks. SafeNet's
> goal is stronger and real — make leaks **very hard, very limited, and
> immediately detectable**, with instant revoke and a full audit trail.

## 1. How iris connects (never inside the app)

```
SafeNet app / pendant ──TLS──▶ SafeNet backend API ──▶ Database (encrypted)
Guardians / responders ──────▶ Backend API (RBAC) ──▶ Audit log (immutable)
Iris (agent service) ────────▶ Backend API with scoped tools/permissions
Owner (Vaishnav) ────────────▶ Owner console + recovery key (offline/vault)
Employees ───────────────────▶ Limited console (assigned incidents only)
```

Rules that never break:

- **No owner credentials, master keys, or personal Muse/iris access inside
  the mobile app or Git.** The app holds only the user's own login token.
- Iris acts only through **scoped tools**: e.g. `view_active_incident`,
  `message_guardians`, `revoke_employee`, `export_audit` — each tool checks
  permission, purpose and time limit before running.
- **Every iris action is logged** (what, why, which incident, when).
- Sensitive actions (export data, change roles, decrypt evidence, delete
  records) need **owner or user approval** first.
- Emergency actions follow **pre-approved rules** only (alert guardians,
  escalate levels, share live location with the circle during an incident) —
  iris cannot invent new emergency powers during an incident.
- Iris is an orchestrator, not a separate chatbot inside SafeNet: the same
  iris Vaishnav talks to, connected through this secure backend.

## 2. Employee leak prevention (zero-trust)

Assume any account can be misused; design so one bad employee can see almost
nothing and is caught fast.

| Role | Can see | Cannot |
|---|---|---|
| Owner | Everything + recovery key + approvals | — (protected by MFA + vault) |
| Iris | Active incidents/tasks, audit, alerts | Bulk export without owner approval |
| Admin | Operations, masked user data | Raw location history, evidence, keys |
| Responder | Assigned incident only, live location during incident | Other users, history, export |
| Support | Masked profile (name, city), ticket data | Location, evidence, guardian numbers |
| Guardian | Own girl's incident status/location while sharing on | Anyone else's data |

Controls:

- **Least privilege + time-boxed access:** employee access to an incident
  expires automatically when the incident closes.
- **Masking by default:** phone numbers, exact address and evidence hidden
  unless the task truly needs them; unmasking is logged.
- **No bulk export, no raw database access** for employees — ever. Exports
  need owner approval and are watermarked with who/when.
- **MFA for every staff account**, strong device/session controls, auto
  logout, one active session policy for sensitive roles.
- **Break-glass access:** emergency override needs owner approval, sends an
  instant alert to owner + iris, and is reviewed after.
- **Immutable audit log:** who saw / exported / changed what, when, from
  which device. Employees cannot edit or delete audit entries.
- **Anomaly alerts to owner + iris:** unusual hours, many records viewed,
  export attempts, login from new device/city, repeated failed logins.
- **Instant revoke / offboarding:** one action kills login, sessions, API
  tokens and device access; iris verifies completion and logs it.
- **DLP where feasible:** block/warn on copy-paste of sensitive fields in
  consoles, watermark screenshots/exports, disable downloads on managed
  devices.
- **People layer:** confidentiality agreement, training, background checks
  for sensitive roles, clear punishment policy. Technology + people together.

## 3. Encryption and keys

- **In transit:** TLS everywhere (app, backend, iris service, consoles).
- **At rest:** database and storage encrypted.
- **Envelope encryption:** each user/incident/evidence item gets its own data
  key; data keys are wrapped by a master key in a **KMS/HSM or
  owner-controlled vault** (e.g. cloud KMS with owner account, or HashiCorp
  Vault). Compromise of one record does not expose all records.
- **Owner recovery key:** generated once, stored offline (printed/sealed or
  hardware key), with split backup guidance (e.g. two sealed copies in
  separate safe places; never in chat/email/cloud notes). Losing it can mean
  losing encrypted evidence — treat it like a bank locker key.
- **Iris decryption:** short-lived, scoped, per active task/incident only;
  keys are never handed to iris permanently and never stored in app code.
- **Evidence Vault roadmap:** client-side encryption on the phone before
  upload (user PIN/biometric-derived key), so even the server stores only
  ciphertext; sharing creates a temporary, logged, expiring key for the
  chosen guardian/authority.
- Key rotation schedule, and immediate rotation if any staff with key access
  leaves or a leak is suspected.

## 4. Data rules (minimum data, user control)

- Collect the **minimum** needed for safety. Location only during Safe
  Journey, an active incident, or explicit user consent — not 24×7 tracking
  by default.
- Clear **retention/deletion schedule** (e.g. incident location trail deleted
  after a set period unless user keeps evidence; audit logs kept longer for
  security). User can request deletion of her data.
- **Consent in simple language** (Hindi + English): what is collected, who
  sees it, for how long, how to revoke.
- **India DPDP Act considerations:** lawful purpose, consent, data-principal
  rights, breach notification duties, grievance contact. Take legal advice
  before public launch; this doc is architecture, not legal advice.
- Never sell location/data, never ads — business rule stays.
- **Leak incident response plan:** detect (audit/anomaly) → contain (revoke
  access, rotate keys) → assess (what data, whose) → notify owner, affected
  users and authorities as law requires → fix root cause → written report.

## 5. What exists today vs Phase B

- **Today (v1 local app):** Iris Control Panel screen showing circle status,
  roles summary, owner-vault-locked status and the local audit log. Data
  stays on the phone. This is the design made visible — **not** yet
  employee-proof enforcement.
- **Phase B (backend):** accounts + RBAC, iris agent service with scoped
  tools, KMS envelope encryption, immutable audit, anomaly alerts, guardian
  acknowledgement, automatic SMS/voice/push. This is where leak prevention
  becomes real enforcement.
- **Phase C+:** Android native background safety, BLE pendant, campus
  command center with the same role/audit rules.

See `REAL_APP_ROADMAP.md` for phases and `ANDROID_USB_TESTING.md` for phone
testing.

## 6. Iris Suspicious Activity Watch

Vaishnav's requirement: iris watches for suspicious movement/activity across
the whole system — the user's safety **and** the control panel itself.

### User-safety signals (only with consent/permissions)

- Route deviation from Safe Journey, unexpected long stop, sudden speed
  change (e.g. walking → fast vehicle without check-in).
- Journey overdue / missed check-in; safety-zone exit at an unusual time.
- Repeated failed safe-word/PIN, duress PIN use, Guardian Call silence.
- Device offline, battery critical, or location suddenly unavailable
  **during** an incident/journey.
- Future, with explicit consent: wearable disconnect/tamper, fall or
  impact-like motion, phone snatch-like acceleration + silence.

### Insider / control-panel signals

- Unusual login device, location or hour; repeated failed logins.
- Bulk viewing, repeated location lookups, export/download attempts.
- Access outside assigned incident or allowed time window.
- Privilege/role changes, audit/logging disable attempts, break-glass use.
- Unusual API/data volume from one account or device.

### Response ladder (check first, escalate by rules)

1. **Log** the signal with reason and context.
2. **Iris risk score** (low/medium/high) from combined signals — one odd
   signal alone rarely means danger.
3. **Ask / notify:** user gets "Are you safe?" (voice + tap); owner gets
   alert for insider signals. A safe reply stands it down and is logged.
4. **Limit/revoke:** suspicious employee session is limited or revoked;
   export blocked; owner approval required to restore.
5. **Escalate** to guardians/responders **only** under pre-approved rules
   (e.g. duress PIN, silence after Guardian Call, overdue journey with no
   reply). Sensitive or irreversible actions need human/owner approval.

### Honest limits and privacy

- Iris cannot literally see everything — only signals the user, device and
  system lawfully provide with consent and permissions. **No secret
  surveillance** of users or employees; monitoring is explained in simple
  language before it is switched on.
- Anomaly detection **will false-alarm** sometimes (traffic jam, phone in
  bag, dead battery). That is why iris checks first. SafeNet never claims
  AI can reliably detect assault or crime.
- Collect minimum data, keep suspicious-activity records only as long as
  needed for safety/audit, respect DPDP consent and deletion rights.
- In v1, the Iris tab shows a local suspicious-activity feed (severity,
  reason, action) from on-device events — labelled preview until backend
  sensors and employee accounts exist in Phase B.

## 7. Iris Automated Control Center

Vaishnav's requirement: iris automates AI monitoring of all queries and app
features (tracking included), so a **large team is not needed** to watch the
control center.

### What iris continuously monitors

- Incident queue and levels (L1–L4), escalation timers, unacknowledged alerts.
- Tracking/location freshness during incidents and Safe Journeys; overdue
  check-ins; safety-zone events.
- Guardian Call outcomes (safe / madad / silence), guardian acknowledgements
  and who owns response.
- Safe points status, device/battery/connectivity health, offline queues.
- Support/user queries (in-app, WhatsApp/email later): classify, prioritise,
  answer routine ones, route the rest.
- Employee access/audit, suspicious activity (Section 6), system health
  (backend, SMS/voice provider, push delivery).

### Automation levels

| Level | Iris does automatically | Human needed |
|---|---|---|
| Observe | Log, summarise, prioritise, risk-score, dashboard metrics | — |
| Act by rule | Remind guardians, retry alerts, escalate on timer, overdue-journey check, revoke suspicious session | Owner informed |
| Draft | Prepare messages/replies/reports for approval | Owner/support approves send |
| Human-only | — | Critical incidents, sensitive data access, disputes, legal/police matters, break-glass |

### Small-team model

Owner (Vaishnav) + iris + a few trained responders/support can run a pilot
and early campus deployments: iris watches everything 24×7 and only pulls a
human in when rules or risk require it. Humans work an on-call rota with
clear incident ownership, SLA timers (e.g. acknowledge critical alert in X
minutes), and iris-generated handover summaries between shifts. Staffing
grows with incident volume and institutional contracts — iris reduces
monitoring headcount, it does not remove accountable humans.

### Guardrails

- Iris is **never the sole emergency responder**: 112 and institution
  workflows remain; guardians are alerted directly, not only via iris.
- **Failover:** if iris/backend is down, direct guardian alerts, SMS fallback
  and a manual control panel still work; health checks alert the owner.
- Every automated action is **logged and reversible where possible**;
  wrong automations can be undone and rules corrected.
- Monitor iris itself: false-alarm rate, missed escalations, wrong query
  answers — reviewed weekly with the owner; rules/thresholds tuned openly.

### Metrics dashboard (iris-maintained)

Active incidents by level · unacknowledged alerts · average acknowledgement
time · overdue journeys · suspicious events (open/closed) · query backlog
and resolution time · system uptime and provider delivery rates.
