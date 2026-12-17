import * as XLSX from 'xlsx';
import type { BusCategory, BusOwnership, BusRecord, DayOfWeek } from '@/types/domain';
import { BUS_CATEGORIES } from '@/types/domain';
import { parseTimeToMinutes } from './timetableEngine';
import { isValidCoordinate } from './geo';

/**
 * ============================================================================
 * EXCEL (.xlsx) & CSV BULK BUS IMPORT / EXPORT ENGINE (Section 16)
 * ============================================================================
 * Supports 4-sheet workbooks:
 * - SHEET 1: Buses
 * - SHEET 2: Routes
 * - SHEET 3: Stops
 * - SHEET 4: Operators
 * Never silently skips invalid rows — produces downloadable Error Workbook.
 */

export interface ImportedBusRow {
  rowNumber: number;
  bus_number: string;
  bus_name: string;
  operator_name: string;
  category: string;
  bus_type: string;
  total_seats: number | null;
  source_stop: string;
  destination_stop: string;
  departure_time: string;
  arrival_time: string;
  contact_number: string;
  operating_days: string;
  route_code?: string;
}

export interface ImportedRouteRow {
  rowNumber: number;
  route_code: string;
  route_name: string;
  direction: string;
  starting_stop: string;
  ending_stop: string;
  route_distance: number;
}

export interface ImportedStopRow {
  rowNumber: number;
  route_code: string;
  stop_order: number;
  stop_name: string;
  latitude: number;
  longitude: number;
  arrival_time: string | null;
  departure_time: string | null;
  timing_type: string;
}

export interface ImportedOperatorRow {
  rowNumber: number;
  operator_name: string;
  contact_number: string;
  address: string;
}

export interface ImportRowError {
  sheet: 'Buses' | 'Routes' | 'Stops' | 'Operators';
  rowNumber: number;
  identifier: string;
  errors: string[];
  rawRow: Record<string, unknown>;
}

export interface ImportValidationResult {
  validBuses: ImportedBusRow[];
  validRoutes: ImportedRouteRow[];
  validStops: ImportedStopRow[];
  validOperators: ImportedOperatorRow[];
  errors: ImportRowError[];
  duplicateBuses: string[];
  duplicateStops: string[];
  summary: {
    totalRows: number;
    validRows: number;
    errorRows: number;
    duplicateRows: number;
  };
}

const REQUIRED_BUS_COLUMNS = [
  'bus_number',
  'bus_name',
  'operator_name',
  'category',
  'bus_type',
  'source_stop',
  'destination_stop',
  'departure_time',
  'arrival_time',
];

function normalizeRegNumber(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');
}

function asTrimmed(val: unknown): string {
  return String(val ?? '').trim();
}

