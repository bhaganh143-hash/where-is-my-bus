# Free-First Infrastructure & 3-Year Operating Strategy

> **Important Honesty Statement:** Free-tier service quotas are governed by third-party providers and may change at any time. This architecture is **engineered to minimize resource consumption so the platform can operate within free quotas for up to three years when usage stays within provider limits**, while providing automatic quota alerts and graceful degradation—**never silently upgrading to a paid plan**.

---

## 1. Platform Roles & Single Master Database Rule

| Platform | Role in WHERE IS MY BUS? | Known Free-Tier Quota Baseline | Paid Upgrade Alternative (Only When Business Ready) |
| :--- | :--- | :--- | :--- |
| **Supabase** (`bhaganh143@gmail.com`) | **Single Authoritative Master Database** (PostgreSQL, Auth, Realtime, Edge Functions, Storage, RLS) | ~500 MB DB, ~1 GB File Storage, ~5 GB Egress/mo, 200 concurrent Realtime, 500k Edge Function invocations/mo | Supabase Pro (\$25/mo) |
| **Android SQLite** (`@capacitor-community/sqlite`) | **Primary Offline Read Cache** & Offline Reports Queue on every user's phone | Free & unlimited local device storage | N/A (on-device) |
| **Firebase Cloud Messaging (FCM)** (`bhaganh143@gmail.com`) | Push Notifications ONLY (arrival alerts, approvals). **NO Firestore bus directory duplication.** | Free unlimited FCM messages | N/A |
| **GitHub + GitHub Actions** (`bhaganh143@gmail.com`) | Source control, SQL migrations, automated Android Debug & Release APK CI/CD | Unlimited public repo CI / 2,000 private min/mo | GitHub Team (\$4/user/mo) or self-hosted runner |
| **OpenStreetMap + Leaflet** | Compliant map tiles & route display with attribution | Public OSM tiles for light/moderate usage (strict tile usage policy) | MapTiler / Protomaps self-hosted PMTiles on Cloudflare R2 |
| **Neon PostgreSQL** (Optional) | Periodic backup snapshots, staging & disaster recovery (NOT a live writable replica) | ~0.5 GB storage free | Neon Launch (\$19/mo) |

---

## 2. Built-In Quota Conservation Engineering

1. **Offline-First SQLite Reads:** 95%+ of Home, Search, Bus Directory, Favourites, and Bus Details reads happen strictly against local SQLite with **zero Supabase API calls**.
2. **Incremental Delta Sync (`GET /sync-changes?since=...`):** Android WorkManager (~15-min target) downloads ONLY modified or deactivated records instead of re-fetching the entire directory.
3. **Client-Side Image Compression & Hash Deduplication:** Bus photos are resized to `≤ 960px` wide and JPEG-compressed (~72% quality) before upload, with SHA-256 deduplication in `bus_photos`.
4. **Raw GPS Retention Purge:** `purge_expired_raw_telemetry(7)` automatically cleans raw passenger GPS points older than 7 days to keep database size tiny.
5. **Aggregated Realtime Only:** Passengers subscribe only to the active trip they inspect; GPS points are aggregated server-side before broadcasting.
6. **Configurable Quota Guardrails (50% / 75% / 90%):**
   - **50% (`warn_50`):** Dashboard notice to `bhaganh143@gmail.com`.
   - **75% (`warn_75`):** Advisory to compress photos / prune old telemetry.
   - **90% (`critical_90`):** Automatically enables **Low-Quota Saver Mode** — stretches background sync interval from 15 min to 60 min and pauses optional nonessential sync while preserving essential bus search and offline SQLite directory access.

---

## 3. OpenStreetMap Tile Usage & Attribution Policy
- All map views render `&copy; OpenStreetMap contributors`.
- Heavy commercial production traffic must switch `VITE_OSM_TILE_URL` to a dedicated tile host (e.g., self-hosted Protomaps PMTiles or MapTiler/Stadia free/paid tier) to comply with the OpenStreetMap Operations Tile Usage Policy.
- Road-network routing (`VITE_OSRM_BASE_URL`) gracefully degrades offline to Haversine × 1.24 West Bengal corridor detour factor and explicitly flags `distanceSource: 'haversine_adjusted'` rather than misrepresenting straight lines as road distances.
