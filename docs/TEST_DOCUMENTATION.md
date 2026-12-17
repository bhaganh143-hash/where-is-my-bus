# Test Documentation & Verification Matrix

## 1. Automated Test Suites (`npm test`)

| Suite File | Coverage Area | Verified Behaviors |
| :--- | :--- | :--- |
| `tests/timetableEngine.test.ts` | Automatic Stop Timing Calculator | Road-distance & speed proportional allocation (proves non-equal split), verified anchor preservation, overnight chronological monotonicity, honest `Time unavailable` when distance/anchors are missing. |
| `tests/seatOccupancyEngine.test.ts` | Seat Capacity & Occupancy Estimation | `OCCUPANCY_UNKNOWN` on empty/expired data, 10-minute duplicate suppression per session, boarding/deboarding delta math, verified operator override precedence, mandatory non-guarantee disclaimer. |
| `tests/liveTrackingEngine.test.ts` | Hybrid Passenger-Powered Live Tracking | Rejects impossible coordinates, low GPS accuracy, expired timestamps, off-route points, and teleportation jumps; weights 2+ independent passenger devices accurately without merging unrelated buses; honest fallback `LIVE_GPS → MANUAL_REPORT → PREDICTED → UNAVAILABLE`; marks offline cached locations as `isStale: true`. |
| `tests/offlineSyncAndExcel.test.ts` | Offline SQLite, Delta Sync & Excel Bulk Import | Local offline directory read/write, security rejection of password keys in SQLite, offline report queue preserving `originalTimestamp`, safe preservation of offline cache on failed sync, incremental delta merge/removal, 4-sheet `.xlsx` template validation, duplicate bus/stop detection, and Error Workbook export. |
| `tests/securityAndDirectory.test.ts` | 29-Table Schema, RLS, Admin Governance & Secret Hygiene | Verifies all 29 PostgreSQL tables, RLS enabled across all 29 tables, private raw `location_reports` / `journey_sessions` isolation, `bhaganh143@gmail.com` admin auto-bootstrap, zero `service_role` secret leaks in `src/`, duplicate bus submission detection, admin approval + audit logs + verified points. |

---

## 2. Android Device & 2-Device Live GPS Field Verification Protocol (Milestone 3)

### Test A — Airplane Mode Offline Verification
1. Install Debug APK (`where-is-my-bus-debug.apk`) from GitHub Actions onto an Android phone (3–4 GB RAM target).
2. Open the app once while online so SQLite caches buses, routes, stops, and timetables.
3. Enable **Airplane Mode** completely and kill/relaunch the app.
4. Verify:
   - Home opens immediately from SQLite without blocking on network.
   - Route, Stoppage, and Bus search work completely offline.
   - Bus Details and Stop Timetables open completely offline.
   - Tracking badge explicitly displays `OFFLINE / LAST KNOWN` (never fake live!).
   - Submitting a manual report queues locally with its original timestamp.
5. Disable Airplane Mode → verify automatic connectivity-return sync uploads the queued report without erasing local data.

### Test B — Two Separate Android Devices Live Tracking Proof
1. **Device A (On-Board Passenger):** Open Bus Details → Live Tracking → Accept **Explicit Location Sharing Consent** → Tap **Start Passenger GPS Sharing**.
   - Verify persistent Android foreground notification appears with **Stop Sharing** button.
   - Walk/travel along the route corridor; verify anonymized observations upload via `aggregate-live-tracking` Edge Function.
2. **Device B (Waiting Passenger at Next Stop):** Open the same bus without signing in (Guest) or signed in as another user.
   - Verify badge switches to **`LIVE GPS (1)`** with live marker movement on OpenStreetMap, confidence score, next stop, and ETA.
   - Verify Device B CANNOT query raw `location_reports` via Supabase REST API (blocked by RLS).
3. **Device A:** Tap **Stop Sharing Immediately** (either in app banner or Android foreground notification).
   - Verify foreground service terminates immediately and journey is logged in **My Journeys**.
