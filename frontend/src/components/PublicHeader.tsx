import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShieldCheck, Wifi, WifiOff, Lock, ArrowLeft } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Lang, UI_COPY } from '../lib/i18n';

export const PublicHeader: React.FC = () => {
  const { lang, setLang, online, pendingCount, official } = useApp();
  const location = useLocation();
  const t = UI_COPY[lang];
  const isHome = location.pathname === '/';

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80">
      <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {!isHome && (
            <Link
              to="/"
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
              aria-label="Back to home screen"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
          )}
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F2942] flex items-center justify-center text-white shrink-0">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="leading-tight truncate">
              <div className="font-extrabold text-base tracking-tight text-[#0F2942]">
                SURAKSHA
              </div>
              <div className="text-[11px] font-medium text-slate-500 hidden sm:block">
                {t.brandSub}
              </div>
            </div>
          </Link>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="flex items-center bg-slate-100 rounded-xl p-0.5 text-xs font-semibold"
            role="group"
            aria-label="Choose language"
          >
            {(
              [
                ['English', 'EN'],
                ['Telugu', 'తె'],
                ['Hindi', 'हि'],
              ] as [Lang, string][]
            ).map(([code, label]) => (
              <button
                key={code}
                onClick={() => setLang(code)}
                className={`px-2.5 py-1.5 rounded-lg transition ${
                  lang === code
                    ? 'bg-white text-[#0F2942] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Link
            to="/offline-help"
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition ${
              online
                ? pendingCount > 0
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span>
              {online
                ? pendingCount > 0
                  ? `${pendingCount} waiting to send`
                  : t.online
                : t.offline}
            </span>
          </Link>

          <Link
            to="/volunteer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-semibold hover:bg-emerald-100 transition whitespace-nowrap"
          >
            <span className="hidden sm:inline">Volunteer Portal</span>
            <span className="sm:hidden">Volunteer</span>
          </Link>

          <Link
            to={official ? '/admin' : '/login'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#193d5f] transition whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {official ? t.commandDeskBtn : 'Officer Login'}
            </span>
            <span className="sm:hidden">{official ? 'Admin' : 'Officer'}</span>
          </Link>
        </div>
      </div>
    </header>
  );
};
