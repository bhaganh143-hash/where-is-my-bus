import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { BusLivePosition, BusRoute } from '@/types/domain';
import { TrackingStatusBadge } from './StatusBadges';

interface RouteLiveMapProps {
  route: BusRoute;
  livePosition?: BusLivePosition;
  userLocation?: { latitude: number; longitude: number } | null;
  selectedStopId?: string | null;
  heightClass?: string;
  extraBuses?: Array<{ id: string; busName: string; position: BusLivePosition }>;
}

const DEFAULT_TILE_URL =
  (import.meta.env.VITE_OSM_TILE_URL as string | undefined) ||
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_ATTRIBUTION =
  (import.meta.env.VITE_OSM_ATTRIBUTION as string | undefined) ||
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

export function RouteLiveMap({
  route,
  livePosition,
  userLocation,
  selectedStopId,
  heightClass = 'h-72',
  extraBuses = [],
}: RouteLiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    if (!mapRef.current) {
      mapRef.current = L.map(containerRef.current, {
        zoomControl: true,
        attributionControl: true,
      });

      L.tileLayer(DEFAULT_TILE_URL, {
        attribution: DEFAULT_ATTRIBUTION,
        maxZoom: 18,
      }).addTo(mapRef.current);
    }

    const map = mapRef.current;

    // Clear previous overlays while preserving tile layer
    map.eachLayer((layer) => {
      if (!(layer instanceof L.TileLayer)) {
        map.removeLayer(layer);
      }
    });

    const points: [number, number][] =
      route.geometryCoords.length >= 2
        ? route.geometryCoords
        : route.stops.map((s) => [s.latitude, s.longitude]);

    if (points.length >= 2) {
      L.polyline(points, {
        color: '#00F0FF',
        weight: 4,
        opacity: 0.9,
      }).addTo(map);
    }

    // Stop markers
    route.stops.forEach((stop) => {
      const isSelected = stop.id === selectedStopId;
      const circle = L.circleMarker([stop.latitude, stop.longitude], {
        radius: isSelected ? 9 : 6,
        fillColor: isSelected ? '#A3FF12' : '#7C3AED',
        color: '#FFFFFF',
        weight: 2,
        fillOpacity: 0.95,
      }).addTo(map);
      circle.bindPopup(
        `<strong>#${stop.stopOrder} ${stop.stopName}</strong><br/>City: ${stop.city}${
          stop.distanceFromPrevKm > 0 ? `<br/>+${stop.distanceFromPrevKm} km (${stop.distanceSource})` : ''
        }`
      );
    });

    // Live / Manual / Predicted Bus Marker
    if (livePosition && livePosition.latitude !== null && livePosition.longitude !== null) {
      const busColor =
        livePosition.status === 'LIVE_GPS'
          ? '#10B981'
          : livePosition.status === 'MANUAL_REPORT'
            ? '#00F0FF'
            : '#8B5CF6';

      const icon = L.divIcon({
        className: 'custom-bus-marker',
        html: `<div style="width:24px;height:24px;border-radius:9999px;background:${busColor};border:3px solid #fff;box-shadow:0 0 18px ${busColor};display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;color:#060B1E;">B</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      L.marker([livePosition.latitude, livePosition.longitude], { icon })
        .addTo(map)
        .bindPopup(
          `<strong>${livePosition.status.replace('_', ' ')}</strong><br/>${livePosition.sourceLabel}${
            livePosition.nextStopName ? `<br/>Next: ${livePosition.nextStopName}` : ''
          }${livePosition.nextStopEtaMinutes ? ` (ETA ~${livePosition.nextStopEtaMinutes} min)` : ''}`
        );
    }

    // Extra monitored buses (used in Admin Live Monitoring)
    extraBuses.forEach((item) => {
      if (item.position.latitude !== null && item.position.longitude !== null) {
        L.circleMarker([item.position.latitude, item.position.longitude], {
          radius: 8,
          fillColor: item.position.status === 'LIVE_GPS' ? '#A3FF12' : '#00F0FF',
          color: '#060B1E',
          weight: 2,
          fillOpacity: 0.95,
        })
          .addTo(map)
          .bindPopup(`<strong>${item.busName}</strong><br/>${item.position.status} • ${item.position.sourceLabel}`);
      }
    });

    // User location marker
    if (userLocation) {
      L.circleMarker([userLocation.latitude, userLocation.longitude], {
        radius: 7,
        fillColor: '#38BDF8',
        color: '#FFFFFF',
        weight: 2,
        fillOpacity: 1,
      })
        .addTo(map)
        .bindPopup('Your Current Location');
    }

    if (points.length >= 2) {
      map.fitBounds(L.latLngBounds(points), { padding: [26, 26] });
    } else if (points.length === 1) {
      map.setView(points[0], 12);
    } else {
      map.setView([22.9868, 87.855], 7); // West Bengal center
    }

    return () => {
      // Keep instance alive until unmount
    };
  }, [route, livePosition, userLocation, selectedStopId, extraBuses]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return (
    <div className="rounded-2xl overflow-hidden border border-cyan-400/25 bg-slate-950/70">
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-slate-950/80 border-b border-white/10">
        <div className="text-xs font-semibold text-cyan-300">
          {route.routeName} {route.totalDistanceKm > 0 ? `• ${route.totalDistanceKm} km` : ''}
        </div>
        {livePosition && <TrackingStatusBadge position={livePosition} />}
      </div>
      <div ref={containerRef} className={`w-full ${heightClass}`} />
      <div className="px-3 py-1.5 text-[10px] text-slate-400 bg-slate-950/90 flex items-center justify-between gap-2">
        <span>Map tiles: OpenStreetMap (compliant attribution). Road distance uses road-network data where available.</span>
        {livePosition?.nextStopEtaMinutes && (
          <span className="text-lime-400 font-semibold shrink-0">
            ETA {livePosition.nextStopName}: ~{livePosition.nextStopEtaMinutes} min
          </span>
        )}
      </div>
    </div>
  );
}
