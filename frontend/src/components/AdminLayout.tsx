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
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../api/client';

const NAV = [
  { label: 'Emergency Response Dashboard', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Warnings & Messages', to: '/admin/alerts', icon: AlertTriangle },
  { label: 'Families & Public Reports', to: '/admin/people', icon: Users },
  { label: 'Rescue Teams & Visits', to: '/admin/rescue', icon: LifeBuoy },
  { label: 'Safe Shelters & Aid Points', to: '/admin/shelters', icon: Building2 },
  { label: 'Map Showing Family Safety and Rescue Locations', to: '/admin/map', icon: MapPin },
  { label: 'Officers, Audit & Settings', to: '/admin/settings', icon: Settings },
];

export const AdminLayout: React.FC = () => {
  const { official, authLoading, logoutOfficial, notify, triggerRefresh } = useApp();
  const [districts, setDistricts] = useState<{ code: string; name: string }[]>([]);
  const [selectedDistrictCode, setSelectedDistrictCode] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .getDistricts('36')
      .then((res) => setDistricts(res.districts || []))
      .catch(() => {});
  }, []);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FB] text-sm font-semibold text-slate-500">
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

  const handleClearCases = async () => {
    if (
      !window.confirm(
        'Remove all families, public reports, warnings, calls, and visits? Officer logins and official Telangana locations will stay.'
      )
    )
      return;
    setResetting(true);
    try {
      await api.clearAllCases();
      notify('success', 'All remaining cases were removed.');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message || 'Could not clear cases.');
    } finally {
      setResetting(false);
    }
  };

  const handleReset = async () => {
    if (
      !window.confirm(
        'WARNING: This will ERASE all real reports and families you added and replace them with sample records. Continue?'
      )
    )
      return;
    setResetting(true);
    try {
      await api.resetSampleData();
      notify('success', 'Sample records loaded.');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message || 'Could not load sample records.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[#F6F8FB] text-[#0F172A]">
      <a href="#admin-main-content" className="skip-link">
        Skip to main content
      </a>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-[#0F2942] text-white flex flex-col transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="leading-tight">
              <div className="font-extrabold text-base tracking-tight">SURAKSHA</div>
              <div className="text-[11px] text-slate-300">Officer Dashboard</div>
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

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-start gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold leading-snug transition ${
                    isActive
                      ? 'bg-white text-[#0F2942] shadow-sm'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-2">
          <Link
            to="/"
            className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Family Home Screen
          </Link>
          {official.permissions?.can_clear_or_reset_cases && (
            <>
              <button
                onClick={handleClearCases}
                disabled={resetting}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-amber-300/40 text-xs font-semibold text-amber-200 hover:text-white hover:bg-amber-500/20 transition"
              >
                <X className="w-3.5 h-3.5" />
                Clear All Cases
              </button>
              <button
                onClick={handleReset}
                disabled={resetting}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-white/15 text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/5 transition"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
                {resetting ? 'Working...' : 'Load Sample Records'}
              </button>
            </>
          )}
          <div className="pt-2 border-t border-white/10 px-1">
            <div className="text-xs font-bold truncate">{official.full_name}</div>
            <div className="text-[11px] text-emerald-300 truncate">{official.department}</div>
            <button
              onClick={handleLogout}
              className="mt-2 w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-100 text-xs font-bold transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 lg:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-700"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:block">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#0F2942]">{official.designation}</span>
                <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-bold text-blue-800 whitespace-nowrap shrink-0">
                  {official.department}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">Official ID: {official.badge_id}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="district-top-filter" className="hidden md:inline text-xs font-semibold text-slate-500">
              District:
            </label>
            <select
              id="district-top-filter"
              value={selectedDistrictCode}
              onChange={(e) => setSelectedDistrictCode(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 max-w-[200px]"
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
