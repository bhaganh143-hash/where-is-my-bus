# WHERE IS MY BUS? — West Bengal Smart Transit & Offline Bus Directory

A production-ready, offline-first Android (Capacitor 7 + React + TypeScript + Tailwind CSS + SQLite + Native Android Foreground GPS & WorkManager) and Supabase PostgreSQL bus discovery, smart timetable completion, seat occupancy estimation, and passenger-powered live bus tracking platform built for **West Bengal, India** (architected to scale across all Indian states).

**Primary Platform Owner / Administrator:** `bhaganh143@gmail.com`

---

## Core Integrity Principles

1. **No Fake Live Tracking:** Live status strictly distinguishes `LIVE GPS` (validated passenger GPS aggregation), `MANUAL REPORT`, `TIMETABLE PREDICTED`, `TRACKING UNAVAILABLE`, and `OFFLINE / LAST KNOWN`.
2. **Honest Seat Availability:** Never promises a guaranteed seat from crowd reports. Clearly separates `Seats likely available`, `Limited availability`, `Nearly full`, `Crowded`, and `Seat availability unknown` with timestamps, source, and confidence score.
3. **Verified Timetable Preservation:** The Automatic Stop Timing Calculator stores computed intermediate estimates separately in `timetable_estimates` and NEVER overwrites verified anchor times in `schedule_stop_times`.
4. **Private Passenger GPS Isolation:** Raw passenger GPS coordinates (`location_reports`, `journey_sessions`) are protected by strict Supabase Row Level Security and are NEVER readable by other passengers.
5. **Single Authoritative Master Database:** Supabase PostgreSQL is the single authoritative live database. SQLite is the offline read cache & pending report queue; Firebase FCM handles push notifications (zero directory duplication); Neon is strictly optional backup/staging.
6. **Development Fixtures Clearly Labelled:** Built-in sample West Bengal corridors carry `isDevFixture: true` and an explicit `TEST FIXTURE` banner so sample routes are never mistaken for live public timetables.

---

## Quick Start (Zero Android Studio Required)

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Configure environment (copy template and add your Supabase URL + public ANON key)
cp .env.example .env

# 3. Run automated test suite (Vitest)
npm test

# 4. Run locally in browser
npm run dev

# 5. Build production web assets & sync into Capacitor Android project
npm run build
npx cap sync android
```

---

## Connecting External Platforms (`bhaganh143@gmail.com`)

### 1. Supabase (Authoritative Backend — Free Tier)
1. Sign in at [supabase.com](https://supabase.com) with **`bhaganh143@gmail.com`** and create a project (e.g. `where-is-my-bus-wb`, region `ap-south-1` Mumbai).
2. Link and push all 3 SQL migrations (all 29 normalized tables, RLS, `bhaganh143@gmail.com` admin auto-bootstrap, retention helpers):
   ```bash
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   supabase functions deploy sync-changes
   supabase functions deploy aggregate-live-tracking
   ```
3. Copy **Project URL** and **Anon Public Key** into `.env` (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`).
   > **SECURITY:** NEVER place `SUPABASE_SERVICE_ROLE_KEY` in `.env` or APK builds.
4. Register / sign in with `bhaganh143@gmail.com` inside the app — the PostgreSQL auth trigger automatically assigns the `admin` role.

### 2. GitHub & Automated APK Builds (No Android Studio Needed)
1. Sign in to GitHub (`bhaganh143@gmail.com`), create repository `where-is-my-bus`, and push this project.
2. Add Repository Secrets in **Settings → Secrets and variables → Actions**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - Optional Signed Release APK secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
   - Optional FCM Push secret: `FIREBASE_GOOGLE_SERVICES_JSON_BASE64`
3. Every push to `main` automatically runs Vitest tests, builds `dist/`, syncs Capacitor 7 Android, compiles the Debug APK (`where-is-my-bus-debug-apk`) and (when keystore secrets exist) Signed Release APK (`where-is-my-bus-release-apk`) downloadable right from the **GitHub Actions** tab!

### 3. Firebase Cloud Messaging (Optional Push Notifications)
1. Sign in at [console.firebase.google.com](https://console.firebase.google.com) with `bhaganh143@gmail.com`.
2. Add Android app with package ID `in.whereismybus.wb`, download `google-services.json`, base64-encode it, and store in GitHub Secret `FIREBASE_GOOGLE_SERVICES_JSON_BASE64`.
3. Do NOT duplicate the bus directory in Firestore.

### 4. Neon PostgreSQL (Optional Periodic Backup / Disaster Recovery)
Run `scripts/neon-backup-export.ps1` with `SUPABASE_DB_URL` and optional `NEON_BACKUP_DATABASE_URL` to archive schema + directory snapshots (private passenger GPS tables are excluded automatically).

---

## Documentation
- [Free-First 3-Year Infrastructure & Quota Architecture](docs/FREE_TIER_INFRASTRUCTURE.md)
- [Automated & Field Test Verification Guide (incl. 2-Device Live GPS Proof)](docs/TEST_DOCUMENTATION.md)
