import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  AlertOctagon,
  Clock,
  CheckCircle2,
  XCircle,
  Plus,
  MapPin,
  Radio,
  PhoneCall,
  ArrowRight,
  LifeBuoy,
  Megaphone,
  RefreshCw,
  Building2,
  Download,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { HouseholdStatusBadge, SeverityBadge } from '../components/StatusBadge';
import { householdStatusLabel, relayChannelLabel } from '../lib/statusLabels';

export const AdminOverviewPage: React.FC = () => {
  const { selectedDistrictCode } = useOutletContext<{ selectedDistrictCode: string }>();
  const { official, refreshTick, triggerRefresh, notify } = useApp();
  const perms = official?.permissions;
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const fetchOverview = useCallback(
    (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      api
        .getOverview({ district_code: selectedDistrictCode || undefined })
        .then(setData)
        .catch((err) => notify('error', err.message || 'Could not load dashboard summary.'))
        .finally(() => setLoading(false));
    },
    [selectedDistrictCode, notify]
  );

  useEffect(() => {
    fetchOverview(true);
    const timer = window.setInterval(() => fetchOverview(false), 15000);
    return () => window.clearInterval(timer);
  }, [fetchOverview, refreshTick]);

  const handleVerifyReport = async (id: number, status: 'Verified' | 'Dismissed') => {
    try {
      await api.verifyReport(id, status);
      notify('success', status === 'Verified' ? 'Report marked as confirmed.' : 'Report dismissed.');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const m = data?.metrics || {};
  const recentReports: any[] = data?.recent_reports || [];
  const topPriorities: any[] = data?.top_priorities || [];
  const villageChart: any[] = data?.response_by_village || [];

  const kpis = [
    {
      label: 'Emergency Reports Received from the Public',
      value: m.total_reports ?? 0,
      sub: `${m.pending_reports ?? 0} waiting for review`,
      icon: Megaphone,
      tone: 'text-purple-700 bg-purple-50',
      to: '/admin/people?tab=incoming',
    },
    {
      label: 'Warnings Currently Live',
      value: m.active_alerts ?? 0,
      sub: 'Sent live to villages',
      icon: AlertTriangle,
      tone: 'text-amber-700 bg-amber-50',
      to: '/admin/alerts',
    },
    {
      label: 'Family Has Requested Emergency Help',
      value: m.need_help ?? 0,
      sub: 'Registered families asking for help',
      icon: AlertOctagon,
      tone: 'text-red-700 bg-red-50',
      to: '/admin/people?tab=priority',
    },
    {
      label: 'Families Whose Safety Is Still Unconfirmed',
      value: (m.no_response ?? 0) + (m.not_yet_contacted ?? 0),
      sub: 'Waiting for safety reply',
      icon: Clock,
      tone: 'text-orange-700 bg-orange-50',
      to: '/admin/people?tab=priority',
    },
    {
      label: 'Family Has Confirmed They Are Safe',
      value: m.confirmed_safe ?? 0,
      sub: 'Registered families marked safe',
      icon: CheckCircle2,
      tone: 'text-emerald-700 bg-emerald-50',
      to: '/admin/people?tab=households',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Emergency Response Dashboard</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {m.total_households ?? 0} registered families • {m.total_reports ?? 0} public reports •{' '}
            {m.available_volunteers ?? 0} verified rescue workers ready • {m.open_shelters ?? 0} open shelters ({m.shelter_free_spaces ?? 0} free spaces)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fetchOverview(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
            title="Refresh latest reports"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {perms?.can_draft_warnings && (
            <button
              onClick={() => navigate('/admin/alerts')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f]"
            >
              <Plus className="w-4 h-4" /> Write a New Warning
            </button>
          )}
          {perms?.can_manage_rescue_visits && (
            <button
              onClick={() => navigate('/admin/rescue')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 hover:bg-slate-50"
            >
              <LifeBuoy className="w-4 h-4 text-emerald-600" /> Assign a Rescue Team
            </button>
          )}
          <button
            onClick={() => navigate('/admin/shelters')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Building2 className="w-4 h-4 text-teal-600" /> Safe Shelters
          </button>
          <button
            onClick={() => navigate('/admin/map')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <MapPin className="w-4 h-4 text-blue-600" /> Open Safety Map
          </button>
          <button
            onClick={() => navigate('/admin/settings')}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Shift Exports
          </button>
        </div>
      </div>

      {/* 5 Clear Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <button
              key={k.label}
              onClick={() => navigate(k.to)}
              className="card-clean p-4 text-left hover:border-blue-300 transition flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600 leading-snug">{k.label}</span>
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${k.tone}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2.5">
                <div className="text-3xl font-extrabold text-[#0F172A]">
                  {loading && !data ? '–' : k.value}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{k.sub}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Prominent Public Reports Panel (Directly on Dashboard!) */}
      <section className="card-clean p-5 space-y-3 border-l-4 border-l-purple-600">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-purple-700" />
              Emergency Reports Received from the Public ({m.total_reports ?? 0})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every safety update and dangerous-situation report sent from the Family Home Screen appears right here.
            </p>
          </div>
          <button
            onClick={() => navigate('/admin/people?tab=incoming')}
            className="text-xs font-bold text-blue-700 hover:underline inline-flex items-center gap-1 shrink-0"
          >
            Open Full List <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentReports.length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-50 border border-slate-200/80 text-center text-sm text-slate-500">
            No public reports have been received yet. When a family reports from the home screen, it will appear here immediately.
          </div>
        ) : (
          <div className="space-y-2.5">
            {recentReports.map((r) => (
              <div
                key={r.id}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-500">{r.report_code}</span>
                    <span className="font-extrabold text-[#0F172A]">
                      {[r.village_name || r.village, r.mandal_name, r.district_name || r.area]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold">
                      {r.reported_category || r.ai_suggested_category}
                    </span>
                    <SeverityBadge severity={r.ai_severity} />
                  </div>
                  {r.house_address && (
                    <div className="font-semibold text-slate-700">House Address: {r.house_address}</div>
                  )}
                  <p className="text-sm text-slate-900">{r.description}</p>
                  <div className="text-[11px] text-slate-500">
                    Reported by <strong>{r.reporter_name}</strong>
                    {r.phone ? ` (${r.phone})` : ''} • {r.created_at} • Status:{' '}
                    <strong>
                      {r.verification_status === 'Pending' ? 'Waiting for Officer Check' : r.verification_status}
                    </strong>
                  </div>
                </div>
                {r.verification_status === 'Pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleVerifyReport(r.id, 'Verified')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Confirm True
                    </button>
                    <button
                      onClick={() => handleVerifyReport(r.id, 'Dismissed')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-100"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Immediate Attention + District Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-clean p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-[#0F172A]">Families That Need Immediate Attention</h2>
            <button
              onClick={() => navigate('/admin/people?tab=priority')}
              className="text-xs font-bold text-blue-700 hover:underline inline-flex items-center gap-1 shrink-0"
            >
              See all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {topPriorities.length === 0 ? (
            <div className="text-xs text-slate-500 py-8 text-center">No registered families yet.</div>
          ) : (
            <div className="space-y-2.5">
              {topPriorities.map((p: any) => (
                <div
                  key={p.household_id}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#0F172A]">{p.head_name}</span>
                      <HouseholdStatusBadge status={p.response_status} />
                    </div>
                    <div className="text-xs text-slate-600">
                      {[p.house_address, p.village_name || p.village, p.mandal_name, p.district_name]
                        .filter(Boolean)
                        .join(', ')}
                      {p.assistance_need ? ` — ${p.assistance_need}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-extrabold text-red-700">{p.priority_score}</div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Urgency</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card-clean p-5 space-y-3">
          <h2 className="text-base font-extrabold text-[#0F172A]">Family Safety by District</h2>
          {villageChart.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              No registered family records to chart yet.
            </div>
          ) : (
            <>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={villageChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="village" tick={{ fontSize: 11, fill: '#334155' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#334155' }} />
                    <Tooltip />
                    <Bar name="Confirmed Safe" dataKey="Confirmed Safe" stackId="a" fill="#16A34A" />
                    <Bar name="Requested Emergency Help" dataKey="Assistance Required" stackId="a" fill="#DC2626" />
                    <Bar name="Has Not Responded" dataKey="No Response" stackId="a" fill="#F59E0B" />
                    <Bar name="Waiting for Safety Update" dataKey="Not Yet Contacted" stackId="a" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-600" /> Safe</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-600" /> Requested Help</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Has Not Responded</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-blue-600" /> Waiting for Confirmation</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Volunteer Messages & Phone Calls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-clean p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
              <Radio className="w-4 h-4 text-amber-600" /> Messages Sent Through Volunteers ({m.offline_relay_count ?? 0})
            </h2>
            <button onClick={() => navigate('/admin/people?tab=incoming')} className="text-xs font-bold text-blue-700 hover:underline shrink-0">
              View All
            </button>
          </div>
          {(data?.recent_offline_packets || []).length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center">No volunteer-relayed messages received yet.</div>
          ) : (
            <div className="space-y-2">
              {data.recent_offline_packets.map((p: any) => (
                <div key={p.id} className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/80 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#0F172A]">
                      {p.sender_name} • {p.village_name || p.village}
                    </span>
                    <span className="font-semibold text-amber-800">{relayChannelLabel(p.channel)}</span>
                  </div>
                  <div className="text-slate-800">
                    <strong>{p.signal_status === 'Hazard Report' ? 'Report a Dangerous Situation' : householdStatusLabel(p.signal_status)}</strong>
                    {p.message ? ` — ${p.message}` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500">Sent via: {p.hop_path}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card-clean p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-blue-700" /> Recent 1077 / 112 Phone Calls ({m.helpline_call_count ?? 0})
            </h2>
            <button onClick={() => navigate('/admin/people?tab=incoming')} className="text-xs font-bold text-blue-700 hover:underline shrink-0">
              View All
            </button>
          </div>
          {(data?.recent_calls || []).length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center">No emergency phone calls logged yet.</div>
          ) : (
            <div className="space-y-2">
              {data.recent_calls.map((c: any) => (
                <div key={c.id} className="p-3 rounded-xl bg-blue-50/60 border border-blue-200/80 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#0F172A]">
                      {c.caller_name} ({c.caller_phone})
                    </span>
                    <span className="font-bold text-blue-800">
                      Called {c.helpline_number} • Pressed {c.keypress_choice}
                    </span>
                  </div>
                  <div className="text-slate-700">
                    {c.intent} — {[c.village_name || c.village, c.district_name].filter(Boolean).join(', ')} ({c.language})
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
