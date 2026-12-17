import { useState } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  Activity,
  AlertTriangle,
  Bus,
  Calculator,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Gauge,
  Lock,
  MapPin,
  ScrollText,
  Settings,
  Shield,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import {
  buildErrorWorkbook,
  buildTemplateWorkbook,
  convertImportedRowsToBusRecords,
  parseAndValidateImportFile,
  type ImportValidationResult,
} from '@/engines/excelImportEngine';
import { RouteLiveMap } from '@/components/RouteLiveMap';
import { PRIMARY_ADMIN_EMAIL } from '@/lib/supabase';

type AdminTab =
  | 'overview'
  | 'submissions'
  | 'buses'
  | 'import'
  | 'live_monitor'
  | 'quotas'
  | 'settings_audit';

export function AdminPortalPage() {
  const {
    user,
    buses,
    submissions,
    editSuggestions,
    manualReports,
    gpsObservations,
    activeGpsSession,
    auditLogs,
    quotaMetrics,
    appSettings,
    syncStatus,
    adminApproveSubmission,
    adminRejectSubmission,
    adminApproveEditSuggestion,
    adminRejectEditSuggestion,
    adminDeactivateBus,
    adminBulkImportBuses,
    adminUpdateSettings,
    adminSimulateQuotaPercent,
    recalculateBusTimetable,
  } = useAppStore();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [importFileName, setImportFileName] = useState<string>('');
  const [validationResult, setValidationResult] = useState<ImportValidationResult | null>(null);
  const [importStatusMsg, setImportStatusMsg] = useState<string | null>(null);
  const [importErrorMsg, setImportErrorMsg] = useState<string | null>(null);

  // Strict Role Guard — unauthorized/guest users cannot access admin controls
  if (!user || user.role !== 'admin') {
    return (
      <div className="max-w-lg mx-auto glass-panel rounded-3xl p-8 text-center space-y-4">
        <div className="mx-auto h-14 w-14 rounded-2xl bg-rose-500/15 border border-rose-400/40 flex items-center justify-center">
          <Lock className="h-7 w-7 text-rose-400" />
        </div>
        <h1 className="text-2xl font-black">Administrator Access Required</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          This portal is strictly protected by role verification and Supabase RLS. Sign in with the primary administrator account (<code>{PRIMARY_ADMIN_EMAIL}</code>) to manage buses, bulk Excel imports, approvals, and free-tier quotas.
        </p>
        <Link to="/auth" className="holo-button inline-block rounded-xl px-6 py-3 text-sm font-bold">
          Sign In as Administrator
        </Link>
      </div>
    );
  }

  const pendingSubmissions = submissions.filter((s) => s.status === 'pending_review' || s.status === 'submitted');
  const pendingEdits = editSuggestions.filter((e) => e.status === 'pending_review' || e.status === 'submitted');
  const trackedBuses = buses.filter((b) => b.livePosition.status !== 'UNAVAILABLE');
  const seatsCoveredCount = buses.filter((b) => b.seatCapacity.totalSeats !== null).length;
  const occupiedCoveragePct = buses.length > 0 ? Math.round((seatsCoveredCount / buses.length) * 100) : 0;

  const handleDownloadTemplate = () => {
    const wb = buildTemplateWorkbook();
    XLSX.writeFile(wb, 'where-is-my-bus-import-template.xlsx');
  };

  const handleDownloadErrorWorkbook = () => {
    if (!validationResult || validationResult.errors.length === 0) return;
    const wb = buildErrorWorkbook(validationResult.errors);
    XLSX.writeFile(wb, `import-errors-${Date.now()}.xlsx`);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportErrorMsg(null);
    setImportStatusMsg(null);
    setImportFileName(file.name);

    try {
      const existingRegs = buses.map((b) => b.registrationNumber);
      const parsed = await parseAndValidateImportFile(file, existingRegs);
      setValidationResult(parsed);
    } catch (err) {
      setValidationResult(null);
      setImportErrorMsg(err instanceof Error ? err.message : 'Failed to parse workbook.');
    }
  };

  const handleConfirmBatchImport = () => {
    if (!validationResult || validationResult.validBuses.length === 0) return;
    const newRecords = convertImportedRowsToBusRecords(validationResult);
    // Controlled batch import (chunks of 50 to avoid UI stalls & stay within free quotas)
    const batchSize = 50;
    for (let i = 0; i < newRecords.length; i += batchSize) {
      adminBulkImportBuses(newRecords.slice(i, i + batchSize), importFileName || 'bulk-upload.xlsx');
    }
    setImportStatusMsg(
      `Imported ${newRecords.length} valid bus(es) from ${importFileName}. ${validationResult.errors.length} invalid/duplicate row(s) were NOT silently skipped—download the Error Workbook to inspect & fix them.`
    );
    setValidationResult(null);
  };

  return (
    <div className="space-y-6">
      {/* Admin Banner */}
      <div className="glass-panel rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4 border border-violet-400/35">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-2xl holo-gradient flex items-center justify-center">
            <Shield className="h-6 w-6 text-lime-300" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black">Administrator Control Portal</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Signed in as <span className="text-cyan-300 font-semibold">{user.email}</span> • All actions are audited immutably
            </p>
          </div>
        </div>
        {appSettings.lowQuotaSaverActive && (
          <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3 py-2 text-xs font-bold text-rose-200 flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-rose-400" />
            Low-Quota Protection Active (Nonessential sync throttled; search preserved)
          </div>
        )}
      </div>

      {/* Admin Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {[
          { id: 'overview', label: 'Overview', icon: Activity },
          { id: 'submissions', label: `Approvals (${pendingSubmissions.length + pendingEdits.length})`, icon: CheckCircle2 },
          { id: 'buses', label: `Buses & Timetables (${buses.length})`, icon: Bus },
          { id: 'import', label: 'Excel / CSV Import', icon: FileSpreadsheet },
          { id: 'live_monitor', label: `Live Monitor (${trackedBuses.length})`, icon: MapPin },
          { id: 'quotas', label: 'Free-Tier Quotas', icon: Gauge },
          { id: 'settings_audit', label: 'Settings & Audit Logs', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as AdminTab)}
              className={`shrink-0 rounded-xl px-3.5 py-2.5 text-xs font-bold flex items-center gap-1.5 ${
                tab === item.id ? 'holo-button text-white' : 'glass-panel text-[var(--text-secondary)]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DASHBOARD KPI OVERVIEW */}
      {tab === 'overview' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {[
            { label: 'Total Buses', value: buses.length, accent: 'text-cyan-300' },
            { label: 'Total Routes', value: new Set(buses.map((b) => b.routeId)).size, accent: 'text-lime-300' },
            { label: 'Operators', value: new Set(buses.map((b) => b.operatorName)).size, accent: 'text-violet-300' },
            { label: 'Pending Bus Submissions', value: pendingSubmissions.length, accent: 'text-amber-300' },
            { label: 'Pending Corrections', value: pendingEdits.length, accent: 'text-orange-300' },
            { label: 'Active GPS Sessions', value: activeGpsSession ? 1 : 0, accent: 'text-emerald-300' },
            { label: 'Currently Tracked Buses', value: trackedBuses.length, accent: 'text-cyan-300' },
            { label: 'Manual Reports', value: manualReports.length, accent: 'text-blue-300' },
            { label: 'GPS Observations', value: gpsObservations.length, accent: 'text-lime-300' },
            { label: 'Seat Capacity Coverage', value: `${occupiedCoveragePct}%`, accent: 'text-emerald-300' },
            { label: 'Sync Data Version', value: `v${syncStatus.currentVersion}`, accent: 'text-violet-300' },
            { label: 'Audit Entries', value: auditLogs.length, accent: 'text-slate-200' },
          ].map((kpi) => (
            <div key={kpi.label} className="card-3d rounded-2xl p-4">
              <div className="text-[11px] text-[var(--text-secondary)]">{kpi.label}</div>
              <div className={`text-2xl font-black mt-1 ${kpi.accent}`}>{kpi.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: SUBMISSIONS & CORRECTIONS APPROVAL QUEUE */}
      {tab === 'submissions' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="glass-panel rounded-3xl p-5 space-y-3">
            <h2 className="font-extrabold text-base">New Bus Submissions ({submissions.length})</h2>
            {submissions.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">No submissions in queue.</p>
            ) : (
              submissions.map((sub) => (
                <div key={sub.id} className="rounded-2xl bg-slate-950/45 border border-white/10 p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">{sub.busName}</div>
                      <div className="text-[var(--text-secondary)]">
                        <span className="font-mono text-cyan-300">{sub.registrationNumber}</span> • {sub.operatorName}
                      </div>
                      <div className="text-[var(--text-secondary)]">
                        {sub.startingPoint} → {sub.destination} ({sub.departureTime} – {sub.arrivalTime}) • {sub.stops.length} stops
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Submitted by {sub.submittedByEmail}</div>
                    </div>
                    <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded-full bg-white/10">
                      {sub.status}
                    </span>
                  </div>

                  {sub.duplicateWarning && (
                    <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 p-2 text-amber-200">
                      {sub.duplicateWarning}
                    </div>
                  )}

                  {(sub.status === 'pending_review' || sub.status === 'submitted') && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => adminApproveSubmission(sub.id)}
                        className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white py-2 font-bold flex items-center justify-center gap-1"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve & Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => adminRejectSubmission(sub.id, 'Duplicate or unverifiable details')}
                        className="flex-1 rounded-xl bg-rose-600/25 border border-rose-400/40 text-rose-200 py-2 font-bold flex items-center justify-center gap-1"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>

          <section className="glass-panel rounded-3xl p-5 space-y-3">
            <h2 className="font-extrabold text-base">Suggested Corrections ({editSuggestions.length})</h2>
            {editSuggestions.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">No pending timetable or bus corrections.</p>
            ) : (
              editSuggestions.map((sug) => (
                <div key={sug.id} className="rounded-2xl bg-slate-950/45 border border-white/10 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm">{sug.busName}</span>
                    <span className="uppercase text-[10px] font-bold text-amber-300">{sug.status}</span>
                  </div>
                  <div>
                    Field: <strong className="text-cyan-300">{sug.field}</strong>
                  </div>
                  <div className="rounded-xl bg-slate-900/70 p-2 font-mono">
                    <span className="text-rose-300 line-through">{sug.previousValue}</span> →{' '}
                    <span className="text-lime-300 font-bold">{sug.proposedValue}</span>
                  </div>
                  {sug.reason && <p className="text-[var(--text-secondary)]">Reason: {sug.reason}</p>}
                  {sug.status === 'pending_review' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => adminApproveEditSuggestion(sug.id)}
                        className="flex-1 rounded-xl bg-emerald-600 text-white py-2 font-bold"
                      >
                        Approve & Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => adminRejectEditSuggestion(sug.id, 'Could not confirm change')}
                        className="flex-1 rounded-xl bg-rose-600/25 border border-rose-400/40 text-rose-200 py-2 font-bold"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {/* TAB 3: BUS & TIMETABLE MANAGEMENT */}
      {tab === 'buses' && (
        <section className="glass-panel rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-extrabold text-base">Master Bus & Timetable Registry</h2>
            <Link to="/submit-bus" className="holo-button rounded-xl px-4 py-2 text-xs font-bold">
              + Register Bus
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 pr-3">Bus & Reg No.</th>
                  <th className="py-2 pr-3">Route & Times</th>
                  <th className="py-2 pr-3">Seats</th>
                  <th className="py-2 pr-3">Origin</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {buses.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 pr-3">
                      <Link to={`/bus/${b.id}`} className="font-bold hover:text-cyan-300">
                        {b.busName}
                      </Link>
                      <div className="font-mono text-[11px] text-cyan-300">{b.registrationNumber}</div>
                    </td>
                    <td className="py-3 pr-3">
                      <div>{b.startingPoint} → {b.destination}</div>
                      <div className="text-[var(--text-secondary)]">
                        {b.departureTime} – {b.arrivalTime} ({b.totalStops} stops)
                      </div>
                    </td>
                    <td className="py-3 pr-3">{b.seatCapacity.totalSeats ?? 'Unset'}</td>
                    <td className="py-3 pr-3">
                      {b.isDevFixture ? (
                        <span className="rounded-full bg-amber-500/20 text-amber-300 px-2 py-0.5 text-[10px] font-bold">
                          DEV FIXTURE
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-500/20 text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                          LIVE DB
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => recalculateBusTimetable(b.id)}
                        title="Recalculate missing stop times"
                        className="rounded-lg bg-cyan-500/15 text-cyan-300 p-1.5 hover:bg-cyan-500/25"
                      >
                        <Calculator className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => adminDeactivateBus(b.id)}
                        title="Deactivate bus"
                        className="rounded-lg bg-rose-500/15 text-rose-300 p-1.5 hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: EXCEL (.xlsx) & CSV BULK IMPORT */}
      {tab === 'import' && (
        <section className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold">Excel (.xlsx) & CSV Bulk Bus Importer</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Supports 4-sheet workbooks (Buses, Routes, Stops, Operators) or single CSV files. Validates duplicates, time formats, coordinates, and route references—never silently skips invalid rows.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="rounded-xl bg-lime-400/15 border border-lime-400/40 text-lime-300 px-4 py-2.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="h-4 w-4" />
              Download 4-Sheet .xlsx Template
            </button>
          </div>

          <label className="block rounded-2xl border-2 border-dashed border-cyan-400/40 bg-slate-950/45 p-8 text-center cursor-pointer hover:border-cyan-400">
            <Upload className="h-8 w-8 text-cyan-400 mx-auto mb-2" />
            <div className="text-sm font-bold">Upload Excel (.xlsx) or CSV Workbook</div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">
              Click to choose a workbook — records are validated and previewed before committing
            </div>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" />
          </label>

          {importErrorMsg && (
            <div className="rounded-2xl bg-rose-500/15 border border-rose-400/45 p-4 text-xs text-rose-200">
              {importErrorMsg}
            </div>
          )}

          {importStatusMsg && (
            <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/45 p-4 text-xs text-emerald-200">
              {importStatusMsg}
            </div>
          )}

          {validationResult && (
            <div className="space-y-4 border-t border-white/10 pt-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl bg-slate-950/50 p-3">
                  <div className="text-[var(--text-secondary)]">Total Rows Parsed</div>
                  <div className="text-xl font-black">{validationResult.summary.totalRows}</div>
                </div>
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3">
                  <div className="text-emerald-300">Valid Rows Ready</div>
                  <div className="text-xl font-black text-emerald-300">{validationResult.summary.validRows}</div>
                </div>
                <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 p-3">
                  <div className="text-rose-300">Error Rows</div>
                  <div className="text-xl font-black text-rose-300">{validationResult.summary.errorRows}</div>
                </div>
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3">
                  <div className="text-amber-300">Duplicates Flagged</div>
                  <div className="text-xl font-black text-amber-300">{validationResult.summary.duplicateRows}</div>
                </div>
              </div>

              {validationResult.errors.length > 0 && (
                <div className="rounded-2xl bg-rose-500/10 border border-rose-400/35 p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-rose-200">
                      Validation Errors ({validationResult.errors.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleDownloadErrorWorkbook}
                      className="rounded-lg bg-rose-600 text-white px-3 py-1.5 font-bold flex items-center gap-1"
                    >
                      <Download className="h-3.5 w-3.5" /> Download Error Workbook (.xlsx)
                    </button>
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {validationResult.errors.map((err, i) => (
                      <div key={i} className="font-mono text-[11px] text-rose-200">
                        [{err.sheet} Row {err.rowNumber}] {err.identifier}: {err.errors.join('; ')}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {validationResult.validBuses.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold">Preview Valid Buses ({validationResult.validBuses.length})</h3>
                  <div className="overflow-x-auto max-h-52">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/10 text-[var(--text-secondary)]">
                        <tr>
                          <th className="py-1.5 pr-3">Reg No.</th>
                          <th className="py-1.5 pr-3">Bus Name</th>
                          <th className="py-1.5 pr-3">Route</th>
                          <th className="py-1.5 pr-3">Times</th>
                          <th className="py-1.5">Category</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {validationResult.validBuses.slice(0, 20).map((r) => (
                          <tr key={r.bus_number}>
                            <td className="py-1.5 pr-3 font-mono text-cyan-300">{r.bus_number}</td>
                            <td className="py-1.5 pr-3 font-semibold">{r.bus_name}</td>
                            <td className="py-1.5 pr-3">{r.source_stop} → {r.destination_stop}</td>
                            <td className="py-1.5 pr-3">{r.departure_time}–{r.arrival_time}</td>
                            <td className="py-1.5">{r.category} ({r.bus_type})</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    type="button"
                    onClick={handleConfirmBatchImport}
                    className="holo-button rounded-xl px-6 py-3 text-sm font-black"
                  >
                    Confirm Controlled Batch Import ({validationResult.validBuses.length} Buses)
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 5: LIVE MONITORING MAP */}
      {tab === 'live_monitor' && buses[0] && (
        <section className="space-y-4">
          <RouteLiveMap
            route={buses[0].route}
            livePosition={buses[0].livePosition}
            extraBuses={trackedBuses.slice(1).map((b) => ({
              id: b.id,
              busName: b.busName,
              position: b.livePosition,
            }))}
            heightClass="h-96"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {buses.map((b) => (
              <div key={b.id} className="glass-panel rounded-2xl p-4 text-xs flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm">{b.busName}</div>
                  <div className="text-[var(--text-secondary)]">{b.livePosition.sourceLabel}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-cyan-300">{b.livePosition.status}</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Conf: {Math.round(b.livePosition.confidence * 100)}% • {b.livePosition.contributingPassengers} pax
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 6: FREE-FIRST QUOTA & 3-YEAR COST GUARDRAIL DASHBOARD */}
      {tab === 'quotas' && (
        <section className="glass-panel rounded-3xl p-5 space-y-4">
          <div>
            <h2 className="text-lg font-extrabold">Free-First Infrastructure Quota Monitor (50% / 75% / 90%)</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Designed to operate within free quotas for up to 3 years when usage stays within provider limits (never silently upgrades to paid tiers). Drag any simulation slider to verify automatic degradation at ≥{appSettings.quotaDegradeThresholdPct}%.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {quotaMetrics.map((m) => {
              const barColor =
                m.status === 'critical_90'
                  ? 'bg-rose-500'
                  : m.status === 'warn_75'
                    ? 'bg-orange-400'
                    : m.status === 'warn_50'
                      ? 'bg-amber-400'
                      : 'bg-lime-400';
              return (
                <div key={m.id} className="rounded-2xl bg-slate-950/45 border border-white/10 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">{m.provider}: {m.label}</span>
                    <span className="font-mono font-bold text-cyan-300">{m.percentUsed.toFixed(1)}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                    <div className={`h-full ${barColor}`} style={{ width: `${Math.min(100, m.percentUsed)}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>{m.used} / {m.limit} {m.unit}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(m.percentUsed)}
                      onChange={(e) => adminSimulateQuotaPercent(m.id, Number(e.target.value))}
                      aria-label={`Simulate ${m.label} quota`}
                      className="w-24 accent-cyan-400"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 7: ADMIN SETTINGS & AUDIT LOGS */}
      {tab === 'settings_audit' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="glass-panel rounded-3xl p-5 space-y-3 text-xs">
            <h2 className="text-base font-extrabold">Platform Thresholds & Sync Rules</h2>
            <label className="flex items-center justify-between gap-3">
              <span>GPS Tracking Interval (seconds)</span>
              <input
                type="number"
                value={appSettings.trackingIntervalSeconds}
                onChange={(e) => adminUpdateSettings({ trackingIntervalSeconds: Number(e.target.value) })}
                className="w-24 rounded-lg bg-slate-950/70 border border-white/15 px-2.5 py-1.5"
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>Max GPS Accuracy Threshold (meters)</span>
              <input
                type="number"
                value={appSettings.maxGpsAccuracyMeters}
                onChange={(e) => adminUpdateSettings({ maxGpsAccuracyMeters: Number(e.target.value) })}
                className="w-24 rounded-lg bg-slate-950/70 border border-white/15 px-2.5 py-1.5"
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>Seat Report Expiry (minutes)</span>
              <input
                type="number"
                value={appSettings.seatReportExpiryMinutes}
                onChange={(e) => adminUpdateSettings({ seatReportExpiryMinutes: Number(e.target.value) })}
                className="w-24 rounded-lg bg-slate-950/70 border border-white/15 px-2.5 py-1.5"
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>Timetable Engine Base Speed (km/h)</span>
              <input
                type="number"
                value={appSettings.defaultAvgSpeedKmh}
                onChange={(e) => adminUpdateSettings({ defaultAvgSpeedKmh: Number(e.target.value) })}
                className="w-24 rounded-lg bg-slate-950/70 border border-white/15 px-2.5 py-1.5"
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>Raw GPS Retention Window (days)</span>
              <input
                type="number"
                value={appSettings.rawLocationRetentionDays}
                onChange={(e) => adminUpdateSettings({ rawLocationRetentionDays: Number(e.target.value) })}
                className="w-24 rounded-lg bg-slate-950/70 border border-white/15 px-2.5 py-1.5"
              />
            </label>
          </section>

          <section className="glass-panel rounded-3xl p-5 space-y-3">
            <h2 className="text-base font-extrabold flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-cyan-400" />
              Immutable Admin Audit Logs ({auditLogs.length})
            </h2>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1 text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="rounded-xl bg-slate-950/45 border border-white/10 p-3 space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-lime-300">{log.action}</span>
                    <span className="text-[10px] text-[var(--text-secondary)]">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-[var(--text-secondary)]">{log.details}</div>
                  <div className="text-[10px] text-cyan-300/80">
                    Admin: {log.adminEmail} • Entity: {log.entityType}/{log.entityId}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