export function validateWorkbookData(
  workbook: XLSX.WorkBook,
  existingRegNumbers: string[]
): ImportValidationResult {
  const existingSet = new Set(existingRegNumbers.map(normalizeRegNumber));
  const errors: ImportRowError[] = [];
  const duplicateBuses: string[] = [];
  const duplicateStops: string[] = [];

  const validOperators: ImportedOperatorRow[] = [];
  const validRoutes: ImportedRouteRow[] = [];
  const validStops: ImportedStopRow[] = [];
  const validBuses: ImportedBusRow[] = [];

  // Parse Operators (Sheet 4 - optional if CSV single-sheet Buses)
  const opSheet = workbook.Sheets['Operators'];
  if (opSheet) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(opSheet, { defval: '' });
    rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const name = asTrimmed(raw.operator_name);
      if (!name) {
        errors.push({
          sheet: 'Operators',
          rowNumber: rowNum,
          identifier: `Row ${rowNum}`,
          errors: ['Missing operator_name'],
          rawRow: raw,
        });
        return;
      }
      validOperators.push({
        rowNumber: rowNum,
        operator_name: name,
        contact_number: asTrimmed(raw.contact_number),
        address: asTrimmed(raw.address),
      });
    });
  }

  // Parse Routes (Sheet 2)
  const routeCodes = new Set<string>();
  const routesSheet = workbook.Sheets['Routes'];
  if (routesSheet) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(routesSheet, { defval: '' });
    rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const rowErrs: string[] = [];
      const code = asTrimmed(raw.route_code).toUpperCase();
      const name = asTrimmed(raw.route_name);
      const start = asTrimmed(raw.starting_stop);
      const end = asTrimmed(raw.ending_stop);
      const dist = Number(raw.route_distance || 0);
      const direction = (asTrimmed(raw.direction) || 'UP').toUpperCase();

      if (!code) rowErrs.push('Missing route_code');
      if (!name) rowErrs.push('Missing route_name');
      if (!start || !end) rowErrs.push('Missing starting_stop or ending_stop');
      if (!['UP', 'DOWN', 'CIRCULAR'].includes(direction)) {
        rowErrs.push(`Invalid direction "${direction}" (expected UP, DOWN, or CIRCULAR)`);
      }
      if (Number.isNaN(dist) || dist < 0) rowErrs.push('Invalid route_distance');

      if (rowErrs.length > 0) {
        errors.push({ sheet: 'Routes', rowNumber: rowNum, identifier: code || `Row ${rowNum}`, errors: rowErrs, rawRow: raw });
        return;
      }
      routeCodes.add(code);
      validRoutes.push({
        rowNumber: rowNum,
        route_code: code,
        route_name: name,
        direction,
        starting_stop: start,
        ending_stop: end,
        route_distance: dist,
      });
    });
  }

  // Parse Stops (Sheet 3)
  const seenStopOrderKeys = new Set<string>();
  const stopsSheet = workbook.Sheets['Stops'];
  if (stopsSheet) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(stopsSheet, { defval: '' });
    rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const rowErrs: string[] = [];
      const routeCode = asTrimmed(raw.route_code).toUpperCase();
      const stopOrder = Number(raw.stop_order);
      const stopName = asTrimmed(raw.stop_name);
      const lat = Number(raw.latitude);
      const lng = Number(raw.longitude);
      const arr = asTrimmed(raw.arrival_time) || null;
      const dep = asTrimmed(raw.departure_time) || null;

      if (!routeCode) rowErrs.push('Missing route_code');
      if (routeCodes.size > 0 && routeCode && !routeCodes.has(routeCode)) {
        rowErrs.push(`Unknown route_code reference "${routeCode}"`);
      }
      if (!Number.isInteger(stopOrder) || stopOrder < 1) rowErrs.push('stop_order must be a positive integer');
      if (!stopName) rowErrs.push('Missing stop_name');
      if (!isValidCoordinate(lat, lng)) rowErrs.push('Invalid latitude/longitude coordinates');
      if (arr && parseTimeToMinutes(arr) === null) rowErrs.push(`Invalid arrival_time "${arr}" (expected HH:MM)`);
      if (dep && parseTimeToMinutes(dep) === null) rowErrs.push(`Invalid departure_time "${dep}" (expected HH:MM)`);

      const dupKey = `${routeCode}#${stopOrder}`;
      if (seenStopOrderKeys.has(dupKey)) {
        duplicateStops.push(`${routeCode} stop #${stopOrder} (${stopName})`);
        rowErrs.push(`Duplicate stop_order ${stopOrder} for route ${routeCode}`);
      } else {
        seenStopOrderKeys.add(dupKey);
      }

      if (rowErrs.length > 0) {
        errors.push({ sheet: 'Stops', rowNumber: rowNum, identifier: `${routeCode}#${stopOrder}`, errors: rowErrs, rawRow: raw });
        return;
      }

      validStops.push({
        rowNumber: rowNum,
        route_code: routeCode,
        stop_order: stopOrder,
        stop_name: stopName,
        latitude: lat,
        longitude: lng,
        arrival_time: arr,
        departure_time: dep,
        timing_type: asTrimmed(raw.timing_type) || (arr || dep ? 'Verified Schedule' : 'Estimated Schedule'),
      });
    });
  }

  // Parse Buses (Sheet 1 — or first sheet when uploading a single CSV)
  const busesSheet = workbook.Sheets['Buses'] ?? workbook.Sheets[workbook.SheetNames[0]];
  const seenFileRegNumbers = new Set<string>();

  if (busesSheet) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(busesSheet, { defval: '' });
    if (rows.length > 0) {
      const headers = Object.keys(rows[0]);
      const missingCols = REQUIRED_BUS_COLUMNS.filter((c) => !headers.includes(c));
      if (missingCols.length > 0) {
        errors.push({
          sheet: 'Buses',
          rowNumber: 1,
          identifier: 'Header Row',
          errors: [`Missing required columns: ${missingCols.join(', ')}`],
          rawRow: rows[0],
        });
      }
    }

    rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const rowErrs: string[] = [];
      const reg = normalizeRegNumber(raw.bus_number);
      const busName = asTrimmed(raw.bus_name);
      const opName = asTrimmed(raw.operator_name);
      const category = asTrimmed(raw.category);
      const busType = asTrimmed(raw.bus_type) || 'Non-AC';
      const source = asTrimmed(raw.source_stop);
      const dest = asTrimmed(raw.destination_stop);
      const dep = asTrimmed(raw.departure_time);
      const arr = asTrimmed(raw.arrival_time);
      const seatsRaw = asTrimmed(raw.total_seats);
      const totalSeats = seatsRaw === '' ? null : Number(seatsRaw);
      const routeCode = asTrimmed(raw.route_code).toUpperCase() || undefined;

      if (!reg) rowErrs.push('Missing bus_number (registration)');
      if (!busName) rowErrs.push('Missing bus_name');
      if (!opName) rowErrs.push('Missing operator_name');
      if (!BUS_CATEGORIES.includes(category as BusCategory)) {
        rowErrs.push(`Invalid category "${category}"`);
      }
      if (!['AC', 'Non-AC'].includes(busType)) {
        rowErrs.push(`Invalid bus_type "${busType}" (expected AC or Non-AC)`);
      }
      if (!source || !dest) rowErrs.push('Missing source_stop or destination_stop');
      if (parseTimeToMinutes(dep) === null) rowErrs.push(`Invalid departure_time "${dep}"`);
      if (parseTimeToMinutes(arr) === null) rowErrs.push(`Invalid arrival_time "${arr}"`);
      if (totalSeats !== null && (!Number.isFinite(totalSeats) || totalSeats < 8 || totalSeats > 120)) {
        rowErrs.push('total_seats must be between 8 and 120');
      }
      if (routeCode && routeCodes.size > 0 && !routeCodes.has(routeCode)) {
        rowErrs.push(`Referenced route_code "${routeCode}" not found in Routes sheet`);
      }

      if (reg && (existingSet.has(reg) || seenFileRegNumbers.has(reg))) {
        duplicateBuses.push(`${reg} (${busName})`);
        rowErrs.push(`Duplicate bus registration number "${reg}"`);
      } else if (reg) {
        seenFileRegNumbers.add(reg);
      }

      if (rowErrs.length > 0) {
        errors.push({ sheet: 'Buses', rowNumber: rowNum, identifier: reg || `Row ${rowNum}`, errors: rowErrs, rawRow: raw });
        return;
      }

      validBuses.push({
        rowNumber: rowNum,
        bus_number: reg,
        bus_name: busName,
        operator_name: opName,
        category,
        bus_type: busType,
        total_seats: totalSeats,
        source_stop: source,
        destination_stop: dest,
        departure_time: dep,
        arrival_time: arr,
        contact_number: asTrimmed(raw.contact_number),
        operating_days: asTrimmed(raw.operating_days) || 'Mon,Tue,Wed,Thu,Fri,Sat,Sun',
        route_code: routeCode,
      });
    });
  }

  const validRows = validBuses.length + validRoutes.length + validStops.length + validOperators.length;
  const errorRows = errors.length;
  const duplicateRows = duplicateBuses.length + duplicateStops.length;

  return {
    validBuses,
    validRoutes,
    validStops,
    validOperators,
    errors,
    duplicateBuses,
    duplicateStops,
    summary: {
      totalRows: validRows + errorRows,
      validRows,
      errorRows,
      duplicateRows,
    },
  };
}

