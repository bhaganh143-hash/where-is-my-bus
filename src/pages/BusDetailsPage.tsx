import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  Calculator,
  Edit3,
  Eye,
  Flag,
  Heart,
  Map as MapIcon,
  Navigation,
  Phone,
  Radio,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import { Share } from '@capacitor/share';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { formatTimeDisplay12h } from '@/engines/timetableEngine';
import type { BusEditSuggestion, ManualReportType, OccupancyLevel } from '@/types/domain';
import { OccupancyBadge, TimingProvenanceBadge, TrackingStatusBadge } from '@/components/StatusBadges';
import { RouteLiveMap } from '@/components/RouteLiveMap';

type DetailTab = 'timetable' | 'tracking' | 'seats' | 'reports';

export function BusDetailsPage() {
  const { busId } = useParams<{ busId: string }>();
  const {
    language,
    buses,
    favourites,
    toggleFavourite,
    recordBusView,
    recalculateBusTimetable,
    manualReports,
    submitManualReport,
    upvoteManualReport,
    submitSeatReport,
    submitEditSuggestion,
    addArrivalAlert,
    activeGpsSession,
    startPassengerGpsSession,
    pushPassengerGpsObservation,
    stopPassengerGpsSession,
    user,
    userLocation,
  } = useAppStore();

  const tr = t(language);
  const bus = useMemo(() => buses.find((b) => b.id === busId), [buses, busId]);

  const [activeTab, setActiveTab] = useState<DetailTab>('timetable');
  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState(0);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Modals
  const [consentOpen, setConsentOpen] = useState(false);
  const [alertModalOpen, setAlertModalOpen] = useState(false);
  const [alertStopName, setAlertStopName] = useState('');
  const [alertMinutes, setAlertMinutes] = useState(15);

  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [correctionField, setCorrectionField] = useState<BusEditSuggestion['field']>('departure_time');
  const [correctionProposed, setCorrectionProposed] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');

  // Manual report state
  const [reportType, setReportType] = useState<ManualReportType>('arrived_at_stop');
  const [reportStopId, setReportStopId] = useState('');
  const [reportNote, setReportNote] = useState('');
  const [reportDelay, setReportDelay] = useState<number>(10);

  // Operator seat override input
  const [overrideRemaining, setOverrideRemaining] = useState<string>('');

  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (busId) {
      recordBusView(busId);
    }
  }, [busId, recordBusView]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const flashToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  if (!bus) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
        <h2 className="text-xl font-bold">Bus Not Found</h2>
        <p className="text-sm text-[var(--text-secondary)]">
          This bus record is not in your cached directory.
        </p>
        <Link to="/buses" className="holo-button inline-block rounded-xl px-5 py-2.5 text-sm font-bold">
          Back to All Buses
        </Link>
      </div>
    );
  }

  const isFav = favourites.includes(bus.id);
  const isTrackingThisBus = activeGpsSession?.busId === bus.id;
  const busManualReports = manualReports.filter((r) => r.busId === bus.id);

  const handleShare = async () => {
    const shareText = `${bus.busName} (${bus.registrationNumber}) | ${bus.startingPoint} → ${bus.destination} | Dep ${formatTimeDisplay12h(bus.departureTime)} – Arr ${formatTimeDisplay12h(bus.arrivalTime)} via WHERE IS MY BUS?`;
    try {
      await Share.share({
        title: bus.busName,
        text: shareText,
        url: window.location.href,
        dialogTitle: 'Share Bus Timetable',
      });
    } catch {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${shareText} ${window.location.href}`);
        flashToast('Bus timetable link copied to clipboard!');
      } else {
        flashToast(shareText);
      }
    }
  };

  const handleStartGpsWithConsent = () => {
    setConsentOpen(false);
    startPassengerGpsSession(bus.id);
    flashToast('Foreground passenger GPS session started. You can stop sharing anytime.');

    if (navigator.geolocation) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          pushPassengerGpsObservation({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy || 18,
            speedMps: pos.coords.speed,
            headingDeg: pos.coords.heading,
          });
        },
        () => {
          flashToast('Waiting for device GPS lock. Ensure Android location permission is enabled.');
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
      );
    }
  };

  const handleStopGps = () => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    stopPassengerGpsSession();
    flashToast('GPS sharing stopped immediately. Journey saved to My Journeys.');
  };

  // Strictly available ONLY for test fixtures so developers/QA can verify live aggregation on desktop
  const handleSendFixtureTestPing = () => {
    if (!bus.isDevFixture) return;
    if (!isTrackingThisBus) {
      startPassengerGpsSession(bus.id);
    }
    const midStop = bus.route.stops[Math.min(2, bus.route.stops.length - 1)] ?? bus.route.stops[0];
    if (!midStop) return;
    // Slight realistic progression along the stop corridor with valid accuracy & heading
    const jitter = (Math.random() - 0.5) * 0.0008;
    pushPassengerGpsObservation({
      latitude: Number((midStop.latitude + jitter).toFixed(6)),
      longitude: Number((midStop.longitude + jitter).toFixed(6)),
      accuracyMeters: 14,
      speedMps: 11.5, // ~41.4 km/h
      headingDeg: 315,
    });
    flashToast('Submitted test GPS ping on fixture route — aggregated LIVE GPS position updated!');
  };

  const handleManualReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const stop = bus.route.stops.find((s) => s.id === reportStopId);
    const { queuedOffline } = await submitManualReport({
      busId: bus.id,
      reportType,
      stopId: stop?.id,
      stopName: stop?.stopName,
      note: reportNote.trim() || undefined,
      delayMinutes: reportType === 'delayed' ? reportDelay : undefined,
    });
    setReportNote('');
    flashToast(
      queuedOffline
        ? 'Offline: Report queued in SQLite with original timestamp. Will upload when online.'
        : 'Passenger report submitted! Unverified reports do not overwrite verified timetable records.'
    );
  };

  const handleSeatQuickFeedback = async (level: OccupancyLevel) => {
    const { queuedOffline } = await submitSeatReport({
      busId: bus.id,
      reportKind: 'occupancy_feedback',
      reportedLevel: level,
    });
    flashToast(
      queuedOffline
        ? 'Offline: Seat report queued locally and will sync when internet returns.'
        : 'Thank you! Probable occupancy estimate updated.'
    );
  };

  const handleBoardingDelta = async (kind: 'boarding' | 'deboarding', seats: number) => {
    await submitSeatReport({
      busId: bus.id,
      reportKind: kind,
      deltaSeats: seats,
    });
    flashToast(`Recorded ${kind === 'boarding' ? '+' : '-'}${seats} passenger(s) for occupancy model.`);
  };

  const handleCorrectionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionProposed.trim()) return;
    const prevVal =
      correctionField === 'departure_time'
        ? bus.departureTime
        : correctionField === 'arrival_time'
          ? bus.arrivalTime
          : correctionField === 'contact_number'
            ? bus.operatorContacts.join(', ')
            : bus.routeName;

    submitEditSuggestion({
      busId: bus.id,
      busName: bus.busName,
      field: correctionField,
      previousValue: prevVal,
      proposedValue: correctionProposed.trim(),
      reason: correctionReason.trim() || undefined,
    });
    setCorrectionProposed('');
    setCorrectionReason('');
    setCorrectionOpen(false);
    flashToast('Correction suggested! Existing verified data remains unchanged until admin approval.');
  };

  // Visual 3D Coach Seat Map (Strictly illustrative — never claims booked seat IDs!)
  const totalSeatsCount = bus.seatCapacity.totalSeats ?? 40;
  const approxRemaining =
    bus.occupancy.estimatedRemainingMin !== null && bus.occupancy.estimatedRemainingMax !== null
      ? Math.round((bus.occupancy.estimatedRemainingMin + bus.occupancy.estimatedRemainingMax) / 2)
      : null;

  return (
    <div className="space-y-5">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-20 right-4 z-50 max-w-sm rounded-2xl bg-slate-950/95 border border-cyan-400/50 px-4 py-3 text-xs font-semibold text-cyan-200 shadow-2xl">
          {toastMsg}
        </div>
      )}

      {/* Top Back Bar */}
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/buses"
          className="inline-flex items-center gap-1.5 glass-panel rounded-xl px-3 py-2 text-xs font-bold hover:border-cyan-400/50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Directory
        </Link>

        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <Eye className="h-3.5 w-3.5 text-cyan-400" />
          <span>{bus.viewCount.toLocaleString()} views</span>
        </div>
      </div>

      {/* Hero Photo Gallery & Bus Profile Header */}
      <section className="glass-panel rounded-3xl overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-2">
          {/* Gallery */}
          <div className="bg-slate-950/70 flex flex-col">
            <div className="relative h-56 sm:h-64 w-full">
              {bus.photos[selectedPhotoIdx] ? (
                <img
                  src={bus.photos[selectedPhotoIdx].url}
                  alt={bus.busName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full holo-gradient flex items-center justify-center text-cyan-200 font-bold">
                  {bus.busName}
                </div>
              )}
              <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-slate-950/80 border border-cyan-400/40 px-3 py-1 text-xs font-mono font-bold text-cyan-300">
                  {bus.registrationNumber}
                </span>
                <span className="rounded-full bg-violet-600/85 px-3 py-1 text-xs font-bold text-white">
                  {bus.category} • {bus.busType}
                </span>
                {bus.isDevFixture && (
                  <span className="rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-black text-slate-950">
                    DEV TEST FIXTURE
                  </span>
                )}
              </div>
            </div>
            {bus.photos.length > 1 && (
              <div className="p-2.5 flex gap-2 overflow-x-auto bg-slate-950/90">
                {bus.photos.map((photo, idx) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setSelectedPhotoIdx(idx)}
                    className={`h-12 w-20 rounded-lg overflow-hidden border-2 shrink-0 ${
                      idx === selectedPhotoIdx ? 'border-cyan-400' : 'border-transparent opacity-60'
                    }`}
                  >
                    <img src={photo.url} alt={photo.caption ?? 'Bus photo'} className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info & All 9 Actions */}
          <div className="p-5 space-y-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <h1 className="text-xl sm:text-2xl font-black leading-tight">
                  {language === 'bn' && bus.busNameBn ? bus.busNameBn : bus.busName}
                </h1>
                {bus.verified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-bold text-emerald-300 shrink-0">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verified
                  </span>
                )}
              </div>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Operator: <span className="font-semibold text-[var(--text-primary)]">{bus.operatorName}</span> ({bus.ownership})
              </p>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Route: {bus.routeName} • {bus.totalStops} stops • {bus.route.totalDistanceKm} km
              </p>
              {bus.lastVerifiedDate && (
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Last verified: {new Date(bus.lastVerifiedDate).toLocaleDateString()} • Operating days:{' '}
                  {bus.schedule.operatingDays.join(', ')}
                </p>
              )}
            </div>

            {/* Departure / Arrival Summary */}
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-950/40 border border-white/10 p-3.5">
              <div>
                <div className="text-[11px] text-[var(--text-secondary)]">Departure ({bus.startingPoint})</div>
                <div className="text-lg font-black font-mono text-cyan-300">
                  {formatTimeDisplay12h(bus.departureTime)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-[var(--text-secondary)]">Arrival ({bus.destination})</div>
                <div className="text-lg font-black font-mono text-lime-300">
                  {formatTimeDisplay12h(bus.arrivalTime)}
                </div>
              </div>
            </div>

            {/* Honest Status Badges */}
            <div className="flex flex-wrap gap-2">
              <TrackingStatusBadge position={bus.livePosition} />
              <OccupancyBadge occupancy={bus.occupancy} showRange />
            </div>

            {/* Operator Contact Numbers (Android tel: Dialer Intent — never private passenger numbers) */}
            {bus.operatorContacts.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Operator Contact Numbers
                </div>
                <div className="flex flex-wrap gap-2">
                  {bus.operatorContacts.map((phone) => (
                    <a
                      key={phone}
                      href={`tel:${phone.replace(/[^+\d]/g, '')}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {phone}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Complete Action Toolbar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveTab('tracking')}
                className="holo-button rounded-xl py-2 px-2.5 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Radio className="h-3.5 w-3.5" />
                {tr.actions.trackBus}
              </button>

              <button
                type="button"
                onClick={() => toggleFavourite(bus.id)}
                className={`rounded-xl py-2 px-2.5 text-xs font-bold border flex items-center justify-center gap-1.5 ${
                  isFav
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                    : 'glass-panel text-[var(--text-primary)]'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-500' : ''}`} />
                {isFav ? tr.actions.removeFavourite : tr.actions.addFavourite}
              </button>

              <button
                type="button"
                onClick={() => void handleShare()}
                className="rounded-xl glass-panel py-2 px-2.5 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Share2 className="h-3.5 w-3.5 text-cyan-400" />
                {tr.actions.shareBus}
              </button>

              <button
                type="button"
                onClick={() => {
                  setAlertStopName(bus.route.stops[bus.route.stops.length - 1]?.stopName ?? bus.destination);
                  setAlertModalOpen(true);
                }}
                className="rounded-xl glass-panel py-2 px-2.5 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Bell className="h-3.5 w-3.5 text-amber-300" />
                {tr.actions.arrivalAlert}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('seats')}
                className="rounded-xl glass-panel py-2 px-2.5 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Users className="h-3.5 w-3.5 text-lime-300" />
                {tr.actions.checkSeats}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('tracking')}
                className="rounded-xl glass-panel py-2 px-2.5 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <MapIcon className="h-3.5 w-3.5 text-violet-300" />
                {tr.actions.viewRoute}
              </button>

              <button
                type="button"
                onClick={() => setCorrectionOpen(true)}
                className="rounded-xl glass-panel py-2 px-2.5 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Edit3 className="h-3.5 w-3.5 text-cyan-300" />
                {tr.actions.suggestCorrection}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('reports')}
                className="rounded-xl glass-panel py-2 px-2.5 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Flag className="h-3.5 w-3.5 text-orange-300" />
                {tr.actions.reportIssue}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1.5 glass-panel rounded-2xl">
        {[
          { id: 'timetable', label: 'Stop Timetable' },
          { id: 'tracking', label: 'Live Tracking & Map' },
          { id: 'seats', label: 'Seat Estimation' },
          { id: 'reports', label: `Passenger Reports (${busManualReports.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as DetailTab)}
            className={`py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              activeTab === tab.id ? 'holo-button text-white' : 'text-[var(--text-secondary)] hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: STOP-BY-STOP TIMETABLE & AUTOMATIC CALCULATOR */}
      {activeTab === 'timetable' && (
        <section className="glass-panel rounded-3xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold">Stop-by-Stop Route Timeline</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Verified anchor timings are strictly preserved. Missing intermediate stops are calculated using road distance, expected segment speed, and stop dwell time.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                recalculateBusTimetable(bus.id);
                flashToast('Recalculated missing intermediate stop timings without modifying verified anchor times.');
              }}
              className="rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 hover:bg-cyan-500/25"
            >
              <Calculator className="h-4 w-4" />
              Recalculate Missing Timings
            </button>
          </div>

          <div className="relative pl-7 space-y-4">
            {/* Glowing animated route vertical spine */}
            <div className="absolute left-3 top-3 bottom-3 w-1 rounded-full animated-route-line" />

            {bus.schedule.stopTimes.map((stop) => {
              const displayArr = stop.arrivalTime ?? stop.estimatedArrivalTime;
              const displayDep = stop.departureTime ?? stop.estimatedDepartureTime;
              const isNext = bus.livePosition.nextStopName === stop.stopName;

              return (
                <div
                  key={stop.id}
                  onClick={() => setSelectedStopId(stop.routeStopId)}
                  className={`relative rounded-2xl p-4 border cursor-pointer transition-all ${
                    isNext
                      ? 'bg-cyan-500/10 border-cyan-400/50 shadow-lg'
                      : 'bg-slate-950/35 border-white/10 hover:border-cyan-400/35'
                  }`}
                >
                  {/* Node marker */}
                  <div
                    className={`absolute -left-[25px] top-5 h-4 w-4 rounded-full border-2 border-slate-950 ${
                      stop.isVerified ? 'bg-emerald-400' : 'bg-cyan-400'
                    } ${isNext ? 'bus-marker-pulse' : ''}`}
                  />

                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono font-bold text-cyan-400">
                          #{stop.stopOrder}
                        </span>
                        <h3 className="font-bold text-sm sm:text-base">
                          {language === 'bn' && stop.stopNameBn ? stop.stopNameBn : stop.stopName}
                        </h3>
                        {isNext && bus.livePosition.nextStopEtaMinutes && (
                          <span className="neon-lime-pill rounded-full px-2 py-0.5 text-[10px] font-bold">
                            ETA ~{bus.livePosition.nextStopEtaMinutes} min
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        <TimingProvenanceBadge label={stop.timingLabel} />
                        {stop.distanceFromPrevKm > 0 && (
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            +{stop.distanceFromPrevKm} km from prev stop
                          </span>
                        )}
                        {!stop.isVerified && stop.estimateConfidence ? (
                          <span className="text-[11px] text-cyan-300/80">
                            Confidence {Math.round(stop.estimateConfidence * 100)}%
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="text-right font-mono">
                      {displayArr || displayDep ? (
                        <>
                          <div className="text-xs text-[var(--text-secondary)]">
                            Arr:{' '}
                            <span className="text-sm font-bold text-[var(--text-primary)]">
                              {formatTimeDisplay12h(displayArr)}
                            </span>
                          </div>
                          <div className="text-xs text-[var(--text-secondary)]">
                            Dep:{' '}
                            <span className="text-sm font-bold text-cyan-300">
                              {formatTimeDisplay12h(displayDep)}
                            </span>
                          </div>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400 font-sans">Time unavailable</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 2: PASSENGER-POWERED LIVE TRACKING & OPENSTREETMAP */}
      {activeTab === 'tracking' && (
        <section className="space-y-4">
          <RouteLiveMap
            route={bus.route}
            livePosition={bus.livePosition}
            userLocation={userLocation}
            selectedStopId={selectedStopId}
            heightClass="h-80 sm:h-96"
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Live Telemetry Telemetry Card */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm">Hybrid Tracking Evidence</h3>
                <TrackingStatusBadge position={bus.livePosition} />
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-slate-950/40 p-2.5">
                  <div className="text-[var(--text-secondary)]">Tracking Source</div>
                  <div className="font-semibold mt-0.5">{bus.livePosition.sourceLabel}</div>
                </div>
                <div className="rounded-xl bg-slate-950/40 p-2.5">
                  <div className="text-[var(--text-secondary)]">Confidence</div>
                  <div className="font-bold text-cyan-300 mt-0.5">
                    {Math.round(bus.livePosition.confidence * 100)}% ({bus.livePosition.contributingPassengers} passenger(s))
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/40 p-2.5">
                  <div className="text-[var(--text-secondary)]">Next Stop & ETA</div>
                  <div className="font-bold text-lime-300 mt-0.5">
                    {bus.livePosition.nextStopName ?? 'Unknown'}
                    {bus.livePosition.nextStopEtaMinutes ? ` (~${bus.livePosition.nextStopEtaMinutes} min)` : ''}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/40 p-2.5">
                  <div className="text-[var(--text-secondary)]">Speed / Last Update</div>
                  <div className="font-semibold mt-0.5">
                    {bus.livePosition.speedKmh !== null ? `${bus.livePosition.speedKmh} km/h` : 'Speed N/A'} •{' '}
                    {bus.livePosition.lastUpdatedAt
                      ? new Date(bus.livePosition.lastUpdatedAt).toLocaleTimeString()
                      : 'Unavailable'}
                  </div>
                </div>
              </div>
            </div>

            {/* Passenger GPS Contribution Control */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Navigation className="h-4 w-4 text-lime-400" />
                On Board This Bus? Power Live Tracking!
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                No GPS hardware is installed on this bus. Passengers on board can share anonymized journey GPS via an explicit Android foreground service—stop anytime with one tap.
              </p>

              <div className="flex flex-wrap gap-2">
                {isTrackingThisBus ? (
                  <button
                    type="button"
                    onClick={handleStopGps}
                    className="flex-1 rounded-xl bg-rose-600 hover:bg-rose-500 text-white py-2.5 px-4 text-xs font-bold"
                  >
                    {tr.tracking.stopSharing}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConsentOpen(true)}
                    className="flex-1 holo-button rounded-xl py-2.5 px-4 text-xs font-bold"
                  >
                    {tr.tracking.shareLocation}
                  </button>
                )}

                {bus.isDevFixture && (
                  <button
                    type="button"
                    onClick={handleSendFixtureTestPing}
                    className="rounded-xl bg-lime-400/15 border border-lime-400/40 text-lime-300 px-3 py-2.5 text-xs font-bold"
                  >
                    Test GPS Ping (Fixture Only)
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: ADVANCED SEAT AVAILABILITY & OCCUPANCY ESTIMATION */}
      {activeTab === 'seats' && (
        <section className="glass-panel rounded-3xl p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold">Probable Seat Availability & Occupancy</h2>
              <p className="text-xs text-amber-300/90 mt-1 flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                {bus.occupancy.disclaimer}
              </p>
            </div>
            <OccupancyBadge occupancy={bus.occupancy} showRange />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Premium Illustrative Coach Seat Visualization */}
            <div className="rounded-2xl bg-slate-950/50 border border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-cyan-300">
                  Configured Capacity: {bus.seatCapacity.totalSeats ?? 'Unknown'} seats
                  {bus.seatCapacity.standingCapacity ? ` (+${bus.seatCapacity.standingCapacity} standing)` : ''}
                </span>
                <span className="text-[var(--text-secondary)]">
                  Confidence: {Math.round(bus.occupancy.confidence * 100)}%
                </span>
              </div>

              <div className="space-y-1.5 max-w-[260px] mx-auto py-2">
                {Array.from({ length: Math.ceil(totalSeatsCount / 4) }).map((_, rowIdx) => {
                  const rowStart = rowIdx * 4 + 1;
                  const seatsInRow = [rowStart, rowStart + 1, null, rowStart + 2, rowStart + 3];
                  const isUnknown = bus.occupancy.level === 'OCCUPANCY_UNKNOWN' || approxRemaining === null;
                  const occupiedSeats = approxRemaining !== null ? Math.max(0, totalSeatsCount - approxRemaining) : 0;

                  return (
                    <div key={`row-${rowIdx}`} className="grid grid-cols-5 gap-1.5">
                      {seatsInRow.map((seatNum, colIdx) => {
                        if (seatNum === null) {
                          return <div key={`aisle-${rowIdx}-${colIdx}`} className="h-7" />;
                        }
                        if (seatNum > totalSeatsCount) {
                          return <div key={`empty-${rowIdx}-${colIdx}`} className="h-7" />;
                        }
                        const likelyOccupied = !isUnknown && seatNum <= occupiedSeats;

                        return (
                          <div
                            key={`seat-${seatNum}`}
                            className={`h-7 rounded-md border text-[10px] font-mono font-semibold flex items-center justify-center ${
                              isUnknown
                                ? 'bg-slate-800/70 border-slate-600/50 text-slate-400'
                                : likelyOccupied
                                  ? 'bg-violet-600/35 border-violet-400/50 text-violet-200'
                                  : 'bg-lime-400/20 border-lime-400/50 text-lime-300'
                            }`}
                          >
                            {seatNum}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-center gap-4 text-[11px] text-[var(--text-secondary)]">
                <span className="flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-lime-400/30 border border-lime-400/60" /> Likely Free
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-violet-600/40 border border-violet-400/60" /> Likely Occupied
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-slate-800 border border-slate-600" /> Unknown
                </span>
              </div>

              <div className="text-[11px] text-[var(--text-secondary)] border-t border-white/10 pt-2 flex justify-between">
                <span>Source: {bus.occupancy.source.replace('_', ' ')}</span>
                <span>
                  Updated:{' '}
                  {bus.occupancy.lastUpdatedAt
                    ? new Date(bus.occupancy.lastUpdatedAt).toLocaleTimeString()
                    : 'No reports yet'}
                </span>
              </div>
            </div>

            {/* Submit Occupancy / Boarding / Deboarding / Operator Override */}
            <div className="space-y-4">
              <div className="rounded-2xl bg-slate-950/40 border border-white/10 p-4 space-y-3">
                <h3 className="text-sm font-bold">Report Current Bus Crowd Level</h3>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { level: 'SEATS_LIKELY_AVAILABLE', label: 'Many Seats Free' },
                      { level: 'LIMITED_AVAILABILITY', label: 'Limited Seats' },
                      { level: 'NEARLY_FULL', label: 'Nearly Full' },
                      { level: 'CROWDED', label: 'Crowded / Standing' },
                    ] as Array<{ level: OccupancyLevel; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.level}
                      type="button"
                      onClick={() => void handleSeatQuickFeedback(opt.level)}
                      className="rounded-xl glass-panel py-2.5 px-3 text-xs font-bold hover:border-cyan-400/60"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-slate-950/40 border border-white/10 p-4 space-y-3">
                <h3 className="text-sm font-bold">Boarding & Deboarding Count</h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleBoardingDelta('boarding', 1)}
                    className="rounded-xl bg-violet-500/20 border border-violet-400/40 px-3 py-2 text-xs font-bold text-violet-200"
                  >
                    +1 Boarding
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBoardingDelta('boarding', 5)}
                    className="rounded-xl bg-violet-500/20 border border-violet-400/40 px-3 py-2 text-xs font-bold text-violet-200"
                  >
                    +5 Boarding
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBoardingDelta('deboarding', 1)}
                    className="rounded-xl bg-lime-400/15 border border-lime-400/40 px-3 py-2 text-xs font-bold text-lime-200"
                  >
                    -1 Deboarding
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBoardingDelta('deboarding', 5)}
                    className="rounded-xl bg-lime-400/15 border border-lime-400/40 px-3 py-2 text-xs font-bold text-lime-200"
                  >
                    -5 Deboarding
                  </button>
                </div>
              </div>

              {(user?.role === 'admin' || user?.role === 'operator') && (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-4 space-y-2">
                  <h3 className="text-xs font-bold text-emerald-300">Verified Operator / Admin Seat Override</h3>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={overrideRemaining}
                      onChange={(e) => setOverrideRemaining(e.target.value)}
                      placeholder="Verified remaining seats"
                      className="flex-1 rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = Number(overrideRemaining);
                        if (!Number.isFinite(val) || val < 0) return;
                        void submitSeatReport({
                          busId: bus.id,
                          reportKind: 'operator_override',
                          exactRemainingOverride: val,
                        });
                        setOverrideRemaining('');
                        flashToast(`Operator verified remaining seats set to ~${val}.`);
                      }}
                      className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white"
                    >
                      Apply Override
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 4: MANUAL PASSENGER REPORTING */}
      {activeTab === 'reports' && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={handleManualReportSubmit} className="glass-panel rounded-3xl p-5 space-y-3.5">
            <h2 className="text-lg font-extrabold">Submit Manual Bus Report</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Works even offline—reports are stored in SQLite with your original timestamp and uploaded automatically when internet returns.
            </p>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Event Type</span>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value as ManualReportType)}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5"
              >
                <option value="arrived_at_stop">Bus arrived at stop</option>
                <option value="departed_from_stop">Bus departed from stop</option>
                <option value="currently_at_location">Bus currently at location</option>
                <option value="delayed">Bus delayed</option>
                <option value="bus_full">Bus full</option>
                <option value="seats_available">Seats available</option>
                <option value="cancelled">Bus cancelled</option>
                <option value="completed_journey">Bus completed journey</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Relevant Stop</span>
              <select
                value={reportStopId}
                onChange={(e) => setReportStopId(e.target.value)}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5"
              >
                <option value="">Select stop (optional)</option>
                {bus.route.stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.stopOrder} {s.stopName}
                  </option>
                ))}
              </select>
            </label>

            {reportType === 'delayed' && (
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">Estimated Delay (minutes)</span>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={reportDelay}
                  onChange={(e) => setReportDelay(Number(e.target.value))}
                  className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5"
                />
              </label>
            )}

            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Details / Landmark</span>
              <textarea
                rows={3}
                value={reportNote}
                onChange={(e) => setReportNote(e.target.value)}
                placeholder="e.g., Crossing Dankuni flyover smoothly..."
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2"
              />
            </label>

            <button type="submit" className="w-full holo-button rounded-xl py-2.5 text-sm font-bold">
              Submit Passenger Report
            </button>
          </form>

          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <h2 className="text-lg font-extrabold">Recent Passenger Reports</h2>
            {busManualReports.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                No recent passenger reports for this bus yet. Be the first to update fellow travellers!
              </p>
            ) : (
              <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                {busManualReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-2xl bg-slate-950/45 border border-white/10 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-cyan-300 uppercase">
                        {rep.reportType.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        {new Date(rep.originalTimestamp ?? rep.createdAt).toLocaleTimeString()}
                        {rep.isOfflineQueued ? ' (Queued Offline)' : ''}
                      </span>
                    </div>
                    {rep.stopName && (
                      <div className="text-xs font-semibold">Stop: {rep.stopName}</div>
                    )}
                    {rep.note && <p className="text-xs text-[var(--text-secondary)]">{rep.note}</p>}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-emerald-300 font-semibold">
                        {rep.verified ? 'Community Verified' : 'Unverified Passenger Report'}
                      </span>
                      <button
                        type="button"
                        onClick={() => upvoteManualReport(rep.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/5 hover:bg-cyan-500/20 px-2.5 py-1 text-xs font-semibold"
                      >
                        <ThumbsUp className="h-3 w-3 text-lime-400" />
                        Confirm ({rep.votes})
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* EXPLICIT GPS CONSENT MODAL (Mandatory Privacy Rule) */}
      {consentOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="glass-panel rounded-3xl p-6 max-w-md w-full space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-cyan-300">{tr.tracking.consentTitle}</h3>
              <button type="button" onClick={() => setConsentOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {tr.tracking.consentDesc}
            </p>
            <ul className="text-xs space-y-1.5 text-slate-300 list-disc pl-5">
              <li>Bus selected: <strong>{bus.busName}</strong> ({bus.registrationNumber})</li>
              <li>Route: {bus.startingPoint} → {bus.destination}</li>
              <li>Android foreground notification stays visible while sharing.</li>
              <li>Your personal identity and raw GPS trail are NEVER exposed publicly.</li>
            </ul>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConsentOpen(false)}
                className="flex-1 rounded-xl glass-panel py-2.5 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleStartGpsWithConsent}
                className="flex-1 holo-button rounded-xl py-2.5 text-xs font-bold"
              >
                I Consent — Start Sharing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ARRIVAL ALERT MODAL */}
      {alertModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="glass-panel rounded-3xl p-6 max-w-sm w-full space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Set Arrival Alert</h3>
              <button type="button" onClick={() => setAlertModalOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Alert me before stop</span>
              <select
                value={alertStopName}
                onChange={(e) => setAlertStopName(e.target.value)}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5"
              >
                {bus.route.stops.map((s) => (
                  <option key={s.id} value={s.stopName}>{s.stopName}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Lead Time (minutes before arrival)</span>
              <select
                value={alertMinutes}
                onChange={(e) => setAlertMinutes(Number(e.target.value))}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5"
              >
                <option value={5}>5 minutes before</option>
                <option value={10}>10 minutes before</option>
                <option value={15}>15 minutes before</option>
                <option value={30}>30 minutes before</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                addArrivalAlert(bus.id, alertStopName, alertMinutes);
                setAlertModalOpen(false);
                flashToast(`Arrival alert set for ${alertStopName} (${alertMinutes} min prior).`);
              }}
              className="w-full holo-button rounded-xl py-2.5 text-sm font-bold"
            >
              Save Arrival Alert
            </button>
          </div>
        </div>
      )}

      {/* SUGGEST CORRECTION MODAL */}
      {correctionOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <form onSubmit={handleCorrectionSubmit} className="glass-panel rounded-3xl p-6 max-w-md w-full space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Suggest Bus Correction</h3>
              <button type="button" onClick={() => setCorrectionOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Verified bus records are never overwritten automatically. Admins review your suggestion and award contribution points once verified.
            </p>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Field to Correct</span>
              <select
                value={correctionField}
                onChange={(e) => setCorrectionField(e.target.value as BusEditSuggestion['field'])}
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5"
              >
                <option value="departure_time">Departure Time</option>
                <option value="arrival_time">Arrival Time</option>
                <option value="stop_name">Stop Name</option>
                <option value="missing_stop">Missing Stoppage</option>
                <option value="contact_number">Operator Contact Number</option>
                <option value="route">Route Alignment</option>
                <option value="operating_days">Operating Days</option>
                <option value="bus_photo">Bus Photograph</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Proposed Correct Value</span>
              <input
                required
                value={correctionProposed}
                onChange={(e) => setCorrectionProposed(e.target.value)}
                placeholder="e.g., 06:15 or +91-98300-00000"
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Reason / Source</span>
              <textarea
                rows={2}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="Observed at bus stand notice board..."
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2"
              />
            </label>
            <button type="submit" className="w-full holo-button rounded-xl py-2.5 text-sm font-bold">
              Submit Correction for Review
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
