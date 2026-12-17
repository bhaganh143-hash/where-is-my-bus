// Supabase Edge Function: POST /aggregate-live-tracking
// Validates passenger GPS observation, stores privately in location_reports,
// and computes anonymized weighted aggregate in public bus_live_positions.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface ObservationPayload {
  sessionId: string;
  tripId: string;
  busId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  speedMps?: number | null;
  headingDeg?: number | null;
  recordedAt: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Authentication required to share GPS.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const payload = (await req.json()) as ObservationPayload;

    // 1. Validate coordinates and freshness
    if (
      typeof payload.latitude !== 'number' ||
      typeof payload.longitude !== 'number' ||
      payload.latitude < -90 ||
      payload.latitude > 90 ||
      payload.longitude < -180 ||
      payload.longitude > 180 ||
      payload.accuracyMeters > 120
    ) {
      return new Response(JSON.stringify({ error: 'Rejected invalid or low-accuracy GPS point.' }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const recordedAgeMs = Date.now() - new Date(payload.recordedAt).getTime();
    if (Number.isNaN(recordedAgeMs) || recordedAgeMs > 5 * 60 * 1000 || recordedAgeMs < -60_000) {
      return new Response(JSON.stringify({ error: 'Rejected expired or future GPS timestamp.' }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Service role is ONLY used inside this server-side Edge Function, NEVER in client APK
    const serviceClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const { error: insertErr } = await serviceClient.from('location_reports').insert({
      session_id: payload.sessionId,
      trip_id: payload.tripId,
      bus_id: payload.busId,
      latitude: payload.latitude,
      longitude: payload.longitude,
      accuracy_meters: payload.accuracyMeters,
      speed_mps: payload.speedMps ?? null,
      heading_deg: payload.headingDeg ?? null,
      validation_status: 'accepted',
      recorded_at: payload.recordedAt,
    });

    if (insertErr) {
      return new Response(JSON.stringify({ error: insertErr.message }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fetch last 3 minutes of accepted observations for this trip to aggregate
    const cutoffIso = new Date(Date.now() - 3 * 60 * 1000).toISOString();
    const { data: recentObs } = await serviceClient
      .from('location_reports')
      .select('session_id, latitude, longitude, accuracy_meters, speed_mps, heading_deg, recorded_at')
      .eq('trip_id', payload.tripId)
      .eq('validation_status', 'accepted')
      .gte('recorded_at', cutoffIso)
      .order('recorded_at', { ascending: false })
      .limit(50);

    const observations = recentObs ?? [];
    if (observations.length === 0) {
      return new Response(JSON.stringify({ aggregated: false }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Keep latest observation per independent passenger session
    const latestBySession = new Map<string, (typeof observations)[number]>();
    for (const obs of observations) {
      if (!latestBySession.has(obs.session_id)) {
        latestBySession.set(obs.session_id, obs);
      }
    }

    let sumW = 0;
    let latSum = 0;
    let lngSum = 0;
    let speedSum = 0;
    let speedW = 0;

    for (const obs of latestBySession.values()) {
      const ageSec = Math.max(1, (Date.now() - new Date(obs.recorded_at).getTime()) / 1000);
      const freshnessW = Math.exp(-ageSec / 90);
      const accuracyW = 1 / Math.max(5, Number(obs.accuracy_meters));
      const w = freshnessW * accuracyW;
      sumW += w;
      latSum += Number(obs.latitude) * w;
      lngSum += Number(obs.longitude) * w;
      if (obs.speed_mps != null && Number(obs.speed_mps) >= 0 && Number(obs.speed_mps) <= 36) {
        speedSum += Number(obs.speed_mps) * 3.6 * w;
        speedW += w;
      }
    }

    const passengerCount = latestBySession.size;
    const confidence = Math.min(0.98, Number((0.45 + Math.min(passengerCount, 5) * 0.1).toFixed(2)));

    const aggregated = {
      bus_id: payload.busId,
      trip_id: payload.tripId,
      tracking_status: 'LIVE_GPS',
      latitude: Number((latSum / sumW).toFixed(6)),
      longitude: Number((lngSum / sumW).toFixed(6)),
      speed_kmh: speedW > 0 ? Number((speedSum / speedW).toFixed(1)) : null,
      heading_deg: payload.headingDeg ?? null,
      accuracy_meters: payload.accuracyMeters,
      confidence,
      contributing_passengers: passengerCount,
      source_label: `Aggregated from ${passengerCount} active passenger GPS session(s)`,
      last_updated_at: new Date().toISOString(),
    };

    await serviceClient.from('bus_live_positions').upsert(aggregated, { onConflict: 'bus_id' });

    return new Response(JSON.stringify({ aggregated: true, position: aggregated }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