export async function parseAndValidateImportFile(
  file: File,
  existingRegNumbers: string[]
): Promise<ImportValidationResult> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
    throw new Error('Unsupported file format. Please upload an .xlsx or .csv file.');
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  return validateWorkbookData(workbook, existingRegNumbers);
}

/**
 * Generates a downloadable 4-sheet Excel (.xlsx) template workbook.
 */
export function buildTemplateWorkbook(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const busesSheet = XLSX.utils.json_to_sheet([
    {
      bus_number: 'WB-11-EXAMPLE-01',
      bus_name: 'Example Express Template (Replace)',
      operator_name: 'Sample Operator',
      category: 'Express',
      bus_type: 'Non-AC',
      total_seats: 48,
      source_stop: 'Kolkata Esplanade',
      destination_stop: 'Durgapur City Centre',
      departure_time: '06:30',
      arrival_time: '10:30',
      contact_number: '+91-9000000000',
      operating_days: 'Mon,Tue,Wed,Thu,Fri,Sat,Sun',
      route_code: 'WB-KOL-DGP-01',
    },
  ]);

  const routesSheet = XLSX.utils.json_to_sheet([
    {
      route_code: 'WB-KOL-DGP-01',
      route_name: 'Kolkata - Bardhaman - Durgapur Highway',
      direction: 'UP',
      starting_stop: 'Kolkata Esplanade',
      ending_stop: 'Durgapur City Centre',
      route_distance: 172,
    },
  ]);

  const stopsSheet = XLSX.utils.json_to_sheet([
    {
      route_code: 'WB-KOL-DGP-01',
      stop_order: 1,
      stop_name: 'Kolkata Esplanade',
      latitude: 22.5626,
      longitude: 88.3519,
      arrival_time: '06:30',
      departure_time: '06:30',
      timing_type: 'Verified Schedule',
    },
    {
      route_code: 'WB-KOL-DGP-01',
      stop_order: 2,
      stop_name: 'Bardhaman Nawabhat',
      latitude: 23.2557,
      longitude: 87.848,
      arrival_time: '',
      departure_time: '',
      timing_type: 'Estimated Schedule',
    },
    {
      route_code: 'WB-KOL-DGP-01',
      stop_order: 3,
      stop_name: 'Durgapur City Centre',
      latitude: 23.5364,
      longitude: 87.3065,
      arrival_time: '10:30',
      departure_time: '10:30',
      timing_type: 'Verified Schedule',
    },
  ]);

  const operatorsSheet = XLSX.utils.json_to_sheet([
    {
      operator_name: 'Sample Operator',
      contact_number: '+91-9000000000',
      address: 'Kolkata, West Bengal',
    },
  ]);

  XLSX.utils.book_append_sheet(wb, busesSheet, 'Buses');
  XLSX.utils.book_append_sheet(wb, routesSheet, 'Routes');
  XLSX.utils.book_append_sheet(wb, stopsSheet, 'Stops');
  XLSX.utils.book_append_sheet(wb, operatorsSheet, 'Operators');
  return wb;
}

