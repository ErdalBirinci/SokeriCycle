# SokeriCycle

**A hormonal-cycle and insulin-resistance map for women with type 1 diabetes.**

SokeriCycle is a local-first web app that pairs CGM history and insulin doses with menstrual-cycle days, learns the personal cycle-day pattern behind rising insulin needs, and warns you before the next resistance window starts. Reproductive-health data stays in an encrypted vault inside your browser.

[![Deploy to GitHub Pages](https://github.com/ErdalBirinci/SokeriCycle/actions/workflows/deploy.yml/badge.svg)](https://github.com/ErdalBirinci/SokeriCycle/actions/workflows/deploy.yml)
[![Live app](https://img.shields.io/badge/live-erdalbirinci.github.io%2FSokeriCycle-7A2E4A)](https://erdalbirinci.github.io/SokeriCycle/)
[![React 19](https://img.shields.io/badge/React-19-1c1b18)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6)](https://www.typescriptlang.org)
[![No backend](https://img.shields.io/badge/backend-none-2f6b4f)](#privacy--security-model)

![SokeriCycle landing page](screenshots/01-landing.png)

---

## Table of contents

- [The problem](#the-problem)
- [What SokeriCycle does](#what-sokeriCycle-does)
- [How the engine works](#how-the-engine-works)
- [Screenshots](#screenshots)
- [Privacy & security model](#privacy--security-model)
- [Architecture](#architecture)
- [Data model & storage layout](#data-model--storage-layout)
- [CSV import](#csv-import)
- [Getting started](#getting-started)
- [Using the app](#using-the-app)
- [Deployment](#deployment)
- [Verification status](#verification-status)
- [Limitations](#limitations)
- [Roadmap](#roadmap)
- [References](#references)
- [Disclaimer](#disclaimer)

---

## The problem

Insulin sensitivity is not constant across the menstrual cycle. In the luteal phase, rising progesterone and oestradiol are associated with higher insulin requirements, higher mean glucose, and lower time in range in women with type 1 diabetes. The effect is well documented but highly individual: studies report average shifts of a few percent in large automated-insulin-delivery cohorts, while smaller studies and clinical experience describe luteal increases of **20–40%** in some people.

Most diabetes tools treat every day as metabolically identical. They show a 14-day average, not "your cycle day 24 needs about 22% more insulin than your follicular baseline." That gap forces people to rediscover the same pattern every month, usually by noticing high mornings after the fact.

SokeriCycle closes the loop:

1. **Map** every CGM reading and insulin dose onto a cycle day.
2. **Learn** the personal cycle-day insulin index against a follicular baseline.
3. **Project** the learned window onto the coming cycle.
4. **Warn** locally before the window begins, without sending health data anywhere.

## What SokeriCycle does

- **Cycle-day correlation engine** — builds a per-cycle-day insulin index (basal + bolus) and a glucose fallback signal, smooths it, and detects the contiguous days that cross your resistance threshold.
- **Personal baseline, not a population average** — the follicular phase is the reference; if there is not enough follicular data, the engine falls back to all observed days and labels the change.
- **Explainable window** — start day, end day, peak day, average uplift, how many days were measured, and a confidence level with the factors behind it.
- **Look-ahead forecast** — projects the learned window onto the next cycles, with a 21-day calendar, predicted period and ovulation dates, and `.ics` export.
- **Local reminders** — browser notifications when the window is active or starts tomorrow, at most once per day, using only on-device computation.
- **Clinician report** — a print-ready one-page summary with analysis period, data coverage, TIR, mean glucose, GMI, CV, phase statistics, the detected window, and data-quality notes.
- **Encrypted local vault** — AES-256-GCM with a PBKDF2-derived key; passphrase never stored; auto-lock after 30 minutes; encrypted backup and restore.
- **CSV import** — Dexcom Clarity, LibreView, and generic CGM/insulin exports, including mmol/L conversion and semicolon/tab files.
- **Demo mode** — 4.5 months of deterministic synthetic CGM and insulin data with a luteal resistance ramp, for exploring the engine before importing personal data.

## How the engine works

### 1. Build cycle windows

Each bleeding start is a cycle anchor. A cycle runs from one start to the day before the next, clamped to 21–60 days. The newest cycle is projected with your average length so "today" always has a cycle day.

```
cycleDay      = daysBetween(cycleStart, date) + 1
ovulationDay  = clamp(cycleLength − lutealLength, 10, cycleLength − 5)
phase         = menstrual  if cycleDay ≤ periodLength
                ovulation  if |cycleDay − ovulationDay| ≤ 1
                follicular if cycleDay < ovulationDay
                luteal     otherwise
```

With the defaults (28-day cycle, 5-day period, 14-day luteal), ovulation is day 14, the ovulatory window is days 13–15, and the luteal phase is days 16–28.

### 2. Assign readings and doses to cycle days

Every glucose reading and insulin dose is bucketed by **local calendar day**, then by cycle day. Local noon is used for date arithmetic so daylight-saving shifts never move a reading to another day. Daily totals are the sum of basal and bolus doses; daily glucose is the mean of that day's CGM readings.

### 3. Establish a follicular baseline

The baseline is the mean daily insulin total across **follicular days with insulin data**. If fewer than three such days exist, the engine uses all observed days instead, and the UI labels the baseline source. Glucose has its own follicular baseline.

### 4. Index each cycle day

```
insulinIndex(day) = meanTotalUnits(day) / baselineTotalUnits − 1
glucoseIndex(day) = (meanGlucose(day) − baselineMeanGlucose) / 100
signal(day)        = insulinIndex ?? glucoseIndex
```

A value of `+0.22` means that cycle day needed about 22% more insulin than the follicular baseline. When no insulin is logged, the engine switches to the glucose signal and reduces confidence.

### 5. Smooth and detect the window

The signal is smoothed with a centered 3-day mean:

```
smoothed(d) = mean(signal(d−1), signal(d), signal(d+1))   // available neighbours only
```

A resistance window is the **longest contiguous run** of days where:

- `cycleDay ≥ 8` (avoids menstrual-onset noise),
- `smoothed ≥ resistanceThreshold / 100` (default **12%**),
- at least **2 observed days** exist in the run.

The peak day is the highest smoothed day inside the run. The uplift is the mean signal across measured days in the window.

### 6. Score confidence

```
confidence = 25
           + 20 if ≥ 2 cycles analyzed
           + 20 if ≥ 3 cycles analyzed
           + 10 if ≥ 4 cycles analyzed
           + min(20, measuredWindowDays × 5)
           − 15 if the signal is glucose-only
clamped to 20–95

high ≥ 75 · moderate ≥ 50 · low < 50
```

The UI exposes the result as a confidence label, not a diagnostic probability.

### 7. Project the forecast

The learned window is copied onto the next cycles (average length), producing a 21+ day calendar:

- **peak** — the learned peak day,
- **elevated** — other days inside the window,
- **watch** — the two days before the window,
- **baseline** — everything else.

If no window has been learned yet, the forecast uses a physiological late-luteal range (last 7 days) and labels it **unmeasured**. The `.ics` export creates all-day events for each contiguous window block.

### 8. Remind locally

A reminder is generated when the window is **active today** or **starts tomorrow**, at most once per day, checked every 30 minutes while the vault is unlocked. Notifications use the browser Notification API and contain only the cycle day and learned uplift — no data leaves the device.

## Screenshots

All screenshots were captured from the running app in Chromium at 1280 × 720 CSS pixels (2× device pixel ratio) with the demo dataset loaded.

### Landing sections

![Cycle map section](screenshots/02-landing-map.png)

The cycle map explained in insulin units: each bar is a cycle day, the dashed line is the threshold you control, and phase bands keep the hormonal context visible.

![Three-step engine](screenshots/03-landing-how.png)

Assign, compare, anticipate. The signal path runs from CGM and insulin to a smoothed window and a forecast.

![On-device pipeline](screenshots/12-privacy-pipeline.png)

The on-device vault pipeline: input is parsed in the tab, the key exists only in memory, every record is sealed with AES-256-GCM, and there is no outbound health-data path.

### Unlock

![Unlock screen](screenshots/04-unlock.png)

The vault is sealed on load. The passphrase is stretched with PBKDF2-SHA256 (310,000 iterations) and never persisted; a wrong passphrase fails the AES-GCM verifier and nothing is decrypted.

### Today

![Dashboard](screenshots/05-dashboard.png)

The dashboard shows the current cycle day and phase, the active or upcoming window, key metrics (TIR, mean glucose, GMI, CV), a 30-day glucose timeline with cycle-day annotations, and the next windows. Each card links to the page that explains it.

### Cycle map

![Cycle map](screenshots/06-cycle-map.png)

The core analysis: insulin need by cycle day against the follicular baseline, phase bands, the threshold line, the detected window, per-phase statistics, and a per-cycle heatmap. The page exports the cycle-day metrics as CSV and links straight to the clinician report.

### Forecast

![Forecast and reminders](screenshots/07-forecast.png)

The learned window projected onto the coming cycle, a 21-day calendar with peak/elevated/watch days, predicted period and ovulation, confidence, baseline, and one-click `.ics` export.

### Clinician report

![Clinician report](screenshots/08-report.png)

A print-ready summary with the patient profile, therapy baseline, analysis period, data coverage, glycemic metrics, the principal finding, phase averages, cycle regularity, data provenance, and questions for the care team. "Print / save PDF" uses the browser print dialog; the print stylesheet removes navigation and chrome.

### Data log

![Data log](screenshots/09-data-log.png)

Drop a CSV, add a reading or dose by hand, or review and delete recent entries. Import warnings are listed explicitly (missing columns, skipped timestamps, mmol conversion).

### Cycles

![Cycles](screenshots/10-cycles.png)

Log bleeding starts, see average length, variability, shortest/longest cycle, the current day, and cycle length over time. Cycle regularity directly affects forecast confidence.

### Settings

![Settings](screenshots/11-settings.png)

Profile and therapy, cycle defaults, resistance threshold and lead time, auto-lock, notification permission, backup export/import (the backup file is decrypted JSON), passphrase change, and vault deletion.

## Privacy & security model

SokeriCycle has **no backend**. There is no account, no sync, no analytics, no telemetry, and no health-data request. The only network requests are for the static app bundle and the Google Fonts stylesheet used by the editorial design; the fonts request contains no health data.

### Cryptography

| Property | Implementation |
|---|---|
| Key derivation | PBKDF2-SHA256, 310,000 iterations, 16-byte random salt |
| Encryption | AES-256-GCM, fresh 96-bit IV for every record |
| Key storage | In memory only, non-extractable `CryptoKey`, cleared on lock |
| Integrity | GCM authentication tag; tampered ciphertext fails closed |
| Passphrase check | Encrypted verifier record (`sokericycle:vault:v1`) |
| Auto-lock | 30 minutes idle by default, checked every 15 seconds |
| Backup | JSON export, **decrypted by design** — handle it like a medical record |

### What is stored where

```text
IndexedDB "sokericycle"
├── meta   "vault"  → KDF salt, iterations, encrypted verifier, createdAt   (plaintext)
└── records
    ├── "profile"   → AES-GCM({ name, cycle defaults, therapy, targets })
    ├── "cycles"    → AES-GCM([ bleeding starts ])
    ├── "insulin"   → AES-GCM([ doses ])
    ├── "settings"  → AES-GCM({ unit, threshold, lead days, reminders })
    └── "g:YYYY-MM-DD" → AES-GCM([ one ISO week of CGM readings ])
```

Glucose is chunked by ISO week so a multi-year import does not rewrite one enormous record. Saves are debounced by 350 ms and serialized through a queue; a storage-quota failure surfaces as a visible error instead of silently dropping data.

### Threat model

**Protects against**

- Someone reading the browser's IndexedDB files without the passphrase.
- Casual access to an unlocked device after the auto-lock timeout.
- A stolen disk image or backup of the browser profile.
- Silent server-side collection — there is no server to collect anything.
- Tampering with stored ciphertext (GCM authentication fails).

**Does not protect against**

- A compromised device while the vault is unlocked (keyloggers, malicious extensions, screen capture).
- A weak or reused passphrase. There is no recovery: losing the passphrase means losing the data.
- The decrypted JSON backup. Store it encrypted, or delete it after restoring.
- Browser storage eviction. Clearing site data deletes the vault permanently; export a backup first.
- Shoulder-surfing the screen, or the clinician report once printed or saved as PDF.

### Verifying the privacy claim

1. Open DevTools → Network, filter to `Fetch/XHR`, and use the app.
2. Create a vault, import data, open the map and forecast: no health-data request appears.
3. In DevTools → Application → IndexedDB → `sokericycle` → `records`, the values are base64 ciphertext plus an IV.
4. Stop the dev server after the app has loaded; the core analysis still works from memory and IndexedDB.

## Architecture

```mermaid
flowchart TB
  subgraph Browser["Browser tab — no server"]
    UI["React 19 UI<br/>hash router"]
    CSV["CSV importer<br/>Dexcom · LibreView · generic"]
    CRY["Web Crypto<br/>PBKDF2 → AES-256-GCM"]
    IDB[("IndexedDB<br/>ciphertext only")]
    ENG["Cycle-phase<br/>correlation engine"]
    FC["Forecast<br/>projection"]
    REP["Clinician report<br/>print stylesheet"]
    NOTIF["Local notifications"]
    ICS[".ics export"]
  end

  CSV --> CRY
  UI --> CSV
  CRY <--> IDB
  UI --> ENG
  ENG --> FC
  ENG --> REP
  FC --> NOTIF
  FC --> ICS
```

**Stack:** Vite 6, React 19, TypeScript 5.9, custom CSS design system, custom SVG charts, native IndexedDB, Web Crypto. No UI kit, state library, chart library, or backend.

**Design:** warm cream and plum, Fraunces for display type and Inter for UI text, generous whitespace, one dark call-to-action band. The app uses the same tokens as the landing page so marketing and product feel like one system.

**Routes** (hash-based, so GitHub Pages needs no rewrite rules):

| Route | Page |
|---|---|
| `#/` | Landing |
| `#/app` | Dashboard |
| `#/app/map` | Cycle map |
| `#/app/forecast` | Forecast and reminders |
| `#/app/log` | Data log |
| `#/app/cycles` | Cycles |
| `#/app/report` | Clinician report |
| `#/app/settings` | Settings |
| `#/privacy` | Privacy note |

## Data model & storage layout

```ts
Profile        { name, cycleLength, periodLength, lutealLength,
                 basalDailyUnits, icRatio, isf, targetLow, targetHigh,
                 diagnosisYear, createdAt, updatedAt }

CycleEntry     { id, startDate: "YYYY-MM-DD", notes?, source: "user" | "demo" }

GlucoseReading { id, t: epochMs, mgdl, source: "cgm" | "manual" | "demo", tag? }

InsulinDose    { id, t: epochMs, units, kind: "basal" | "bolus",
                 source: "pump" | "pen" | "manual" | "demo", note? }

Settings       { unit, resistanceThreshold, leadDays, autoLockMinutes,
                 notificationsEnabled, lastNotified, onboarded,
                 demoData, showAdvanced }
```

Glucose is always stored in mg/dL; mmol/L is a display and import conversion only. Dates inside the engine are local `YYYY-MM-DD` keys; timestamps are epoch milliseconds.

**Derived metrics**

```
GMI = 3.31 + 0.02392 × meanGlucose(mg/dL)
CV  = SD / mean × 100
TIR = readings in [targetLow, targetHigh] / all readings × 100
coverage = observed days / (cycle count × average cycle length)
```

## CSV import

The importer is deliberately forgiving because exports differ by vendor and region.

| Source | What is read |
|---|---|
| **Dexcom Clarity** | `Timestamp`, `Event Type`, `Event Subtype`, `Glucose Value`, `Insulin Value`; EGV rows become readings, insulin rows become doses |
| **LibreView** | `Device Timestamp`, `Historic Glucose mg/dL` (or `mmol/L`), `Record Type`; insulin columns when present |
| **Generic** | Any header containing `timestamp`/`date`/`datetime`/`devicedate`, plus a glucose and/or insulin column |

**Parsing rules**

- Delimiters: comma, semicolon, or tab; quoted cells and UTF-8 BOM are handled.
- Header row is detected within the first 30 rows by the presence of `glucose`, `insulin`, or `timestamp`.
- Glucose column priority: `historicglucose` → `glucosevalue` → `scanglucose` → `glucose`; rate, ketone, and strip columns are ignored.
- mmol/L is converted when the header says `mmol` or the value is below 30 (× 18.0182).
- Insulin columns include `insulin`, `basal`, and `bolus`, excluding totals, ratios, and non-numeric columns.
- Basal vs bolus: `longacting`/`basal` in the header, or a `Long` event subtype.
- Timestamps: ISO, `DD/MM/YYYY`, `MM/DD/YYYY` when unambiguous, and 10- or 13-digit epochs.
- Readings are de-duplicated per minute; doses per minute + kind + units.
- Values outside 20–650 mg/dL or 0–200 U are rejected, and the row is reported.

> **Re-importing the same export is safe; near-duplicates are not.** The importer checks each incoming reading and dose against the existing vault by minute (and by minute + kind + units for doses). A re-export whose timestamps shifted, or whose units were rounded differently, can still add a near-duplicate. Review the import summary and the recent records if a number looks off.

## Getting started

Requirements: Node 20+ or Bun 1.2+, and a modern browser with IndexedDB and Web Crypto (current Chromium, Firefox, or Safari).

```bash
bun install
bun run dev        # http://127.0.0.1:5173/SokeriCycle/
bun run typecheck  # tsc --noEmit
bun run build      # static build in dist/
bun run preview    # serve the production build
```

With npm:

```bash
npm install
npm run dev
npm run build
```

### Try it in two minutes

1. Open the app and choose **Create a vault**. Use a passphrase you will remember; it cannot be recovered.
2. On the data log, choose **Load demo dataset** — 4.5 months of synthetic CGM and insulin with a luteal ramp.
3. Open **Cycle map** to see the learned window and per-phase statistics.
4. Open **Forecast** for the projected calendar, then **Clinician report** for the printable summary.
5. Lock the vault from the sidebar and unlock it again to confirm the passphrase flow.
6. In **Settings**, enable notifications (your browser will ask for permission) or export an encrypted-first workflow: export the backup before deleting the vault.

## Using the app

### Create and unlock

The passphrase is stretched locally; only a salt, iteration count, and encrypted verifier are stored in plaintext. A wrong passphrase produces the same generic error and decrypts nothing. The vault auto-locks after 30 idle minutes (configurable) and clears the key and decrypted data from memory.

### Profile and cycle defaults

Set cycle length, period length, and luteal length, plus basal dose, carb ratio, insulin sensitivity factor, target range, and diagnosis year. These values feed the phase model and the clinician report; the engine still uses your logged insulin as the primary signal.

### Log cycles

Add the first day of bleeding for each cycle you remember. The newest cycle is projected forward so the dashboard always has a current day. Irregular cycles widen the forecast uncertainty; the app says so instead of hiding it.

### Import data

Use **Data log → Import CSV**. Review the summary (readings, doses, date range, warnings) before saving. Manual entries are available for single readings and doses. The **Records** tab lists, filters, and deletes individual entries.

### Read the map

- Bars are mean daily insulin need indexed to the follicular baseline.
- The dashed line is your resistance threshold.
- Phase bands keep the hormonal context visible.
- The highlighted span is the detected window; the card shows uplift, measured days, and confidence.
- The heatmap shows the same index per cycle, so you can see whether the pattern repeats.
- **Export CSV** writes the cycle-day table; **Copy summary** puts a plain-text paragraph on the clipboard.

### Forecast and reminders

The forecast shows the active or next window, predicted period and ovulation, confidence, baseline, and a 21-day calendar. **Export .ics** creates all-day events that can be imported into any calendar. Notifications require permission and only fire while the app is open and the vault is unlocked; they are not push notifications.

### Clinician report

The report is designed for a 5-minute care review: what was analyzed, how complete it is, what the pattern is, and what it implies. Print or save as PDF from the browser. It is not a diagnosis and does not recommend a dose.

### Backup, restore, delete

- **Export backup** writes a decrypted JSON file with a warning in the file itself. Treat it as a medical record.
- **Import backup** replaces the current dataset after validating the envelope and arrays.
- **Delete vault** clears the verifier and every encrypted record. It cannot be undone.

## Deployment

The repository deploys to GitHub Pages through `.github/workflows/deploy.yml`:

1. Push to `main` (or run the workflow manually).
2. The workflow installs Bun, runs the typecheck and production build, uploads `dist/` as a Pages artifact, and deploys it.
3. `vite.config.ts` uses `base: '/SokeriCycle/'`, matching the project-page path. The hash router means deep links work without server rewrites.
4. Pages must be set to **GitHub Actions** as the source (the workflow's `configure-pages` step handles this on first run).

**Local production check**

```bash
bun run build
bun run preview
# open http://127.0.0.1:4173/SokeriCycle/
```

## Verification status

Verified in this build:

- `bun run typecheck` and `bun run build` pass (TypeScript strict, Vite production build).
- The app loads from the built bundle under the `/SokeriCycle/` base path.
- Vault creation, lock/unlock, demo load, dashboard, cycle map, forecast, report, data log, cycles, and settings were exercised in Chromium at 1280 × 720.
- The forecast correctly shows an active window (cycle day 16–25, +22%) and marks days after the window as baseline rather than "watch".
- The clinician report renders the analysis period, coverage, metrics, and window from the same dataset.
- Screenshots in this README come from those runs.

Not verified, and worth checking before relying on it:

- Real Dexcom Clarity / LibreView exports (the parser is covered by format rules, not vendor fixtures).
- Notification delivery at the OS level (permission prompts and browser support vary).
- Print/PDF pagination in every browser.
- Safari and Firefox behavior for IndexedDB persistence and `crypto.subtle`.
- Mobile layouts below 1024 px (the sidebar collapses, but the design was reviewed at desktop width).
- Long histories (multi-year CGM) for import time and storage quota.

## Limitations

- **Not a medical device.** It does not diagnose, dose, or replace clinical judgment. It is a pattern-finding tool.
- **Correlation is not causation.** A learned window is an association between cycle day and insulin need, not proof of a hormonal mechanism.
- **Small samples are noisy.** A few cycles, gaps, or irregular logging can move the window. The confidence score is a heuristic, not a statistical interval.
- **Irregular cycles break the mapping.** The engine projects with the average length; strong variability should be discussed with a clinician.
- **Hormonal contraception, perimenopause, PCOS, and pregnancy** change the cycle model. The app does not yet model them.
- **Insulin-only or glucose-only data** produce different signals; the map labels which one is active.
- **Overlapping imports can duplicate doses.** See the import warning above.
- **Browser storage is not a backup.** Clearing site data or evicting storage deletes the vault.
- **The demo dataset is synthetic.** It is designed to show a clear luteal ramp, not to represent a real person or clinical prevalence.

## Roadmap

Concrete next steps, in rough order of value:

1. **Statistical upgrade** — replace the heuristic threshold with a mixed-effects model per person (cycle day as a random effect), report confidence intervals, and detect changepoints instead of a single contiguous run.
2. **Data-quality engine** — flag import overlaps, gaps, timezone shifts, and suspicious dose totals before they distort the window.
3. **Vendor fixtures and parser tests** — anonymized Dexcom, LibreView, and pump exports as test fixtures, plus property-based tests for date and cycle edge cases (DST, 21/60-day clamps, missed cycles).
4. **Provider handoff** — a local PDF with a methods appendix and a FHIR-ready JSON export, so the report can enter a clinical workflow without a server.
5. **Dose-discussion card (not automation)** — show "what a 22% basal change would mean in units" with explicit safety rails, clinician sign-off, and no automatic recommendations.
6. **Hormonal-context modes** — combined contraception, progestin-only methods, perimenopause, and postpartum, each with its own phase model and disclaimers.
7. **PWA + background reminders** — installable app, offline shell, and service-worker reminders that survive a closed tab where the platform allows it.
8. **Passkey unlock** — wrap the vault key with a WebAuthn credential so unlock can be biometric while the passphrase remains the recovery path.
9. **Encrypted multi-device transfer** — QR-based, end-to-end encrypted export between devices; still no plaintext server.
10. **Accessibility pass** — WCAG 2.2 AA audit, keyboard-first charts with data tables, colour-blind-safe phase palette, and reduced-motion support.
11. **Performance for years of data** — move correlation to a Web Worker, add IndexedDB indexes by week, and stream imports.
12. **Clinical validation study** — a small prospective study comparing learned windows with clinician review; without that, keep the language descriptive.

## References

These are starting points for the clinical context; they are not endorsements of this app's method.

1. **Effects of Menstrual Cycle on Insulin Sensitivity in Type 1 Diabetes: An Observational Study of Individuals Using an Automated Insulin Delivery System.** *Diabetes Care*, 49(9):1673, 2026. [diabetesjournals.org](https://diabetesjournals.org/care/article/49/9/1673/172173/Effects-of-Menstrual-Cycle-on-Insulin-Sensitivity)
   Large real-world cohort (77 adults, 380 cycles): total daily insulin and carbohydrate intake peak in the midluteal phase, with higher mean glucose and lower TIR; substantial interindividual heterogeneity.
2. **Effect of Menstrual Cycle on Glycemic Outcomes and Insulin Requirements in Women with Type 1 Diabetes Who Are Users of Advanced Hybrid Closed-Loop Systems.** *Diabetology*, 6(11):139, 2025. [mdpi.com](https://www.mdpi.com/2673-4540/6/11/139)
   Higher mean glucose and lower TIR in the luteal phase despite a higher total insulin dose; higher time below range during menstruation.
3. **Milionis et al. The effect of menstrual hormonal fluctuations on the glycaemic control in women with type 1 diabetes mellitus.** *Practical Diabetes*, 2023. [doi:10.1002/pdi.2468](https://onlinelibrary.wiley.com/doi/full/10.1002/pdi.2468)
   Review of the oestradiol/progesterone pathways associated with periovulatory and luteal insulin resistance.
4. **Mesa et al. Impact of an Advanced Hybrid Closed-Loop System on Glycemic Control Throughout the Menstrual Cycle in Women with Type 1 Diabetes Prone to Hypoglycemia.** *Diabetes Technology & Therapeutics*, 2024. [doi:10.1089/dia.2023.0571](https://journals.sagepub.com/doi/full/10.1089/dia.2023.0571)
   Bolus insulin increases in the mid- and late luteal phases; postprandial effects dominate.

The commonly cited **20–40%** luteal increase comes from smaller studies and clinical experience; large AID cohorts show smaller average shifts with wide variation. This is exactly why SokeriCycle learns a personal number instead of applying a population percentage.

## Disclaimer

SokeriCycle is an independent, local-first analysis tool for personal insight. It is **not** a medical device, does not provide medical advice, and must not be used to calculate or change insulin doses without guidance from a qualified diabetes clinician. Always confirm patterns and dose changes with your care team. If you are in danger of severe hypoglycemia or diabetic ketoacidosis, seek emergency care.

Built as a portfolio project. All product copy and interface text are in English.
