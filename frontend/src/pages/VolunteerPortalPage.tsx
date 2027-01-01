import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Navigation,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Send,
  LogOut,
  Building2,
  WifiOff,
  Clock,
  Phone,
  ClipboardCheck,
  KeyRound,
  RefreshCw,
  ChevronDown,
  ArrowLeft,
} from 'lucide-react';
import { api, getVolunteerToken, setVolunteerToken, VolunteerUser } from '../api/client';
import { useApp } from '../context/AppContext';
import { AddressSelector, AdminAddressValue, EMPTY_ADDRESS } from '../components/AddressSelector';
import { SeverityBadge, TaskStatusBadge } from '../components/StatusBadge';
import { volunteerAvailabilityLabel } from '../lib/statusLabels';

type VolTab = 'tasks' | 'report' | 'shelters';

const DEMO_VOLUNTEERS = [
  { code: 'VOL-01', name: 'Arun Kumar', area: 'Mulugu', pin: '1234' },
  { code: 'VOL-02', name: 'Priya Nair', area: 'Bhadradri Kothagudem', pin: '1234' },
  { code: 'VOL-03', name: 'Ravi Teja', area: 'Nalgonda', pin: '1234' },
  { code: 'VOL-04', name: 'Meena Kumari', area: 'Khammam', pin: '1234' },
];

