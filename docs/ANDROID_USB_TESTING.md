# SafeNet Android Testing — USB Guide for Vaishnav (Windows)

You have an **Android phone + Windows computer**. There are two ways to test.
Path A is easiest. Path B is for live development together.

> Safety first: SafeNet v1 is **not** a replacement for **112**. It cannot
> auto-send SMS/calls yet — you confirm every message. Test only with your
> own number or a family member who knows it is a test.

---

## Path A — Install the test APK (easiest)

If iris gave you `safenet-debug.apk`:

1. Download the APK on your phone, **or** connect phone to computer with USB,
   choose **File transfer** on the phone, and copy the APK to Downloads.
2. Open the APK file on the phone.
3. Android may say "Install unknown apps" — allow it **only for this file /
   your Files app**, then tap **Install**.
4. Open **SafeNet**. It is a debug test build (not Play Store), so Android
   warnings are normal.
5. Do the First Test Checklist below.
6. For updates: iris sends a new APK; install it over the old one. Your saved
   guardians/settings stay.

## Path B — Android Studio + USB (live development)

Use this when we change code often and you want every update on your phone.

### One-time setup on Windows

1. Install **Android Studio** (official): https://developer.android.com/studio
   - During setup, let it install the Android SDK and accept licences.
2. Install **Node.js LTS** (official): https://nodejs.org
3. Unzip `safenet-app-windows.zip` to a simple folder, e.g.
   `C:\SafeNet\safenet-app`.
4. Open PowerShell/Terminal in that folder and run:

   ```powershell
   npm install
   npm run build
   npx cap sync android
   ```

5. Open Android Studio → **Open** → select the `android` folder inside the
   project. Wait for "Gradle sync" to finish (first time takes a while).

### One-time setup on phone

1. Settings → About phone → tap **Build number 7 times** → Developer options
   unlocks.
2. Settings → Developer options → turn on **USB debugging**.
3. Connect phone to computer with a **data USB cable** (not charge-only).
4. On phone, choose **File transfer / MTP** if asked.
5. A prompt "Allow USB debugging?" appears — tick "Always allow from this
   computer" and tap **Allow** (this is the RSA fingerprint prompt).

### Run on your phone

1. In Android Studio, your phone name should appear at the top device list.
2. Select your phone → click green **Run ▶**.
3. SafeNet installs and opens on your phone.
4. Do the First Test Checklist below.

### How updates work when we develop together

- Iris changes code → you get a new zip/APK, **or** later we use GitHub:
  you run `git pull`, then `npm install`, `npm run build`,
  `npx cap sync android`, then **Run ▶** again in Android Studio.
- Web/UI changes need `npm run build` + `npx cap sync android` before Run.
- Tell iris exactly what happened: screen name, what you tapped, any error
  text, screenshot if possible. That is how we fix fast together.

### Optional: Chrome remote inspect

With USB connected and SafeNet open, open `chrome://inspect` in Chrome on
Windows to see console errors from the phone WebView. Useful if a screen is
blank — send iris the red error text.

---

## First test checklist (do in order)

1. **Install/open:** SafeNet opens, onboarding screen shows.
2. **Add guardian:** your name + a guardian (your own second number or family
   who knows). Check Guardians tab shows them.
3. **Location:** Home → "Get my location" → Allow. Check pin is near you and
   accuracy metres look sensible. Open Google Maps link.
4. **Guardian Call voice:** Home → Guardian Call check. Listen to Hindi
   voice. Tap **Main theek hoon** → incident stands down.
5. **Mic recognition:** Guardian Call again → say **"madad"** → should
   escalate to Emergency. If mic fails, note it and use tap buttons.
   Also test silence: say nothing → after the timer it should escalate.
6. **Alert links:** During an incident, tap WhatsApp/SMS for your test
   guardian — message with location link should be ready; **you** press send.
   ⚠️ Only test with your own/family number. Never test on strangers or 112.
7. **Iris tab:** Open 🛡 Iris — check circle status, roles, audit log entries
   from your tests.
8. **Safe Journey:** Journey tab → 1 minute → wait for overdue prompt → mark
   arrived.
9. **Places:** Places → Find near me (needs location + internet).
10. **Duress PIN:** Settings → duress PIN (default 0000 — change it) → decoy
    notes screen → exit with ••• + stand-down PIN.
11. **Offline:** Aeroplane mode ON → start Silent SOS → offline queue shows →
    aeroplane OFF → clear queue.
12. **Vault:** Add a note/snapshot, export JSON, check audit log.

Write down pass/fail for each number and send to iris.

## Troubleshooting

- **Phone not detected in Android Studio:** try another USB cable (many are
  charge-only), another USB port, unlock phone screen, set USB mode to File
  transfer, re-plug and watch for the Allow prompt.
- **No Allow prompt:** Developer options → **Revoke USB debugging
  authorizations**, unplug/replug. Also toggle USB debugging off/on.
- **Windows driver issue:** install your phone brand's USB driver, or Google
  USB Driver via Android Studio SDK Manager → SDK Tools.
- **Gradle sync fails first time:** check internet, let Android Studio
  download SDK components, then File → Sync Project with Gradle Files.
- **Location/mic not working:** Settings → Apps → SafeNet → Permissions →
  allow Location (Precise) and Microphone. Also turn phone Location ON.
  To reset: clear app data there (this deletes saved guardians in v1).
- **Blank screen:** close/reopen app; if still blank, use Chrome
  `chrome://inspect` and send iris the error.
- **APK won't install:** uninstall old SafeNet first if Android complains
  about signature, then install again (saved data will be cleared).

## Honest limits of this Android v1

- It is the web MVP inside an Android shell (Capacitor). GPS, map, voice
  speaking/listening, timers and links are real on the phone.
- **Not yet:** background location/voice when app is closed, automatic
  SMS/voice/push alerts, guardian acknowledgement from their phones,
  encrypted cloud vault, employee-proof control panel enforcement.
  Those come in Phase B backend + native work — see
  `IRIS_CONTROL_PANEL_SECURITY.md` and `REAL_APP_ROADMAP.md`.
- Permissions asked now: Internet, precise/coarse location, microphone,
  notifications, vibrate. Background location is **not** asked until that
  feature is actually built.
