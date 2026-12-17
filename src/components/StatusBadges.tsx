import { Radio, Clock, AlertTriangle, HelpCircle, Users, ShieldCheck, Sparkles, WifiOff } from 'lucide-react';
import type { BusLivePosition, OccupancyEstimate, TimingLabel } from '@/types/domain';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

export function TrackingStatusBadge({
  position,
  compact = false,
}: {
  position: BusLivePosition;
  compact?: boolean;
}) {
  const lang = useAppStore((s) => s.language);
  const isOnline = useAppStore((s) => s.syncStatus.isOnline);
  const tr = t(lang).tracking;

  if (!isOnline || position.isOfflineCached) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-400/40 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
        <WifiOff className="h-3 w-3" />
        {tr.offlineStale}
      </span>
    );
  }

  switch (position.status) {
    case 'LIVE_GPS':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
          </span>
          {tr.LIVE_GPS}
          {!compact && position.contributingPassengers > 0 && (
            <span className="opacity-80">({position.contributingPassengers})</span>
          )}
        </span>
      );
    case 'MANUAL_REPORT':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-400/45 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
          <Radio className="h-3 w-3" />
          {tr.MANUAL_REPORT}
        </span>
      );
    case 'PREDICTED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 border border-violet-400/45 px-2.5 py-0.5 text-[11px] font-semibold text-violet-300">
          <Clock className="h-3 w-3" />
          {tr.PREDICTED}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/15 border border-slate-400/30 px-2.5 py-0.5 text-[11px] font-medium text-slate-400">
          <AlertTriangle className="h-3 w-3" />
          {tr.UNAVAILABLE}
        </span>
      );
  }
}

export function OccupancyBadge({
  occupancy,
  showRange = false,
}: {
  occupancy: OccupancyEstimate;
  showRange?: boolean;
}) {
  const lang = useAppStore((s) => s.language);
  const seatLabels = t(lang).seats;

  const styleMap = {
    SEATS_LIKELY_AVAILABLE: 'bg-lime-400/15 border-lime-400/45 text-lime-300',
    LIMITED_AVAILABILITY: 'bg-amber-400/15 border-amber-400/45 text-amber-300',
    NEARLY_FULL: 'bg-orange-500/15 border-orange-400/45 text-orange-300',
    CROWDED: 'bg-rose-500/15 border-rose-400/45 text-rose-300',
    OCCUPANCY_UNKNOWN: 'bg-slate-500/15 border-slate-400/30 text-slate-400',
  };

  const rangeText =
    showRange && occupancy.estimatedRemainingMin !== null && occupancy.estimatedRemainingMax !== null
      ? ` (~${occupancy.estimatedRemainingMin}–${occupancy.estimatedRemainingMax} left)`
      : '';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${styleMap[occupancy.level]}`}
      title={occupancy.disclaimer}
    >
      {occupancy.level === 'OCCUPANCY_UNKNOWN' ? (
        <HelpCircle className="h-3 w-3" />
      ) : (
        <Users className="h-3 w-3" />
      )}
      {seatLabels[occupancy.level]}
      {rangeText}
    </span>
  );
}

export function TimingProvenanceBadge({ label }: { label: TimingLabel }) {
  const lang = useAppStore((s) => s.language);
  const display = t(lang).timing[label];

  switch (label) {
    case 'Verified Schedule':
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-400/35 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
          <ShieldCheck className="h-3 w-3" />
          {display}
        </span>
      );
    case 'Estimated Schedule':
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-cyan-500/15 border border-cyan-400/35 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
          <Sparkles className="h-3 w-3" />
          {display}
        </span>
      );
    case 'Admin Corrected':
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 border border-violet-400/35 px-2 py-0.5 text-[10px] font-semibold text-violet-300">
          <ShieldCheck className="h-3 w-3" />
          {display}
        </span>
      );
    case 'Community Suggested':
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
          {display}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/15 border border-slate-500/30 px-2 py-0.5 text-[10px] font-medium text-slate-400">
          {display}
        </span>
      );
  }
}
