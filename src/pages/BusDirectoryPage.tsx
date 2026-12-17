import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, RotateCcw, ArrowUpDown } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { BUS_CATEGORIES, type BusCategory } from '@/types/domain';
import { WEST_BENGAL_CITIES } from '@/data/devFixtures';
import { parseTimeToMinutes } from '@/engines/timetableEngine';
import { BusCard, EmptyStatePanel } from '@/components/BusCard';

type SortKey = 'earliest_departure' | 'earliest_arrival' | 'popular' | 'recently_updated' | 'nearest_departure';

export function BusDirectoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const buses = useAppStore((s) => s.buses);

  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [fromFilter, setFromFilter] = useState(searchParams.get('from') ?? '');
  const [toFilter, setToFilter] = useState(searchParams.get('to') ?? '');
  const [cityFilter, setCityFilter] = useState(searchParams.get('city') ?? '');
  const [categoryFilter, setCategoryFilter] = useState<BusCategory | ''>('');
  const [acFilter, setAcFilter] = useState<'' | 'AC' | 'Non-AC'>('');
  const [ownershipFilter, setOwnershipFilter] = useState<'' | 'Government' | 'Private'>('');
  const [departureWindow, setDepartureWindow] = useState<'' | 'morning' | 'afternoon' | 'evening' | 'night'>('');
  const [arrivalWindow, setArrivalWindow] = useState<'' | 'morning' | 'afternoon' | 'evening' | 'night'>('');
  const [trackingOnly, setTrackingOnly] = useState(false);
  const [seatsAvailableOnly, setSeatsAvailableOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>(
    (searchParams.get('sort') as SortKey) || 'earliest_departure'
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pageSize, setPageSize] = useState(12);

  const inTimeWindow = (timeStr: string, win: typeof departureWindow): boolean => {
    if (!win) return true;
    const mins = parseTimeToMinutes(timeStr);
    if (mins === null) return false;
    const hour = Math.floor(mins / 60);
    if (win === 'morning') return hour >= 4 && hour < 12;
    if (win === 'afternoon') return hour >= 12 && hour < 17;
    if (win === 'evening') return hour >= 17 && hour < 21;
    return hour >= 21 || hour < 4;
  };

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const fromQ = fromFilter.trim().toLowerCase();
    const toQ = toFilter.trim().toLowerCase();
    const cityQ = cityFilter.trim().toLowerCase();

    const list = buses.filter((b) => {
      if (q) {
        const hay = [
          b.busName,
          b.busNameBn ?? '',
          b.registrationNumber,
          b.operatorName,
          b.routeName,
          b.startingPoint,
          b.destination,
          ...b.route.stops.map((s) => `${s.stopName} ${s.stopNameBn ?? ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (fromQ) {
        const matchesFrom =
          b.startingPoint.toLowerCase().includes(fromQ) ||
          b.route.stops.some((s) => s.stopName.toLowerCase().includes(fromQ) || s.city.toLowerCase().includes(fromQ));
        if (!matchesFrom) return false;
      }

      if (toQ) {
        const matchesTo =
          b.destination.toLowerCase().includes(toQ) ||
          b.route.stops.some((s) => s.stopName.toLowerCase().includes(toQ) || s.city.toLowerCase().includes(toQ));
        if (!matchesTo) return false;
      }

      if (cityQ) {
        const matchesCity =
          b.startingPoint.toLowerCase().includes(cityQ) ||
          b.destination.toLowerCase().includes(cityQ) ||
          b.route.stops.some((s) => s.city.toLowerCase().includes(cityQ) || s.stopName.toLowerCase().includes(cityQ));
        if (!matchesCity) return false;
      }

      if (categoryFilter && b.category !== categoryFilter) return false;
      if (acFilter && b.busType !== acFilter) return false;
      if (ownershipFilter && b.ownership !== ownershipFilter) return false;
      if (!inTimeWindow(b.departureTime, departureWindow)) return false;
      if (!inTimeWindow(b.arrivalTime, arrivalWindow)) return false;
      if (trackingOnly && b.livePosition.status === 'UNAVAILABLE') return false;
      if (
        seatsAvailableOnly &&
        !['SEATS_LIKELY_AVAILABLE', 'LIMITED_AVAILABILITY'].includes(b.occupancy.level)
      ) {
        return false;
      }

      return true;
    });

    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();

    return [...list].sort((a, b) => {
      if (sortBy === 'earliest_departure') {
        return (parseTimeToMinutes(a.departureTime) ?? 9999) - (parseTimeToMinutes(b.departureTime) ?? 9999);
      }
      if (sortBy === 'earliest_arrival') {
        return (parseTimeToMinutes(a.arrivalTime) ?? 9999) - (parseTimeToMinutes(b.arrivalTime) ?? 9999);
      }
      if (sortBy === 'popular') {
        return b.viewCount - a.viewCount;
      }
      if (sortBy === 'recently_updated') {
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      // nearest_departure from current time of day
      const aDep = parseTimeToMinutes(a.departureTime) ?? 0;
      const bDep = parseTimeToMinutes(b.departureTime) ?? 0;
      const aDelta = (aDep - nowMins + 1440) % 1440;
      const bDelta = (bDep - nowMins + 1440) % 1440;
      return aDelta - bDelta;
    });
  }, [
    buses,
    query,
    fromFilter,
    toFilter,
    cityFilter,
    categoryFilter,
    acFilter,
    ownershipFilter,
    departureWindow,
    arrivalWindow,
    trackingOnly,
    seatsAvailableOnly,
    sortBy,
  ]);

  const resetAllFilters = () => {
    setQuery('');
    setFromFilter('');
    setToFilter('');
    setCityFilter('');
    setCategoryFilter('');
    setAcFilter('');
    setOwnershipFilter('');
    setDepartureWindow('');
    setArrivalWindow('');
    setTrackingOnly(false);
    setSeatsAvailableOnly(false);
    setSortBy('earliest_departure');
    setSearchParams({});
  };

  const visibleBuses = filteredAndSorted.slice(0, pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">All Bus Directory</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Showing {filteredAndSorted.length} of {buses.length} offline-cached West Bengal buses
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 glass-panel rounded-xl px-3 py-2 text-xs">
            <ArrowUpDown className="h-3.5 w-3.5 text-cyan-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort buses"
              className="bg-transparent focus:outline-none font-semibold"
            >
              <option value="earliest_departure" className="bg-slate-900">Earliest Departure</option>
              <option value="earliest_arrival" className="bg-slate-900">Earliest Arrival</option>
              <option value="popular" className="bg-slate-900">Most Popular</option>
              <option value="recently_updated" className="bg-slate-900">Recently Updated</option>
              <option value="nearest_departure" className="bg-slate-900">Nearest Departure</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen(!filtersOpen)}
            className="glass-panel rounded-xl px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 text-cyan-300"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filters
          </button>
        </div>
      </div>

      {/* Primary Search + Quick Route Filter Bar */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="h-4 w-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Bus name, WB reg no, stop, operator..."
              className="w-full rounded-xl bg-slate-950/50 border border-white/10 pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-cyan-400"
            />
          </div>
          <input
            value={fromFilter}
            onChange={(e) => setFromFilter(e.target.value)}
            placeholder="From city / stop"
            className="w-full rounded-xl bg-slate-950/50 border border-white/10 px-3 py-2.5 text-sm focus:outline-none focus:border-cyan-400"
          />
          <input
            value={toFilter}
            onChange={(e) => setToFilter(e.target.value)}
            placeholder="To city / stop"
            className="w-full rounded-xl bg-slate-950/50 border border-white/10 px-3 py-2.5 text-sm focus:outline-none focus:border-cyan-400"
          />
        </div>

        {/* Category quick chips */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setCategoryFilter('')}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold border ${
              categoryFilter === ''
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'border-white/10 text-[var(--text-secondary)]'
            }`}
          >
            All Categories
          </button>
          {BUS_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(categoryFilter === cat ? '' : cat)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold border ${
                categoryFilter === cat
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'border-white/10 text-[var(--text-secondary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Advanced Collapsible Filters */}
        {filtersOpen && (
          <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)] font-semibold">City</span>
              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2"
              >
                <option value="">All West Bengal Cities</option>
                {WEST_BENGAL_CITIES.map((c) => (
                  <option key={c.code} value={c.name}>{c.name}</option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[var(--text-secondary)] font-semibold">AC / Non-AC</span>
              <select
                value={acFilter}
                onChange={(e) => setAcFilter(e.target.value as '' | 'AC' | 'Non-AC')}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2"
              >
                <option value="">Any</option>
                <option value="AC">AC</option>
                <option value="Non-AC">Non-AC</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[var(--text-secondary)] font-semibold">Government / Private</span>
              <select
                value={ownershipFilter}
                onChange={(e) => setOwnershipFilter(e.target.value as '' | 'Government' | 'Private')}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2"
              >
                <option value="">All Operators</option>
                <option value="Government">Government</option>
                <option value="Private">Private</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[var(--text-secondary)] font-semibold">Departure Window</span>
              <select
                value={departureWindow}
                onChange={(e) => setDepartureWindow(e.target.value as typeof departureWindow)}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2"
              >
                <option value="">Any Departure Time</option>
                <option value="morning">Morning (04:00–12:00)</option>
                <option value="afternoon">Afternoon (12:00–17:00)</option>
                <option value="evening">Evening (17:00–21:00)</option>
                <option value="night">Night (21:00–04:00)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[var(--text-secondary)] font-semibold">Arrival Window</span>
              <select
                value={arrivalWindow}
                onChange={(e) => setArrivalWindow(e.target.value as typeof arrivalWindow)}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2"
              >
                <option value="">Any Arrival Time</option>
                <option value="morning">Morning (04:00–12:00)</option>
                <option value="afternoon">Afternoon (12:00–17:00)</option>
                <option value="evening">Evening (17:00–21:00)</option>
                <option value="night">Night (21:00–04:00)</option>
              </select>
            </label>

            <label className="flex items-center gap-2 pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={trackingOnly}
                onChange={(e) => setTrackingOnly(e.target.checked)}
                className="rounded accent-cyan-400"
              />
              <span>Tracking Available Only</span>
            </label>

            <label className="flex items-center gap-2 pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={seatsAvailableOnly}
                onChange={(e) => setSeatsAvailableOnly(e.target.checked)}
                className="rounded accent-lime-400"
              />
              <span>Estimated Seats Available</span>
            </label>

            <div className="flex items-end">
              <button
                type="button"
                onClick={resetAllFilters}
                className="w-full rounded-xl border border-rose-400/40 bg-rose-500/10 text-rose-300 py-2 font-semibold flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Results Grid */}
      {visibleBuses.length === 0 ? (
        <EmptyStatePanel
          title="No Matching Buses Found"
          description="Try broadening your city, stoppage, or category filters—or submit a new bus if this West Bengal service isn't listed yet."
          actionLabel="Reset Filters"
          onAction={resetAllFilters}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleBuses.map((bus) => (
              <BusCard key={bus.id} bus={bus} />
            ))}
          </div>
          {filteredAndSorted.length > visibleBuses.length && (
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setPageSize((n) => n + 12)}
                className="glass-panel rounded-xl px-6 py-2.5 text-sm font-bold text-cyan-300"
              >
                Load More Buses ({filteredAndSorted.length - visibleBuses.length} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
