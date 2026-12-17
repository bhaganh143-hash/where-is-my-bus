import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield, UserCheck, KeyRound, Mail, ArrowRight } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { getSupabaseClient, isSupabaseConfigured, PRIMARY_ADMIN_EMAIL } from '@/lib/supabase';

export function AuthPage() {
  const navigate = useNavigate();
  const { signInWithEmail, registerWithEmail } = useAppStore();

  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(PRIMARY_ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);

    if (mode === 'reset') {
      const supabase = getSupabaseClient();
      if (supabase) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
        setLoading(false);
        if (error) setErrorMsg(error.message);
        else setStatusMsg(`Password reset email sent to ${email.trim()}.`);
      } else {
        setLoading(false);
        setStatusMsg(
          `Supabase Auth is not connected yet. Once VITE_SUPABASE_URL is configured, reset links will be dispatched to ${email.trim()}.`
        );
      }
      return;
    }

    const res =
      mode === 'login'
        ? await signInWithEmail(email, password)
        : await registerWithEmail(fullName, email, password);

    setLoading(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Authentication failed.');
      return;
    }
    navigate(email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase() ? '/admin' : '/profile');
  };

  return (
    <div className="max-w-md mx-auto space-y-5 py-4">
      <div className="glass-panel rounded-3xl p-6 space-y-5">
        <div className="text-center space-y-2">
          <img src="/bus-icon.svg" alt="WHERE IS MY BUS?" className="h-14 w-14 mx-auto rounded-2xl" />
          <h1 className="text-2xl font-black">
            {mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create Account' : 'Reset Password'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Browsing buses works without login. Sign in to submit new buses, earn contribution points, sync favourites, or access the Admin Portal.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-950/50 border border-white/10 text-xs font-bold">
          {(['login', 'register', 'reset'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setErrorMsg(null);
                setStatusMsg(null);
              }}
              className={`py-2 rounded-xl capitalize ${
                mode === m ? 'holo-button text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3 text-xs text-emerald-200">
            {statusMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {mode === 'register' && (
            <label className="block space-y-1">
              <span className="font-semibold">Full Name</span>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="w-full rounded-xl bg-slate-950/60 border border-white/15 px-3.5 py-2.5 text-sm"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="font-semibold">Email Address</span>
            <div className="relative">
              <Mail className="h-4 w-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl bg-slate-950/60 border border-white/15 pl-9 pr-3.5 py-2.5 text-sm"
              />
            </div>
          </label>

          {mode !== 'reset' && (
            <label className="block space-y-1">
              <span className="font-semibold">Password</span>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-violet-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  required
                  type="password"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-xl bg-slate-950/60 border border-white/15 pl-9 pr-3.5 py-2.5 text-sm"
                />
              </div>
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full holo-button rounded-xl py-3 text-sm font-black flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <UserCheck className="h-4 w-4" />
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Register Account'
                  : 'Send Reset Link'}
          </button>
        </form>

        <div className="rounded-2xl bg-violet-500/10 border border-violet-400/30 p-3.5 text-[11px] text-violet-200 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-violet-300" />
            Primary Administrator Account
          </div>
          <p>
            <code>{PRIMARY_ADMIN_EMAIL}</code> is automatically provisioned with Administrator privileges in Supabase Auth & RLS.
            {!isSupabaseConfigured() && ' (Currently running in local offline dev mode — any 6+ char password unlocks local testing.)'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="w-full rounded-xl glass-panel py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 text-cyan-300"
        >
          Continue Browsing as Guest <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
