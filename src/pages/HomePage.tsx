import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Search,
  Mic,
  X,
  MapPin,
  Clock,
  Heart,
  Navigation,
  Sparkles,
  PlusCircle,
  Compass,
  Building2,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { WEST_BENGAL_CITIES } from '@/data/devFixtures';
import { haversineDistanceKm } from '@/engines/geo';
import { BusCard } from '@/components/BusCard';
import { formatTimeDisplay12h } from '@/engines/timetableEngine';

type SearchTab = 'route' | 'stoppage' | 'bus';

export function HomePage() {
  const navigate = useNavigate();
  const {
    language,
    buses,
    favourites,
    recentBusIds,
    recentSearches,
    addRecentSearch,
    clearRecentSearches,
    userLocation,
    setUserLocation,
  } = useAppStore();

  const tr = t(language);
  const [activeTab, setActiveTab] = useState<SearchTab>('route');
  const [fromCity, setFromCity] = useState('');
  const [toCity, setToCity] = useState('');
  const [stopQuery, setStopQuery] = useState('');
  const [busQuery, setBusQuery] = useState('');
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [locLoading, setLocLoading] = useState(false);

  // Stop & City suggestions combining EN & BN names
  const allStopNames = useMemo(() => {
    const names = new Set<string>();
    WEST_BENGAL_CITIES.forEach((c) => {
      names.add(c.name);
      if (language === 'bn') names.add(c.nameBn);
    });
    buses.forEach((b) => {
      names.add(b.startingPoint);
      names.add(b.destination);
      b.route.stops.forEach((s) => names.add(s.stopName));
    });
    return Array.from(names);
  }, [buses, language]);

  // City bus counts for Top Cities horizontal strip
  const cityCards = useMemo(() => {
    return WEST_BENGAL_CITIES.map((city) => {
      const count = buses.filter(
        (b) =>
          b.startingPoint.toLowerCase().includes(city.name.toLowerCase()) ||
          b.destination.toLowerCase().includes(city.name.toLowerCase()) ||
          b.route.stops.some((s) => s.city.toLowerCase() === city.name.toLowerCase())
      ).length;
      return { ...city, count };
    });
  }, [buses]);

  // Stoppage live instant matches
  const stoppageMatches = useMemo(() => {
    const q = stopQuery.trim().toLowerCase();
    if (!q) return [];
    return buses
      .map((bus) => {
        const stop = bus.schedule.stopTimes.find(
          (s) =>
            s.stopName.toLowerCase().includes(q) ||
            (s.stopNameBn && s.stopNameBn.toLowerCase().includes(q))
        );
        return stop ? { bus, stop } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [buses, stopQuery]);

  const popularBuses = useMemo(
    () => [...buses].sort((a, b) => b.viewCount - a.viewCount).slice(0, 4),
    [buses]
  );

  const recentBuses = useMemo(
    () =>
      recentBusIds
        .map((id) => buses.find((b) => b.id === id))
        .filter((b): b is NonNullable<typeof b> => Boolean(b)),
    [recentBusIds, buses]
  );

  const favouriteBuses = useMemo(
    () => buses.filter((b) => favourites.includes(b.id)),
    [buses, favourites]
  );

  const nearbyBuses = useMemo(() => {
    if (!userLocation) return [];
    return buses
      .map((bus) => {
        const minKm = Math.min(
          ...bus.route.stops.map((s) =>
            haversineDistanceKm(userLocation, { latitude: s.latitude, longitude: s.longitude })
          )
        );
        return { bus, minKm };
      })
      .sort((a, b) => a.minKm - b.minKm)
      .slice(0, 4);
  }, [buses, userLocation]);

  const handleSwapCities = () => {
    const prevFrom = fromCity;
    setFromCity(toCity);
    setToCity(prevFrom);
  };

  const handleRouteSearch = (e: React.FormEvent) => {
    e.preventDefault();
    addRecentSearch({ tab: 'route', fromCity, toCity });
    const params = new URLSearchParams();
    if (fromCity.trim()) params.set('from', fromCity.trim());
    if (toCity.trim()) params.set('to', toCity.trim());
    navigate(`/buses?${params.toString()}`);
  };

  const handleBusSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (busQuery.trim()) {
      addRecentSearch({ tab: 'bus', query: busQuery.trim() });
    }
    navigate(`/buses?q=${encodeURIComponent(busQuery.trim())}`);
  };

  const handleVoiceSearch = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceFeedback('Voice recognition is not supported on this browser; type in English or বাংলা.');
      return;
    }

    try {
      const recognition = new SpeechRec() as {
        lang: string;
        start: () => void;
        onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
      };
      recognition.lang = language === 'bn' ? 'bn-IN' : 'en-IN';
      setVoiceFeedback('Listening...');
      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript ?? '';
        setVoiceFeedback(`Heard: "${transcript}"`);
        if (activeTab === 'route') setFromCity(transcript);
        else if (activeTab === 'stoppage') setStopQuery(transcript);
        else setBusQuery(transcript);
      };
      recognition.onerror = () => setVoiceFeedback('Could not capture audio. Please try again.');
      recognition.start();
    } catch {
      setVoiceFeedback('Microphone unavailable on this device.');
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setVoiceFeedback('Geolocation not available in this environment.');
      return;
    }
    setLocLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        setUserLocation(coords);
        // Find nearest West Bengal city for smart origin pre-fill
        const nearest = [...WEST_BENGAL_CITIES].sort(
          (a, b) =>
            haversineDistanceKm(coords, { latitude: a.lat, longitude: a.lng }) -
            haversineDistanceKm(coords, { latitude: b.lat, longitude: b.lng })
        )[0];
        if (nearest && !fromCity) {
          setFromCity(nearest.name);
        }
        setLocLoading(false);
      },
      () => {
        setLocLoading(false);
        setVoiceFeedback('Location permission denied — you can still search manually.');
      },
      { enableHighAccuracy: false, timeout: 6000 }
    );
  };

  return (
    <div className="space-y-8">
      {/* Futuristic Hero + 3-Tab Search Engine */}
      <section className="glass-panel rounded-3xl p-5 sm:p-7 relative overflow-hidden">
        <div className="absolute -top-24 -right-24 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-violet-500/15 blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="neon-lime-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold">
                <Sparkles className="h-3.5 w-3.5" />
                West Bengal • Offline-First + Passenger GPS
              </span>
              <h1 className="text-2xl sm:text-3xl font-black mt-2 tracking-tight">
                Find Every Bus Across West Bengal
              </h1>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleUseMyLocation}
                className="rounded-xl glass-panel px-3 py-2 text-xs font-semibold flex items-center gap-1.5 hover:border-cyan-400/60"
              >
                <Compass className={`h-4 w-4 text-cyan-400 ${locLoading ? 'animate-spin' : ''}`} />
                {tr.enableLocation}
              </button>
              <Link
                to="/submit-bus"
                className="rounded-xl bg-lime-400/15 border border-lime-400/40 text-lime-300 px-3 py-2 text-xs font-bold flex items-center gap-1.5 hover:bg-lime-400/25"
              >
                <PlusCircle className="h-4 w-4" />
                {tr.menu.addNewBus}
              </Link>
            </div>
          </div>

          {/* 3 Search Tabs: ROUTE | STOPPAGE | BUS */}
          <div className="grid grid-cols-3 gap-2 p-1 rounded-2xl bg-slate-950/45 border border-white/10">
            {(['route', 'stoppage', 'bus'] as SearchTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-bold tracking-wide transition-all ${
                  activeTab === tab
                    ? 'holo-button text-white shadow-lg'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                {tr.searchTabs[tab]}
              </button>
            ))}
          </div>

          {/* ROUTE SEARCH TAB */}
          {activeTab === 'route' && (
            <form onSubmit={handleRouteSearch} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2.5 items-center">
                <div className="relative">
                  <MapPin className="h-4 w-4 text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    list="wb-stop-suggestions"
                    value={fromCity}
                    onChange={(e) => setFromCity(e.target.value)}
                    placeholder={tr.fromCity}
                    className="w-full rounded-xl bg-slate-950/50 border border-cyan-400/25 pl-10 pr-9 py-3 text-sm focus:outline-none focus:border-cyan-400"
                  />
                  {fromCity && (
                    <button
                      type="button"
                      onClick={() => setFromCity('')}
                      aria-label="Clear origin"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSwapCities}
                  aria-label={tr.swap}
                  className="mx-auto h-10 w-10 rounded-full glass-panel flex items-center justify-center text-lime-300 hover:rotate-180 transition-transform duration-300"
                >
                  <ArrowLeftRight className="h-4 w-4" />
                </button>

                <div className="relative">
                  <Navigation className="h-4 w-4 text-lime-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    list="wb-stop-suggestions"
                    value={toCity}
                    onChange={(e) => setToCity(e.target.value)}
                    placeholder={tr.toCity}
                    className="w-full rounded-xl bg-slate-950/50 border border-cyan-400/25 pl-10 pr-9 py-3 text-sm focus:outline-none focus:border-cyan-400"
                  />
                  {toCity && (
                    <button
                      type="button"
                      onClick={() => setToCity('')}
                      aria-label="Clear destination"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="flex-1 holo-button rounded-xl py-3 px-6 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Search className="h-4 w-4" />
                  {tr.searchBuses}
                </button>
                <button
                  type="button"
                  onClick={handleVoiceSearch}
                  aria-label={tr.voiceSearch}
                  className="rounded-xl glass-panel px-4 py-3 text-sm font-semibold flex items-center gap-1.5 text-cyan-300"
                >
                  <Mic className="h-4 w-4" />
                  <span className="hidden sm:inline">{tr.voiceSearch}</span>
                </button>
              </div>
            </form>
          )}

          {/* STOPPAGE SEARCH TAB */}
          {activeTab === 'stoppage' && (
            <div className="space-y-3">
              <div className="relative flex gap-2">
                <div className="relative flex-1">
                  <MapPin className="h-4 w-4 text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    list="wb-stop-suggestions"
                    value={stopQuery}
                    onChange={(e) => setStopQuery(e.target.value)}
                    placeholder={tr.stoppagePlaceholder}
                    className="w-full rounded-xl bg-slate-950/50 border border-cyan-400/25 pl-10 pr-9 py-3 text-sm focus:outline-none focus:border-cyan-400"
                  />
                  {stopQuery && (
                    <button
                      type="button"
                      onClick={() => setStopQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleVoiceSearch}
                  className="rounded-xl glass-panel px-3.5 text-cyan-300"
                  aria-label={tr.voiceSearch}
                >
                  <Mic className="h-4 w-4" />
                </button>
              </div>

              {stopQuery.trim() && (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {stoppageMatches.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)] py-2">
                      No cached buses stop at "{stopQuery}". Try Esplanade, Bardhaman, Durgapur, Kolaghat, or Malda.
                    </p>
                  ) : (
                    stoppageMatches.map(({ bus, stop }) => (
                      <Link
                        key={`${bus.id}-${stop.id}`}
                        to={`/bus/${bus.id}`}
                        onClick={() => addRecentSearch({ tab: 'stoppage', query: stop.stopName })}
                        className="flex items-center justify-between gap-3 rounded-xl bg-slate-950/50 border border-white/10 p-3 hover:border-cyan-400/40"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-sm truncate">{bus.busName}</div>
                          <div className="text-xs text-[var(--text-secondary)]">
                            Stop: <span className="text-cyan-300 font-semibold">{stop.stopName}</span> •{' '}
                            {bus.startingPoint} → {bus.destination}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono text-sm font-bold text-lime-300">
                            {formatTimeDisplay12h(
                              stop.departureTime ??
                                stop.arrivalTime ??
                                stop.estimatedDepartureTime ??
                                stop.estimatedArrivalTime
                            )}
                          </div>
                          <div className="text-[10px] text-[var(--text-secondary)]">{stop.timingLabel}</div>
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* BUS SEARCH TAB */}
          {activeTab === 'bus' && (
            <form onSubmit={handleBusSearch} className="space-y-3">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={busQuery}
                    onChange={(e) => setBusQuery(e.target.value)}
                    placeholder={tr.busPlaceholder}
                    className="w-full rounded-xl bg-slate-950/50 border border-cyan-400/25 pl-10 pr-9 py-3 text-sm focus:outline-none focus:border-cyan-400"
                  />
                  {busQuery && (
                    <button
                      type="button"
                      onClick={() => setBusQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleVoiceSearch}
                  className="rounded-xl glass-panel px-3.5 text-cyan-300"
                  aria-label={tr.voiceSearch}
                >
                  <Mic className="h-4 w-4" />
                </button>
              </div>
              <button
                type="submit"
                className="w-full holo-button rounded-xl py-3 font-bold text-sm flex items-center justify-center gap-2"
              >
                <Search className="h-4 w-4" />
                {tr.searchBuses}
              </button>
            </form>
          )}

          <datalist id="wb-stop-suggestions">
            {allStopNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>

          {voiceFeedback && (
            <div className="text-xs text-cyan-300 bg-cyan-500/10 border border-cyan-400/30 rounded-xl px-3 py-2 flex items-center justify-between">
              <span>{voiceFeedback}</span>
              <button type="button" onClick={() => setVoiceFeedback(null)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Recent Searches Strip */}
          {recentSearches.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)] flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {tr.recentSearches}:
              </span>
              {recentSearches.slice(0, 5).map((rs) => (
                <button
                  key={rs.id}
                  type="button"
                  onClick={() => {
                    if (rs.tab === 'route') {
                      navigate(
                        `/buses?from=${encodeURIComponent(rs.fromCity ?? '')}&to=${encodeURIComponent(rs.toCity ?? '')}`
                      );
                    } else {
                      navigate(`/buses?q=${encodeURIComponent(rs.query ?? '')}`);
                    }
                  }}
                  className="rounded-full bg-white/5 hover:bg-cyan-500/15 border border-white/10 px-2.5 py-1 text-[11px]"
                >
                  {rs.tab === 'route' ? `${rs.fromCity || 'Any'} → ${rs.toCity || 'Any'}` : rs.query}
                </button>
              ))}
              <button
                type="button"
                onClick={clearRecentSearches}
                className="text-[11px] text-rose-400 hover:underline ml-auto"
              >
                {tr.clearSearch}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* TOP CITIES HORIZONTAL SCROLL */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold flex items-center gap-2">
            <Building2 className="h-5 w-5 text-cyan-400" />
            {tr.topCities}
          </h2>
          <Link to="/buses" className="text-xs font-semibold text-cyan-400 hover:underline">
            View All →
          </Link>
        </div>

        <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
          {cityCards.map((city) => (
            <button
              key={city.code}
              type="button"
              onClick={() => navigate(`/buses?city=${encodeURIComponent(city.name)}`)}
              className="card-3d shrink-0 w-36 rounded-2xl p-3.5 text-left space-y-2"
            >
              <div className="h-10 w-10 rounded-xl holo-gradient flex items-center justify-center font-black text-xs text-cyan-200 tracking-wider">
                {city.code}
              </div>
              <div>
                <div className="font-bold text-sm truncate">
                  {language === 'bn' ? city.nameBn : city.name}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {city.count} {tr.registeredBuses}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* NEARBY BUSES (Shown when user grants location) */}
      {nearbyBuses.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold flex items-center gap-2">
            <Compass className="h-5 w-5 text-lime-400" />
            {tr.nearbyBuses}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {nearbyBuses.map(({ bus, minKm }) => (
              <div key={bus.id} className="space-y-1">
                <div className="text-[11px] font-semibold text-lime-300 px-1">
                  Nearest stop ~{minKm.toFixed(1)} km away
                </div>
                <BusCard bus={bus} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* POPULAR ROUTES */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold">{tr.popularRoutes}</h2>
          <Link to="/buses?sort=popular" className="text-xs font-semibold text-cyan-400 hover:underline">
            Explore Directory →
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {popularBuses.map((bus) => (
            <BusCard key={bus.id} bus={bus} />
          ))}
        </div>
      </section>

      {/* RECENTLY VIEWED & FAVOURITE ROUTES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold flex items-center gap-2">
            <Clock className="h-5 w-5 text-violet-400" />
            {tr.recentBuses}
          </h2>
          {recentBuses.length === 0 ? (
            <div className="glass-panel rounded-2xl p-5 text-sm text-[var(--text-secondary)]">
              Buses you inspect appear here for instant offline access.
            </div>
          ) : (
            <div className="space-y-3">
              {recentBuses.slice(0, 3).map((bus) => (
                <BusCard key={bus.id} bus={bus} compact />
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold flex items-center gap-2">
              <Heart className="h-5 w-5 text-rose-400" />
              {tr.favouriteRoutes}
            </h2>
            <Link to="/favourites" className="text-xs text-cyan-400 hover:underline">
              Manage →
            </Link>
          </div>
          {favouriteBuses.length === 0 ? (
            <div className="glass-panel rounded-2xl p-5 text-sm text-[var(--text-secondary)]">
              Tap the heart icon on any bus to save it for quick offline viewing and arrival alerts.
            </div>
          ) : (
            <div className="space-y-3">
              {favouriteBuses.slice(0, 3).map((bus) => (
                <BusCard key={bus.id} bus={bus} compact />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
