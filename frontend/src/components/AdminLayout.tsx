import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, Navigate, Link, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  AlertTriangle,
  Users,
  LifeBuoy,
  MapPin,
  Building2,
  Settings,
  ShieldCheck,
  LogOut,
  ExternalLink,
  Menu,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../api/client';

const NAV = [
  { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Warnings & Alerts', to: '/admin/alerts', icon: AlertTriangle },
  { label: 'People & Reports', to: '/admin/people', icon: Users },
  { label: 'Volunteers & Tasks', to: '/admin/rescue', icon: LifeBuoy },
  { label: 'Safe Shelters', to: '/admin/shelters', icon: Building2 },
  { label: 'Safety Map', to: '/admin/map', icon: MapPin },
  { label: 'Settings & Data', to: '/admin/settings', icon: Settings },
];

export const AdminLayout: React.FC = () => {
  const { official, authLoading, logoutOfficial, notify } = useApp();
  const [districts, setDistricts] = useState<{ code: string; name: string }[]>([]);
  const [selectedDistrictCode, setSelectedDistrictCode] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .getDistricts('36')
      .then((res) => setDistricts(res.districts || []))
      .catch(() => {});
  }, []);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F7FA] text-sm font-semibold text-slate-500">
        Checking your officer login...
      </div>
    );
  }

  if (!official) {
    return <Navigate to="/login" replace />;
  }

  const handleLogout = async () => {
    await logoutOfficial();
    notify('info', 'You have signed out.');
    navigate('/');
  };

  return (
    <div className="min-h-screen flex bg-[#F4F7FA] text-[#0F172A]">
      <a href="#admin-main-content" className="skip-link">
        Skip to main content
      </a>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Clean, focused UX4G-style Command Sidebar (no demo/destructive buttons) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-60 bg-[#0F2942] text-white flex flex-col transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="leading-tight">
              <div className="font-extrabold text-base tracking-tight">SURAKSHA</div>
              <div className="text-[11px] text-slate-300">Officer Console</div>
            </div>
          </div>
          <button
            className="lg:hidden p-1 text-slate-300 hover:text-white"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Officer navigation">
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition ${
                    isActive
                      ? 'bg-white text-[#0F2942] shadow-sm'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="px-1">
            <div className="text-xs font-bold truncate text-white">{official.full_name}</div>
            <div className="text-[11px] text-emerald-300 truncate">{official.department}</div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-red-600/80 text-white text-xs font-bold transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 lg:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-700"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:block min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#0F2942] truncate">{official.designation}</span>
                <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-bold text-blue-800 whitespace-nowrap shrink-0">
                  {official.department}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">ID: {official.badge_id}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/"
              target="_blank"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
              title="Open the public citizen portal in a new tab"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Public Site</span>
            </Link>
            <label htmlFor="district-top-filter" className="sr-only">
              Filter by District
            </label>
            <select
              id="district-top-filter"
              value={selectedDistrictCode}
              onChange={(e) => setSelectedDistrictCode(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 max-w-[190px]"
            >
              <option value="">All Telangana Districts</option>
              {districts.map((d) => (
                <option key={d.code} value={d.code}>{d.name}</option>
              ))}
            </select>
          </div>
        </header>

        <main id="admin-main-content" className="flex-1 p-4 lg:p-6 max-w-6xl w-full mx-auto">
          <Outlet context={{ selectedDistrictCode, setSelectedDistrictCode }} />
        </main>
      </div>
    </div>
  );
};
