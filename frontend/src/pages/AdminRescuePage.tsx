import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { CheckCircle2, PlayCircle, ClipboardCheck, UserPlus, ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { HouseholdStatusBadge, SeverityBadge, TaskStatusBadge } from '../components/StatusBadge';

export const AdminRescuePage: React.FC = () => {
  const { selectedArea } = useOutletContext<{ selectedArea: string }>();
  const { refreshTick, triggerRefresh, notify } = useApp();

  const [volunteers, setVolunteers] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [households, setHouseholds] = useState<any[]>([]);
  const [hhId, setHhId] = useState('');
  const [volId, setVolId] = useState('');
  const [note, setNote] = useState('');

  const [completeModal, setCompleteModal] = useState<any>(null);
  const [visitStatus, setVisitStatus] = useState<'Confirmed Safe' | 'Assistance Required'>('Confirmed Safe');
  const [visitNotes, setVisitNotes] = useState('');

  useEffect(() => {
    Promise.all([
      api.getVolunteers(selectedArea),
      api.getTasks({ area: selectedArea }),
      api.getHouseholds({ area: selectedArea }),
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
  }, [selectedArea, refreshTick]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    const hh = households.find((h) => h.id === Number(hhId));
    if (!hh) return;
    try {
      await api.createTask({
        household_id: hh.id,
        title: `Door-to-Door Check — ${hh.head_name}`,
        location: `${hh.address}, ${hh.village}`,
        area: hh.area,
        assistance_description: note.trim() || `Verify safety & assist ${hh.head_name} (${hh.response_status}).`,
        priority: hh.response_status === 'Assistance Required' ? 'Critical' : 'High',
        assigned_volunteer_id: Number(volId) || null,
      });
      notify('success', `Rescue task created for ${hh.head_name}.`);
      setNote('');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const updateTask = async (task: any, status: 'Accepted' | 'In Progress') => {
    try {
      await api.updateTask(task.id, { status, assigned_volunteer_id: task.assigned_volunteer_id || 1 });
      notify('success', `${task.task_code} marked ${status}.`);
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
      notify('success', `Task completed & household marked ${visitStatus}.`);
      setCompleteModal(null);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Rescue &amp; Volunteers</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Dispatch verified responders and track field visits through completion.
        </p>
      </div>

      {/* Dispatch Bar */}
      <form onSubmit={handleAssign} className="card-clean p-5 space-y-3">
        <div className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-blue-700" /> Dispatch Volunteer / Rescue Team
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
          <select value={hhId} onChange={(e) => setHhId(e.target.value)} className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white">
            {households.map((h) => (
              <option key={h.id} value={h.id}>
                {h.household_code} — {h.head_name} ({h.response_status})
              </option>
            ))}
          </select>
          <select value={volId} onChange={(e) => setVolId(e.target.value)} className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white">
            {volunteers
              .filter((v) => v.verification_status === 'Verified')
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} — {v.village} ({v.availability})
                </option>
              ))}
          </select>
          <button type="submit" className="px-4 py-2.5 rounded-xl bg-[#0F2942] text-white font-bold hover:bg-[#193d5f]">
            Assign Task
          </button>
        </div>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional instructions (e.g., bring wheelchair, oxygen battery, ORS packets)..."
          className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
        />
      </form>

      {/* Active Tasks */}
      <div className="space-y-3">
        {tasks.map((t) => (
          <div key={t.id} className="card-clean p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-500">{t.task_code}</span>
                <SeverityBadge severity={t.priority} />
                <TaskStatusBadge status={t.status} />
                {t.household_status && <HouseholdStatusBadge status={t.household_status} />}
              </div>
              <div className="text-sm font-extrabold text-[#0F172A]">{t.title}</div>
              <div className="text-xs text-slate-600">{t.assistance_description}</div>
              <div className="text-xs text-slate-500">
                {t.location} • Responder: <strong>{t.volunteer_name || 'Unassigned'}</strong>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              {t.status === 'Pending' && (
                <button onClick={() => updateTask(t, 'Accepted')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                </button>
              )}
              {t.status === 'Accepted' && (
                <button onClick={() => updateTask(t, 'In Progress')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold">
                  <PlayCircle className="w-3.5 h-3.5" /> Start Visit
                </button>
              )}
              {(t.status === 'Accepted' || t.status === 'In Progress') && (
                <button
                  onClick={() => {
                    setCompleteModal(t);
                    setVisitStatus('Confirmed Safe');
                    setVisitNotes('Visited household; resident safe and assisted.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" /> Complete Visit
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Responder Roster */}
      <div className="card-clean p-5 space-y-3">
        <h2 className="text-base font-extrabold text-[#0F172A]">Volunteer Roster</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {volunteers.map((v) => (
            <div key={v.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#0F172A]">{v.name}</span>
                <span className={`font-bold ${v.verification_status === 'Verified' ? 'text-emerald-700' : 'text-amber-700'}`}>
                  <ShieldCheck className="w-3.5 h-3.5 inline mr-0.5" />
                  {v.verification_status}
                </span>
              </div>
              <div className="text-slate-600">{v.village} • {v.phone}</div>
              <div className="text-slate-500">{v.skills}</div>
              <div className="pt-1 font-semibold text-slate-700">
                ● {v.availability} ({v.active_tasks} active / {v.completed_tasks} done)
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Complete Visit Modal */}
      {completeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={submitComplete} className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-[#0F172A]">Complete Visit — {completeModal.task_code}</h3>
            {completeModal.household_id && (
              <select value={visitStatus} onChange={(e) => setVisitStatus(e.target.value as any)} className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold">
                <option value="Confirmed Safe">Mark Household Confirmed Safe</option>
                <option value="Assistance Required">Still Needs Assistance</option>
              </select>
            )}
            <textarea required rows={3} value={visitNotes} onChange={(e) => setVisitNotes(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCompleteModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Save &amp; Complete</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
