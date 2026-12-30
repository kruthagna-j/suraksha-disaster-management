import React, { useState } from 'react';
import { Link, useNavigate, Navigate } from 'react-router-dom';
import { ShieldCheck, Lock, ArrowLeft, CloudRain, LifeBuoy, Building2, Eye, EyeOff, ChevronDown } from 'lucide-react';
import { useApp } from '../context/AppContext';

const DEMO_ACCOUNTS = [
  {
    dept: 'District Authority (Full Control)',
    email: 'officer@suraksha.gov.in',
    pass: 'Admin@2026!',
    icon: Building2,
  },
  {
    dept: 'IMD / Weather Warning Dept.',
    email: 'imd@suraksha.gov.in',
    pass: 'Imd@2026!',
    icon: CloudRain,
  },
  {
    dept: 'Rescue / NDRF-SDRF Dept.',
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
  const [showDemo, setShowDemo] = useState(true);

  if (!authLoading && official) {
    return <Navigate to="/admin" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await loginOfficial(email, password);
      notify('success', `Signed in as ${user.full_name} (${user.department})`);
      navigate('/admin', { replace: true });
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col lg:flex-row">
      {/* Left Dignified Civic Panel */}
      <div className="lg:w-[44%] bg-[#0F2942] text-white p-8 lg:p-12 flex flex-col justify-between">
        <div>
          <Link to="/" className="inline-flex items-center gap-2 text-xs text-slate-300 hover:text-white mb-10">
            <ArrowLeft className="w-4 h-4" /> Back to Citizen Safety Portal
          </Link>

          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center">
              <ShieldCheck className="w-7 h-7 text-emerald-400" />
            </div>
            <div>
              <div className="text-2xl font-extrabold tracking-tight">SURAKSHA</div>
              <div className="text-xs text-slate-300">Official Disaster Command Portal</div>
            </div>
          </div>

          <h1 className="text-2xl lg:text-3xl font-extrabold leading-tight">
            Authorized Official Access Only
          </h1>
          <p className="text-sm text-slate-300 mt-3 leading-relaxed max-w-md">
            This portal is strictly for government officials, meteorological officers, and rescue coordinators. Citizens and villagers do <strong>not</strong> need to log in — they can use the public portal or dial <strong>112 / 1077</strong>.
          </p>

          <div className="mt-8 space-y-3 max-w-md">
            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white/10 border border-white/10">
              <CloudRain className="w-5 h-5 text-sky-300 shrink-0" />
              <div className="text-xs">
                <div className="font-bold">IMD &amp; Weather Departments</div>
                <div className="text-slate-300">Draft, translate &amp; issue official cyclone/flood warnings</div>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white/10 border border-white/10">
              <Building2 className="w-5 h-5 text-amber-300 shrink-0" />
              <div className="text-xs">
                <div className="font-bold">District Disaster Authority</div>
                <div className="text-slate-300">Approve alerts, monitor households, calls &amp; offline relays</div>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white/10 border border-white/10">
              <LifeBuoy className="w-5 h-5 text-emerald-300 shrink-0" />
              <div className="text-xs">
                <div className="font-bold">Rescue Teams (NDRF / SDRF)</div>
                <div className="text-slate-300">Dispatch volunteers, view live map &amp; confirm safety visits</div>
              </div>
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-400 mt-10">
          Secured with server-side salted scrypt password hashing &amp; expiring session tokens.
        </div>
      </div>

      {/* Right Login Form */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md space-y-6">
          <div className="card-clean p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#0F2942] flex items-center justify-center">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-[#0F172A]">Official Sign In</h2>
                <p className="text-xs text-slate-500">Enter your government department credentials</p>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Official Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@suraksha.gov.in"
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
                    placeholder="Enter password"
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
                {submitting ? 'Signing in...' : 'Sign In to Command Desk'}
              </button>
            </form>
          </div>

          {/* Subtle Prototype Credentials Selector */}
          <div className="card-clean overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDemo((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <span>Test Department Accounts (Click to Autofill)</span>
              <ChevronDown className={`w-4 h-4 transition ${showDemo ? 'rotate-180' : ''}`} />
            </button>
            {showDemo && (
              <div className="px-4 pb-4 space-y-2 border-t border-slate-100 pt-3">
                {DEMO_ACCOUNTS.map((acc) => {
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
