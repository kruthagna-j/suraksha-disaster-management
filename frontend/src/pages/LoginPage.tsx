import React, { useState } from 'react';
import { Link, useNavigate, Navigate } from 'react-router-dom';
import {
  ShieldCheck,
  Lock,
  ArrowLeft,
  CloudRain,
  LifeBuoy,
  Building2,
  Eye,
  EyeOff,
  ChevronDown,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

const TEST_ACCOUNTS = [
  {
    dept: 'District Disaster Officer (Full Access)',
    email: 'officer@suraksha.gov.in',
    pass: 'Admin@2026!',
    icon: Building2,
  },
  {
    dept: 'Weather Warning Department (IMD)',
    email: 'imd@suraksha.gov.in',
    pass: 'Imd@2026!',
    icon: CloudRain,
  },
  {
    dept: 'Rescue Team Coordinator (NDRF / SDRF)',
    email: 'rescue@suraksha.gov.in',
    pass: 'Rescue@2026!',
    icon: LifeBuoy,
  },
];

export const LoginPage: React.FC = () => {
  const { official, authLoading, loginOfficial, notify } = useApp();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showAccounts, setShowAccounts] = useState(true);

  if (!authLoading && official) {
    return <Navigate to="/admin" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await loginOfficial(email, password);
      notify('success', `Welcome, ${user.full_name} (${user.department}).`);
      navigate('/admin', { replace: true });
    } catch (err: any) {
      setError(err.message || 'Could not sign in. Please check your email and password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FA] flex flex-col lg:flex-row">
      <div className="lg:w-[42%] bg-[#0F2942] text-white p-6 lg:p-10 flex flex-col justify-between">
        <div>
          <Link to="/" className="inline-flex items-center gap-2 text-xs text-slate-300 hover:text-white mb-6">
            <ArrowLeft className="w-4 h-4" /> Back to Family Safety Home Screen
          </Link>

          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-emerald-400" />
            </div>
            <div>
              <div className="text-xl font-extrabold tracking-tight">SURAKSHA</div>
              <div className="text-xs text-slate-300">Government Officer Portal</div>
            </div>
          </div>

          <h1 className="text-xl lg:text-2xl font-extrabold leading-tight">
            Only for Authorized Government Officers
          </h1>
          <p className="text-xs sm:text-sm text-slate-200 mt-2 leading-relaxed max-w-md">
            For weather officers, district authorities, and rescue coordinators. Citizens can go back or call <strong>112</strong> / <strong>1077</strong>. Local volunteers can use the{' '}
            <Link to="/volunteer" className="text-emerald-300 underline font-bold">Volunteer Portal</Link>.
          </p>

          <div className="mt-6 space-y-2.5 max-w-md hidden sm:block">
            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white/10 border border-white/10">
              <CloudRain className="w-5 h-5 text-sky-300 shrink-0" />
              <div className="text-xs">
                <div className="font-bold">Weather Warning Department (IMD)</div>
                <div className="text-slate-200">Write and translate cyclone, flood, and heat warnings</div>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white/10 border border-white/10">
              <Building2 className="w-5 h-5 text-amber-300 shrink-0" />
              <div className="text-xs">
                <div className="font-bold">District Disaster Authority</div>
                <div className="text-slate-200">Review and send warnings, check family safety, and view reports</div>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white/10 border border-white/10">
              <LifeBuoy className="w-5 h-5 text-emerald-300 shrink-0" />
              <div className="text-xs">
                <div className="font-bold">Rescue Teams (NDRF / SDRF)</div>
                <div className="text-slate-200">Assign rescue teams to families and track visits on the map</div>
              </div>
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-300 mt-10">
          Passwords are protected safely on the server and logins expire automatically after 12 hours.
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md space-y-6">
          <div className="card-clean p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#0F2942] flex items-center justify-center">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-[#0F172A]">Officer Sign In</h2>
                <p className="text-xs text-slate-500">Enter your government department email and password</p>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Official Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@suraksha.gov.in"
                  autoComplete="email"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Type your password"
                    autoComplete="current-password"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-[#0F2942] hover:bg-[#193d5f] text-white text-sm font-bold transition disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign In to Emergency Response Dashboard'}
              </button>
            </form>
          </div>

          <div className="card-clean overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAccounts((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <span>Sample Officer Accounts (Click to Fill In)</span>
              <ChevronDown className={`w-4 h-4 transition ${showAccounts ? 'rotate-180' : ''}`} />
            </button>
            {showAccounts && (
              <div className="px-4 pb-4 space-y-2 border-t border-slate-100 pt-3">
                {TEST_ACCOUNTS.map((acc) => {
                  const Icon = acc.icon;
                  return (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => {
                        setEmail(acc.email);
                        setPassword(acc.pass);
                        setError('');
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 transition flex items-center gap-2.5"
                    >
                      <Icon className="w-4 h-4 text-[#0F2942] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#0F172A]">{acc.dept}</div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {acc.email} / {acc.pass}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
