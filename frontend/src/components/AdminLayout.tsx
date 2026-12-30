import React, { useState } from 'react';
import { NavLink, Outlet, Navigate, Link, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  AlertTriangle,
  Users,
  LifeBuoy,
  MapPin,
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
  { label: 'Overview', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Alerts', to: '/admin/alerts', icon: AlertTriangle },
  { label: 'Responses & People', to: '/admin/people', icon: Users },
  { label: 'Rescue & Volunteers', to: '/admin/rescue', icon: LifeBuoy },
  { label: 'Live Map', to: '/admin/map', icon: MapPin },
];

const AREAS = ['All Areas', 'Coastal Delta Zone', 'Godavari Basin', 'Inland Plains'];

export const AdminLayout: React.FC = () => {
  const { official, authLoading, logoutOfficial, notify, triggerRefresh } = useApp();
  const [selectedArea, setSelectedArea] = useState('All Areas');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const navigate = useNavigate();

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FB] text-sm font-semibold text-slate-500">
        Checking official session...
      </div>
    );
  }

  if (!official) {
    return <Navigate to="/login" replace />;
  }

  const handleLogout = async () => {
    await logoutOfficial();
    notify('info', 'Signed out of Command Desk.');
    navigate('/');
  };

  const handleReset = async () => {
    if (!window.confirm('Restore demo households, alerts, and calls to baseline?')) return;
    setResetting(true);
    try {
      await api.resetDemo();
      notify('success', 'Demo data restored to baseline.');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message || 'Reset failed.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[#F6F8FB] text-[#0F172A]">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Minimal 5-Item Official Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-60 bg-[#0F2942] text-white flex flex-col transition-transform duration-200 ${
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
              <div className="text-[11px] text-slate-300">Command Desk</div>
            </div>
          </div>
          <button
            className="lg:hidden p-1 text-slate-300 hover:text-white"
            onClick={() => setMobileOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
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
            <ExternalLink className="w-3.5 h-3.5" /> Citizen View
          </Link>
          <button
            onClick={handleReset}
            disabled={resetting}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-white/15 text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/5 transition"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
            {resetting ? 'Resetting...' : 'Reset Demo Data'}
          </button>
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

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 lg:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-700"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:block">
              <div className="text-xs font-bold text-[#0F2942]">{official.designation}</div>
              <div className="text-[11px] text-slate-500">Badge: {official.badge_id}</div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <select
              value={selectedArea}
              onChange={(e) => setSelectedArea(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
              aria-label="Filter operating area"
            >
              {AREAS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-6xl w-full mx-auto">
          <Outlet context={{ selectedArea }} />
        </main>
      </div>
    </div>
  );
};
