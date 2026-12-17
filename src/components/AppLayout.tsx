import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu,
  X,
  Bell,
  User,
  Home,
  Bus,
  Heart,
  Search,
  PlusCircle,
  Shield,
  Settings,
  Award,
  Navigation,
  FileText,
  Info,
  Lock,
  Star,
  Sun,
  Moon,
  WifiOff,
  RefreshCw,
  LogOut,
  LogIn,
  Languages,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

export function AppLayout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    language,
    setLanguage,
    theme,
    toggleTheme,
    sidebarOpen,
    setSidebarOpen,
    user,
    isGuest,
    signOut,
    notifications,
    syncStatus,
    triggerSyncNow,
    buses,
    activeGpsSession,
    stopPassengerGpsSession,
  } = useAppStore();

  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [selectedRating, setSelectedRating] = useState(5);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);

  const tr = t(language);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const hasDevFixtures = buses.some((b) => b.isDevFixture);

  const menuItems = [
    { to: '/', label: tr.menu.home, icon: Home },
    { to: '/buses', label: tr.menu.allBuses, icon: Bus },
    { to: '/buses?focus=search', label: tr.menu.searchBus, icon: Search },
    { to: '/submit-bus', label: tr.menu.addNewBus, icon: PlusCircle, highlight: true },
    { to: '/profile', label: tr.menu.myProfile, icon: User },
    { to: '/my-buses', label: tr.menu.myBuses, icon: Bus },
    { to: '/my-contributions', label: tr.menu.myContributions, icon: CheckCircle2 },
    { to: '/my-points', label: tr.menu.myPoints, icon: Award },
    { to: '/my-journeys', label: tr.menu.myJourneys, icon: Navigation },
    { to: '/favourites', label: tr.menu.favouriteRoutes, icon: Heart },
    { to: '/my-submissions', label: tr.menu.mySubmissions, icon: FileText },
    { to: '/notifications', label: tr.menu.notifications, icon: Bell, badge: unreadCount },
    { to: '/admin', label: tr.menu.adminPortal, icon: Shield, adminHighlight: true },
    { to: '/settings', label: tr.menu.settings, icon: Settings },
    { to: '/about', label: tr.menu.aboutUs, icon: Info },
    { to: '/privacy', label: tr.menu.privacyPolicy, icon: Lock },
    { to: '/terms', label: tr.menu.termsOfUse, icon: FileText },
  ];

  return (
    <div className="min-h-screen cyber-mesh-bg flex flex-col pb-24">
      {/* Sticky Liquid Glass Header */}
      <header className="sticky top-0 z-40 glass-panel border-b border-cyan-400/20">
        <div className="max-w-6xl mx-auto px-3.5 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open side navigation"
              className="h-10 w-10 rounded-xl glass-panel flex items-center justify-center hover:border-cyan-400/60"
            >
              <Menu className="h-5 w-5 text-cyan-400" />
            </button>

            <Link to="/" className="flex items-center gap-2.5 min-w-0">
              <img src="/bus-icon.svg" alt="WHERE IS MY BUS?" className="h-9 w-9 rounded-xl shadow-lg" />
              <div className="min-w-0">
                <div className="font-black text-sm sm:text-base tracking-tight bg-gradient-to-r from-cyan-300 via-blue-300 to-lime-300 bg-clip-text text-transparent truncate">
                  {tr.appName}
                </div>
                <div className="text-[10px] text-[var(--text-secondary)] truncate hidden sm:block">
                  {tr.tagline}
                </div>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Sync Trigger */}
            <button
              type="button"
              onClick={() => void triggerSyncNow()}
              title={
                syncStatus.lastSyncedAt
                  ? `Last synced: ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString()}`
                  : 'Sync directory'
              }
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl glass-panel px-2.5 py-1.5 text-xs font-medium"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-cyan-400 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
              <span>{syncStatus.isOnline ? 'Synced' : 'Offline'}</span>
            </button>

            {/* EN / BN Language Toggle */}
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
              aria-label="Switch language"
              className="h-9 px-2.5 rounded-xl glass-panel flex items-center gap-1 text-xs font-bold text-lime-300"
            >
              <Languages className="h-3.5 w-3.5" />
              {language === 'en' ? 'বাংলা' : 'EN'}
            </button>

            {/* Dark / Light Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle dark or light mode"
              className="h-9 w-9 rounded-xl glass-panel flex items-center justify-center"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-300" />
              ) : (
                <Moon className="h-4 w-4 text-blue-600" />
              )}
            </button>

            {/* Notifications */}
            <Link
              to="/notifications"
              aria-label="Notifications"
              className="relative h-9 w-9 rounded-xl glass-panel flex items-center justify-center"
            >
              <Bell className="h-4 w-4 text-cyan-400" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </Link>

            {/* Profile / Sign In */}
            <Link
              to={isGuest ? '/auth' : '/profile'}
              aria-label="User profile"
              className="h-9 px-2.5 rounded-xl glass-panel flex items-center gap-1.5 text-xs font-semibold"
            >
              <User className="h-4 w-4 text-violet-400" />
              <span className="hidden md:inline max-w-[100px] truncate">
                {isGuest ? tr.menu.guestMode : user?.fullName}
              </span>
            </Link>
          </div>
        </div>
      </header>

      {/* Active Foreground GPS Sharing Banner — Always lets passenger stop immediately */}
      {activeGpsSession && (
        <div className="bg-emerald-500/20 border-b border-emerald-400/40 px-4 py-2">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-200 font-semibold">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-ping" />
              <MapPin className="h-3.5 w-3.5" />
              Sharing live GPS for {activeGpsSession.busName} ({activeGpsSession.observationsSent} anonymized updates sent)
            </div>
            <button
              type="button"
              onClick={stopPassengerGpsSession}
              className="rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1 text-white font-bold"
            >
              {tr.tracking.stopSharing}
            </button>
          </div>
        </div>
      )}

      {/* Offline Status Banner */}
      {!syncStatus.isOnline && (
        <div className="bg-amber-500/15 border-b border-amber-400/35 px-4 py-2">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <WifiOff className="h-3.5 w-3.5" />
              {tr.offlineBanner}
              {syncStatus.pendingOfflineReports > 0 && ` (${syncStatus.pendingOfflineReports} queued reports)`}
            </span>
            <button
              type="button"
              onClick={() => void triggerSyncNow()}
              className="underline font-bold"
            >
              Retry Sync
            </button>
          </div>
        </div>
      )}

      {/* Honest Development Fixture Notice */}
      {hasDevFixtures && (
        <div className="bg-blue-950/85 border-b border-cyan-400/25 px-4 py-1.5">
          <div className="max-w-6xl mx-auto text-[11px] text-cyan-100 flex items-center justify-between gap-2">
            <span>{tr.devFixtureBanner}</span>
            <Link to="/admin" className="text-white underline font-bold whitespace-nowrap hover:text-cyan-200">
              Admin Import →
            </Link>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-3.5 py-5 page-enter">{children}</main>

      {/* Slide-Over Side Navigation Drawer (All 17 Required Items) */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-80 max-w-[85vw] h-full bg-[var(--bg-secondary)] border-r border-cyan-400/25 flex flex-col overflow-hidden shadow-2xl">
            <div className="p-4 holo-gradient text-white flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-11 w-11 rounded-2xl bg-slate-950/50 border border-cyan-300/40 flex items-center justify-center font-black text-cyan-300">
                  {isGuest ? 'G' : (user?.fullName?.[0] ?? 'U').toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate">
                    {isGuest ? tr.menu.guestMode : user?.fullName}
                  </div>
                  <div className="text-[11px] text-cyan-100/80 truncate">
                    {isGuest ? 'Browse freely — Login optional' : user?.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close side menu"
                className="h-8 w-8 rounded-lg bg-white/15 flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {menuItems.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to + item.label}
                    to={item.to}
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/35'
                        : item.highlight
                          ? 'bg-lime-400/10 text-lime-300 border border-lime-400/30 hover:bg-lime-400/20'
                          : item.adminHighlight
                            ? 'bg-violet-500/15 text-violet-300 border border-violet-400/30 hover:bg-violet-500/25'
                            : 'hover:bg-white/5'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </span>
                    {item.badge ? (
                      <span className="rounded-full bg-rose-500 text-white text-[10px] font-bold px-2 py-0.5">
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  setRateModalOpen(true);
                  setRatingSubmitted(false);
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium hover:bg-white/5 text-amber-300"
              >
                <Star className="h-4 w-4" />
                {tr.menu.rateApp}
              </button>
            </nav>

            <div className="p-3 border-t border-white/10">
              {isGuest ? (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    navigate('/auth');
                  }}
                  className="w-full holo-button rounded-xl py-2.5 text-sm font-bold flex items-center justify-center gap-2"
                >
                  <LogIn className="h-4 w-4" />
                  {tr.menu.signIn}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    void signOut();
                  }}
                  className="w-full rounded-xl py-2.5 bg-rose-500/15 border border-rose-400/40 text-rose-300 text-sm font-bold flex items-center justify-center gap-2 hover:bg-rose-500/25"
                >
                  <LogOut className="h-4 w-4" />
                  {tr.menu.signOut}
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Rate App Modal */}
      {rateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
          <div className="glass-panel rounded-3xl p-6 max-w-sm w-full space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Rate WHERE IS MY BUS?</h3>
              <button type="button" onClick={() => setRateModalOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            {ratingSubmitted ? (
              <div className="text-center py-4 space-y-2">
                <CheckCircle2 className="h-10 w-10 text-lime-400 mx-auto" />
                <p className="font-semibold">Thank you for rating us {selectedRating}/5!</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Your feedback helps improve West Bengal public transit accuracy.
                </p>
              </div>
            ) : (
              <>
                <p className="text-sm text-[var(--text-secondary)]">
                  How useful is the offline directory, timetable engine, and community tracking?
                </p>
                <div className="flex justify-center gap-2 py-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setSelectedRating(star)}
                      className="p-1.5 hover:scale-110 transition-transform"
                    >
                      <Star
                        className={`h-8 w-8 ${
                          star <= selectedRating ? 'fill-amber-400 text-amber-400' : 'text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setRatingSubmitted(true)}
                  className="w-full holo-button rounded-xl py-2.5 font-bold text-sm"
                >
                  Submit Rating
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Futuristic Floating Bottom Navigation with Central 3D Home Button */}
      <nav
        aria-label="Primary bottom navigation"
        className="fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md glass-panel rounded-3xl px-4 py-2 flex items-center justify-around"
      >
        <Link
          to="/buses"
          className={`flex flex-col items-center gap-0.5 px-4 py-1 rounded-2xl text-xs font-semibold transition-colors ${
            location.pathname === '/buses' ? 'text-cyan-300' : 'text-[var(--text-secondary)]'
          }`}
        >
          <Bus className="h-5 w-5" />
          <span>{tr.nav.allBuses}</span>
        </Link>

        <Link
          to="/"
          aria-label="Home"
          className={`-mt-7 h-14 w-14 rounded-2xl holo-button flex flex-col items-center justify-center shadow-xl border-2 border-cyan-300/60 ${
            location.pathname === '/' ? 'ring-4 ring-cyan-400/25' : ''
          }`}
        >
          <Home className="h-6 w-6 text-white" />
        </Link>

        <Link
          to="/favourites"
          className={`flex flex-col items-center gap-0.5 px-4 py-1 rounded-2xl text-xs font-semibold transition-colors ${
            location.pathname === '/favourites' ? 'text-rose-400' : 'text-[var(--text-secondary)]'
          }`}
        >
          <Heart className="h-5 w-5" />
          <span>{tr.nav.favourites}</span>
        </Link>
      </nav>
    </div>
  );
}
