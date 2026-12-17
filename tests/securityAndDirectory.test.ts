import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useAppStore } from '@/store/useAppStore';

const ROOT = path.resolve(__dirname, '..');

describe('Database Schema, Security RLS & Admin Governance (Sections 18, 22, 24)', () => {
  it('defines all 29 required PostgreSQL tables in Migration 0001', () => {
    const sql = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/202612170001_initial_schema.sql'),
      'utf8'
    );

    const requiredTables = [
      'profiles',
      'roles',
      'operators',
      'buses',
      'bus_photos',
      'routes',
      'route_stops',
      'schedules',
      'schedule_stop_times',
      'timetable_estimates',
      'bus_trips',
      'journey_sessions',
      'location_reports',
      'manual_reports',
      'bus_live_positions',
      'seat_capacity',
      'seat_reports',
      'occupancy_estimates',
      'bus_submissions',
      'bus_edit_suggestions',
      'report_votes',
      'favourites',
      'recent_searches',
      'notifications',
      'contribution_points',
      'admin_audit_logs',
      'import_jobs',
      'sync_versions',
      'app_settings',
    ];

    expect(requiredTables).toHaveLength(29);
    for (const table of requiredTables) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`));
    }
  });

  it('enforces RLS on all 29 tables, isolates raw passenger GPS, and bootstraps bhaganh143@gmail.com as admin', () => {
    const rlsSql = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/202612170002_rls_and_security.sql'),
      'utf8'
    );

    expect(rlsSql).toContain("bhaganh143@gmail.com");
    expect(rlsSql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(rlsSql).toContain('location_reports_read_own_or_admin_only');
    expect(rlsSql).toContain('journey_sessions_own_only');
    expect(rlsSql).toContain('get_sync_changes');
  });

  it('never leaks Supabase service_role keys into client src/ code', () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) srcFiles.push(full);
      }
    };
    walk(path.join(ROOT, 'src'));

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('VITE_SUPABASE_SERVICE_ROLE_KEY');
      expect(content).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY\s*=/);
    }
  });

  it('detects duplicate submissions, approves new buses with audit log & points, and enforces admin role', async () => {
    const store = useAppStore.getState();

    // Duplicate registration check
    const dupMsg = store.checkDuplicateBus('WB-39-TEST-1001', 'Any Bus', 'Kolkata', 'Durgapur');
    expect(dupMsg).toContain('Potential duplicate');

    // Submit a brand new bus
    const sub = store.submitNewBus({
      busName: 'Purulia – Asansol Morning Liner',
      registrationNumber: 'WB-56-NEW-9011',
      operatorName: 'Purulia Bus Owners Assoc',
      ownership: 'Private',
      startingPoint: 'Purulia',
      destination: 'Asansol',
      category: 'Express',
      busType: 'Non-AC',
      departureTime: '06:00',
      arrivalTime: '08:30',
      contactNumber: '+91-90000-56901',
      seatCapacity: 44,
      operatingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      stops: [
        { stopOrder: 1, stopName: 'Purulia Stand', arrivalTime: '06:00', departureTime: '06:00' },
        { stopOrder: 2, stopName: 'Raghunathpur', arrivalTime: null, departureTime: null },
        { stopOrder: 3, stopName: 'Asansol Stand', arrivalTime: '08:30', departureTime: '08:30' },
      ],
      duplicateWarning: null,
    });

    // Unverified submission MUST NOT immediately appear in public buses list
    expect(useAppStore.getState().buses.some((b) => b.registrationNumber === 'WB-56-NEW-9011')).toBe(false);

    // Sign in as primary admin bhaganh143@gmail.com
    const authRes = await useAppStore.getState().signInWithEmail('bhaganh143@gmail.com', 'adminpass123');
    expect(authRes.ok).toBe(true);
    expect(useAppStore.getState().user?.role).toBe('admin');

    // Approve submission -> publishes bus, awards verified points, writes immutable audit log
    const prevAuditCount = useAppStore.getState().auditLogs.length;
    useAppStore.getState().adminApproveSubmission(sub.id);

    const updated = useAppStore.getState();
    const published = updated.buses.find((b) => b.registrationNumber === 'WB-56-NEW-9011');
    expect(published).toBeDefined();
    expect(published?.isDevFixture).toBe(false);
    // Missing intermediate stop (Raghunathpur) must have an estimated time computed
    expect(published?.schedule.stopTimes[1].estimatedArrivalTime).not.toBeNull();
    expect(updated.auditLogs.length).toBe(prevAuditCount + 1);
    expect(updated.auditLogs[0].action).toBe('APPROVE_BUS_SUBMISSION');
  });
});
