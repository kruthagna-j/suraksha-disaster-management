import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  UserPlus,
  Users,
  ShieldCheck,
  FileText,
  Download,
  ExternalLink,
  RefreshCw,
  Server,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { api, OfficialUser } from '../api/client';
import { useApp } from '../context/AppContext';

type Tab = 'account' | 'gateways' | 'officers' | 'audit';

const PERM_LABELS: [keyof NonNullable<OfficialUser['permissions']>, string][] = [
  ['can_draft_warnings', 'Write draft official warnings'],
  ['can_review_approve_publish', 'Approve and send warnings live to the public'],
  ['can_cancel_warnings', 'Send All Clear and cancel live warnings'],
  ['can_check_unconfirmed', 'Flag families whose safety is still unconfirmed'],
  ['can_manage_families', 'Add or edit family details and addresses'],
  ['can_delete_families', 'Remove family records permanently'],
  ['can_verify_reports', 'Confirm or dismiss public reports'],
  ['can_manage_rescue_visits', 'Assign rescue teams and update visit status'],
  ['can_manage_workers', 'Add rescue workers and toggle availability'],
  ['can_verify_workers', 'Verify or un-verify rescue workers'],
  ['can_manage_shelters', 'Add and update safe shelter occupancy'],
  ['can_manage_officers', 'Create, activate, or deactivate officer accounts'],
  ['can_view_audit_log', 'View and export officer activity audit logs'],
  ['can_clear_or_reset_cases', 'Clear all cases or load sample records'],
];

const EXPORT_DATASETS = [
  { id: 'families', label: 'All Registered Families' },
  { id: 'reports', label: 'Public Emergency Reports' },
  { id: 'alerts', label: 'Official Warnings & All-Clear History' },
  { id: 'calls', label: '1077 / 112 Helpline Phone Calls' },
  { id: 'relays', label: 'Messages Sent Through Volunteers' },
  { id: 'visits', label: 'Rescue Team Visits' },
  { id: 'shelters', label: 'Safe Shelters & Aid Points' },
];

