import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Plus, Trash2, Upload } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { BUS_CATEGORIES, type BusAcType, type BusCategory, type BusOwnership, type DayOfWeek } from '@/types/domain';

const ALL_DAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface DraftStop {
  stopName: string;
  arrivalTime: string;
  departureTime: string;
}

export function SubmitBusPage() {
  const navigate = useNavigate();
  const { checkDuplicateBus, submitNewBus } = useAppStore();

  const [busName, setBusName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [operatorName, setOperatorName] = useState('');
  const [ownership, setOwnership] = useState<BusOwnership>('Private');
  const [startingPoint, setStartingPoint] = useState('');
  const [destination, setDestination] = useState('');
  const [category, setCategory] = useState<BusCategory>('Express');
  const [busType, setBusType] = useState<BusAcType>('Non-AC');
  const [departureTime, setDepartureTime] = useState('06:30');
  const [arrivalTime, setArrivalTime] = useState('10:00');
  const [contactNumber, setContactNumber] = useState('');
  const [seatCapacity, setSeatCapacity] = useState('');
  const [operatingDays, setOperatingDays] = useState<DayOfWeek[]>(ALL_DAYS);
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [stops, setStops] = useState<DraftStop[]>([
    { stopName: '', arrivalTime: '', departureTime: '' },
  ]);

  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const duplicateWarning =
    registrationNumber.trim().length >= 5 || (busName.trim() && startingPoint.trim() && destination.trim())
      ? checkDuplicateBus(registrationNumber, busName, startingPoint, destination)
      : null;

  const toggleDay = (day: DayOfWeek) => {
    setOperatingDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a valid image file (JPG, PNG, WebP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Photo must be under 5 MB. It will be compressed automatically before saving.');
      return;
    }

    // Client-side resize & JPEG compression to conserve free Supabase Storage quota
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 960;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setPhotoDataUrl(canvas.toDataURL('image/jpeg', 0.72));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!busName.trim() || !registrationNumber.trim() || !operatorName.trim() || !startingPoint.trim() || !destination.trim()) {
      setErrorMsg('Please fill in all required bus identity and route fields.');
      return;
    }

    const assembledStops = [
      {
        stopOrder: 1,
        stopName: startingPoint.trim(),
        arrivalTime: departureTime,
        departureTime: departureTime,
      },
      ...stops
        .filter((s) => s.stopName.trim().length > 0)
        .map((s, idx) => ({
          stopOrder: idx + 2,
          stopName: s.stopName.trim(),
          arrivalTime: s.arrivalTime.trim() || null,
          departureTime: s.departureTime.trim() || null,
        })),
      {
        stopOrder: stops.filter((s) => s.stopName.trim().length > 0).length + 2,
        stopName: destination.trim(),
        arrivalTime: arrivalTime,
        departureTime: arrivalTime,
      },
    ];

    const created = submitNewBus({
      busName: busName.trim(),
      registrationNumber: registrationNumber.trim().toUpperCase(),
      operatorName: operatorName.trim(),
      ownership,
      startingPoint: startingPoint.trim(),
      destination: destination.trim(),
      category,
      busType,
      departureTime,
      arrivalTime,
      contactNumber: contactNumber.trim(),
      seatCapacity: seatCapacity ? Number(seatCapacity) : null,
      operatingDays: operatingDays.length > 0 ? operatingDays : ALL_DAYS,
      photoUrl: photoDataUrl,
      additionalInfo: additionalInfo.trim() || undefined,
      stops: assembledStops,
      duplicateWarning,
    });

    setSubmittedId(created.id);
  };

  if (submittedId) {
    return (
      <div className="glass-panel rounded-3xl p-8 max-w-lg mx-auto text-center space-y-4">
        <CheckCircle2 className="h-14 w-14 text-lime-400 mx-auto" />
        <h1 className="text-2xl font-black">Bus Submitted for Admin Verification!</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Submission ID: <span className="font-mono text-cyan-300">{submittedId}</span>. Unverified submissions are never published directly; once an administrator approves it, you earn <strong>+50 Community Contribution Points</strong> and missing intermediate stop timings will be calculated automatically.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/my-submissions')}
            className="holo-button rounded-xl px-5 py-2.5 text-sm font-bold"
          >
            Track Submission Status
          </button>
          <button
            type="button"
            onClick={() => {
              setSubmittedId(null);
              setBusName('');
              setRegistrationNumber('');
            }}
            className="glass-panel rounded-xl px-5 py-2.5 text-sm font-bold"
          >
            Add Another Bus
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-black">Add a New Bus</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Help expand West Bengal's offline bus directory! Leave unknown intermediate stop times blank—our timetable engine estimates them after admin verification.
        </p>
      </div>

      {duplicateWarning && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/50 p-4 flex items-start gap-3 text-xs text-amber-200">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <div className="font-bold">Duplicate Check Warning</div>
            <p className="mt-0.5">{duplicateWarning}</p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/50 p-3.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1">
            <span className="font-semibold">Bus Name *</span>
            <input
              required
              value={busName}
              onChange={(e) => setBusName(e.target.value)}
              placeholder="e.g., Tarapith Morning Express"
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Registration Number *</span>
            <input
              required
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              placeholder="e.g., WB-54-A-4821"
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm font-mono uppercase"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Operator / Syndicate Name *</span>
            <input
              required
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              placeholder="e.g., SBSTC / Private Operator"
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Ownership</span>
            <select
              value={ownership}
              onChange={(e) => setOwnership(e.target.value as BusOwnership)}
              className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5 text-sm"
            >
              <option value="Private">Private</option>
              <option value="Government">Government</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Starting Point *</span>
            <input
              required
              value={startingPoint}
              onChange={(e) => setStartingPoint(e.target.value)}
              placeholder="e.g., Kolkata Esplanade"
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Destination *</span>
            <input
              required
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="e.g., Rampurhat"
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Bus Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as BusCategory)}
              className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5 text-sm"
            >
              {BUS_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Bus Type (AC / Non-AC)</span>
            <select
              value={busType}
              onChange={(e) => setBusType(e.target.value as BusAcType)}
              className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2.5 text-sm"
            >
              <option value="Non-AC">Non-AC</option>
              <option value="AC">AC</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Departure Time *</span>
            <input
              required
              type="time"
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Arrival Time *</span>
            <input
              required
              type="time"
              value={arrivalTime}
              onChange={(e) => setArrivalTime(e.target.value)}
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Operator Contact Number</span>
            <input
              value={contactNumber}
              onChange={(e) => setContactNumber(e.target.value)}
              placeholder="+91-XXXXXXXXXX"
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">Total Seat Capacity (optional)</span>
            <input
              type="number"
              min={8}
              max={120}
              value={seatCapacity}
              onChange={(e) => setSeatCapacity(e.target.value)}
              placeholder="e.g., 45"
              className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2.5 text-sm"
            />
          </label>
        </div>

        {/* Operating Days */}
        <div className="space-y-2">
          <div className="text-xs font-semibold">Operating Days</div>
          <div className="flex flex-wrap gap-2">
            {ALL_DAYS.map((day) => {
              const active = operatingDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleDay(day)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold border ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'border-white/10 text-[var(--text-secondary)]'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Intermediate Stops Builder */}
        <div className="space-y-3 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold">Intermediate Stops (Leave unknown times blank)</h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Origin and destination are included automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStops([...stops, { stopName: '', arrivalTime: '', departureTime: '' }])}
              className="rounded-xl bg-cyan-500/15 border border-cyan-400/40 px-3 py-1.5 text-xs font-bold text-cyan-300 flex items-center gap-1"
            >
              <Plus className="h-3.5 w-3.5" /> Add Stop
            </button>
          </div>

          <div className="space-y-2">
            {stops.map((stop, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1fr_110px_110px_auto] gap-2 items-center">
                <input
                  value={stop.stopName}
                  onChange={(e) =>
                    setStops(stops.map((s, i) => (i === idx ? { ...s, stopName: e.target.value } : s)))
                  }
                  placeholder={`Intermediate Stop #${idx + 1} (e.g., Bardhaman)`}
                  className="rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2 text-xs"
                />
                <input
                  type="time"
                  value={stop.arrivalTime}
                  onChange={(e) =>
                    setStops(stops.map((s, i) => (i === idx ? { ...s, arrivalTime: e.target.value } : s)))
                  }
                  title="Arrival time (optional)"
                  className="rounded-xl bg-slate-950/60 border border-white/15 px-2.5 py-2 text-xs"
                />
                <input
                  type="time"
                  value={stop.departureTime}
                  onChange={(e) =>
                    setStops(stops.map((s, i) => (i === idx ? { ...s, departureTime: e.target.value } : s)))
                  }
                  title="Departure time (optional)"
                  className="rounded-xl bg-slate-950/60 border border-white/15 px-2.5 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setStops(stops.filter((_, i) => i !== idx))}
                  aria-label="Remove stop"
                  className="h-9 w-9 rounded-xl bg-rose-500/15 text-rose-300 flex items-center justify-center"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Bus Photo (Auto-compressed client-side) */}
        <div className="space-y-2 border-t border-white/10 pt-4">
          <div className="text-xs font-semibold">Bus Photograph (Auto-resized & compressed for free storage)</div>
          <label className="flex items-center gap-3 rounded-2xl border border-dashed border-cyan-400/40 bg-slate-950/40 p-4 cursor-pointer hover:border-cyan-400">
            <Upload className="h-5 w-5 text-cyan-400" />
            <span className="text-xs text-[var(--text-secondary)]">
              {photoDataUrl ? 'Photo compressed & attached — click to replace' : 'Upload bus photo (JPG / PNG / WebP)'}
            </span>
            <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
          </label>
          {photoDataUrl && (
            <img src={photoDataUrl} alt="Compressed preview" className="h-32 rounded-xl object-cover border border-white/10" />
          )}
        </div>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold">Additional Information</span>
          <textarea
            rows={2}
            value={additionalInfo}
            onChange={(e) => setAdditionalInfo(e.target.value)}
            placeholder="Fare notes, depot stand bay number, seasonal variations..."
            className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3 py-2"
          />
        </label>

        <button type="submit" className="w-full holo-button rounded-2xl py-3.5 text-sm font-black">
          Submit Bus for Admin Approval
        </button>
      </form>
    </div>
  );
}