export const VolunteerPortalPage: React.FC = () => {
  const { notify } = useApp();

  const [volunteer, setVolunteer] = useState<VolunteerUser | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [tasks, setTasks] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [shelters, setShelters] = useState<any[]>([]);
  const [summary, setSummary] = useState({ active_tasks: 0, completed_tasks: 0, reports_submitted: 0 });
  const [tab, setTab] = useState<VolTab>('tasks');

  // Login form
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState('');
  const [showDemo, setShowDemo] = useState(true);

  // Task completion / escalation modal
  const [finishTask, setFinishTask] = useState<any>(null);
  const [finishMode, setFinishMode] = useState<'Completed' | 'Escalated'>('Completed');
  const [outcome, setOutcome] = useState('Family Safe & Assisted');
  const [finishNote, setFinishNote] = useState('');
  const [hhUpdate, setHhUpdate] = useState<'Confirmed Safe' | 'Assistance Required'>('Confirmed Safe');
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null);

  // Field report form
  const [repAddr, setRepAddr] = useState<AdminAddressValue>({ ...EMPTY_ADDRESS });
  const [repCat, setRepCat] = useState('Flood');
  const [repDesc, setRepDesc] = useState('');
  const [repBusy, setRepBusy] = useState(false);

  const loadPortal = useCallback(async (silent = false) => {
    try {
      const res = await api.volunteerMe();
      setVolunteer(res.volunteer);
      setTasks(res.tasks || []);
      setReports(res.reports || []);
      setShelters(res.shelters || []);
      setSummary(res.summary || { active_tasks: 0, completed_tasks: 0, reports_submitted: 0 });
      if (res.volunteer?.district_code) {
        setRepAddr((prev) =>
          prev.district_code
            ? prev
            : {
                ...prev,
                state_code: res.volunteer.state_code || '36',
                state_name: res.volunteer.state_name || 'Telangana',
                district_code: res.volunteer.district_code || '',
                district_name: res.volunteer.district_name || '',
                mandal_code: res.volunteer.mandal_code || '',
                mandal_name: res.volunteer.mandal_name || '',
              }
        );
      }
    } catch (err: any) {
      if (!silent) notify('error', err.message || 'Could not load volunteer portal.');
      setVolunteerToken(null);
      setVolunteer(null);
    } finally {
      setLoadingAuth(false);
    }
  }, [notify]);

  useEffect(() => {
    const onExp = () => {
      setVolunteerToken(null);
      setVolunteer(null);
    };
    window.addEventListener('suraksha-vol-auth-expired', onExp);
    if (getVolunteerToken()) {
      loadPortal(true);
    } else {
      setLoadingAuth(false);
    }
    return () => window.removeEventListener('suraksha-vol-auth-expired', onExp);
  }, [loadPortal]);

  useEffect(() => {
    if (!volunteer) return;
    const t = window.setInterval(() => loadPortal(true), 20000);
    return () => window.clearInterval(t);
  }, [volunteer, loadPortal]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    setLoginBusy(true);
    try {
      const res = await api.volunteerLogin(identifier.trim(), pin.trim());
      setVolunteerToken(res.token);
      setVolunteer(res.volunteer);
      await loadPortal(true);
      notify('success', `Welcome, ${res.volunteer.name}!`);
    } catch (err: any) {
      setLoginErr(err.message || 'Invalid Volunteer ID / phone or PIN.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.volunteerLogout();
    } catch {
      // ignore
    }
    setVolunteerToken(null);
    setVolunteer(null);
    setIdentifier('');
    setPin('');
    setLoginErr('');
    notify('info', 'Signed out from Volunteer Portal.');
  };

  const handleDutyToggle = async (next: 'Available' | 'Offline') => {
    try {
      const res = await api.volunteerUpdateAvailability(next);
      setVolunteer(res.volunteer);
      notify('success', `Duty status updated: ${volunteerAvailabilityLabel(next)}.`);
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleQuickStatus = async (task: any, nextStatus: 'Accepted' | 'On the Way' | 'Reached', noteText: string) => {
    setBusyTaskId(task.id);
    try {
      await api.volunteerUpdateTask(task.id, {
        status: nextStatus,
        follow_up_notes: noteText,
      });
      notify(
        'success',
        nextStatus === 'Accepted'
          ? 'Assignment accepted. Tap "I Am On the Way" when leaving.'
          : nextStatus === 'On the Way'
          ? 'Officers notified: You are on the way.'
          : 'Arrival time recorded! Officers see you have reached.'
      );
      await loadPortal(true);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setBusyTaskId(null);
    }
  };

  const submitFinishModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finishTask) return;
    setBusyTaskId(finishTask.id);
    try {
      await api.volunteerUpdateTask(finishTask.id, {
        status: finishMode,
        issue_outcome: outcome,
        follow_up_notes: finishNote.trim() || outcome,
        household_status_update: finishTask.household_id ? hhUpdate : undefined,
      });
      notify(
        'success',
        finishMode === 'Completed'
          ? 'Issue marked Resolved & Finished. Officers updated!'
          : 'Escalated to District Officer for urgent heavy rescue!'
      );
      setFinishTask(null);
      await loadPortal(true);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleSubmitFieldReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repDesc.trim()) return;
    setRepBusy(true);
    try {
      const res = await api.volunteerSubmitReport({
        ...repAddr,
        reported_category: repCat,
        description: repDesc.trim(),
      });
      notify('success', `Field report ${res.report.report_code} sent to officers for analysis!`);
      setRepDesc('');
      await loadPortal(true);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setRepBusy(false);
    }
  };

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F7FA] text-sm font-semibold text-slate-500">
        Loading Volunteer Portal...
      </div>
    );
  }

  // ---------------- SIGN-IN SCREEN ----------------
  if (!volunteer) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] flex flex-col">
        <header className="bg-white border-b border-slate-200 px-4 py-3">
          <div className="max-w-4xl mx-auto flex items-center justify-between">
            <Link to="/" className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-[#0F2942]">
              <ArrowLeft className="w-4 h-4" /> Back to Public Portal
            </Link>
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F2942]">
              <ShieldCheck className="w-4 h-4 text-emerald-600" /> SURAKSHA Volunteer Portal
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md space-y-4">
            <div className="card-clean p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-xl font-extrabold text-[#0F172A]">Local Volunteer Sign In</h1>
                  <p className="text-xs text-slate-500">Use the Volunteer ID (or phone) and PIN given by your officer.</p>
                </div>
              </div>

              {loginErr && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
                  {loginErr}
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-3 text-sm">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Volunteer ID or Phone Number</label>
                  <input
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g., VOL-01 or 9000030001"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">4–6 Digit PIN</label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    maxLength={12}
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Enter PIN (default demo: 1234)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-60"
                >
                  {loginBusy ? 'Signing in...' : 'Open My Volunteer Tasks'}
                </button>
              </form>

              <p className="text-[11px] text-slate-500 text-center">
                Are you a government officer?{' '}
                <Link to="/login" className="text-[#0F2942] font-bold underline">Go to Officer Login</Link>
              </p>
            </div>

            <div className="card-clean overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDemo((v) => !v)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <span>Sample Local Volunteers (Click to Fill In)</span>
                <ChevronDown className={`w-4 h-4 transition ${showDemo ? 'rotate-180' : ''}`} />
              </button>
              {showDemo && (
                <div className="p-3 border-t border-slate-100 grid grid-cols-2 gap-2">
                  {DEMO_VOLUNTEERS.map((d) => (
                    <button
                      key={d.code}
                      type="button"
                      onClick={() => {
                        setIdentifier(d.code);
                        setPin(d.pin);
                        setLoginErr('');
                      }}
                      className="text-left p-2.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-emerald-400 text-xs"
                    >
                      <div className="font-bold text-[#0F172A]">{d.name}</div>
                      <div className="text-[11px] text-slate-500">{d.area}</div>
                      <div className="text-[10px] font-mono text-emerald-700 mt-0.5">{d.code} / PIN {d.pin}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ---------------- LOGGED-IN VOLUNTEER WORKSPACE ----------------
  return (
    <div className="min-h-screen bg-[#F4F7FA] flex flex-col">
      <header className="sticky top-0 z-30 bg-[#0F2942] text-white px-4 py-3">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="font-extrabold text-sm truncate">{volunteer.name} ({volunteer.volunteer_code})</div>
              <div className="text-[11px] text-slate-300 truncate">
                {volunteer.mandal_name ? `${volunteer.mandal_name}, ` : ''}{volunteer.district_name || volunteer.assigned_area}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {volunteer.availability !== 'On Task' && (
              <button
                onClick={() => handleDutyToggle(volunteer.availability === 'Offline' ? 'Available' : 'Offline')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition ${
                  volunteer.availability === 'Available'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-600 text-slate-200'
                }`}
              >
                {volunteer.availability === 'Available' ? '● Ready for Duty' : '○ Off Duty'}
              </button>
            )}
            <button
              onClick={() => loadPortal(false)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20"
              aria-label="Refresh tasks"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-red-600 text-xs font-bold"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-5 space-y-5">
        {/* Quick Stats */}
        <div className="grid grid-cols-3 gap-3">
          <div className="card-clean p-3.5 text-center">
            <div className="text-2xl font-extrabold text-blue-700">{summary.active_tasks}</div>
            <div className="text-[11px] font-semibold text-slate-500">Active Tasks</div>
          </div>
          <div className="card-clean p-3.5 text-center">
            <div className="text-2xl font-extrabold text-emerald-700">{summary.completed_tasks}</div>
            <div className="text-[11px] font-semibold text-slate-500">Resolved</div>
          </div>
          <div className="card-clean p-3.5 text-center">
            <div className="text-2xl font-extrabold text-purple-700">{summary.reports_submitted}</div>
            <div className="text-[11px] font-semibold text-slate-500">Reports Sent</div>
          </div>
        </div>

        {/* Clean 3 Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTab('tasks')}
            className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'tasks' ? 'bg-[#0F2942] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
          >
            My Assigned Tasks ({tasks.length})
          </button>
          <button
            onClick={() => setTab('report')}
            className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'report' ? 'bg-[#0F2942] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
          >
            Send Field Report ({reports.length})
          </button>
          <button
            onClick={() => setTab('shelters')}
            className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'shelters' ? 'bg-[#0F2942] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
          >
            Shelters &amp; Offline QR
          </button>
        </div>

        {tab === 'tasks' && (
          <div className="space-y-3">
            {tasks.length === 0 ? (
              <div className="card-clean p-10 text-center space-y-2 text-sm text-slate-500">
                <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto" />
                <div className="font-bold text-slate-700">No tasks assigned to you right now.</div>
                <p className="text-xs">Keep your status on <strong>Ready for Duty</strong>. If you spot a danger in your village, open <strong>Send Field Report</strong>.</p>
              </div>
            ) : (
              tasks.map((t) => {
                const isClosed = t.status === 'Completed' || t.status === 'Escalated';
                const busy = busyTaskId === t.id;
                return (
                  <div key={t.id} className="card-clean p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-500">{t.task_code}</span>
                        <SeverityBadge severity={t.priority} />
                        <TaskStatusBadge status={t.status} />
                      </div>
                      <span className="text-[11px] text-slate-500 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {t.updated_at}
                      </span>
                    </div>

                    <div>
                      <h2 className="text-base font-extrabold text-[#0F172A]">{t.title}</h2>
                      <p className="text-sm text-slate-700 mt-1">{t.assistance_description}</p>
                      <div className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                        <div className="font-bold text-slate-800 flex items-start gap-1.5">
                          <MapPin className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                          <span>{t.location}</span>
                        </div>
                        {t.household_phone && (
                          <div className="flex items-center gap-1.5 text-slate-700">
                            <Phone className="w-3.5 h-3.5 text-blue-700" />
                            <a href={`tel:${t.household_phone}`} className="font-bold text-blue-700 underline">
                              Call Family: {t.household_phone}
                            </a>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Reaching Timestamps */}
                    {(t.en_route_at || t.reached_at || t.completed_at) && (
                      <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                        {t.en_route_at && <span><strong>Left:</strong> {t.en_route_at}</span>}
                        {t.reached_at && <span><strong>Reached:</strong> {t.reached_at}</span>}
                        {t.completed_at && <span><strong>Closed:</strong> {t.completed_at}</span>}
                      </div>
                    )}

                    {/* One-tap Status Progression Buttons */}
                    {!isClosed && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {t.status === 'Pending' && (
                          <button
                            disabled={busy}
                            onClick={() => handleQuickStatus(t, 'Accepted', 'Volunteer accepted the task and is preparing to go.')}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
                          >
                            <CheckCircle2 className="w-4 h-4" /> Accept Task
                          </button>
                        )}
                        {(t.status === 'Pending' || t.status === 'Accepted') && (
                          <button
                            disabled={busy}
                            onClick={() => handleQuickStatus(t, 'On the Way', 'Left for the location now.')}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                          >
                            <Navigation className="w-4 h-4" /> I Am On the Way
                          </button>
                        )}
                        {(t.status === 'Accepted' || t.status === 'On the Way') && (
                          <button
                            disabled={busy}
                            onClick={() => handleQuickStatus(t, 'Reached', 'Reached the family/issue location on site.')}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold"
                          >
                            <MapPin className="w-4 h-4" /> I Have Reached
                          </button>
                        )}
                        {t.status !== 'Pending' && (
                          <>
                            <button
                              disabled={busy}
                              onClick={() => {
                                setFinishTask(t);
                                setFinishMode('Completed');
                                setOutcome('Family Safe & Assisted');
                                setHhUpdate('Confirmed Safe');
                                setFinishNote('');
                              }}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                            >
                              <ClipboardCheck className="w-4 h-4" /> Mark Issue Resolved
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => {
                                setFinishTask(t);
                                setFinishMode('Escalated');
                                setOutcome('Needs Heavy Rescue / Boat / Medical Team');
                                setHhUpdate('Assistance Required');
                                setFinishNote('');
                              }}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                            >
                              <AlertTriangle className="w-4 h-4" /> Escalate / Need Backup
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {t.issue_outcome && (
                      <div className={`p-3 rounded-xl text-xs border ${t.status === 'Escalated' ? 'bg-red-50 border-red-200 text-red-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
                        <strong>Outcome:</strong> {t.issue_outcome}
                        {t.follow_up_notes && t.follow_up_notes !== t.issue_outcome && (
                          <div className="mt-0.5">{t.follow_up_notes}</div>
                        )}
                      </div>
                    )}

                    {/* Timeline */}
                    {t.timeline?.length > 0 && (
                      <details className="text-xs text-slate-600 pt-1">
                        <summary className="cursor-pointer font-bold text-slate-700 hover:text-[#0F2942]">
                          View Status History ({t.timeline.length})
                        </summary>
                        <ul className="mt-2 space-y-1.5 pl-3 border-l-2 border-slate-200">
                          {t.timeline.map((ev: any, idx: number) => (
                            <li key={idx}>
                              <strong className="text-slate-800">{ev.status}</strong> — {ev.note}
                              <div className="text-[10px] text-slate-400">{ev.at} • {ev.actor}</div>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'report' && (
          <div className="space-y-5">
            <form onSubmit={handleSubmitFieldReport} className="card-clean p-5 space-y-4">
              <div>
                <h2 className="text-base font-extrabold text-[#0F172A]">Submit a Verified Field Report</h2>
                <p className="text-xs text-slate-500">Officers immediately receive your report marked as <strong>From Volunteer</strong> for analysis and dispatch.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Issue Type*</label>
                  <select value={repCat} onChange={(e) => setRepCat(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                    <option value="Flood">Flooding / Water Level</option>
                    <option value="Road blockage">Blocked Road / Bridge Damage</option>
                    <option value="Cyclone">Strong Wind / Fallen Pole</option>
                    <option value="Heatwave">Extreme Heat / Water Shortage</option>
                    <option value="Medical Help">Stranded / Medical Need</option>
                  </select>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <AddressSelector value={repAddr} onChange={setRepAddr} mode="form" showHouseAddress compact={false} />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">What Did You See on the Ground?*</label>
                <textarea
                  required
                  rows={3}
                  value={repDesc}
                  onChange={(e) => setRepDesc(e.target.value)}
                  placeholder="Describe water depth, how many families are affected, landmarks, and what help is needed..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={repBusy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#193d5f] text-white text-xs font-bold disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                {repBusy ? 'Sending...' : 'Send Report to Control Room'}
              </button>
            </form>

            <div className="space-y-2.5">
              <h3 className="text-sm font-extrabold text-[#0F172A]">Reports I Have Submitted ({reports.length})</h3>
              {reports.length === 0 ? (
                <div className="card-clean p-5 text-xs text-slate-500 text-center">No field reports submitted yet.</div>
              ) : (
                reports.map((r) => (
                  <div key={r.id} className="card-clean p-4 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-500">{r.report_code}</span>
                        <span className="font-bold text-[#0F172A]">{r.reported_category || r.ai_suggested_category}</span>
                        <SeverityBadge severity={r.ai_severity} />
                      </div>
                      <span className={`px-2 py-0.5 rounded-full font-bold ${
                        r.verification_status === 'Verified'
                          ? 'bg-emerald-100 text-emerald-800'
                          : r.verification_status === 'Dismissed'
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-amber-100 text-amber-900'
                      }`}>
                        {r.verification_status === 'Pending' ? 'Waiting for Officer Analysis' : r.verification_status}
                      </span>
                    </div>
                    <p className="text-sm text-slate-800">{r.description}</p>
                    <div className="text-slate-500">
                      {[r.house_address, r.village_name || r.village, r.mandal_name, r.district_name].filter(Boolean).join(', ')} • {r.created_at}
                    </div>
                    {r.officer_analysis_note && (
                      <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-950">
                        <strong>Officer Feedback:</strong> {r.officer_analysis_note}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'shelters' && (
          <div className="space-y-4">
            <Link
              to="/offline-help"
              className="card-clean p-4 flex items-center justify-between gap-3 border-l-4 border-l-amber-500 hover:border-amber-400 transition"
            >
              <div className="flex items-center gap-3">
                <WifiOff className="w-6 h-6 text-amber-600 shrink-0" />
                <div>
                  <div className="text-sm font-extrabold text-[#0F172A]">Carry / Relay a Villager&apos;s Offline QR Code</div>
                  <div className="text-xs text-slate-500">Scan or paste an <code>SRK1|</code> code from a village with zero signal.</div>
                </div>
              </div>
              <span className="text-xs font-bold text-amber-800 shrink-0">Open →</span>
            </Link>

            <div className="space-y-2.5">
              <h3 className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
                <Building2 className="w-4 h-4 text-emerald-700" /> Open Shelters &amp; Aid Points ({shelters.length})
              </h3>
              {shelters.length === 0 ? (
                <div className="card-clean p-5 text-xs text-slate-500 text-center">No open shelters listed yet.</div>
              ) : (
                shelters.map((s) => {
                  const free = Math.max(0, (s.capacity || 0) - (s.occupied || 0));
                  return (
                    <div key={s.id} className="card-clean p-4 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-[#0F172A]">{s.name}</span>
                        <span className={`px-2 py-0.5 rounded-full font-bold ${s.status === 'Full' ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}`}>
                          {s.status} • {free} free
                        </span>
                      </div>
                      <div className="text-slate-600">{[s.village_name, s.mandal_name, s.district_name].filter(Boolean).join(', ')}</div>
                      {s.description && <div className="text-slate-500">{s.description}</div>}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </main>

      {/* Complete / Escalate Modal */}
      {finishTask && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={submitFinishModal} className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-sm">
            <h3 className="text-base font-extrabold text-[#0F172A]">
              {finishMode === 'Completed' ? 'Mark Issue Resolved & Finished' : 'Escalate Issue for Backup'}
            </h3>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Result / Outcome*</label>
              <select value={outcome} onChange={(e) => setOutcome(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                {finishMode === 'Completed' ? (
                  <>
                    <option value="Family Safe & Assisted">Family Safe &amp; Assisted</option>
                    <option value="Evacuated to Safe Shelter">Evacuated to Safe Shelter</option>
                    <option value="Supplies / Medicine Delivered">Supplies / Medicine Delivered</option>
                    <option value="Road / Hazard Cleared">Road / Hazard Cleared</option>
                  </>
                ) : (
                  <>
                    <option value="Needs Heavy Rescue / Boat / Medical Team">Needs Heavy Rescue / Boat / Medical Team</option>
                    <option value="Access Blocked — Cannot Reach Alone">Access Blocked — Cannot Reach Alone</option>
                    <option value="Multiple Families Stranded">Multiple Families Stranded</option>
                  </>
                )}
              </select>
            </div>
            {finishTask.household_id && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Update Family&apos;s Safety Status</label>
                <select value={hhUpdate} onChange={(e) => setHhUpdate(e.target.value as any)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white">
                  <option value="Confirmed Safe">Family Has Confirmed They Are Safe</option>
                  <option value="Assistance Required">Family Still Needs Emergency Help</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Short Ground Note*</label>
              <textarea
                required
                rows={3}
                value={finishNote}
                onChange={(e) => setFinishNote(e.target.value)}
                placeholder="Write what you did or what backup is urgently needed..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFinishTask(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">Cancel</button>
              <button
                type="submit"
                disabled={busyTaskId === finishTask.id}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold ${finishMode === 'Completed' ? 'bg-emerald-600' : 'bg-red-600'}`}
              >
                {finishMode === 'Completed' ? 'Save & Finish' : 'Escalate Now'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
