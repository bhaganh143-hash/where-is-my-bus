import { Link } from 'react-router-dom';
import { Bus, Clock, Eye, Heart, MapPin, ShieldCheck, ArrowRight, Sparkles } from 'lucide-react';
import type { BusRecord } from '@/types/domain';
import { useAppStore } from '@/store/useAppStore';
import { formatTimeDisplay12h } from '@/engines/timetableEngine';
import { OccupancyBadge, TrackingStatusBadge } from './StatusBadges';

export function BusCard({ bus, compact = false }: { bus: BusRecord; compact?: boolean }) {
  const language = useAppStore((s) => s.language);
  const favourites = useAppStore((s) => s.favourites);
  const toggleFavourite = useAppStore((s) => s.toggleFavourite);
  const isFav = favourites.includes(bus.id);
  const primaryPhoto = bus.photos.find((p) => p.isPrimary) ?? bus.photos[0];

  const displayBusName = language === 'bn' && bus.busNameBn ? bus.busNameBn : bus.busName;
  const displayFrom = language === 'bn' && bus.startingPointBn ? bus.startingPointBn : bus.startingPoint;
  const displayTo = language === 'bn' && bus.destinationBn ? bus.destinationBn : bus.destination;

  return (
    <div className="card-3d rounded-2xl overflow-hidden flex flex-col justify-between">
      {/* Photo Header */}
      <div className="relative h-36 w-full overflow-hidden bg-slate-900/80">
        {primaryPhoto ? (
          <img
            src={primaryPhoto.url}
            alt={displayBusName}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="h-full w-full holo-gradient flex items-center justify-center">
            <Bus className="h-12 w-12 text-cyan-300/80" />
          </div>
        )}

        {/* Top badges */}
        <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold backdrop-blur-md border ${
              bus.ownership === 'Government'
                ? 'bg-blue-600/80 border-cyan-300/50 text-white'
                : 'bg-violet-600/80 border-violet-300/50 text-white'
            }`}
          >
            {bus.category} • {bus.busType}
          </span>
          {bus.isDevFixture && (
            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold bg-amber-500/90 text-slate-950">
              TEST FIXTURE
            </span>
          )}
        </div>

        {/* Favourite button */}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleFavourite(bus.id);
          }}
          aria-label={isFav ? 'Remove from favourites' : 'Add to favourites'}
          className="absolute top-2.5 right-2.5 h-8 w-8 rounded-full glass-panel flex items-center justify-center text-white hover:scale-110 transition-transform"
        >
          <Heart className={`h-4 w-4 ${isFav ? 'fill-rose-500 text-rose-500' : 'text-slate-200'}`} />
        </button>

        {/* Registration Pill */}
        <div className="absolute bottom-2.5 left-2.5 rounded-lg bg-slate-950/75 border border-cyan-400/35 px-2 py-0.5 text-[11px] font-mono font-bold text-cyan-300 tracking-wider">
          {bus.registrationNumber}
        </div>
      </div>

      {/* Body */}
      <Link to={`/bus/${bus.id}`} className="p-4 flex-1 flex flex-col gap-3">
        <div>
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-bold text-base leading-snug line-clamp-1">{displayBusName}</h3>
            {bus.verified && (
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-label="Verified bus" />
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-1">{bus.operatorName}</p>
        </div>

        {/* Route & Time Grid */}
        <div className="rounded-xl bg-slate-950/30 border border-white/10 p-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--text-secondary)] truncate">{displayFrom}</div>
            <div className="text-sm font-bold text-cyan-400 font-mono">
              {formatTimeDisplay12h(bus.departureTime)}
            </div>
          </div>

          <div className="flex flex-col items-center shrink-0 px-1">
            <ArrowRight className="h-4 w-4 text-lime-400" />
            <span className="text-[10px] text-[var(--text-secondary)]">{bus.totalStops} stops</span>
          </div>

          <div className="min-w-0 text-right">
            <div className="text-[11px] text-[var(--text-secondary)] truncate">{displayTo}</div>
            <div className="text-sm font-bold text-violet-300 font-mono">
              {formatTimeDisplay12h(bus.arrivalTime)}
            </div>
          </div>
        </div>

        {/* Honest Status Badges */}
        <div className="flex flex-wrap items-center gap-1.5">
          <TrackingStatusBadge position={bus.livePosition} compact={compact} />
          {!compact && <OccupancyBadge occupancy={bus.occupancy} />}
        </div>

        {/* Footer metadata */}
        <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1">
            <Eye className="h-3.5 w-3.5 text-cyan-400" />
            {bus.viewCount.toLocaleString()}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5 text-lime-400" />
            {bus.route.totalDistanceKm > 0 ? `${bus.route.totalDistanceKm} km` : 'WB Route'}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-violet-400" />
            {new Date(bus.updatedAt).toLocaleDateString()}
          </span>
        </div>
      </Link>
    </div>
  );
}

export function SkeletonBusCard() {
  return (
    <div className="card-3d rounded-2xl overflow-hidden animate-pulse">
      <div className="h-36 bg-slate-800/70" />
      <div className="p-4 space-y-3">
        <div className="h-4 w-2/3 rounded bg-slate-700/70" />
        <div className="h-3 w-1/2 rounded bg-slate-800/70" />
        <div className="h-14 rounded-xl bg-slate-800/70" />
        <div className="flex gap-2">
          <div className="h-5 w-24 rounded-full bg-slate-700/70" />
          <div className="h-5 w-28 rounded-full bg-slate-700/70" />
        </div>
      </div>
    </div>
  );
}

export function EmptyStatePanel({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
      <div className="mx-auto h-12 w-12 rounded-2xl holo-gradient flex items-center justify-center">
        <Sparkles className="h-6 w-6 text-cyan-300" />
      </div>
      <h3 className="text-lg font-bold">{title}</h3>
      <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="holo-button rounded-xl px-5 py-2.5 text-sm font-semibold"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
