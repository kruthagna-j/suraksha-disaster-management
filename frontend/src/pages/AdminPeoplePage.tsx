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
  Pencil,
  Trash2,
  Download,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { HouseholdStatusBadge, SeverityBadge } from '../components/StatusBadge';
import { AddressSelector, AdminAddressValue, EMPTY_ADDRESS } from '../components/AddressSelector';
import {
  callStatusLabel,
  householdStatusLabel,
  packetStatusLabel,
  relayChannelLabel,
  volunteerAvailabilityLabel,
} from '../lib/statusLabels';

type Tab = 'priority' | 'incoming' | 'households';

export const AdminPeoplePage: React.FC = () => {
  const { selectedDistrictCode } = useOutletContext<{ selectedDistrictCode: string }>();
  const { official, refreshTick, triggerRefresh, notify } = useApp();
  const perms = official?.permissions;
  const canManageFamilies = !!perms?.can_manage_families;
  const canDeleteFamilies = !!perms?.can_delete_families;
  const canManageVisits = !!perms?.can_manage_rescue_visits;
  const [params, setParams] = useSearchParams();
  const initialTab = (params.get('tab') as Tab) || 'incoming';
  const [tab, setTab] = useState<Tab>(
    ['priority', 'incoming', 'households'].includes(initialTab) ? initialTab : 'incoming'
  );

  const [priorities, setPriorities] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [roleFilter, setRoleFilter] = useState<'All' | 'Volunteer' | 'Citizen'>('All');
  const [reviewTarget, setReviewTarget] = useState<{ report: any; decision: 'Verified' | 'Dismissed' } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [packets, setPackets] = useState<any[]>([]);
  const [calls, setCalls] = useState<any[]>([]);
  const [households, setHouseholds] = useState<any[]>([]);
  const [volunteers, setVolunteers] = useState<any[]>([]);
  const [search, setSearch] = useState('');

  // State -> District -> Mandal -> Village filter for All Registered Families
  const [filterLoc, setFilterLoc] = useState<AdminAddressValue>({
    ...EMPTY_ADDRESS,
    district_code: selectedDistrictCode || '',
    district_name: '',
  });

  useEffect(() => {
    setFilterLoc((prev) => ({
      ...prev,
      district_code: selectedDistrictCode || '',
      district_name: selectedDistrictCode ? prev.district_name : '',
      mandal_code: selectedDistrictCode === prev.district_code ? prev.mandal_code : '',
      mandal_name: selectedDistrictCode === prev.district_code ? prev.mandal_name : '',
      village_code: selectedDistrictCode === prev.district_code ? prev.village_code : '',
      village_name: selectedDistrictCode === prev.district_code ? prev.village_name : '',
    }));
  }, [selectedDistrictCode]);

  const [assignTarget, setAssignTarget] = useState<any>(null);
  const [selectedVolId, setSelectedVolId] = useState<number | null>(null);

  // Add / Edit Family modal
  const [showFamilyModal, setShowFamilyModal] = useState(false);
  const [editingFamily, setEditingFamily] = useState<any>(null);
  const [familyAddr, setFamilyAddr] = useState<AdminAddressValue>({ ...EMPTY_ADDRESS });
  const [familyAddrErrs, setFamilyAddrErrs] = useState<
    Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>>
  >({});
  const [familyForm, setFamilyForm] = useState({
    head_name: '',
    age: 45,
    phone: '',
    members_count: 3,
    extra_help_text: '',
    location_risk: 'Moderate',
    notes: '',
  });

  const [historyData, setHistoryData] = useState<any>(null);

  const switchTab = (next: Tab) => {
    setTab(next);
    setParams({ tab: next });
  };

  const activeDistrict = filterLoc.district_code || selectedDistrictCode || undefined;

  useEffect(() => {
    const loadAll = (silent = false) =>
      Promise.all([
        api.getAIOverview({
          state_code: filterLoc.state_code || undefined,
          district_code: activeDistrict,
          mandal_code: filterLoc.mandal_code || undefined,
          village_code: filterLoc.village_code || undefined,
        }),
        api.getHouseholds({
          state_code: filterLoc.state_code || undefined,
          district_code: activeDistrict,
          mandal_code: filterLoc.mandal_code || undefined,
          village_code: filterLoc.village_code || undefined,
          search,
        }),
        api.getOfflinePackets(activeDistrict),
        api.getHelplineCalls(activeDistrict),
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
          setSelectedVolId((prev) =>
            verified.some((v: any) => v.id === prev) ? prev : verified[0]?.id ?? null
          );
        })
        .catch((err) => {
          if (!silent) notify('error', err.message);
        });

    loadAll(false);
    const timer = window.setInterval(() => loadAll(true), 15000);
    return () => window.clearInterval(timer);
  }, [
    filterLoc.state_code,
    activeDistrict,
    filterLoc.mandal_code,
    filterLoc.village_code,
    search,
    refreshTick,
  ]);

  const handleAssign = async () => {
    if (!assignTarget || !selectedVolId) {
      notify('warning', 'Please choose a verified volunteer first.');
      return;
    }
    const locText = assignTarget._isReport
      ? [
          assignTarget.house_address,
          assignTarget.village_name || assignTarget.village,
          assignTarget.mandal_name,
          assignTarget.district_name,
        ]
          .filter(Boolean)
          .join(', ')
      : [
          assignTarget.house_address,
          assignTarget.village_name || assignTarget.village,
          assignTarget.mandal_name,
          assignTarget.district_name,
        ]
          .filter(Boolean)
          .join(', ');
    try {
      await api.createTask({
        household_id: assignTarget._isReport ? null : assignTarget.household_id,
        report_id: assignTarget._isReport ? assignTarget.id : null,
        title: assignTarget._isReport
          ? `Respond to ${assignTarget.report_code} (${assignTarget.reported_category || assignTarget.ai_suggested_category})`
          : `Visit Family — ${assignTarget.head_name}`,
        location: locText || assignTarget.village || 'See report',
        area: assignTarget.district_name || assignTarget.area || 'Telangana',
        assistance_description: assignTarget._isReport
          ? assignTarget.description
          : assignTarget.assistance_need || 'Check on this family and provide any help they need.',
        priority: assignTarget._isReport
          ? assignTarget.ai_severity === 'High'
            ? 'Critical'
            : 'High'
          : assignTarget.priority_level === 'Critical'
          ? 'Critical'
          : 'High',
        assigned_volunteer_id: selectedVolId,
      });
      notify('success', `Volunteer assigned to ${assignTarget._isReport ? assignTarget.report_code : assignTarget.head_name}.`);
      setAssignTarget(null);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleVerifyReport = async (id: number, status: 'Verified' | 'Dismissed', noteText?: string) => {
    try {
      await api.verifyReport(id, status, noteText);
      notify('success', status === 'Verified' ? 'Report confirmed with analysis note.' : 'Report dismissed.');
      setReviewTarget(null);
      setReviewNote('');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handlePacketStatus = async (id: number, status: 'Acknowledged' | 'Dispatched') => {
    try {
      await api.updateOfflinePacket(id, status);
      notify('success', `Message marked: ${packetStatusLabel(status)}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleCallStatus = async (id: number, status: 'Callback Completed' | 'Dispatched') => {
    try {
      await api.updateHelplineCall(id, status);
      notify('success', `Call updated: ${callStatusLabel(status)}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const openAddFamily = () => {
    setEditingFamily(null);
    setFamilyForm({ head_name: '', age: 45, phone: '', members_count: 3, extra_help_text: '', location_risk: 'Moderate', notes: '' });
    setFamilyAddr({ ...EMPTY_ADDRESS });
    setFamilyAddrErrs({});
    setShowFamilyModal(true);
  };

  const openEditFamily = (h: any) => {
    setEditingFamily(h);
    setFamilyForm({
      head_name: h.head_name,
      age: h.age,
      phone: h.phone,
      members_count: h.members_count,
      extra_help_text: (h.vulnerability_indicators || []).join(', '),
      location_risk: h.location_risk || 'Moderate',
      notes: h.notes || '',
    });
    setFamilyAddr({
      state_code: h.state_code || '36',
      state_name: h.state_name || 'Telangana',
      district_code: h.district_code || '',
      district_name: h.district_name || '',
      mandal_code: h.mandal_code || '',
      mandal_name: h.mandal_name || '',
      village_code: h.village_code || '',
      village_name: h.village_name || '',
      house_address: h.house_address || h.address || '',
    });
    setFamilyAddrErrs({});
    setShowFamilyModal(true);
  };

  const handleSaveFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>> = {};
    if (!familyAddr.state_code) errs.state = 'Please choose a State.';
    if (!familyAddr.district_code) errs.district = 'Please choose a District.';
    if (!familyAddr.mandal_code) errs.mandal = 'Please choose a Mandal.';
    if (familyAddr.state_code === '36' && !familyAddr.village_code) errs.village = 'Please choose a Village.';
    if (!familyAddr.house_address.trim()) errs.house_address = 'Please enter the house number, street, or nearby landmark.';
    setFamilyAddrErrs(errs);
    if (Object.keys(errs).length > 0) {
      notify('warning', 'Please fill in all required address details.');
      return;
    }

    const payload = {
      head_name: familyForm.head_name.trim(),
      age: Number(familyForm.age),
      phone: familyForm.phone.trim(),
      members_count: Number(familyForm.members_count),
      vulnerability_indicators: familyForm.extra_help_text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      location_risk: familyForm.location_risk,
      notes: familyForm.notes,
      ...familyAddr,
    };

    try {
      if (editingFamily) {
        await api.updateHousehold(editingFamily.id, payload);
        notify('success', `Updated details for ${payload.head_name}.`);
      } else {
        await api.createHousehold(payload);
        notify('success', `Added ${payload.head_name}'s family details.`);
      }
      setShowFamilyModal(false);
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

  const handleDeleteFamily = async (h: any) => {
    if (!window.confirm(`Permanently remove ${h.head_name} (${h.household_code}) from All Registered Families?`)) return;
    try {
      await api.deleteHousehold(h.id);
      notify('success', `Removed ${h.head_name} (${h.household_code}).`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleExport = async (dataset: string) => {
    try {
      await api.downloadCsv(dataset, activeDistrict);
      notify('success', `Downloaded ${dataset} CSV.`);
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const incomingCount = reports.length + packets.length + calls.length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Families &amp; Public Reports</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Find families by State, District, Mandal, and Village, review reports from the public, and assign rescue teams.
        </p>
      </div>

      {/* Location Filter Bar (State -> District -> Mandal -> Village) */}
      <div className="card-clean p-4 space-y-2">
        <div className="text-xs font-bold text-slate-700">Filter by Real Administrative Location</div>
        <AddressSelector
          value={filterLoc}
          onChange={setFilterLoc}
          mode="filter"
          showHouseAddress={false}
          compact
        />
      </div>

      {/* 3 Clear Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ['priority', `Families That Need Immediate Attention (${priorities.length})`],
            ['incoming', `Emergency Reports Received from the Public (${incomingCount})`],
            ['households', `All Registered Families (${households.length})`],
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

      {/* Tab 1: Families That Need Immediate Attention */}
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
                    Urgency Score {p.priority_score} / 100
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  {[p.house_address, p.village_name || p.village, p.mandal_name, p.district_name]
                    .filter(Boolean)
                    .join(', ')}
                  {` • Age ${p.age}`}
                </div>
                {(p.vulnerability_indicators?.length > 0 || p.assistance_need) && (
                  <div className="text-xs text-amber-800">
                    {p.vulnerability_indicators?.length > 0 &&
                      `People who may need extra help: ${p.vulnerability_indicators.join(', ')}`}
                    {p.assistance_need && ` • Requested help: ${p.assistance_need}`}
                  </div>
                )}
              </div>

              {canManageVisits && p.response_status !== 'Confirmed Safe' && (
                <button
                  onClick={() => setAssignTarget(p)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Assign a Rescue Team to This Family
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Tab 2: Emergency Reports Received from the Public */}
      {tab === 'incoming' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 justify-end">
            <button onClick={() => handleExport('relays')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <Download className="w-3.5 h-3.5" /> Export Volunteer Messages CSV
            </button>
            <button onClick={() => handleExport('calls')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <Download className="w-3.5 h-3.5" /> Export Calls CSV
            </button>
            <button onClick={() => handleExport('reports')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <Download className="w-3.5 h-3.5" /> Export Public Reports CSV
            </button>
          </div>
          {/* Messages sent through volunteers */}
          <div className="space-y-2.5">
            <h2 className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
              <Radio className="w-4 h-4 text-amber-600" />
              Messages Sent Through Volunteers ({packets.length})
            </h2>
            {packets.length === 0 ? (
              <div className="card-clean p-4 text-xs text-slate-500">No volunteer-relayed messages received yet.</div>
            ) : (
              packets.map((pkt) => (
                <div
                  key={pkt.id}
                  className="card-clean p-4 border-l-4 border-l-amber-500 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="text-xs space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#0F172A]">{pkt.sender_name}</span>
                      {pkt.household_code && <span className="text-slate-500">{pkt.household_code}</span>}
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold">
                        {relayChannelLabel(pkt.channel)}
                      </span>
                      <span className="font-bold text-red-700">
                        {pkt.signal_status === 'Hazard Report'
                          ? 'Report a Dangerous Situation'
                          : householdStatusLabel(pkt.signal_status)}
                      </span>
                    </div>
                    <div className="text-slate-700">
                      {[pkt.house_address, pkt.village_name || pkt.village, pkt.mandal_name, pkt.district_name]
                        .filter(Boolean)
                        .join(', ')}
                      {pkt.message ? ` — ${pkt.message}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">Message journey: {pkt.hop_path}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">
                      {packetStatusLabel(pkt.status)}
                    </span>
                    {canManageVisits && pkt.status === 'Received' && (
                      <button
                        onClick={() => handlePacketStatus(pkt.id, 'Acknowledged')}
                        className="px-3 py-1.5 rounded-lg bg-[#0F2942] text-white text-xs font-bold"
                      >
                        Mark as Seen
                      </button>
                    )}
                    {canManageVisits && pkt.status !== 'Dispatched' && (
                      <button
                        onClick={() => handlePacketStatus(pkt.id, 'Dispatched')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                      >
                        Rescue Team Sent
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Helpline phone calls */}
          <div className="space-y-2.5">
            <h2 className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-blue-700" />
              Emergency Helpline Phone Calls (1077 / 112) ({calls.length})
            </h2>
            {calls.length === 0 ? (
              <div className="card-clean p-4 text-xs text-slate-500">No emergency phone calls logged yet.</div>
            ) : (
              calls.map((c) => (
                <div
                  key={c.id}
                  className="card-clean p-4 border-l-4 border-l-blue-600 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="text-xs space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#0F172A]">{c.caller_name}</span>
                      <span className="text-slate-600 font-mono">{c.caller_phone}</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 font-bold">
                        Called {c.helpline_number} • Pressed {c.keypress_choice}
                      </span>
                    </div>
                    <div className="text-slate-700">
                      {c.intent} • {[c.village_name || c.village, c.mandal_name, c.district_name].filter(Boolean).join(', ')} ({c.language})
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">
                      {callStatusLabel(c.status)}
                    </span>
                    {canManageVisits && c.status === 'Logged' && (
                      <button
                        onClick={() => handleCallStatus(c.id, 'Callback Completed')}
                        className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold"
                      >
                        Called Back
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Reports from Citizens & Local Volunteers */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#0F172A]">
                Reports Received ({reports.length})
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] font-bold">
                {(['All', 'Volunteer', 'Citizen'] as const).map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => setRoleFilter(rf)}
                    className={`px-2.5 py-1 rounded-lg border transition ${
                      roleFilter === rf
                        ? 'bg-[#0F2942] text-white border-[#0F2942]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {rf === 'All'
                      ? `All (${reports.length})`
                      : rf === 'Volunteer'
                      ? `From Volunteers (${reports.filter((x) => x.reporter_role === 'Volunteer').length})`
                      : `From Citizens (${reports.filter((x) => x.reporter_role !== 'Volunteer').length})`}
                  </button>
                ))}
              </div>
            </div>
            {reports
              .filter((r) =>
                roleFilter === 'All'
                  ? true
                  : roleFilter === 'Volunteer'
                  ? r.reporter_role === 'Volunteer'
                  : r.reporter_role !== 'Volunteer'
              )
              .map((r) => (
              <div
                key={r.id}
                className={`card-clean p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                  r.reporter_role === 'Volunteer' ? 'border-l-4 border-l-emerald-600' : ''
                }`}
              >
                <div className="text-xs space-y-1 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-500">{r.report_code}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        r.reporter_role === 'Volunteer'
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {r.reporter_role === 'Volunteer' ? 'From Volunteer' : 'From Citizen'}
                    </span>
                    <span className="font-bold text-[#0F172A]">
                      {[r.village_name || r.village, r.mandal_name, r.district_name].filter(Boolean).join(', ')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold">
                      {r.reported_category || r.ai_suggested_category}
                    </span>
                    <SeverityBadge severity={r.ai_severity} />
                    {r.duplicate_group_id && (
                      <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 font-bold">
                        {r.duplicate_count} similar reports in same village
                      </span>
                    )}
                  </div>
                  {r.house_address && (
                    <div className="font-semibold text-slate-700">House Address / Landmark: {r.house_address}</div>
                  )}
                  <p className="text-sm text-slate-800">{r.description}</p>
                  <div className="text-[11px] text-slate-500">{r.ai_explanation}</div>
                  {r.officer_analysis_note && (
                    <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 text-[11px] text-blue-950">
                      <strong>Officer Analysis:</strong> {r.officer_analysis_note}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500">
                    Reported by {r.reporter_name}{r.phone ? ` (${r.phone})` : ''} • {r.created_at} • Status: <strong>{r.verification_status === 'Pending' ? 'Waiting for Officer Check' : r.verification_status}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap sm:flex-col items-stretch gap-1.5 shrink-0">
                  {canManageVisits && (
                    <button
                      onClick={() => setAssignTarget({ ...r, _isReport: true })}
                      className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold hover:bg-blue-800"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Assign Volunteer
                    </button>
                  )}
                  {r.verification_status === 'Pending' && (
                    <>
                      <button
                        onClick={() => {
                          setReviewTarget({ report: r, decision: 'Verified' });
                          setReviewNote(r.officer_analysis_note || '');
                        }}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Analyze &amp; Confirm
                      </button>
                      <button
                        onClick={() => {
                          setReviewTarget({ report: r, decision: 'Dismissed' });
                          setReviewNote(r.officer_analysis_note || '');
                        }}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Dismiss
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: All Registered Families */}
      {tab === 'households' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, family ID, house address..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => handleExport('families')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Download className="w-4 h-4" /> Export Families CSV
              </button>
              {canManageFamilies && (
                <button
                  onClick={openAddFamily}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f]"
                >
                  <Plus className="w-4 h-4" /> Add a Family&apos;s Details
                </button>
              )}
            </div>
          </div>

          <div className="card-clean overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase whitespace-nowrap">
                <tr>
                  <th className="px-4 py-3">Family ID</th>
                  <th className="px-4 py-3">Family &amp; Extra Help Needed</th>
                  <th className="px-4 py-3">Village / Mandal / District</th>
                  <th className="px-4 py-3">House Address</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Current Safety Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {households.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No registered families match the selected location or search.
                    </td>
                  </tr>
                ) : (
                  households.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 font-bold text-slate-600 whitespace-nowrap">{h.household_code}</td>
                      <td className="px-4 py-3 min-w-[160px]">
                        <div className="font-bold text-[#0F172A]">{h.head_name}</div>
                        {h.vulnerability_indicators?.length > 0 && (
                          <div className="text-[11px] text-amber-800 mt-0.5">
                            {h.vulnerability_indicators.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700 min-w-[170px]">
                        <div className="font-semibold">{h.village_name || h.village}</div>
                        <div className="text-[11px] text-slate-500">
                          {[h.mandal_name, h.district_name].filter(Boolean).join(', ')}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 min-w-[160px]">
                        {h.house_address || h.address}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">{h.phone}</td>
                      <td className="px-4 py-3 min-w-[200px]">
                        <HouseholdStatusBadge status={h.response_status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        {canManageFamilies && (
                          <button
                            onClick={() => openEditFamily(h)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-white font-semibold"
                          >
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                        )}
                        <button
                          onClick={() => openHistory(h.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-white font-semibold"
                        >
                          <History className="w-3 h-3" /> Updates
                        </button>
                        {canDeleteFamilies && (
                          <button
                            onClick={() => handleDeleteFamily(h)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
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
              {assignTarget._isReport ? `Assign Volunteer to ${assignTarget.report_code}` : 'Assign a Volunteer to This Family'}
            </h3>
            <div className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-0.5">
              <div className="font-bold text-slate-900">
                {assignTarget._isReport ? assignTarget.reported_category || assignTarget.ai_suggested_category : assignTarget.head_name}
              </div>
              <div>
                {[assignTarget.house_address, assignTarget.village_name || assignTarget.village, assignTarget.mandal_name, assignTarget.district_name]
                  .filter(Boolean)
                  .join(', ')}
              </div>
              <div className="text-slate-500">
                {assignTarget._isReport ? assignTarget.description : householdStatusLabel(assignTarget.response_status)}
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Choose Assigned Rescue Worker / Volunteer</label>
              <select
                value={selectedVolId ?? ''}
                onChange={(e) => setSelectedVolId(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {volunteers.length === 0 && <option value="">No verified volunteers available</option>}
                {volunteers.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.volunteer_code}) — {v.district_name || v.village} ({volunteerAvailabilityLabel(v.availability)})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setAssignTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">
                Cancel
              </button>
              <button disabled={!selectedVolId} onClick={handleAssign} className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold disabled:opacity-50">
                Assign Volunteer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Family Details Modal */}
      {showFamilyModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveFamily}
            className="bg-white rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto text-sm"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#0F172A]">
                {editingFamily ? "Edit Family's Details & Address" : "Add a Family's Details"}
              </h3>
              <button type="button" onClick={() => setShowFamilyModal(false)} aria-label="Close">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Head of Family Name*</label>
                <input
                  required
                  value={familyForm.head_name}
                  onChange={(e) => setFamilyForm({ ...familyForm, head_name: e.target.value })}
                  placeholder="Enter full name"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number*</label>
                <input
                  required
                  value={familyForm.phone}
                  onChange={(e) => setFamilyForm({ ...familyForm, phone: e.target.value })}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Age of Head of Family</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={familyForm.age}
                  onChange={(e) => setFamilyForm({ ...familyForm, age: Number(e.target.value) })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Number of People in the Family</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={familyForm.members_count}
                  onChange={(e) => setFamilyForm({ ...familyForm, members_count: Number(e.target.value) })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="text-xs font-bold text-slate-800">Official Administrative Address</div>
              <AddressSelector
                value={familyAddr}
                onChange={(next) => {
                  setFamilyAddr(next);
                  setFamilyAddrErrs({});
                }}
                mode="form"
                showHouseAddress
                showCodes
                errors={familyAddrErrs}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                People Who May Need Extra Help (optional)
              </label>
              <input
                value={familyForm.extra_help_text}
                onChange={(e) => setFamilyForm({ ...familyForm, extra_help_text: e.target.value })}
                placeholder="For example: Elderly person, Infant, Pregnant woman, Uses wheelchair"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowFamilyModal(false)} className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold">
                Cancel
              </button>
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f]">
                {editingFamily ? 'Save Address & Details' : "Save Family's Details"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Analysis & Review Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3 text-sm">
            <h3 className="text-base font-extrabold text-[#0F172A]">
              {reviewTarget.decision === 'Verified' ? 'Confirm & Save Analysis' : 'Dismiss Report'} — {reviewTarget.report.report_code}
            </h3>
            <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
              {reviewTarget.report.description}
            </p>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Officer Analysis / Feedback Note (visible to volunteer if they sent this report)
              </label>
              <textarea
                rows={3}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="e.g., Confirmed water depth 2ft; sending boat team from district HQ."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleVerifyReport(reviewTarget.report.id, reviewTarget.decision, reviewNote)}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold ${
                  reviewTarget.decision === 'Verified' ? 'bg-emerald-600' : 'bg-slate-700'
                }`}
              >
                {reviewTarget.decision === 'Verified' ? 'Confirm True & Save Note' : 'Dismiss Report'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History of Family Safety Updates Modal */}
      {historyData && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">
                  History of Family Safety Updates
                </h3>
                <div className="text-xs text-slate-600 mt-0.5">
                  {historyData.household.head_name} ({historyData.household.household_code}) •{' '}
                  {[
                    historyData.household.house_address || historyData.household.address,
                    historyData.household.village_name || historyData.household.village,
                    historyData.household.mandal_name,
                    historyData.household.district_name,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </div>
              </div>
              <button onClick={() => setHistoryData(null)} aria-label="Close">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {(historyData.history || []).length === 0 ? (
                <div className="text-slate-500 py-4 text-center">No safety updates have been recorded yet.</div>
              ) : (
                historyData.history.map((hr: any) => (
                  <div key={hr.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-800">
                      <span>{householdStatusLabel(hr.status)}</span>
                      <span className="text-blue-700">{relayChannelLabel(hr.response_channel)}</span>
                    </div>
                    <div className="text-slate-600 mt-1">{hr.message}</div>
                    <div className="text-[10px] text-slate-400 mt-1">{hr.created_at} • Updated by {hr.updated_by}</div>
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
