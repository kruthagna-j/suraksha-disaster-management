import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Building2, Plus, Download, Trash2, Pencil, X, Minus, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { AddressSelector, AdminAddressValue, EMPTY_ADDRESS } from '../components/AddressSelector';

const STATUS_BADGE: Record<string, string> = {
  Open: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Full: 'bg-amber-100 text-amber-900 border-amber-200',
  Closed: 'bg-slate-200 text-slate-700 border-slate-300',
  Active: 'bg-red-100 text-red-800 border-red-200',
};

const KIND_LABEL: Record<string, string> = {
  Shelter: 'Safe Shelter',
  'Assistance Point': 'Emergency Aid Point',
  Incident: 'Reported Emergency Location',
};

export const AdminSheltersPage: React.FC = () => {
  const { selectedDistrictCode } = useOutletContext<{ selectedDistrictCode: string }>();
  const { official, refreshTick, triggerRefresh, notify } = useApp();
  const perms = official?.permissions;
  const canManage = !!perms?.can_manage_shelters;
  const canDelete = official?.department === 'District Authority';

  const [shelters, setShelters] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<any>(null);

  const [addr, setAddr] = useState<AdminAddressValue>({ ...EMPTY_ADDRESS });
  const [addrErrs, setAddrErrs] = useState<
    Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>>
  >({});
  const [form, setForm] = useState({
    name: '',
    kind: 'Shelter' as 'Shelter' | 'Assistance Point' | 'Incident',
    capacity: 150,
    occupied: 0,
    status: 'Open' as 'Open' | 'Full' | 'Closed' | 'Active',
    description: '',
  });

  const [editForm, setEditForm] = useState({
    name: '',
    capacity: 100,
    occupied: 0,
    status: 'Open' as 'Open' | 'Full' | 'Closed' | 'Active',
    description: '',
  });

  const loadShelters = () => {
    setLoading(true);
    api
      .getShelters(selectedDistrictCode || undefined)
      .then((res) => setShelters(res.shelters || []))
      .catch((err) => notify('error', err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadShelters();
  }, [selectedDistrictCode, refreshTick]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>> = {};
    if (!addr.state_code) errs.state = 'Please choose a State.';
    if (!addr.district_code) errs.district = 'Please choose a District.';
    setAddrErrs(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      await api.createShelter({
        name: form.name.trim(),
        kind: form.kind,
        capacity: Number(form.capacity),
        occupied: Number(form.occupied),
        status: form.kind === 'Incident' ? 'Active' : form.status,
        description: form.description.trim(),
        state_code: addr.state_code,
        state_name: addr.state_name,
        district_code: addr.district_code,
        district_name: addr.district_name,
        mandal_code: addr.mandal_code,
        mandal_name: addr.mandal_name,
        village_code: addr.village_code,
        village_name: addr.village_name,
      });
      notify('success', `Added ${form.name.trim()} to Safe Shelters.`);
      setShowAdd(false);
      setForm({ name: '', kind: 'Shelter', capacity: 150, occupied: 0, status: 'Open', description: '' });
      setAddr({ ...EMPTY_ADDRESS });
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const quickAdjust = async (s: any, delta: number) => {
    const nextOccupied = Math.max(0, Math.min(s.capacity || 0, (s.occupied || 0) + delta));
    const nextStatus =
      s.kind === 'Incident'
        ? s.status
        : nextOccupied >= (s.capacity || 0) && (s.capacity || 0) > 0
        ? 'Full'
        : s.status === 'Full'
        ? 'Open'
        : s.status;
    try {
      await api.updateShelter(s.id, { occupied: nextOccupied, status: nextStatus });
      notify('success', `Updated people staying at ${s.name}: ${nextOccupied} / ${s.capacity}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const openEdit = (s: any) => {
    setEditing(s);
    setEditForm({
      name: s.name,
      capacity: s.capacity ?? 0,
      occupied: s.occupied ?? 0,
      status: s.status,
      description: s.description || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await api.updateShelter(editing.id, {
        name: editForm.name.trim(),
        capacity: Number(editForm.capacity),
        occupied: Number(editForm.occupied),
        status: editForm.status,
        description: editForm.description.trim(),
      });
      notify('success', `Updated ${editForm.name.trim()}.`);
      setEditing(null);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleDelete = async (s: any) => {
    if (!window.confirm(`Remove "${s.name}" permanently from the shelter directory?`)) return;
    try {
      await api.deleteShelter(s.id);
      notify('success', `Removed ${s.name}.`);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleExport = async () => {
    try {
      await api.downloadCsv('shelters');
      notify('success', 'Downloaded shelters CSV.');
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const shelterOnly = shelters.filter((s) => s.kind !== 'Incident');
  const openCount = shelterOnly.filter((s) => s.status === 'Open').length;
  const fullCount = shelterOnly.filter((s) => s.status === 'Full').length;
  const freeSpaces = shelterOnly
    .filter((s) => s.status === 'Open')
    .reduce((acc, s) => acc + Math.max(0, (s.capacity || 0) - (s.occupied || 0)), 0);
  const emergencyCount = shelters.filter((s) => s.kind === 'Incident').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Safe Shelters &amp; Aid Points</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Track open government schools, relief camps, free bed spaces, and reported emergency locations. Open shelters appear immediately on the public Family Home Screen.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
          {canManage && (
            <button
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f] whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Add Safe Shelter or Aid Point
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card-clean p-4">
          <div className="text-xs font-semibold text-slate-500">Open Safe Shelters</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{openCount}</div>
        </div>
        <div className="card-clean p-4">
          <div className="text-xs font-semibold text-slate-500">Full Shelters</div>
          <div className="text-2xl font-extrabold text-amber-700 mt-1">{fullCount}</div>
        </div>
        <div className="card-clean p-4">
          <div className="text-xs font-semibold text-slate-500">Free Spaces Available</div>
          <div className="text-2xl font-extrabold text-[#0F2942] mt-1">{freeSpaces}</div>
        </div>
        <div className="card-clean p-4">
          <div className="text-xs font-semibold text-slate-500">Reported Emergency Locations</div>
          <div className="text-2xl font-extrabold text-red-700 mt-1">{emergencyCount}</div>
        </div>
      </div>

      {!canManage && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          Your department ({official?.department}) has read-only access to safe shelters. District Authority and Rescue officers update occupancy and open/close shelters.
        </div>
      )}

      {showAdd && canManage && (
        <form onSubmit={handleCreate} className="card-clean p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-[#0F172A]">Add a New Safe Shelter or Location</h2>
            <button type="button" onClick={() => setShowAdd(false)} aria-label="Close form">
              <X className="w-5 h-5 text-slate-400" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">Building or Location Name*</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="For example: Zilla Parishad High School Relief Camp"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Type*</label>
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value as any })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white"
              >
                <option value="Shelter">Safe Shelter</option>
                <option value="Assistance Point">Emergency Aid Point (Food / Water / Medicine)</option>
                <option value="Incident">Reported Emergency Location (Map Pin)</option>
              </select>
            </div>
            {form.kind !== 'Incident' && (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Total Capacity (People)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.capacity}
                    onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">People Staying Right Now</label>
                  <input
                    type="number"
                    min={0}
                    value={form.occupied}
                    onChange={(e) => setForm({ ...form, occupied: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Current Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as any })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Open">Open — Accepting Families</option>
                    <option value="Full">Full — No Spaces Left</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
              </>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="text-xs font-bold text-slate-700">Official Administrative Location*</div>
            <AddressSelector
              value={addr}
              onChange={(next) => {
                setAddr(next);
                setAddrErrs({});
              }}
              mode="form"
              showHouseAddress={false}
              showCodes
              errors={addrErrs}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Facilities &amp; Helpful Details</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Drinking water, food, first aid, electricity backup, contact person..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f]">
              Save Location
            </button>
          </div>
        </form>
      )}

      {loading && shelters.length === 0 ? (
        <div className="card-clean p-8 text-center text-sm text-slate-500">Loading shelters...</div>
      ) : shelters.length === 0 ? (
        <div className="card-clean p-10 text-center space-y-2">
          <Building2 className="w-9 h-9 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">No shelters or aid points listed yet.</div>
          <p className="text-xs text-slate-500">
            Add schools, community halls, or emergency aid points so families can see where to go safely.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {shelters.map((s) => {
            const cap = Number(s.capacity || 0);
            const occ = Number(s.occupied || 0);
            const pct = cap > 0 ? Math.min(100, Math.round((occ / cap) * 100)) : 0;
            const free = Math.max(0, cap - occ);
            return (
              <div key={s.id} className="card-clean p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                        {KIND_LABEL[s.kind] || s.kind}
                      </span>
                      <h3 className="text-base font-extrabold text-[#0F172A]">{s.name}</h3>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full border text-[11px] font-bold shrink-0 ${STATUS_BADGE[s.status] || 'bg-slate-100 text-slate-700'}`}>
                      {s.status === 'Open' ? 'Open' : s.status === 'Full' ? 'Full' : s.status === 'Closed' ? 'Closed' : 'Active'}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-700">
                    {[s.village_name || s.village, s.mandal_name, s.district_name || s.area, s.state_name].filter(Boolean).join(', ')}
                  </div>
                  {s.description && <p className="text-xs text-slate-600">{s.description}</p>}

                  {s.kind !== 'Incident' && cap > 0 && (
                    <div className="pt-1 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                        <span>{occ} / {cap} people staying</span>
                        <span className={free > 0 ? 'text-emerald-700' : 'text-amber-700'}>
                          {free > 0 ? `${free} spaces free` : 'No spaces left'}
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full transition-all ${pct >= 100 ? 'bg-amber-500' : pct >= 80 ? 'bg-orange-500' : 'bg-emerald-600'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    {s.kind !== 'Incident' ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => quickAdjust(s, -10)}
                          aria-label={`Reduce people staying at ${s.name} by 10`}
                          className="inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          title="Reduce count by 10"
                        >
                          <Minus className="w-3 h-3" /> 10
                        </button>
                        <button
                          onClick={() => quickAdjust(s, 10)}
                          aria-label={`Increase people staying at ${s.name} by 10`}
                          className="inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          title="Increase count by 10"
                        >
                          <Plus className="w-3 h-3" /> 10
                        </button>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Shown on Safety Map
                      </span>
                    )}
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => openEdit(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      {canDelete && (
                        <button
                          onClick={() => handleDelete(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs font-bold text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="w-3 h-3" /> Remove
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEdit} className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#0F172A]">Edit Shelter Details</h3>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Building or Location Name*</label>
              <input
                required
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            {editing.kind !== 'Incident' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Capacity</label>
                  <input
                    type="number"
                    min={0}
                    value={editForm.capacity}
                    onChange={(e) => setEditForm({ ...editForm, capacity: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">People Staying</label>
                  <input
                    type="number"
                    min={0}
                    value={editForm.occupied}
                    onChange={(e) => setEditForm({ ...editForm, occupied: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
              <select
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              >
                <option value="Open">Open — Accepting Families</option>
                <option value="Full">Full — No Spaces Left</option>
                <option value="Closed">Closed</option>
                {editing.kind === 'Incident' && <option value="Active">Active Emergency</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Facilities &amp; Notes</label>
              <textarea
                rows={2}
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
