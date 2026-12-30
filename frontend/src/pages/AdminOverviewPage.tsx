import React, { useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  AlertOctagon,
  Clock,
  CheckCircle2,
  Plus,
  MapPin,
  Radio,
  PhoneCall,
  ArrowRight,
  LifeBuoy,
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
import { HouseholdStatusBadge } from '../components/StatusBadge';
import { householdStatusLabel, relayChannelLabel } from '../lib/statusLabels';

export const AdminOverviewPage: React.FC = () => {
  const { selectedDistrictCode } = useOutletContext<{ selectedDistrictCode: string }>();
  const { refreshTick, notify } = useApp();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    setLoading(true);
    api
      .getOverview({ district_code: selectedDistrictCode || undefined })
      .then(setData)
      .catch((err) => notify('error', err.message || 'Could not load dashboard summary.'))
      .finally(() => setLoading(false));
  }, [selectedDistrictCode, refreshTick]);

  const m = data?.metrics || {};

  const kpis = [
    {
      label: 'Warnings Currently Live',
      value: m.active_alerts ?? 0,
      icon: AlertTriangle,
      tone: 'text-amber-700 bg-amber-50',
      to: '/admin/alerts',
    },
    {
      label: 'Family Has Requested Emergency Help',
      value: m.need_help ?? 0,
      icon: AlertOctagon,
      tone: 'text-red-700 bg-red-50',
      to: '/admin/people?tab=priority',
    },
    {
      label: 'Families Whose Safety Is Still Unconfirmed',
      value: (m.no_response ?? 0) + (m.not_yet_contacted ?? 0),
      icon: Clock,
      tone: 'text-orange-700 bg-orange-50',
      to: '/admin/people?tab=priority',
    },
    {
      label: 'Family Has Confirmed They Are Safe',
      value: m.confirmed_safe ?? 0,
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
            {m.total_households ?? 0} registered families • {m.available_volunteers ?? 0} verified rescue workers ready for assignment
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => navigate('/admin/alerts')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f]"
          >
            <Plus className="w-4 h-4" /> Write a New Warning
          </button>
          <button
            onClick={() => navigate('/admin/rescue')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <LifeBuoy className="w-4 h-4 text-emerald-600" /> Assign a Rescue Team to This Family
          </button>
          <button
            onClick={() => navigate('/admin/map')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <MapPin className="w-4 h-4 text-blue-600" /> Open Safety Map
          </button>
        </div>
      </div>

      {/* 4 Clear Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <button
              key={k.label}
              onClick={() => navigate(k.to)}
              className="card-clean p-5 text-left hover:border-blue-300 transition flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 leading-snug">{k.label}</span>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${k.tone}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-extrabold text-[#0F172A] mt-3">
                {loading && !data ? '–' : k.value}
              </div>
            </button>
          );
        })}
      </div>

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
          <div className="space-y-2.5">
            {(data?.top_priorities || []).map((p: any) => (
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
                    {[p.village_name || p.village, p.mandal_name, p.district_name].filter(Boolean).join(', ')}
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
        </div>

        <div className="card-clean p-5 space-y-3">
          <h2 className="text-base font-extrabold text-[#0F172A]">Family Safety by District</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.response_by_village || []}>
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