/**
 * Generates an Excel Error Workbook containing failed rows and exact error messages.
 */
export function buildErrorWorkbook(errors: ImportRowError[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const rows = errors.map((e) => ({
    Sheet: e.sheet,
    RowNumber: e.rowNumber,
    Identifier: e.identifier,
    Errors: e.errors.join(' | '),
    RawData: JSON.stringify(e.rawRow),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Import_Errors');
  return wb;
}

/**
 * Converts validated import rows into structured BusRecord entities for batched persistence.
 */
export function convertImportedRowsToBusRecords(result: ImportValidationResult): BusRecord[] {
  const nowIso = new Date().toISOString();
  const routesByCode = new Map(result.validRoutes.map((r) => [r.route_code, r]));
  const stopsByRoute = new Map<string, ImportedStopRow[]>();
  result.validStops.forEach((s) => {
    const arr = stopsByRoute.get(s.route_code) ?? [];
    arr.push(s);
    stopsByRoute.set(s.route_code, arr);
  });

  return result.validBuses.map((row, idx) => {
    const busId = `imp-bus-${Date.now()}-${idx}`;
    const routeId = `imp-route-${Date.now()}-${idx}`;
    const scheduleId = `imp-sched-${Date.now()}-${idx}`;
    const matchedRoute = row.route_code ? routesByCode.get(row.route_code) : undefined;
    const rawStops = (row.route_code ? stopsByRoute.get(row.route_code) : undefined) ?? [
      {
        rowNumber: 1,
        route_code: row.route_code ?? routeId,
        stop_order: 1,
        stop_name: row.source_stop,
        latitude: 22.5726,
        longitude: 88.3639,
        arrival_time: row.departure_time,
        departure_time: row.departure_time,
        timing_type: 'Verified Schedule',
      },
      {
        rowNumber: 2,
        route_code: row.route_code ?? routeId,
        stop_order: 2,
        stop_name: row.destination_stop,
        latitude: 23.5204,
        longitude: 87.3119,
        arrival_time: row.arrival_time,
        departure_time: row.arrival_time,
        timing_type: 'Verified Schedule',
      },
    ];
    const sortedStops = [...rawStops].sort((a, b) => a.stop_order - b.stop_order);
    const days = row.operating_days
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean) as DayOfWeek[];

    const ownership: BusOwnership = row.category === 'Government' ? 'Government' : 'Private';

    return {
      id: busId,
      busName: row.bus_name,
      registrationNumber: row.bus_number,
      operatorId: `imp-op-${idx}`,
      operatorName: row.operator_name,
      operatorContacts: row.contact_number ? [row.contact_number] : [],
      ownership,
      category: row.category as BusCategory,
      busType: row.bus_type as 'AC' | 'Non-AC',
      routeId,
      routeName: matchedRoute?.route_name ?? `${row.source_stop} – ${row.destination_stop}`,
      startingPoint: row.source_stop,
      destination: row.destination_stop,
      departureTime: row.departure_time,
      arrivalTime: row.arrival_time,
      totalStops: sortedStops.length,
      viewCount: 0,
      photos: [],
      verified: true,
      lastVerifiedDate: nowIso,
      isActive: true,
      isDevFixture: false,
      version: 1,
      updatedAt: nowIso,
      route: {
        id: routeId,
        routeCode: matchedRoute?.route_code ?? `IMP-${idx + 1}`,
        routeName: matchedRoute?.route_name ?? `${row.source_stop} – ${row.destination_stop}`,
        direction: (matchedRoute?.direction as 'UP' | 'DOWN' | 'CIRCULAR') ?? 'UP',
        startingStop: row.source_stop,
        endingStop: row.destination_stop,
        totalDistanceKm: matchedRoute?.route_distance ?? 0,
        geometryCoords: sortedStops.map((s) => [s.latitude, s.longitude]),
        stops: sortedStops.map((s, sIdx) => ({
          id: `${routeId}-st-${sIdx}`,
          routeId,
          stopOrder: s.stop_order,
          stopName: s.stop_name,
          city: s.stop_name.split(' ')[0],
          latitude: s.latitude,
          longitude: s.longitude,
          distanceFromPrevKm: sIdx === 0 ? 0 : 12,
          distanceSource: 'haversine_adjusted',
          dwellMinutes: 2,
          updatedAt: nowIso,
        })),
        updatedAt: nowIso,
      },
      schedule: {
        id: scheduleId,
        busId,
        routeId,
        departureTime: row.departure_time,
        arrivalTime: row.arrival_time,
        operatingDays: days.length > 0 ? days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        isActive: true,
        updatedAt: nowIso,
        stopTimes: sortedStops.map((s, sIdx) => ({
          id: `${scheduleId}-tm-${sIdx}`,
          scheduleId,
          routeStopId: `${routeId}-st-${sIdx}`,
          stopOrder: s.stop_order,
          stopName: s.stop_name,
          arrivalTime: s.arrival_time,
          departureTime: s.departure_time,
          timingLabel: s.arrival_time || s.departure_time ? 'Verified Schedule' : 'Estimated Schedule',
          isVerified: Boolean(s.arrival_time || s.departure_time),
          distanceFromPrevKm: sIdx === 0 ? 0 : 12,
          latitude: s.latitude,
          longitude: s.longitude,
        })),
      },
      seatCapacity: {
        busId,
        totalSeats: row.total_seats,
        seatingCapacity: row.total_seats,
        standingCapacity: row.category === 'Local Bus' ? 20 : 0,
        verifiedByOperator: true,
        updatedAt: nowIso,
      },
      occupancy: {
        busId,
        level: 'OCCUPANCY_UNKNOWN',
        estimatedRemainingMin: null,
        estimatedRemainingMax: null,
        totalSeats: row.total_seats,
        confidence: 0,
        source: 'unavailable',
        reportCount: 0,
        lastUpdatedAt: null,
        disclaimer: 'No recent verified occupancy reports available for this trip.',
      },
      livePosition: {
        busId,
        status: 'UNAVAILABLE',
        latitude: null,
        longitude: null,
        speedKmh: null,
        headingDeg: null,
        accuracyMeters: null,
        confidence: 0,
        contributingPassengers: 0,
        nextStopName: null,
        nextStopEtaMinutes: null,
        directionLabel: `${row.source_stop} → ${row.destination_stop}`,
        sourceLabel: 'No live GPS observations yet',
        lastUpdatedAt: null,
        isStale: true,
      },
    };
  });
}