export const AdminSettingsPage: React.FC = () => {
  const { official, notify, triggerRefresh } = useApp();
  const perms = official?.permissions;
  const canManageOfficers = !!perms?.can_manage_officers;
  const canViewAudit = !!perms?.can_view_audit_log;
  const canResetDemo = !!perms?.can_clear_or_reset_cases;
  const [dataBusy, setDataBusy] = useState(false);

  const [tab, setTab] = useState<Tab>('account');
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' });
  const [pwSaving, setPwSaving] = useState(false);

  const [gateways, setGateways] = useState<any[]>([]);
  const [officers, setOfficers] = useState<OfficialUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingExtra, setLoadingExtra] = useState(false);

  const [showAddOfficer, setShowAddOfficer] = useState(false);
  const [officerForm, setOfficerForm] = useState({
    full_name: '',
    email: '',
    password: '',
    department: 'Rescue / NDRF-SDRF' as OfficialUser['department'],
    designation: '',
    operating_area: 'All Telangana Districts',
    badge_id: '',
    phone: '',
  });

  useEffect(() => {
    api
      .getIntegrationsStatus()
      .then((res) => setGateways(res.gateways || []))
      .catch(() => {});
  }, []);

  const loadOfficers = () => {
    if (!canManageOfficers) return;
    setLoadingExtra(true);
    api
      .getOfficers()
      .then((res) => setOfficers(res.officers || []))
      .catch((err) => notify('error', err.message))
      .finally(() => setLoadingExtra(false));
  };

  const loadAudit = () => {
    if (!canViewAudit) return;
    setLoadingExtra(true);
    api
      .getAuditLogs(150)
      .then((res) => setAuditLogs(res.logs || []))
      .catch((err) => notify('error', err.message))
      .finally(() => setLoadingExtra(false));
  };

  useEffect(() => {
    if (tab === 'officers') loadOfficers();
    if (tab === 'audit') loadAudit();
  }, [tab]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwForm.next.length < 8) {
      notify('warning', 'New password must be at least 8 characters long.');
      return;
    }
    if (pwForm.next !== pwForm.confirm) {
      notify('warning', 'New password and confirmation do not match.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await api.changePassword(pwForm.current, pwForm.next);
      notify('success', res.message || 'Password updated.');
      setPwForm({ current: '', next: '', confirm: '' });
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setPwSaving(false);
    }
  };

  const handleCreateOfficer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createOfficer(officerForm);
      notify('success', `Officer account created for ${officerForm.full_name}.`);
      setOfficerForm({
        full_name: '',
        email: '',
        password: '',
        department: 'Rescue / NDRF-SDRF',
        designation: '',
        operating_area: 'All Telangana Districts',
        badge_id: '',
        phone: '',
      });
      setShowAddOfficer(false);
      loadOfficers();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleToggleOfficer = async (o: OfficialUser) => {
    const nextActive = o.is_active === false;
    const msg = nextActive
      ? `Re-activate officer account for ${o.full_name}?`
      : `Deactivate ${o.full_name}? They will be signed out immediately.`;
    if (!window.confirm(msg)) return;
    try {
      await api.updateOfficerStatus(o.id, nextActive);
      notify('success', `${o.full_name} is now ${nextActive ? 'active' : 'deactivated'}.`);
      loadOfficers();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleExport = async (dataset: string) => {
    try {
      await api.downloadCsv(dataset);
      notify('success', `Downloaded ${dataset} CSV.`);
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleLoadSampleData = async () => {
    if (
      !window.confirm(
        'WARNING: This replaces current cases with clearly labeled Telangana sample families, warnings, reports, and volunteer tasks (your officer logins stay active). Continue?'
      )
    )
      return;
    setDataBusy(true);
    try {
      await api.resetSampleData();
      notify('success', 'Sample demonstration records loaded across all dashboards.');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message || 'Could not load sample records.');
    } finally {
      setDataBusy(false);
    }
  };

  const handleClearAllCases = async () => {
    if (
      !window.confirm(
        'Delete ALL families, citizen/volunteer reports, warnings, calls, relay codes, shelters, and tasks? Officer logins and Telangana location data remain safe.'
      )
    )
      return;
    setDataBusy(true);
    try {
      await api.clearAllCases();
      notify('success', 'All case records cleared. System is clean.');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message || 'Could not clear cases.');
    } finally {
      setDataBusy(false);
    }
  };

  const statusTone = (status: string) => {
    const s = (status || '').toLowerCase();
    if (s.includes('ready') || s.includes('active') || s.includes('live') || s.includes('loaded'))
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    if (s.includes('partial'))
      return 'bg-blue-100 text-blue-800 border-blue-200';
    return 'bg-amber-100 text-amber-900 border-amber-200';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Officers, Activity Log &amp; Settings</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Manage your password, review department permissions, export shift-handover files, and see honest external gateway status.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          onClick={() => setTab('account')}
          className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'account' ? 'bg-[#0F2942] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
        >
          My Account &amp; Password
        </button>
        <button
          onClick={() => setTab('gateways')}
          className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'gateways' ? 'bg-[#0F2942] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
        >
          External Gateways &amp; CSV Exports
        </button>
        {canManageOfficers && (
          <button
            onClick={() => setTab('officers')}
            className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'officers' ? 'bg-[#0F2942] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
          >
            Officer Accounts
          </button>
        )}
        {canViewAudit && (
          <button
            onClick={() => setTab('audit')}
            className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'audit' ? 'bg-[#0F2942] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
          >
            Officer Activity Audit Log
          </button>
        )}
      </div>

      {tab === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="card-clean p-5 space-y-4">
            <div className="flex items-center gap-2 text-base font-extrabold text-[#0F172A]">
              <ShieldCheck className="w-5 h-5 text-emerald-600" /> Signed-In Officer Profile
            </div>
            <div className="space-y-1.5 text-sm">
              <div className="font-bold text-lg text-[#0F2942]">{official?.full_name}</div>
              <div className="text-slate-600">{official?.designation}</div>
              <div className="flex flex-wrap gap-2 pt-1 text-xs">
                <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-900 font-bold">{official?.department}</span>
                <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-mono">ID: {official?.badge_id}</span>
              </div>
              <div className="text-xs text-slate-500 pt-1">
                Email: {official?.email} • Operating Area: {official?.operating_area}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="text-xs font-bold text-slate-700">What Your Department Can Do</div>
              <ul className="space-y-1.5 text-xs">
                {PERM_LABELS.map(([key, label]) => {
                  const allowed = !!perms?.[key];
                  return (
                    <li key={key} className={`flex items-center gap-2 ${allowed ? 'text-slate-800' : 'text-slate-400 line-through'}`}>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${allowed ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                      {label}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="card-clean p-5 space-y-4 h-fit">
            <div className="flex items-center gap-2 text-base font-extrabold text-[#0F172A]">
              <KeyRound className="w-5 h-5 text-blue-700" /> Change Your Password
            </div>
            <p className="text-xs text-slate-500">
              For security, changing your password immediately signs out all other devices using your account.
            </p>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Current Password*</label>
                <input
                  type="password"
                  required
                  value={pwForm.current}
                  onChange={(e) => setPwForm({ ...pwForm, current: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">New Password* (minimum 8 characters)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={pwForm.next}
                  onChange={(e) => setPwForm({ ...pwForm, next: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password*</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={pwForm.confirm}
                  onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={pwSaving}
              className="px-5 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f] disabled:opacity-60"
            >
              {pwSaving ? 'Updating...' : 'Save New Password'}
            </button>
          </form>
        </div>
      )}

      {tab === 'gateways' && (
        <div className="space-y-6">
          <div className="card-clean p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
                  <Server className="w-4 h-4 text-blue-700" /> External Government &amp; Telecom Gateways
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Honest status showing which standards are live inside SURAKSHA today and which need government onboarding credentials or hardware.
                </p>
              </div>
              <a
                href="/api/public/cap.xml"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold hover:bg-emerald-100"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Live CAP 1.2 XML Feed
              </a>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {gateways.map((g, idx) => (
                <div key={g.id || idx} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-extrabold text-[#0F172A]">{g.name}</span>
                    <span className={`px-2 py-0.5 rounded-full border font-bold shrink-0 ${statusTone(g.status)}`}>
                      {g.status}
                    </span>
                  </div>
                  {g.purpose && <div className="font-semibold text-slate-700">{g.purpose}</div>}
                  <div className="text-slate-600">{g.detail}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="card-clean p-5 space-y-3">
            <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
              <Download className="w-4 h-4 text-[#0F2942]" /> Shift-Handover CSV Exports
            </h2>
            <p className="text-xs text-slate-500">
              Download UTF-8 spreadsheet files safe against Excel formula injection for collector briefings and shift handover.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {EXPORT_DATASETS.map((d) => (
                <button
                  key={d.id}
                  onClick={() => handleExport(d.id)}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 hover:border-blue-300 hover:bg-blue-50/40 transition"
                >
                  <span>{d.label}</span>
                  <Download className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                </button>
              ))}
              {canViewAudit && (
                <button
                  onClick={() => handleExport('audit')}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition"
                >
                  <span>Officer Activity Audit Log</span>
                  <Download className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}
            </div>
          </div>

          {canResetDemo && (
            <div className="card-clean p-5 border-amber-300 bg-amber-50/40 space-y-3">
              <div>
                <h2 className="text-base font-extrabold text-amber-950">Demo &amp; Testing Data Tools (Separate from Daily Controls)</h2>
                <p className="text-xs text-amber-900/80 mt-0.5">
                  Moved out of the main sidebar so officers never trigger these accidentally. Use only for presentations, videos, or resetting after testing.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  disabled={dataBusy}
                  onClick={handleLoadSampleData}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#193d5f] text-white text-xs font-bold disabled:opacity-60"
                >
                  <RotateCcw className={`w-4 h-4 ${dataBusy ? 'animate-spin' : ''}`} />
                  Load Sample Records (For Demo Video)
                </button>
                <button
                  disabled={dataBusy}
                  onClick={handleClearAllCases}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-red-300 text-red-700 hover:bg-red-50 text-xs font-bold disabled:opacity-60"
                >
                  <Trash2 className="w-4 h-4" />
                  Clear All Cases (Start Clean)
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'officers' && canManageOfficers && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-700" /> Authorized Officer Accounts ({officers.length})
            </div>
            <button
              onClick={() => setShowAddOfficer((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold"
            >
              <UserPlus className="w-4 h-4" /> Add Officer Account
            </button>
          </div>

          {showAddOfficer && (
            <form onSubmit={handleCreateOfficer} className="card-clean p-5 space-y-3 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Full Name*</label>
                  <input required value={officerForm.full_name} onChange={(e) => setOfficerForm({ ...officerForm, full_name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Official Email*</label>
                  <input type="email" required value={officerForm.email} onChange={(e) => setOfficerForm({ ...officerForm, email: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Temporary Password* (min 8 chars)</label>
                  <input type="password" minLength={8} required value={officerForm.password} onChange={(e) => setOfficerForm({ ...officerForm, password: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Department*</label>
                  <select value={officerForm.department} onChange={(e) => setOfficerForm({ ...officerForm, department: e.target.value as any })} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="District Authority">District Authority</option>
                    <option value="IMD / Weather">IMD / Weather</option>
                    <option value="Rescue / NDRF-SDRF">Rescue / NDRF-SDRF</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Designation*</label>
                  <input required value={officerForm.designation} onChange={(e) => setOfficerForm({ ...officerForm, designation: e.target.value })} placeholder="e.g. Mandal Revenue Officer" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Official ID / Badge*</label>
                  <input required value={officerForm.badge_id} onChange={(e) => setOfficerForm({ ...officerForm, badge_id: e.target.value })} placeholder="e.g. TG-MRO-04" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Operating Area</label>
                  <input value={officerForm.operating_area} onChange={(e) => setOfficerForm({ ...officerForm, operating_area: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone</label>
                  <input value={officerForm.phone} onChange={(e) => setOfficerForm({ ...officerForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddOfficer(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold">Create Account</button>
              </div>
            </form>
          )}

          <div className="card-clean overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Officer</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Badge ID</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {officers.map((o) => {
                  const active = o.is_active !== false;
                  const isSelf = o.id === official?.id;
                  return (
                    <tr key={o.id}>
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#0F172A]">{o.full_name}</div>
                        <div className="text-[11px] text-slate-500">{o.designation}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-700">{o.department}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">{o.badge_id}</td>
                      <td className="px-4 py-3 text-slate-600">{o.email}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${active ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                          {active ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isSelf ? (
                          <span className="text-[11px] text-slate-400 font-semibold">Current user</span>
                        ) : (
                          <button
                            onClick={() => handleToggleOfficer(o)}
                            className={`px-3 py-1 rounded-lg border text-xs font-bold ${active ? 'border-red-200 text-red-700 hover:bg-red-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'}`}
                          >
                            {active ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && canViewAudit && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-700" /> Recent Officer Activity ({auditLogs.length})
            </div>
            <div className="flex items-center gap-2">
              <button onClick={loadAudit} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700">
                <RefreshCw className={`w-3.5 h-3.5 ${loadingExtra ? 'animate-spin' : ''}`} /> Refresh
              </button>
              <button onClick={() => handleExport('audit')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold">
                <Download className="w-3.5 h-3.5" /> Export Audit CSV
              </button>
            </div>
          </div>
          <div className="card-clean overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase whitespace-nowrap">
                <tr>
                  <th className="px-3 py-2.5">Time</th>
                  <th className="px-3 py-2.5">Officer</th>
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Summary</th>
                  <th className="px-3 py-2.5">Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No officer actions recorded yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((lg) => (
                    <tr key={lg.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-500 font-mono">{lg.created_at}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-bold text-slate-900">{lg.actor_name}</div>
                        <div className="text-[10px] text-slate-500">{lg.department} • {lg.badge_id}</div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-slate-800">{lg.action}</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 min-w-[200px]">{lg.summary}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-500">{lg.entity_id || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
