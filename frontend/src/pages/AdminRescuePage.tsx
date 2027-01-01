import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  CheckCircle2,
  Navigation,
  MapPin,
  ClipboardCheck,
  UserPlus,
  ShieldCheck,
  Download,
  Plus,
  X,
  Trash2,
  KeyRound,
  BarChart3,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { HouseholdStatusBadge, SeverityBadge, TaskStatusBadge } from '../components/StatusBadge';
import { AddressSelector, AdminAddressValue, EMPTY_ADDRESS } from '../components/AddressSelector';
import { householdStatusLabel, volunteerAvailabilityLabel } from '../lib/statusLabels';

export const AdminRescuePage: React.FC = () => {
  const { selectedDistrictCode } = useOutletContext<{ selectedDistrictCode: string }>();
  const { official, refreshTick, triggerRefresh, notify } = useApp();
  const perms = official?.permissions;
  const canManageVisits = !!perms?.can_manage_rescue_visits;
  const canManageWorkers = !!perms?.can_manage_workers;
  const canVerifyWorkers = !!perms?.can_verify_workers;
  const canRemoveWorkers = !!(perms as any)?.can_remove_volunteers;

  const [volunteers, setVolunteers] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [households, setHouseholds] = useState<any[]>([]);
  const [hhId, setHhId] = useState('');
  const [volId, setVolId] = useState('');
  const [note, setNote] = useState('');

  // Add Local Volunteer form
  const [showAddWorker, setShowAddWorker] = useState(false);
  const [workerAddr, setWorkerAddr] = useState<AdminAddressValue>({ ...EMPTY_ADDRESS });
  const [workerForm, setWorkerForm] = useState({
    name: '',
    phone: '',
    skills: 'First Aid, Safety Checks',
    login_pin: '1234',
  });
  const [createdCreds, setCreatedCreds] = useState<{ id: string; name: string; pin: string } | null>(null);

  // Task complete/escalate modal
  const [completeModal, setCompleteModal] = useState<any>(null);
  const [completeMode, setCompleteMode] = useState<'Completed' | 'Escalated'>('Completed');
  const [visitStatus, setVisitStatus] = useState<'Confirmed Safe' | 'Assistance Required'>('Confirmed Safe');
  const [visitNotes, setVisitNotes] = useState('');
  const [visitOutcome, setVisitOutcome] = useState('Family Safe & Assisted');

  // Volunteer Analysis & Report Review Modal
  const [analysisData, setAnalysisData] = useState<any>(null);
  const [analysisBusy, setAnalysisBusy] = useState(false);

  // Reset PIN Modal
  const [pinTarget, setPinTarget] = useState<any>(null);
  const [newPin, setNewPin] = useState('');

  useEffect(() => {
    Promise.all([
      api.getVolunteers(selectedDistrictCode || undefined),
      api.getTasks({ district_code: selectedDistrictCode || undefined }),
      api.getHouseholds({ district_code: selectedDistrictCode || undefined }),
    ])
      .then(([vRes, tRes, hRes]) => {
        const vList = vRes.volunteers || [];
        const hList = hRes.households || [];
        setVolunteers(vList);
        setTasks(tRes.tasks || []);
        setHouseholds(hList);
        if (hList.length > 0 && !hList.some((h: any) => String(h.id) === hhId)) {
          const urgent = hList.find((h: any) => h.response_status !== 'Confirmed Safe') || hList[0];
          setHhId(String(urgent.id));
        }
        const verified = vList.filter((v: any) => v.verification_status === 'Verified');
        if (verified.length > 0 && !verified.some((v: any) => String(v.id) === volId)) {
          setVolId(String(verified[0].id));
        }
      })
      .catch((err) => notify('error', err.message));
  }, [selectedDistrictCode, refreshTick]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    const hh = households.find((h) => h.id === Number(hhId));
    if (!hh) {
      notify('warning', 'Please register or choose a family first.');
      return;
    }
    if (!volId) {
      notify('warning', 'Please choose a verified volunteer to assign.');
      return;
    }
    const locText = [hh.house_address || hh.address, hh.village_name || hh.village, hh.mandal_name, hh.district_name]
      .filter(Boolean)
      .join(', ');
    try {
      await api.createTask({
        household_id: hh.id,
        title: `Visit Family — ${hh.head_name}`,
        location: locText,
        area: hh.district_name || hh.area,
        assistance_description: note.trim() || `Visit this family and check their safety (${householdStatusLabel(hh.response_status)}).`,
        priority: hh.response_status === 'Assistance Required' ? 'Critical' : 'High',
        assigned_volunteer_id: Number(volId),
      });
      notify('success', `Volunteer assigned to ${hh.head_name}.`);
      setNote('');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const updateTask = async (task: any, status: 'Accepted' | 'On the Way' | 'Reached') => {
    if (!task.assigned_volunteer_id) {
      notify('warning', 'Assign a verified volunteer first.');
      return;
    }
    try {
      await api.updateTask(task.id, {
        status,
        assigned_volunteer_id: task.assigned_volunteer_id,
        follow_up_notes:
          status === 'Accepted'
            ? 'Accepted for field visit.'
            : status === 'On the Way'
            ? 'Volunteer is on the way to the location.'
            : 'Volunteer reached the location.',
      });
      notify('success', `Task ${task.task_code} updated to: ${status}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const submitComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeModal) return;
    try {
      await api.updateTask(completeModal.id, {
        status: completeMode,
        issue_outcome: visitOutcome,
        follow_up_notes: visitNotes,
        household_status_update: completeModal.household_id ? visitStatus : undefined,
      });
      notify('success', `Task ${completeModal.task_code} marked ${completeMode}.`);
      setCompleteModal(null);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleAddWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workerAddr.district_code) {
      notify('warning', "Please choose the volunteer's district.");
      return;
    }
    try {
      const res = await api.createVolunteer({
        name: workerForm.name.trim(),
        phone: workerForm.phone.trim(),
        skills: workerForm.skills.trim(),
        login_pin: workerForm.login_pin.trim() || '1234',
        state_code: workerAddr.state_code || '36',
        state_name: workerAddr.state_name || 'Telangana',
        district_code: workerAddr.district_code,
        district_name: workerAddr.district_name,
        mandal_code: workerAddr.mandal_code,
        mandal_name: workerAddr.mandal_name,
      });
      setCreatedCreds({
        id: res.login_id || res.volunteer.volunteer_code,
        name: res.volunteer.name,
        pin: res.initial_pin || workerForm.login_pin,
      });
      notify('success', `Added local volunteer ${res.volunteer.name} (${res.login_id}).`);
      setWorkerForm({ name: '', phone: '', skills: 'First Aid, Safety Checks', login_pin: '1234' });
      setWorkerAddr({ ...EMPTY_ADDRESS });
      setShowAddWorker(false);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleToggleVerify = async (v: any) => {
    const next = v.verification_status === 'Verified' ? 'Pending' : 'Verified';
    try {
      await api.updateVolunteer(v.id, { verification_status: next });
      notify('success', `${v.name} marked as ${next === 'Verified' ? 'Verified' : 'Pending'}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleToggleAvailability = async (v: any) => {
    const next = v.availability === 'Offline' ? 'Available' : 'Offline';
    try {
      await api.updateVolunteer(v.id, { availability: next });
      notify('success', `${v.name} marked as ${volunteerAvailabilityLabel(next)}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleRemoveVolunteer = async (v: any) => {
    if (
      !window.confirm(
        `Remove volunteer ${v.name} (${v.volunteer_code})? Any unfinished tasks assigned to them will safely return to Pending so no family is missed.`
      )
    )
      return;
    try {
      await api.deleteVolunteer(v.id);
      notify('success', `Removed volunteer ${v.name}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleResetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinTarget || newPin.trim().length < 4) return;
    try {
      await api.resetVolunteerPin(pinTarget.id, newPin.trim());
      notify('success', `PIN updated for ${pinTarget.name} (${pinTarget.volunteer_code}).`);
      setPinTarget(null);
      setNewPin('');
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const openAnalysis = async (v: any) => {
    setAnalysisBusy(true);
    try {
      const res = await api.getVolunteerAnalysis(v.id);
      setAnalysisData(res);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setAnalysisBusy(false);
    }
  };

  const handleExportVisits = async () => {
    try {
      await api.downloadCsv('visits');
      notify('success', 'Downloaded rescue visits CSV.');
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const verifiedVols = volunteers.filter((v) => v.verification_status === 'Verified');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Volunteers &amp; Tasks</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Add or remove local volunteers, analyze their submitted reports and accuracy, assign tasks, and track live reaching &amp; issue status.
          </p>
        </div>
        <button
          onClick={handleExportVisits}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 self-start sm:self-auto whitespace-nowrap"
        >
          <Download className="w-4 h-4" /> Export Tasks CSV
        </button>
      </div>

      {createdCreds && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-extrabold text-emerald-950 text-sm">
              Volunteer Added — Share These Sign-In Details
            </div>
            <div className="text-emerald-900">
              Name: <strong>{createdCreds.name}</strong> • Volunteer ID: <strong className="font-mono">{createdCreds.id}</strong> • PIN: <strong className="font-mono">{createdCreds.pin}</strong> (sign in at <code>/volunteer</code>)
            </div>
          </div>
          <button onClick={() => setCreatedCreds(null)} className="px-3 py-1 rounded-lg bg-white border border-emerald-300 font-bold text-emerald-900">
            Dismiss
          </button>
        </div>
      )}

      {/* Assign a Family to a Volunteer */}
      {!canManageVisits ? (
        <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          Your department ({official?.department}) has read-only access to volunteers and tasks. District Authority and Rescue / NDRF-SDRF officers assign tasks and manage volunteers.
        </div>
      ) : (
        <form onSubmit={handleAssign} className="card-clean p-5 space-y-3">
          <div className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-blue-700" /> Assign a Volunteer to a Registered Family
          </div>
          {households.length === 0 ? (
            <div className="text-xs text-slate-500">
              No registered families in this district yet. You can also assign a volunteer directly from any Public or Volunteer Report inside <strong>People &amp; Reports</strong>.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Choose Family</label>
                  <select value={hhId} onChange={(e) => setHhId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                    {households.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.household_code} — {h.head_name} ({h.village_name || h.village})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Choose Verified Volunteer</label>
                  <select value={volId} onChange={(e) => setVolId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                    {verifiedVols.length === 0 && <option value="">No verified volunteers available</option>}
                    {verifiedVols.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.volunteer_code}) — {v.district_name || v.village} ({volunteerAvailabilityLabel(v.availability)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={!volId}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0F2942] text-white font-bold hover:bg-[#193d5f] disabled:opacity-50"
                  >
                    Assign Volunteer
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Instructions for the Volunteer (optional)</label>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="For example: Bring drinking water, medicine, or a wheelchair..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </>
          )}
        </form>
      )}

      {/* Local Volunteers Directory + Add / Remove / Analyze */}
      <div className="card-clean p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[#0F172A]">Local Volunteers ({volunteers.length})</h2>
            <p className="text-xs text-slate-500">Each volunteer signs in at <code>/volunteer</code> using their Volunteer ID (or phone) and PIN.</p>
          </div>
          {canManageWorkers && (
            <button
              onClick={() => setShowAddWorker((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f]"
            >
              <Plus className="w-3.5 h-3.5" /> Add Local Volunteer
            </button>
          )}
        </div>

        {showAddWorker && canManageWorkers && (
          <form onSubmit={handleAddWorker} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <div className="text-xs font-extrabold text-[#0F2942]">Register a New Local Volunteer (With Portal Login)</div>
              <button type="button" onClick={() => setShowAddWorker(false)} aria-label="Close"><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input required placeholder="Full Name*" value={workerForm.name} onChange={(e) => setWorkerForm({ ...workerForm, name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white" />
              <input required placeholder="10-Digit Phone*" value={workerForm.phone} onChange={(e) => setWorkerForm({ ...workerForm, phone: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white" />
              <input placeholder="Skills (Boat, First Aid)" value={workerForm.skills} onChange={(e) => setWorkerForm({ ...workerForm, skills: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white" />
              <input required minLength={4} maxLength={12} placeholder="Login PIN* (e.g. 1234)" value={workerForm.login_pin} onChange={(e) => setWorkerForm({ ...workerForm, login_pin: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono" />
            </div>
            <AddressSelector value={workerAddr} onChange={setWorkerAddr} mode="form" showHouseAddress={false} compact />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddWorker(false)} className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white">Cancel</button>
              <button type="submit" className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold">Add Volunteer &amp; Generate ID</button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {volunteers.map((v) => (
            <div key={v.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2.5">
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-[#0F172A]">{v.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">{v.volunteer_code} • {v.phone}</div>
                  </div>
                  <span className={`font-bold shrink-0 ${v.verification_status === 'Verified' ? 'text-emerald-700' : 'text-amber-700'}`}>
                    <ShieldCheck className="w-3.5 h-3.5 inline mr-0.5" />
                    {v.verification_status === 'Verified' ? 'Verified' : 'Pending'}
                  </span>
                </div>
                <div className="text-slate-600">{[v.mandal_name, v.district_name || v.assigned_area].filter(Boolean).join(', ')}</div>
                <div className="text-slate-500">{v.skills}</div>
                <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-semibold">
                  <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-800">
                    ● {volunteerAvailabilityLabel(v.availability)}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800">
                    {v.active_tasks} active / {v.completed_tasks} done
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-800">
                    {v.reports_submitted || 0} reports ({v.reports_verified || 0} verified)
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200/80">
                <button
                  onClick={() => openAnalysis(v)}
                  disabled={analysisBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F2942] text-white text-[11px] font-bold hover:bg-[#193d5f]"
                >
                  <BarChart3 className="w-3 h-3" /> Analyze Reports
                </button>
                {canVerifyWorkers && (
                  <button
                    onClick={() => handleToggleVerify(v)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    {v.verification_status === 'Verified' ? 'Unverify' : 'Verify'}
                  </button>
                )}
                {canManageWorkers && (
                  <button
                    onClick={() => {
                      setPinTarget(v);
                      setNewPin('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    <KeyRound className="w-3 h-3" /> PIN
                  </button>
                )}
                {canManageWorkers && v.availability !== 'On Task' && (
                  <button
                    onClick={() => handleToggleAvailability(v)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    {v.availability === 'Offline' ? 'Set Ready' : 'Off Duty'}
                  </button>
                )}
                {canRemoveWorkers && (
                  <button
                    onClick={() => handleRemoveVolunteer(v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-red-200 text-[11px] font-bold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="w-3 h-3" /> Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Assigned Tasks & Live Reaching Status */}
      <div className="space-y-3">
        <h2 className="text-base font-extrabold text-[#0F172A]">Live Task &amp; Reaching Status ({tasks.length})</h2>
        {tasks.length === 0 ? (
          <div className="card-clean p-6 text-center text-xs text-slate-500">
            No tasks have been assigned yet.
          </div>
        ) : (
          tasks.map((t) => (
            <div key={t.id} className="card-clean p-4 flex flex-col gap-3">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-500">{t.task_code}</span>
                    <SeverityBadge severity={t.priority} />
                    <TaskStatusBadge status={t.status} />
                    {t.household_status && <HouseholdStatusBadge status={t.household_status} />}
                  </div>
                  <div className="text-sm font-extrabold text-[#0F172A]">{t.title}</div>
                  <div className="text-xs text-slate-700">{t.assistance_description}</div>
                  <div className="text-xs text-slate-500">
                    Address: <strong>{t.location}</strong> • Volunteer:{' '}
                    <strong>
                      {t.volunteer_name
                        ? `${t.volunteer_name} (${t.volunteer_code || ''})`
                        : t.status === 'Completed' || t.status === 'Escalated'
                        ? 'Volunteer removed after closure'
                        : 'Unassigned — please assign'}
                    </strong>
                  </div>
                  {(t.en_route_at || t.reached_at || t.completed_at) && (
                    <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 pt-0.5">
                      {t.en_route_at && <span><strong>Left:</strong> {t.en_route_at}</span>}
                      {t.reached_at && <span><strong>Reached:</strong> {t.reached_at}</span>}
                      {t.completed_at && <span><strong>Closed:</strong> {t.completed_at}</span>}
                    </div>
                  )}
                  {(t.issue_outcome || t.follow_up_notes) && (
                    <div className="text-xs bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-slate-800">
                      {t.issue_outcome && <div className="font-bold text-[#0F2942]">{t.issue_outcome}</div>}
                      {t.follow_up_notes && <div>{t.follow_up_notes}</div>}
                    </div>
                  )}
                </div>

                {canManageVisits && t.status !== 'Completed' && t.status !== 'Escalated' && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {t.status === 'Pending' && t.assigned_volunteer_id && (
                      <button onClick={() => updateTask(t, 'Accepted')} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                      </button>
                    )}
                    {(t.status === 'Accepted') && (
                      <button onClick={() => updateTask(t, 'On the Way')} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">
                        <Navigation className="w-3.5 h-3.5" /> On the Way
                      </button>
                    )}
                    {(t.status === 'Accepted' || t.status === 'On the Way') && (
                      <button onClick={() => updateTask(t, 'Reached')} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-purple-700 text-white text-xs font-bold">
                        <MapPin className="w-3.5 h-3.5" /> Reached
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setCompleteModal(t);
                        setCompleteMode('Completed');
                        setVisitOutcome('Family Safe & Assisted');
                        setVisitStatus('Confirmed Safe');
                        setVisitNotes('Volunteer visited and resolved the issue.');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" /> Resolve
                    </button>
                    <button
                      onClick={() => {
                        setCompleteModal(t);
                        setCompleteMode('Escalated');
                        setVisitOutcome('Needs Heavy Rescue / Boat');
                        setVisitStatus('Assistance Required');
                        setVisitNotes('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-bold"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> Escalate
                    </button>
                  </div>
                )}
              </div>

              {t.timeline?.length > 0 && (
                <details className="text-xs text-slate-600 border-t border-slate-100 pt-2">
                  <summary className="cursor-pointer font-bold text-slate-700">Status Timeline ({t.timeline.length})</summary>
                  <ul className="mt-2 space-y-1 pl-3 border-l-2 border-slate-200">
                    {t.timeline.map((ev: any, idx: number) => (
                      <li key={idx}>
                        <strong>{ev.status}</strong> — {ev.note} <span className="text-slate-400">({ev.at} • {ev.actor})</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ))
        )}
      </div>

      {/* Volunteer Analysis Modal */}
      {analysisData && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-4 max-h-[88vh] overflow-y-auto text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold text-[#0F172A]">
                  Volunteer Report Analysis — {analysisData.volunteer.name} ({analysisData.volunteer.volunteer_code})
                </h3>
                <p className="text-slate-500">
                  {[analysisData.volunteer.mandal_name, analysisData.volunteer.district_name].filter(Boolean).join(', ')} • {analysisData.volunteer.phone}
                </p>
              </div>
              <button onClick={() => setAnalysisData(null)} aria-label="Close"><X className="w-5 h-5 text-slate-400" /></button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                <div className="text-xl font-extrabold text-[#0F2942]">{analysisData.summary.completed_tasks}/{analysisData.summary.total_tasks}</div>
                <div className="text-[11px] text-slate-600">Tasks Resolved</div>
              </div>
              <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-center">
                <div className="text-xl font-extrabold text-purple-800">{analysisData.summary.reports_submitted}</div>
                <div className="text-[11px] text-purple-800">Reports Submitted</div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                <div className="text-xl font-extrabold text-emerald-800">{analysisData.summary.reports_verified}</div>
                <div className="text-[11px] text-emerald-800">Confirmed True</div>
              </div>
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-center">
                <div className="text-xl font-extrabold text-blue-800">
                  {analysisData.summary.verified_accuracy_pct !== null ? `${analysisData.summary.verified_accuracy_pct}%` : '—'}
                </div>
                <div className="text-[11px] text-blue-800">Report Accuracy</div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-extrabold text-sm text-[#0F172A]">Reports Submitted by This Volunteer ({analysisData.reports.length})</h4>
              {analysisData.reports.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-50 text-slate-500 text-center">No field reports submitted yet.</div>
              ) : (
                analysisData.reports.map((r: any) => (
                  <div key={r.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#0F172A]">{r.report_code} • {r.reported_category || r.ai_suggested_category}</span>
                      <span className={`px-2 py-0.5 rounded-full font-bold ${
                        r.verification_status === 'Verified' ? 'bg-emerald-100 text-emerald-800'
                        : r.verification_status === 'Dismissed' ? 'bg-slate-200 text-slate-700'
                        : 'bg-amber-100 text-amber-900'
                      }`}>{r.verification_status}</span>
                    </div>
                    <p className="text-slate-800">{r.description}</p>
                    <div className="text-slate-500">{r.ai_explanation}</div>
                    {r.officer_analysis_note && (
                      <div className="p-2 rounded bg-blue-50 border border-blue-200 text-blue-950">
                        <strong>Officer Analysis:</strong> {r.officer_analysis_note}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reset PIN Modal */}
      {pinTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleResetPin} className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-3 text-sm">
            <h3 className="text-base font-extrabold text-[#0F172A]">Reset Login PIN — {pinTarget.name}</h3>
            <p className="text-xs text-slate-500">Volunteer ID: <code>{pinTarget.volunteer_code}</code>. Existing sessions will be signed out.</p>
            <input
              required
              minLength={4}
              maxLength={12}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder="Enter new 4–6 digit PIN"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-mono"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPinTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold">Save New PIN</button>
            </div>
          </form>
        </div>
      )}

      {/* Complete / Escalate Modal */}
      {completeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={submitComplete} className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-[#0F172A]">
              {completeMode === 'Completed' ? `Resolve Task (${completeModal.task_code})` : `Escalate Task (${completeModal.task_code})`}
            </h3>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Outcome</label>
              <input value={visitOutcome} onChange={(e) => setVisitOutcome(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            {completeModal.household_id && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Family&apos;s Safety Status</label>
                <select value={visitStatus} onChange={(e) => setVisitStatus(e.target.value as any)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold bg-white">
                  <option value="Confirmed Safe">Family Has Confirmed They Are Safe</option>
                  <option value="Assistance Required">Family Still Needs Emergency Help</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Notes</label>
              <textarea required rows={3} value={visitNotes} onChange={(e) => setVisitNotes(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCompleteModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">Cancel</button>
              <button type="submit" className={`px-4 py-2 rounded-xl text-white text-xs font-bold ${completeMode === 'Completed' ? 'bg-emerald-600' : 'bg-red-600'}`}>
                Save Update
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
