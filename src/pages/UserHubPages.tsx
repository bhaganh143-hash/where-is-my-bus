import { Link, useNavigate } from 'react-router-dom';
import {
  Award,
  Bell,
  Bus,
  CheckCircle2,
  Database,
  Heart,
  Navigation,
  RefreshCw,
  Shield,
  Trash2,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { BusCard, EmptyStatePanel } from '@/components/BusCard';
import { PRIMARY_ADMIN_EMAIL } from '@/lib/supabase';
import type { NotificationPreferences } from '@/types/domain';

export function FavouritesPage() {
  const navigate = useNavigate();
  const { buses, favourites, arrivalAlerts, removeArrivalAlert } = useAppStore();
  const favBuses = buses.filter((b) => favourites.includes(b.id));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black flex items-center gap-2">
          <Heart className="h-6 w-6 text-rose-400 fill-rose-400" />
          Favourite Buses & Arrival Alerts
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Saved locally in SQLite so your daily routes open instantly even without internet.
        </p>
      </div>

      {favBuses.length === 0 ? (
        <EmptyStatePanel
          title="No Favourite Buses Yet"
          description="Tap the heart icon on any bus card or Bus Details page to keep it saved offline here."
          actionLabel="Browse All Buses"
          onAction={() => navigate('/buses')}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {favBuses.map((bus) => (
            <BusCard key={bus.id} bus={bus} />
          ))}
        </div>
      )}

      <section className="glass-panel rounded-3xl p-5 space-y-3">
        <h2 className="text-lg font-extrabold flex items-center gap-2">
          <Bell className="h-5 w-5 text-amber-300" />
          Active Arrival Alerts ({arrivalAlerts.length})
        </h2>
        {arrivalAlerts.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">
            Open any bus details page and tap "Arrival Alert" to be notified before it reaches your stop.
          </p>
        ) : (
          <div className="space-y-2">
            {arrivalAlerts.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between rounded-2xl bg-slate-950/45 border border-white/10 p-3 text-xs"
              >
                <div>
                  <div className="font-bold">{a.busName}</div>
                  <div className="text-[var(--text-secondary)]">
                    Stop: <span className="text-cyan-300">{a.stopName}</span> • {a.minutesBefore} min prior
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeArrivalAlert(a.id)}
                  className="rounded-lg bg-rose-500/15 text-rose-300 p-2"
                  aria-label="Remove alert"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function ProfilePage() {
  const navigate = useNavigate();
  const { user, isGuest, signOut, deleteAccount, contributionPoints, submissions, favourites } =
    useAppStore();

  const totalVerifiedPoints = contributionPoints
    .filter((p) => p.verified)
    .reduce((sum, p) => sum + p.points, 0);

  if (isGuest || !user) {
    return (
      <EmptyStatePanel
        title="Browsing in Guest Mode"
        description="You can search buses, view offline timetables, and save local favourites without signing in. Sign in to sync across devices, earn contribution points, or manage submissions."
        actionLabel="Sign In / Register"
        onAction={() => navigate('/auth')}
      />
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="glass-panel rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 rounded-2xl holo-gradient flex items-center justify-center text-2xl font-black text-cyan-200">
            {user.fullName[0]?.toUpperCase()}
          </div>
          <div>
            <h1 className="text-xl font-black">{user.fullName}</h1>
            <p className="text-xs text-[var(--text-secondary)]">{user.email}</p>
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-violet-500/20 border border-violet-400/40 px-2.5 py-0.5 text-[11px] font-bold text-violet-200 uppercase">
              <Shield className="h-3 w-3" /> {user.role}
            </span>
          </div>
        </div>

        <div className="flex gap-2">
          {user.role === 'admin' && (
            <Link to="/admin" className="holo-button rounded-xl px-4 py-2 text-xs font-bold">
              Open Admin Portal
            </Link>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded-xl glass-panel px-4 py-2 text-xs font-bold"
          >
            Sign Out
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Link to="/my-points" className="card-3d rounded-2xl p-4 text-center">
          <Award className="h-6 w-6 text-lime-400 mx-auto" />
          <div className="text-2xl font-black mt-1">{totalVerifiedPoints}</div>
          <div className="text-[11px] text-[var(--text-secondary)]">Verified Points</div>
        </Link>
        <Link to="/my-submissions" className="card-3d rounded-2xl p-4 text-center">
          <Bus className="h-6 w-6 text-cyan-400 mx-auto" />
          <div className="text-2xl font-black mt-1">{submissions.length}</div>
          <div className="text-[11px] text-[var(--text-secondary)]">Submissions</div>
        </Link>
        <Link to="/favourites" className="card-3d rounded-2xl p-4 text-center">
          <Heart className="h-6 w-6 text-rose-400 mx-auto" />
          <div className="text-2xl font-black mt-1">{favourites.length}</div>
          <div className="text-[11px] text-[var(--text-secondary)]">Favourites</div>
        </Link>
      </div>

      <div className="glass-panel rounded-2xl p-5 space-y-3 border border-rose-500/25">
        <h2 className="text-sm font-bold text-rose-300">Privacy & Account Deletion</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Deleting your account permanently removes your profile, favourites, recent searches, notifications, and active GPS journey sessions.
        </p>
        <button
          type="button"
          onClick={() => {
            void deleteAccount();
            navigate('/');
          }}
          className="rounded-xl bg-rose-600/20 border border-rose-400/45 text-rose-300 px-4 py-2 text-xs font-bold hover:bg-rose-600/35"
        >
          Delete My Account & Personal Data
        </button>
      </div>
    </div>
  );
}

export function MyBusesPage() {
  const navigate = useNavigate();
  const submissions = useAppStore((s) => s.submissions);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black">My Buses & Submissions</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Track review status for buses you registered or manage.
          </p>
        </div>
        <Link to="/submit-bus" className="holo-button rounded-xl px-4 py-2 text-xs font-bold">
          + Add a New Bus
        </Link>
      </div>

      {submissions.length === 0 ? (
        <EmptyStatePanel
          title="No Bus Submissions Yet"
          description="Submit a West Bengal bus route to help passengers discover accurate timetables and earn verified points."
          actionLabel="Add a New Bus"
          onAction={() => navigate('/submit-bus')}
        />
      ) : (
        <div className="space-y-3">
          {submissions.map((sub) => (
            <div key={sub.id} className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-sm">{sub.busName}</div>
                <div className="text-xs text-[var(--text-secondary)]">
                  <span className="font-mono text-cyan-300">{sub.registrationNumber}</span> • {sub.startingPoint} →{' '}
                  {sub.destination} • {sub.departureTime} – {sub.arrivalTime}
                </div>
                {sub.adminNote && (
                  <div className="text-xs text-lime-300 mt-1">Admin Note: {sub.adminNote}</div>
                )}
              </div>
              <span
                className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase border ${
                  sub.status === 'approved'
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : sub.status === 'rejected'
                      ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                      : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                }`}
              >
                {sub.status.replace('_', ' ')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MyContributionsPage() {
  const { submissions, editSuggestions, manualReports } = useAppStore();

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black flex items-center gap-2">
        <CheckCircle2 className="h-6 w-6 text-lime-400" />
        My Community Contributions
      </h1>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-[var(--text-secondary)]">New Buses Submitted</div>
          <div className="text-2xl font-black text-cyan-300">{submissions.length}</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-[var(--text-secondary)]">Timetable / Info Corrections</div>
          <div className="text-2xl font-black text-violet-300">{editSuggestions.length}</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-[var(--text-secondary)]">Passenger Live Reports</div>
          <div className="text-2xl font-black text-lime-300">{manualReports.length}</div>
        </div>
      </div>

      <div className="glass-panel rounded-3xl p-5 space-y-3">
        <h2 className="font-bold text-sm">Suggested Corrections History</h2>
        {editSuggestions.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">No corrections suggested yet.</p>
        ) : (
          editSuggestions.map((e) => (
            <div key={e.id} className="rounded-2xl bg-slate-950/45 border border-white/10 p-3.5 text-xs flex flex-wrap justify-between gap-2">
              <div>
                <div className="font-bold">{e.busName} ({e.field.replace('_', ' ')})</div>
                <div className="text-[var(--text-secondary)]">
                  "{e.previousValue}" → <span className="text-cyan-300 font-semibold">"{e.proposedValue}"</span>
                </div>
              </div>
              <span className="uppercase font-bold text-[11px] text-amber-300">{e.status.replace('_', ' ')}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function MyPointsPage() {
  const points = useAppStore((s) => s.contributionPoints);
  const total = points.filter((p) => p.verified).reduce((acc, p) => acc + p.points, 0);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="glass-panel rounded-3xl p-6 text-center space-y-2 holo-gradient text-white">
        <Award className="h-12 w-12 text-lime-300 mx-auto" />
        <div className="text-4xl font-black">{total} PTS</div>
        <div className="text-xs text-cyan-100">Verified Community Contribution Score</div>
      </div>

      <div className="glass-panel rounded-2xl p-5 space-y-2 text-xs">
        <h2 className="font-bold text-sm">Anti-Farming & Verified Reward Policy</h2>
        <p className="text-[var(--text-secondary)]">
          Points are ONLY credited after admin verification or multi-passenger consensus—duplicate or fake reports are rejected automatically.
        </p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
          <li className="rounded-xl bg-slate-950/45 p-2.5">Verified new bus: <strong className="text-lime-300">+50 pts</strong></li>
          <li className="rounded-xl bg-slate-950/45 p-2.5">Verified missing stop: <strong className="text-lime-300">+25 pts</strong></li>
          <li className="rounded-xl bg-slate-950/45 p-2.5">Corrected timetable: <strong className="text-lime-300">+20 pts</strong></li>
          <li className="rounded-xl bg-slate-950/45 p-2.5">Verified contact details: <strong className="text-lime-300">+15 pts</strong></li>
          <li className="rounded-xl bg-slate-950/45 p-2.5">Reliable GPS journey: <strong className="text-lime-300">+10 pts</strong></li>
          <li className="rounded-xl bg-slate-950/45 p-2.5">Confirmed seat report: <strong className="text-lime-300">+5 pts</strong></li>
        </ul>
      </div>

      <div className="glass-panel rounded-2xl p-5 space-y-2.5">
        <h2 className="font-bold text-sm">Points Ledger</h2>
        {points.map((entry) => (
          <div key={entry.id} className="flex items-center justify-between rounded-xl bg-slate-950/40 p-3 text-xs">
            <div>
              <div className="font-semibold">{entry.reason}</div>
              <div className="text-[10px] text-[var(--text-secondary)]">
                {new Date(entry.createdAt).toLocaleString()}
              </div>
            </div>
            <span className="font-black text-lime-300">+{entry.points}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MyJourneysPage() {
  const { myJourneys, activeGpsSession, stopPassengerGpsSession } = useAppStore();

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black flex items-center gap-2">
        <Navigation className="h-6 w-6 text-cyan-400" />
        My GPS Journeys
      </h1>

      {activeGpsSession && (
        <div className="glass-panel rounded-2xl p-5 border border-emerald-400/50 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-emerald-300">ACTIVE FOREGROUND SESSION</div>
            <div className="font-bold text-base">{activeGpsSession.busName}</div>
            <div className="text-xs text-[var(--text-secondary)]">
              Started {new Date(activeGpsSession.startedAt).toLocaleTimeString()} •{' '}
              {activeGpsSession.observationsSent} anonymized points shared
            </div>
          </div>
          <button
            type="button"
            onClick={stopPassengerGpsSession}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white"
          >
            Stop Sharing Immediately
          </button>
        </div>
      )}

      {myJourneys.length === 0 ? (
        <div className="glass-panel rounded-2xl p-6 text-sm text-[var(--text-secondary)]">
          No completed GPS-sharing journeys yet. Open any bus and tap "Start Passenger GPS Sharing" when riding to help fellow commuters!
        </div>
      ) : (
        <div className="space-y-2.5">
          {myJourneys.map((j) => (
            <div key={j.id} className="glass-panel rounded-2xl p-4 text-xs flex justify-between items-center">
              <div>
                <div className="font-bold text-sm">{j.busName}</div>
                <div className="text-[var(--text-secondary)]">
                  {new Date(j.startedAt).toLocaleString()} → {new Date(j.endedAt).toLocaleTimeString()}
                </div>
              </div>
              <span className="neon-lime-pill rounded-full px-3 py-1 font-bold">
                {j.pointsShared} GPS pings
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function NotificationsPage() {
  const {
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    notificationPrefs,
    updateNotificationPrefs,
  } = useAppStore();

  const prefItems: Array<{ key: keyof NotificationPreferences; label: string }> = [
    { key: 'approaching_stop', label: 'Bus approaching favourite stop' },
    { key: 'arrival_alert', label: 'Expected arrival alerts' },
    { key: 'departure_alert', label: 'Departure reminders' },
    { key: 'schedule_change', label: 'Timetable & schedule changes' },
    { key: 'cancellation', label: 'Bus cancellation alerts' },
    { key: 'submission_status', label: 'New bus approval & submission updates' },
    { key: 'seat_update', label: 'Seat occupancy updates' },
    { key: 'tracking_available', label: 'Live tracking availability alerts' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-black">Notifications</h1>
          <button
            type="button"
            onClick={markAllNotificationsRead}
            className="text-xs font-bold text-cyan-400 hover:underline"
          >
            Mark All Read
          </button>
        </div>

        <div className="space-y-2.5">
          {notifications.map((n) => (
            <div
              key={n.id}
              onClick={() => markNotificationRead(n.id)}
              className={`glass-panel rounded-2xl p-4 cursor-pointer border ${
                n.read ? 'border-white/10 opacity-75' : 'border-cyan-400/45'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm">{n.title}</span>
                <span className="text-[10px] text-[var(--text-secondary)]">
                  {new Date(n.createdAt).toLocaleTimeString()}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-1">{n.body}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="glass-panel rounded-3xl p-5 space-y-3 h-fit">
        <h2 className="font-bold text-sm">FCM Notification Categories</h2>
        <p className="text-[11px] text-[var(--text-secondary)]">
          Disable any category individually. Push alerts use Firebase Cloud Messaging when configured.
        </p>
        <div className="space-y-2.5 pt-1">
          {prefItems.map((item) => (
            <label key={item.key} className="flex items-center justify-between gap-2 text-xs cursor-pointer">
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={notificationPrefs[item.key]}
                onChange={(e) => updateNotificationPrefs({ [item.key]: e.target.checked })}
                className="accent-cyan-400 h-4 w-4"
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const {
    language,
    setLanguage,
    theme,
    toggleTheme,
    syncStatus,
    setOnlineStatus,
    triggerSyncNow,
    buses,
  } = useAppStore();

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <h1 className="text-2xl font-black">Settings & Offline Synchronization</h1>

      {/* Appearance & Language */}
      <div className="glass-panel rounded-3xl p-5 space-y-4">
        <h2 className="font-bold text-sm">Language & Appearance</h2>
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <span>Display Language (English / বাংলা)</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`rounded-xl px-4 py-2 font-bold ${language === 'en' ? 'holo-button' : 'glass-panel'}`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLanguage('bn')}
              className={`rounded-xl px-4 py-2 font-bold ${language === 'bn' ? 'holo-button' : 'glass-panel'}`}
            >
              বাংলা
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs border-t border-white/10 pt-3">
          <span>Visual Theme ({theme === 'dark' ? 'Dark Midnight Navy' : 'Light Mode'})</span>
          <button type="button" onClick={toggleTheme} className="glass-panel rounded-xl px-4 py-2 font-bold">
            Switch to {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          </button>
        </div>
      </div>

      {/* Offline SQLite & 15-Minute Delta Sync Control */}
      <div className="glass-panel rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <Database className="h-4 w-4 text-cyan-400" />
            Offline SQLite Cache & 15-Minute Delta Sync
          </h2>
          <span className="text-[11px] font-mono text-lime-300">{syncStatus.storageEngine}</span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-slate-950/45 p-3">
            <div className="text-[var(--text-secondary)]">Cached Buses Offline</div>
            <div className="text-lg font-black text-cyan-300">{buses.length}</div>
          </div>
          <div className="rounded-xl bg-slate-950/45 p-3">
            <div className="text-[var(--text-secondary)]">Pending Offline Queue</div>
            <div className="text-lg font-black text-amber-300">{syncStatus.pendingOfflineReports}</div>
          </div>
          <div className="rounded-xl bg-slate-950/45 p-3">
            <div className="text-[var(--text-secondary)]">Last Successful Sync</div>
            <div className="font-semibold mt-0.5">
              {syncStatus.lastSyncedAt ? new Date(syncStatus.lastSyncedAt).toLocaleTimeString() : 'Not synced yet'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/45 p-3">
            <div className="text-[var(--text-secondary)]">Sync Interval Target</div>
            <div className="font-semibold mt-0.5">Every {syncStatus.syncIntervalMinutes} min (WorkManager)</div>
          </div>
        </div>

        <p className="text-[11px] text-[var(--text-secondary)]">
          Android WorkManager schedules periodic delta syncs every ~15 minutes, subject to Android Doze & battery optimization. We also sync automatically on launch, when connectivity returns, and via manual refresh below. Failed syncs never erase your cached SQLite database.
        </p>

        {syncStatus.lastError && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 text-xs text-rose-200">
            {syncStatus.lastError}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void triggerSyncNow()}
            className="holo-button rounded-xl px-4 py-2.5 text-xs font-bold flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
            Sync Delta Now
          </button>

          <button
            type="button"
            onClick={() => setOnlineStatus(!syncStatus.isOnline)}
            className="rounded-xl glass-panel px-4 py-2.5 text-xs font-bold flex items-center gap-1.5"
          >
            {syncStatus.isOnline ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-400" /> Test Offline / Airplane Mode
              </>
            ) : (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" /> Reconnect Online & Flush Queue
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function StaticInfoPage({ page }: { page: 'about' | 'privacy' | 'terms' }) {
  if (page === 'about') {
    return (
      <div className="max-w-3xl mx-auto glass-panel rounded-3xl p-6 space-y-4">
        <h1 className="text-2xl font-black">About WHERE IS MY BUS?</h1>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
          <strong>WHERE IS MY BUS?</strong> is a next-generation, offline-first Android bus discovery, timetable intelligence, and passenger-powered live tracking platform built specifically for West Bengal, India—and architected to scale nationwide.
        </p>
        <ul className="text-sm space-y-2 list-disc pl-5 text-[var(--text-secondary)]">
          <li><strong>Offline-First SQLite Directory:</strong> Search routes, stops, and verified timetables even in zero-network rural corridors.</li>
          <li><strong>Automatic Stop Timing Calculator:</strong> Estimates missing intermediate stop timings using road distances and speeds without ever overwriting verified anchor times.</li>
          <li><strong>Passenger-Powered Live GPS:</strong> No proprietary GPS box needed inside buses—willing riders contribute anonymized foreground GPS aggregated securely on the backend.</li>
          <li><strong>Honest Seat Occupancy:</strong> Transparently distinguishes crowd-estimated occupancy, verified operator counts, and unknown status.</li>
          <li><strong>Platform Contact:</strong> <code>{PRIMARY_ADMIN_EMAIL}</code></li>
        </ul>
      </div>
    );
  }

  if (page === 'privacy') {
    return (
      <div className="max-w-3xl mx-auto glass-panel rounded-3xl p-6 space-y-4">
        <h1 className="text-2xl font-black">Privacy Policy</h1>
        <ul className="text-sm space-y-2.5 list-disc pl-5 text-[var(--text-secondary)]">
          <li><strong>Explicit Consent & Journey-Only GPS:</strong> Background GPS is NEVER collected silently. Location is gathered only when you explicitly consent to share a live bus journey, accompanied by an Android foreground notification and one-tap stop button.</li>
          <li><strong>Strict Raw Location Isolation:</strong> Raw passenger observations are protected by Supabase Row Level Security and NEVER exposed to other passengers. Public users only see anonymized, aggregated bus positions.</li>
          <li><strong>Zero Private Passenger Phone Numbers:</strong> Only official bus operator/depot phone numbers are displayed.</li>
          <li><strong>Local Cache Hygiene:</strong> Passwords and secret tokens are NEVER stored in the offline SQLite database.</li>
          <li><strong>Data Retention & Account Deletion:</strong> Raw GPS telemetry is automatically purged after the retention window (default 7 days). You may delete your account and personal records anytime from My Profile.</li>
          <li><strong>Privacy Inquiries:</strong> <code>{PRIMARY_ADMIN_EMAIL}</code></li>
        </ul>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto glass-panel rounded-3xl p-6 space-y-4">
      <h1 className="text-2xl font-black">Terms of Use</h1>
      <ul className="text-sm space-y-2.5 list-disc pl-5 text-[var(--text-secondary)]">
        <li><strong>Informational Transparency:</strong> Timetables, estimated stop times, crowd occupancy, and tracking positions are labelled clearly as Verified, Estimated, Manual Report, Predicted, Offline/Stale, or Unavailable.</li>
        <li><strong>No Seat Guarantee:</strong> Crowd-estimated seat availability is probabilistic and never guarantees a seat on any bus unless backed by an official ticketing integration.</li>
        <li><strong>Community Integrity:</strong> Submitting fake GPS pings, spam reports, or fabricated bus entries violates these terms and may result in account suspension and point revocation.</li>
        <li><strong>Map Attribution:</strong> Route maps use OpenStreetMap data (&copy; OpenStreetMap contributors) subject to OSM tile usage policies.</li>
        <li><strong>Operator Support & Corrections:</strong> Bus operators may contact <code>{PRIMARY_ADMIN_EMAIL}</code> to claim or verify official schedules and contact numbers.</li>
      </ul>
    </div>
  );
}
