# Dueboard

[Privacy notice](PRIVACY.md) · [Reporting security issues and verifying downloads](SECURITY.md)

Dueboard is a student-built planner for SIT Pune Moodle. It brings assignments, submission status, deadlines and course materials into a single dashboard with semester filters, a calendar, personal tasks and dark mode.

[Download Android 0.4.4 (APK)](https://github.com/Shreyash710/Dueboard/releases/download/android-v0.4.4/Dueboard-0.4.4.apk) · [Download Chrome or Edge 0.6.2 (ZIP)](https://github.com/Shreyash710/Dueboard/releases/download/android-v0.4.4/Dueboard-extension-0.6.2.zip)

## Android preview · 0.4.4

The [Android app](android/) includes a PDF reader, an **Open with** menu and optional encrypted offline storage. Enable **App lock** before saving files. Disconnecting or turning off the lock deletes offline copies. External viewers may keep their own copies.

On Galaxy phones, enable **Settings → Wallpaper and style → Color palette → Apply palette to app icons** to theme the Dueboard icon. The app also uses Android system accent colors on Android 12 and newer.

The [Windows build script](android/build.ps1) produces a test-signed APK and expects a local Android SDK layout in `../android-tools`. Version 0.4.4 passed build and signature checks. Samsung One UI testing is pending.

## Try the Chrome or Edge extension

1. Download the extension ZIP above and extract it.
2. Open `chrome://extensions` or `edge://extensions`, enable **Developer mode** and click **Load unpacked**.
3. Choose the extracted folder containing `manifest.json`. The dashboard bundle is included.
4. Click the Dueboard toolbar icon. Select **Connect Moodle** and then **Sync with browser extension**.
5. If your session has expired, click **Sign in to Moodle** and retry after signing in on the college site. You can leave your existing course grouping, search and page size as they are.

The dashboard opens in a browser tab. **Refresh now** in Course materials checks the selected semester or course. A full refresh checks assignments and submissions across visible courses and can take longer.

## How sync works

Version 0.6.2 uses an offscreen extension document for background refresh. No Moodle tab opens during sync. The parser closes after the last request finishes. Up to three refresh requests can run at once. A full refresh has a 15-second cooldown and individual courses have a five-second cooldown. Dueboard reads enrolments through Moodle's course overview service and checks assignment summaries by course. Slow pages are retried. If a course fails, the dashboard keeps its previous results for the same student and reports a partial refresh. Confirm urgent deadlines in Moodle if you see a warning. Unverified submission statuses stay out of Overdue.

The extension imports quiz closing dates shown on course pages. It prefers timestamps and uses the Moodle time zone selected under **Connect Moodle** for text dates. The default is Asia/Kolkata. Unrecognized labels or dates can leave tasks undated or unverified. The extension opens course resources through Moodle. The hosted account connection also supports announcements, attendance and document previews.

## Data and access

The extension uses an existing Moodle session and keeps imported coursework in the browser profile. Moodle requests use browser-managed cookies and a temporary Moodle anti-CSRF field. The extension does not save the field or send it to the dashboard. The hosted site needs a separate Share once confirmation from the extension for each refresh. Only approve a request you initiated. The site may retain the transferred data. Local dashboard sync runs without that prompt. Moodle may record activity views. In the extension dashboard, imported coursework and manual course organization stay in memory. Reloading or closing the tab clears imports. The dashboard also clears them after 15 minutes without interaction, eight hours after sync, on disconnect, or when a refresh detects logout. A new Moodle sign-in is only needed when Moodle requires it. Older local imports are removed on first launch. Use **Disconnect** on shared computers. Personal tasks stay in the profile until deleted.

The hosted dashboard has separate storage and deployment. The hosted account flow sends login details through the app server to Moodle and stores an encrypted Moodle token in D1. A private calendar link is also a credential. Keep calendar exports, session data and screenshots of real student records out of commits and issues.

## Development

Use Node.js 22.13 or newer and npm. From the repository root, run

```sh
npm ci
npm run build:extension
```

Reload the extension in the browser after rebuilding. The React UI lives in [app](app/), Moodle page parsing and messaging in [extension](extension/), and the hosted API in [app/api](app/api/).

The hosted build uses Vinext, Cloudflare Workers and D1. It requires a trusted authentication gateway that supplies verified user headers and a database with the [migrations](drizzle/) applied. The repository omits the live deployment identity. Run `npm run build` to build the web app.

Use `npm audit` to check dependencies and `node --experimental-strip-types scripts/session-test.mjs` to run the session checks.

Run `node --experimental-strip-types scripts/extension-test.mjs` to check course discovery, partial sync and deadline parsing.
