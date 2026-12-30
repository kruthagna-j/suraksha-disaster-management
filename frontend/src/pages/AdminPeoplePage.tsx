import React, { useEffect, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  UserPlus,
  CheckCircle2,
  XCircle,
  PhoneCall,
  Radio,
  Search,
  Plus,
  History,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { HouseholdStatusBadge, SeverityBadge } from '../components/StatusBadge';

type Tab = 'priority' | 'incoming' | 'households';

export const AdminPeoplePage: React.FC = () => {
  const { selectedArea } = useOutletContext<{ selectedArea: string }>();
  const { refreshTick, triggerRefresh, notify } = useApp();
  const [params, setParams] = useSearchParams();
  const initialTab = (params.get('tab') as Tab) || 'priority';
  const [tab, setTab] = useState<Tab>(
    ['priority', 'incoming', 'households'].includes(initialTab) ? initialTab : 'priority'
  );

  const [priorities, setPriorities] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [packets, setPackets] = useState<any[]>([]);
  const [calls, setCalls] = useState<any[]>([]);
  const [households, setHouseholds] = useState<any[]>([]);
  const [volunteers, setVolunteers] = useState<any[]>([]);
  const [search, setSearch] = useState('');

  // Quick assign modal
  const [assignTarget, setAssignTarget] = useState<any>(null);
  const [selectedVolId, setSelectedVolId] = useState<number>(1);

  // Add household modal
  const [showAddHh, setShowAddHh] = useState(false);
  const [hhForm, setHhForm] = useState({
    head_name: '',
    age: 45,
    address: '',
    village: 'Kaveripuram',
    area: 'Coastal Delta Zone',
    phone: '+91-98480-',
    members_count: 3,
    vulnerability_text: '',
    location_risk: 'Moderate',
  });

  // History modal
  const [historyData, setHistoryData] = useState<any>(null);

  const switchTab = (next: Tab) => {
    setTab(next);
    setParams({ tab: next });
  };

  useEffect(() => {
    Promise.all([
      api.getAIOverview(selectedArea),
      api.getHouseholds({ area: selectedArea, search }),
      api.getOfflinePackets(),
      api.getHelplineCalls(),
      api.getVolunteers(),
    ])
      .then(([aiRes, hhRes, pktRes, callRes, volRes]) => {
        setPriorities(aiRes.household_priorities || []);
        setReports(aiRes.classified_reports || []);
        setHouseholds(hhRes.households || []);
        setPackets(pktRes.packets || []);
        setCalls(callRes.calls || []);
        const verified = (volRes.volunteers || []).filter((v: any) => v.verification_status === 'Verified');
        setVolunteers(verified);
        if (verified.length > 0 && !verified.some((v: any) => v.id === selectedVolId)) {
          setSelectedVolId(verified[0].id);
        }
      })
      .catch((err) => notify('error', err.message));
  }, [selectedArea, search, refreshTick]);

  const handleAssign = async () => {
    if (!assignTarget) return;
    try {
      await api.createTask({
        household_id: assignTarget.household_id,
        title: `Welfare & Rescue Check — ${assignTarget.head_name}`,
        location: `${assignTarget.village}, ${assignTarget.area}`,
        area: assignTarget.area,
        assistance_description: assignTarget.assistance_need || assignTarget.explanation,
        priority: assignTarget.priority_level === 'Critical' ? 'Critical' : 'High',
        assigned_volunteer_id: selectedVolId,
      });
      notify('success', `Assigned responder to ${assignTarget.head_name}.`);
      setAssignTarget(null);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleVerifyReport = async (id: number, status: 'Verified' | 'Dismissed') => {
    try {
      await api.verifyReport(id, status);
      notify('success', `Report marked ${status}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handlePacketStatus = async (id: number, status: 'Acknowledged' | 'Dispatched') => {
    try {
      await api.updateOfflinePacket(id, status);
      notify('success', `Offline packet marked ${status}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleCallStatus = async (id: number, status: 'Callback Completed' | 'Dispatched') => {
    try {
      await api.updateHelplineCall(id, status);
      notify('success', `Call marked ${status}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleAddHousehold = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createHousehold({
        head_name: hhForm.head_name,
        age: Number(hhForm.age),
        address: hhForm.address,
        village: hhForm.village,
        area: hhForm.area,
        phone: hhForm.phone,
        members_count: Number(hhForm.members_count),
        vulnerability_indicators: hhForm.vulnerability_text
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        location_risk: hhForm.location_risk,
      });
      notify('success', `Registered ${hhForm.head_name}.`);
      setShowAddHh(false);
      setHhForm({ ...hhForm, head_name: '', address: '', vulnerability_text: '' });
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const openHistory = async (id: number) => {
    try {
      const res = await api.getHouseholdHistory(id);
      setHistoryData(res);
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const incomingCount = reports.length + packets.length + calls.length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Responses &amp; People</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Priority households, citizen reports, 1077 voice calls, and offline relay SOS packets.
        </p>
      </div>

      {/* 3 Clean Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ['priority', `Priority Queue (${priorities.length})`],
            ['incoming', `Reports, Calls & Relay (${incomingCount})`],
            ['households', `Households (${households.length})`],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => switchTab(id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
              tab === id
                ? 'bg-[#0F2942] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Priority Queue */}
      {tab === 'priority' && (
        <div className="space-y-2.5">
          {priorities.map((p) => (
            <div
              key={p.household_id}
              className="card-clean p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-500">{p.household_code}</span>
                  <span className="text-sm font-extrabold text-[#0F172A]">{p.head_name}</span>
                  <HouseholdStatusBadge status={p.response_status} />
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                    Score {p.priority_score} ({p.priority_level})
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  {p.village} • Age {p.age}
                  {p.vulnerability_indicators?.length > 0 && ` • ${p.vulnerability_indicators.join(', ')}`}
                  {p.assistance_need && ` • Need: ${p.assistance_need}`}
                </div>
              </div>

              {p.response_status !== 'Confirmed Safe' && (
                <button
                  onClick={() => setAssignTarget(p)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Assign Rescue
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Tab 2: Reports, 1077 Voice Calls & Offline Relay SOS */}
      {tab === 'incoming' && (
        <div className="space-y-6">
          {/* Offline Relay SOS Packets */}
          <div className="space-y-2.5">
            <h2 className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
              <Radio className="w-4 h-4 text-amber-600" /> Offline &amp; Mesh Relay SOS ({packets.length})
            </h2>
            {packets.length === 0 ? (
              <div className="card-clean p-4 text-xs text-slate-400">No offline relay packets synced yet.</div>
            ) : (
              packets.map((pkt) => (
                <div key={pkt.id} className="card-clean p-4 border-l-4 border-l-amber-500 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#0F172A]">{pkt.sender_name}</span>
                      {pkt.household_code && <span className="text-slate-500">{pkt.household_code}</span>}
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold">{pkt.channel}</span>
                      <span className="font-bold text-red-700">{pkt.signal_status}</span>
                    </div>
                    <div className="text-slate-700">
                      {pkt.village} • {pkt.need_tag ? `${pkt.need_tag} — ` : ''}{pkt.message || 'No note'}
                    </div>
                    <div className="text-[11px] text-slate-500">Hop path: {pkt.hop_path}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">
                      {pkt.status}
                    </span>
                    {pkt.status === 'Received' && (
                      <button
                        onClick={() => handlePacketStatus(pkt.id, 'Acknowledged')}
                        className="px-3 py-1.5 rounded-lg bg-[#0F2942] text-white text-xs font-bold"
                      >
                        Acknowledge
                      </button>
                    )}
                    {pkt.status !== 'Dispatched' && (
                      <button
                        onClick={() => handlePacketStatus(pkt.id, 'Dispatched')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                      >
                        Mark Dispatched
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* 1077 / 112 Helpline Voice Calls */}
          <div className="space-y-2.5">
            <h2 className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-blue-700" /> Village Voice Helpline Calls ({calls.length})
            </h2>
            {calls.length === 0 ? (
              <div className="card-clean p-4 text-xs text-slate-400">No 1077 / 112 calls logged yet.</div>
            ) : (
              calls.map((c) => (
                <div key={c.id} className="card-clean p-4 border-l-4 border-l-blue-600 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#0F172A]">{c.caller_name}</span>
                      <span className="text-slate-600">{c.caller_phone}</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 font-bold">
                        Dialed {c.helpline_number} • Key {c.keypress_choice}
                      </span>
                    </div>
                    <div className="text-slate-700">
                      {c.intent} • {c.village} ({c.language})
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">
                      {c.status}
                    </span>
                    {c.status === 'Logged' && (
                      <button
                        onClick={() => handleCallStatus(c.id, 'Callback Completed')}
                        className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold"
                      >
                        Callback Done
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Citizen Hazard Reports */}
          <div className="space-y-2.5">
            <h2 className="text-sm font-extrabold text-[#0F172A]">Citizen Hazard Reports ({reports.length})</h2>
            {reports.map((r) => (
              <div key={r.id} className="card-clean p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-500">{r.report_code}</span>
                    <span className="font-bold text-[#0F172A]">{r.village}</span>
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold">
                      {r.ai_suggested_category}
                    </span>
                    <SeverityBadge severity={r.ai_severity} />
                    {r.duplicate_group_id && (
                      <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 font-bold">
                        Cluster {r.duplicate_group_id} ({r.duplicate_count})
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-800">{r.description}</p>
                  <div className="text-[11px] text-slate-500">
                    By {r.reporter_name} • Status: <strong>{r.verification_status}</strong>
                  </div>
                </div>
                {r.verification_status === 'Pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleVerifyReport(r.id, 'Verified')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verify
                    </button>
                    <button
                      onClick={() => handleVerifyReport(r.id, 'Dismissed')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Household Directory */}
      {tab === 'households' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, code, village..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
              />
            </div>
            <button
              onClick={() => setShowAddHh(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" /> Register Household
            </button>
          </div>

          <div className="card-clean overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase whitespace-nowrap">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Resident</th>
                  <th className="px-4 py-3">Village</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {households.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-slate-600 whitespace-nowrap">{h.household_code}</td>
                    <td className="px-4 py-3 min-w-[160px]">
                      <div className="font-bold text-[#0F172A]">{h.head_name}</div>
                      {h.vulnerability_indicators?.length > 0 && (
                        <div className="text-[11px] text-amber-700">{h.vulnerability_indicators.join(', ')}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{h.village}</td>
                    <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">{h.phone}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <HouseholdStatusBadge status={h.response_status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        onClick={() => openHistory(h.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-white font-semibold"
                      >
                        <History className="w-3.5 h-3.5" /> View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Assign Rescue Modal */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-[#0F172A]">
              Assign Rescue to {assignTarget.head_name}
            </h3>
            <p className="text-xs text-slate-600">
              {assignTarget.village} • {assignTarget.response_status}
            </p>
            <select
              value={selectedVolId}
              onChange={(e) => setSelectedVolId(Number(e.target.value))}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            >
              {volunteers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} — {v.village} ({v.availability})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setAssignTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleAssign}
                className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold"
              >
                Dispatch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Register Household Modal */}
      {showAddHh && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleAddHousehold} className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#0F172A]">Register Household</h3>
              <button type="button" onClick={() => setShowAddHh(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <input required value={hhForm.head_name} onChange={(e) => setHhForm({ ...hhForm, head_name: e.target.value })} placeholder="Head of household name" className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            <input required value={hhForm.address} onChange={(e) => setHhForm({ ...hhForm, address: e.target.value })} placeholder="Address / street" className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            <div className="grid grid-cols-2 gap-2">
              <select value={hhForm.village} onChange={(e) => setHhForm({ ...hhForm, village: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 bg-white">
                <option value="Kaveripuram">Kaveripuram</option>
                <option value="Narsapur">Narsapur</option>
                <option value="Amalapuram">Amalapuram</option>
                <option value="Rajahmundry">Rajahmundry</option>
              </select>
              <input required value={hhForm.phone} onChange={(e) => setHhForm({ ...hhForm, phone: e.target.value })} placeholder="Phone" className="px-3 py-2 rounded-xl border border-slate-200" />
              <input type="number" min={1} max={120} value={hhForm.age} onChange={(e) => setHhForm({ ...hhForm, age: Number(e.target.value) })} placeholder="Age" className="px-3 py-2 rounded-xl border border-slate-200" />
              <input type="number" min={1} max={30} value={hhForm.members_count} onChange={(e) => setHhForm({ ...hhForm, members_count: Number(e.target.value) })} placeholder="Members" className="px-3 py-2 rounded-xl border border-slate-200" />
            </div>
            <input value={hhForm.vulnerability_text} onChange={(e) => setHhForm({ ...hhForm, vulnerability_text: e.target.value })} placeholder="Vulnerabilities (comma-separated, optional)" className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F2942] text-white font-bold">Save Household</button>
          </form>
        </div>
      )}

      {/* History Modal */}
      {historyData && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">{historyData.household.head_name}</h3>
                <div className="text-xs text-slate-500">{historyData.household.household_code} • {historyData.household.address}, {historyData.household.village}</div>
              </div>
              <button onClick={() => setHistoryData(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="space-y-2 text-xs">
              {(historyData.history || []).length === 0 ? (
                <div className="text-slate-400 py-4 text-center">No check-in history yet.</div>
              ) : (
                historyData.history.map((hr: any) => (
                  <div key={hr.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between font-bold text-slate-800">
                      <span>{hr.status}</span>
                      <span className="text-blue-700">{hr.response_channel}</span>
                    </div>
                    <div className="text-slate-600 mt-1">{hr.message}</div>
                    <div className="text-[10px] text-slate-400 mt-1">{hr.created_at} • {hr.updated_by}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
