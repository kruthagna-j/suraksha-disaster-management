import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { CheckCircle2, PlayCircle, ClipboardCheck, UserPlus, ShieldCheck, Download, Plus, X } from 'lucide-react';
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

  const [volunteers, setVolunteers] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [households, setHouseholds] = useState<any[]>([]);
  const [hhId, setHhId] = useState('');
  const [volId, setVolId] = useState('');
  const [note, setNote] = useState('');

  const [showAddWorker, setShowAddWorker] = useState(false);
  const [workerAddr, setWorkerAddr] = useState<AdminAddressValue>({ ...EMPTY_ADDRESS });
  const [workerForm, setWorkerForm] = useState({
    name: '',
    phone: '',
    skills: 'First Aid, Safety Checks',
  });

  const [completeModal, setCompleteModal] = useState<any>(null);
  const [visitStatus, setVisitStatus] = useState<'Confirmed Safe' | 'Assistance Required'>('Confirmed Safe');
  const [visitNotes, setVisitNotes] = useState('');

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
        if (!hhId && hList.length > 0) {
          const urgent = hList.find((h: any) => h.response_status !== 'Confirmed Safe') || hList[0];
          setHhId(String(urgent.id));
        }
        if (!volId && vList.length > 0) {
          const avail = vList.find((v: any) => v.verification_status === 'Verified') || vList[0];
          setVolId(String(avail.id));
        }
      })
      .catch((err) => notify('error', err.message));
  }, [selectedDistrictCode, refreshTick]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    const hh = households.find((h) => h.id === Number(hhId));
    if (!hh) return;
    const locText = [hh.house_address || hh.address, hh.village_name || hh.village, hh.mandal_name, hh.district_name]
      .filter(Boolean)
      .join(', ');
    try {
      await api.createTask({
        household_id: hh.id,
        title: `Rescue Team's Visit to ${hh.head_name}`,
        location: locText,
        area: hh.district_name || hh.area,
        assistance_description: note.trim() || `Visit this family and check their safety (${householdStatusLabel(hh.response_status)}).`,
        priority: hh.response_status === 'Assistance Required' ? 'Critical' : 'High',
        assigned_volunteer_id: Number(volId) || null,
      });
      notify('success', `Rescue team assigned to ${hh.head_name}.`);
      setNote('');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const updateTask = async (task: any, status: 'Accepted' | 'In Progress') => {
    try {
      await api.updateTask(task.id, { status, assigned_volunteer_id: task.assigned_volunteer_id || 1 });
      notify('success', status === 'Accepted' ? 'Visit accepted by rescue worker.' : 'Marked: Rescue team is visiting now.');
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
        status: 'Completed',
        follow_up_notes: visitNotes,
        household_status_update: completeModal.household_id ? visitStatus : undefined,
      });
      notify('success', `Visit finished. Status updated to: ${householdStatusLabel(visitStatus)}.`);
      setCompleteModal(null);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleAddWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workerAddr.district_code) {
      notify('warning', 'Please choose the rescue worker\'s district.');
      return;
    }
    try {
      await api.createVolunteer({
        name: workerForm.name.trim(),
        phone: workerForm.phone.trim(),
        skills: workerForm.skills.trim(),
        state_code: workerAddr.state_code || '36',
        state_name: workerAddr.state_name || 'Telangana',
        district_code: workerAddr.district_code,
        district_name: workerAddr.district_name,
        mandal_code: workerAddr.mandal_code,
        mandal_name: workerAddr.mandal_name,
      });
      notify(
        'success',
        canVerifyWorkers
          ? `Added verified rescue worker ${workerForm.name.trim()}.`
          : `Added ${workerForm.name.trim()}. Waiting for District Authority verification.`
      );
      setWorkerForm({ name: '', phone: '', skills: 'First Aid, Safety Checks' });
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
      notify('success', `${v.name} marked as ${next === 'Verified' ? 'Verified' : 'Waiting for Verification'}.`);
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

  const handleExportVisits = async () => {
    try {
      await api.downloadCsv('visits');
      notify('success', 'Downloaded rescue visits CSV.');
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Rescue Teams &amp; Visits</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Assign a rescue team to a family and follow each rescue team&apos;s visit until the family is safe.
          </p>
        </div>
        <button
          onClick={handleExportVisits}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
        >
          <Download className="w-4 h-4" /> Export Visits CSV
        </button>
      </div>

      {!canManageVisits ? (
        <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          Your department ({official?.department}) has read-only visibility into rescue visits. District Authority and Rescue / NDRF-SDRF officers assign teams and update visit outcomes.
        </div>
      ) : (
        <form onSubmit={handleAssign} className="card-clean p-5 space-y-3">
        <div className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-blue-700" /> Assign a Rescue Team to This Family
        </div>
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
            <label className="block text-xs font-bold text-slate-700 mb-1">Choose Assigned Rescue Worker</label>
            <select value={volId} onChange={(e) => setVolId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
              {volunteers
                .filter((v) => v.verification_status === 'Verified')
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {v.district_name || v.village} ({volunteerAvailabilityLabel(v.availability)})
                  </option>
                ))}
            </select>
          </div>
          <div className="flex items-end">
            <button type="submit" className="w-full px-4 py-2.5 rounded-xl bg-[#0F2942] text-white font-bold hover:bg-[#193d5f]">
              Assign Rescue Visit
            </button>
          </div>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Instructions for the Rescue Team (optional)</label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="For example: Bring drinking water, medicine, or a wheelchair..."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        </form>
      )}

      <div className="space-y-3">
        <h2 className="text-base font-extrabold text-[#0F172A]">Rescue Team&apos;s Visits to Families ({tasks.length})</h2>
        {tasks.length === 0 ? (
          <div className="card-clean p-6 text-center text-xs text-slate-500">
            No rescue team visits have been assigned yet.
          </div>
        ) : (
          tasks.map((t) => (
          <div key={t.id} className="card-clean p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-500">{t.task_code}</span>
                <SeverityBadge severity={t.priority} />
                <TaskStatusBadge status={t.status} />
                {t.household_status && <HouseholdStatusBadge status={t.household_status} />}
              </div>
              <div className="text-sm font-extrabold text-[#0F172A]">{t.title}</div>
              <div className="text-xs text-slate-700">{t.assistance_description}</div>
              <div className="text-xs text-slate-500">
                Address: <strong>{t.location}</strong> • Assigned Rescue Worker:{' '}
                <strong>{t.volunteer_name || 'Not assigned yet'}</strong>
              </div>
              {t.follow_up_notes && (
                <div className="text-xs bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-slate-800">
                  <strong>Visit Report:</strong> {t.follow_up_notes}
                </div>
              )}
            </div>

            {canManageVisits && (
              <div className="flex flex-wrap gap-2 shrink-0">
                {t.status === 'Pending' && (
                  <button onClick={() => updateTask(t, 'Accepted')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Accept Visit
                  </button>
                )}
                {t.status === 'Accepted' && (
                  <button onClick={() => updateTask(t, 'In Progress')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold">
                    <PlayCircle className="w-3.5 h-3.5" /> Start Visit Now
                  </button>
                )}
                {(t.status === 'Accepted' || t.status === 'In Progress') && (
                  <button
                    onClick={() => {
                      setCompleteModal(t);
                      setVisitStatus('Confirmed Safe');
                      setVisitNotes('Rescue team met the family. They are safe and assisted.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" /> Finish Visit &amp; Update Safety
                  </button>
                )}
              </div>
            )}
          </div>
          ))
        )}
      </div>

      <div className="card-clean p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[#0F172A]">All Registered Rescue Workers ({volunteers.length})</h2>
          {canManageWorkers && (
            <button
              onClick={() => setShowAddWorker((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" /> Add Rescue Worker
            </button>
          )}
        </div>

        {showAddWorker && canManageWorkers && (
          <form onSubmit={handleAddWorker} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <div className="text-xs font-extrabold text-[#0F2942]">Register a New Rescue Worker / Volunteer</div>
              <button type="button" onClick={() => setShowAddWorker(false)} aria-label="Close"><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input required placeholder="Full Name*" value={workerForm.name} onChange={(e) => setWorkerForm({ ...workerForm, name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white" />
              <input required placeholder="Phone Number*" value={workerForm.phone} onChange={(e) => setWorkerForm({ ...workerForm, phone: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white" />
              <input placeholder="Skills (e.g. Boat, First Aid)" value={workerForm.skills} onChange={(e) => setWorkerForm({ ...workerForm, skills: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white" />
            </div>
            <AddressSelector value={workerAddr} onChange={setWorkerAddr} mode="form" showHouseAddress={false} compact />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddWorker(false)} className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white">Cancel</button>
              <button type="submit" className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold">Save Worker</button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {volunteers.map((v) => (
            <div key={v.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#0F172A]">{v.name}</span>
                <span className={`font-bold shrink-0 ${v.verification_status === 'Verified' ? 'text-emerald-700' : 'text-amber-700'}`}>
                  <ShieldCheck className="w-3.5 h-3.5 inline mr-0.5" />
                  {v.verification_status === 'Verified' ? 'Verified' : 'Pending'}
                </span>
              </div>
              <div className="text-slate-600">{[v.mandal_name, v.district_name || v.assigned_area].filter(Boolean).join(', ')} • {v.phone}</div>
              <div className="text-slate-500">{v.skills}</div>
              <div className="pt-1 font-semibold text-slate-800">
                ● {volunteerAvailabilityLabel(v.availability)} ({v.active_tasks} ongoing / {v.completed_tasks} finished)
              </div>
              {(canManageWorkers || canVerifyWorkers) && (
                <div className="flex flex-wrap gap-1.5 pt-1.5 border-t border-slate-200/70">
                  {canVerifyWorkers && (
                    <button
                      onClick={() => handleToggleVerify(v)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      {v.verification_status === 'Verified' ? 'Mark Pending' : 'Verify Worker'}
                    </button>
                  )}
                  {canManageWorkers && v.availability !== 'On Task' && (
                    <button
                      onClick={() => handleToggleAvailability(v)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      {v.availability === 'Offline' ? 'Set Available' : 'Set Offline'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {completeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={submitComplete} className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-[#0F172A]">Finish Rescue Team&apos;s Visit ({completeModal.task_code})</h3>
            {completeModal.household_id && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Family&apos;s Safety Status After Visit</label>
                <select value={visitStatus} onChange={(e) => setVisitStatus(e.target.value as any)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold bg-white">
                  <option value="Confirmed Safe">Family Has Confirmed They Are Safe</option>
                  <option value="Assistance Required">Family Still Needs Emergency Help</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Short Note About the Visit</label>
              <textarea required rows={3} value={visitNotes} onChange={(e) => setVisitNotes(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCompleteModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Save &amp; Finish Visit</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
