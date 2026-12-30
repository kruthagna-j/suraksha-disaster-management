import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Send,
  Languages,
  Clock,
  ChevronDown,
  Download,
  Pencil,
  Ban,
  ExternalLink,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { AlertStatusBadge, SeverityBadge } from '../components/StatusBadge';
import { AddressSelector, AdminAddressValue, EMPTY_ADDRESS } from '../components/AddressSelector';

const NEXT: Record<string, { label: string; target: string }> = {
  Draft: { label: 'Send to Senior Officer for Review', target: 'Authority Review' },
  'Authority Review': { label: 'Approve This Warning', target: 'Approved' },
  Approved: { label: 'Send Warning Live to the Public', target: 'Published' },
};

export const AdminAlertsPage: React.FC = () => {
  const { selectedDistrictCode } = useOutletContext<{ selectedDistrictCode: string }>();
  const { official, refreshTick, triggerRefresh, notify } = useApp();
  const perms = official?.permissions;
  const canDraft = !!perms?.can_draft_warnings;
  const canApprove = !!perms?.can_review_approve_publish;
  const canCancel = !!perms?.can_cancel_warnings;
  const canCheckUnconfirmed = !!perms?.can_check_unconfirmed;

  const [alerts, setAlerts] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewLang, setPreviewLang] = useState<'Telugu' | 'Hindi' | null>(null);
  const [previewText, setPreviewText] = useState('');
  const [reviewedTrans, setReviewedTrans] = useState(false);
  const [editingAlert, setEditingAlert] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    disaster_type: 'Flood',
    severity: 'High',
    description: '',
    emergency_instructions: '',
    validity_hours: 24,
  });
  const [cancelTarget, setCancelTarget] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');

  const [targetLocation, setTargetLocation] = useState<AdminAddressValue>({ ...EMPTY_ADDRESS });
  const [form, setForm] = useState({
    title: '',
    disaster_type: 'Flood',
    severity: 'High',
    description: '',
    emergency_instructions: '',
    validity_hours: 24,
  });

  useEffect(() => {
    api
      .getAlerts({ district_code: selectedDistrictCode || undefined })
      .then((res) => {
        setAlerts(res.alerts || []);
        setLogs(res.notification_logs || []);
      })
      .catch((err) => notify('error', err.message));
  }, [selectedDistrictCode, refreshTick]);

  const handlePreviewTranslate = async (lang: 'Telugu' | 'Hindi') => {
    if (!form.emergency_instructions.trim()) {
      notify('info', 'Please write the safety instructions for families first.');
      return;
    }
    setPreviewLang(lang);
    setReviewedTrans(false);
    try {
      const res = await api.translateText(form.emergency_instructions, lang);
      setPreviewText(res.translated_text);
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createAlert({
        ...form,
        state_code: targetLocation.state_code || '36',
        state_name: targetLocation.state_name || 'Telangana',
        district_code: targetLocation.district_code,
        district_name: targetLocation.district_name,
        mandal_code: targetLocation.mandal_code,
        mandal_name: targetLocation.mandal_name,
        village_code: targetLocation.village_code,
        village_name: targetLocation.village_name,
        area: targetLocation.district_name || 'All Districts',
        village: targetLocation.village_name || 'All Villages',
      });
      notify('success', 'Warning saved. Send it for officer review and approval before sending it to families.');
      setForm({ ...form, title: '', description: '', emergency_instructions: '' });
      setPreviewLang(null);
      setPreviewText('');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransition = async (a: any) => {
    const next = NEXT[a.status];
    if (!next) return;
    try {
      await api.transitionAlert(a.id, next.target);
      notify(
        'success',
        next.target === 'Published'
          ? `Warning ${a.alert_code} has been sent live to families (and recorded in the message history).`
          : `Warning ${a.alert_code} updated.`
      );
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleCheckNoResp = async (a: any) => {
    try {
      const res = await api.checkNoResponse(a.id);
      notify('warning', res.message);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const openEditDraft = (a: any) => {
    setEditingAlert(a);
    setEditForm({
      title: a.title,
      disaster_type: a.disaster_type,
      severity: a.severity,
      description: a.description,
      emergency_instructions: a.emergency_instructions,
      validity_hours: a.validity_hours || 24,
    });
  };

  const handleSaveDraftEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAlert) return;
    try {
      await api.updateAlert(editingAlert.id, editForm);
      notify('success', `Updated draft warning ${editingAlert.alert_code}.`);
      setEditingAlert(null);
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    try {
      await api.transitionAlert(
        cancelTarget.id,
        'Cancelled',
        cancelReason.trim() || 'Danger has passed — All Clear announced by District Authority.'
      );
      notify('success', `All Clear notice sent for ${cancelTarget.alert_code}.`);
      setCancelTarget(null);
      setCancelReason('');
      triggerRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleDownloadCap = async (a: any) => {
    try {
      await api.downloadCapXml(a.id, a.alert_code);
      notify('success', `Downloaded CAP 1.2 XML for ${a.alert_code}.`);
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleExportCsv = async () => {
    try {
      await api.downloadCsv('alerts');
      notify('success', 'Downloaded warnings CSV.');
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Warnings &amp; Messages</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Warning Review and Approval Process: Written → Senior Officer Review → Approved → Sent Live → All Clear
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/public/cap.xml"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Live CAP 1.2 Feed
          </a>
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {!canDraft ? (
        <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          Your department ({official?.department}) can view warnings and download CAP 1.2 XML files. Only IMD / Weather and District Authority officers write draft warnings, and only District Authority approves, publishes, or sends All Clear notices.
        </div>
      ) : (
        <form onSubmit={handleCreate} className="card-clean p-5 space-y-4">
        <h2 className="text-base font-extrabold text-[#0F172A]">Write a New Official Warning</h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1">Warning Title*</label>
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="For example: Heavy Rain & Flood Warning for Low-Lying Streets"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Type of Emergency*</label>
            <select
              value={form.disaster_type}
              onChange={(e) => setForm({ ...form, disaster_type: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white"
            >
              <option value="Flood">Flood</option>
              <option value="Cyclone">Cyclone / Strong Storm</option>
              <option value="Heatwave">Extreme Heat</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Danger Level*</label>
            <select
              value={form.severity}
              onChange={(e) => setForm({ ...form, severity: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white"
            >
              <option value="High">High Danger</option>
              <option value="Medium">Moderate Danger</option>
              <option value="Low">Low / Watch</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">How Long Is This Warning Valid (Hours)?</label>
            <input
              type="number"
              min={1}
              max={168}
              value={form.validity_hours}
              onChange={(e) => setForm({ ...form, validity_hours: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
            />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="text-xs font-bold text-slate-700">
            Which area should receive this warning? (Leave blank to send to all Telangana districts)
          </div>
          <AddressSelector
            value={targetLocation}
            onChange={setTargetLocation}
            mode="filter"
            showHouseAddress={false}
            compact
          />
        </div>

        <div className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">What Is Happening?*</label>
            <textarea
              required
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Write a simple summary of the weather or danger..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">What Should Families Do Right Now?*</label>
            <textarea
              required
              rows={2}
              value={form.emergency_instructions}
              onChange={(e) => setForm({ ...form, emergency_instructions: e.target.value })}
              placeholder="Give clear steps, for example: Move to the nearest school shelter, keep drinking water ready..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Languages className="w-4 h-4 text-slate-400" />
            <button type="button" onClick={() => handlePreviewTranslate('Telugu')} className="text-xs font-bold text-blue-700 hover:underline">
              Check Telugu Translation
            </button>
            <span className="text-slate-300">•</span>
            <button type="button" onClick={() => handlePreviewTranslate('Hindi')} className="text-xs font-bold text-blue-700 hover:underline">
              Check Hindi Translation
            </button>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0F2942] text-white text-sm font-bold hover:bg-[#193d5f] disabled:opacity-60"
          >
            <AlertTriangle className="w-4 h-4" />
            {submitting ? 'Saving...' : 'Save Warning for Review'}
          </button>
        </div>

        {previewLang && previewText && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
            <div className="font-bold text-slate-700">{previewLang} Draft Translation (Please Check Before Sending)</div>
            <div className="text-sm text-slate-900">{previewText}</div>
            <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
              <input type="checkbox" checked={reviewedTrans} onChange={(e) => setReviewedTrans(e.target.checked)} />
              I have checked this translation and it is accurate
            </label>
          </div>
        )}
        </form>
      )}

      <div className="space-y-3">
        {alerts.length === 0 ? (
          <div className="card-clean p-8 text-center text-sm text-slate-500">
            No official warnings have been written yet.
          </div>
        ) : (
          alerts.map((a) => {
            const next = NEXT[a.status];
            const canClickNext =
              next &&
              ((next.target === 'Authority Review' && canDraft) ||
                ((next.target === 'Approved' || next.target === 'Published') && canApprove));
            return (
              <div key={a.id} className="card-clean p-5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-500">{a.alert_code}</span>
                      <SeverityBadge severity={a.severity} />
                      <AlertStatusBadge status={a.status} />
                      <span className="text-xs text-slate-600">
                        {a.disaster_type} • {[a.village_name || a.village, a.mandal_name, a.district_name || a.area].filter(Boolean).join(', ')}
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-[#0F172A]">{a.title}</h3>
                    <p className="text-sm text-slate-700">{a.emergency_instructions}</p>
                    {a.status === 'Cancelled' && a.cancel_reason && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                        <strong>All Clear Note:</strong> {a.cancel_reason} ({a.cancelled_at})
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Valid until {a.valid_until}
                      </span>
                      <span>Written by {a.created_by}</span>
                      {a.approved_by && <span>Approved by {a.approved_by}</span>}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 shrink-0">
                    {canClickNext && next && (
                      <button
                        onClick={() => handleTransition(a)}
                        className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white ${
                          next.target === 'Published' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-700 hover:bg-blue-800'
                        }`}
                      >
                        {next.target === 'Published' ? <Send className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        {next.label}
                      </button>
                    )}
                    {next && !canClickNext && (next.target === 'Approved' || next.target === 'Published') && (
                      <div className="px-3 py-2 rounded-xl bg-slate-100 text-[11px] font-semibold text-slate-600 text-center">
                        Waiting for District Authority approval
                      </div>
                    )}
                    {canDraft && (a.status === 'Draft' || a.status === 'Authority Review') && (
                      <button
                        onClick={() => openEditDraft(a)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit Draft
                      </button>
                    )}
                    {a.status === 'Published' && canCheckUnconfirmed && (
                      <button
                        onClick={() => handleCheckNoResp(a)}
                        className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100"
                      >
                        Find Families Whose Safety Is Still Unconfirmed
                      </button>
                    )}
                    {a.status === 'Published' && canCancel && (
                      <button
                        onClick={() => {
                          setCancelTarget(a);
                          setCancelReason('');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold hover:bg-emerald-100"
                      >
                        <Ban className="w-3.5 h-3.5" /> Send All Clear / Cancel Warning
                      </button>
                    )}
                    {(a.status === 'Published' || a.status === 'Cancelled') && (
                      <button
                        onClick={() => handleDownloadCap(a)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-[11px] font-bold hover:bg-white"
                      >
                        <Download className="w-3 h-3" /> Download CAP 1.2 XML
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {editingAlert && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveDraftEdit} className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#0F172A]">Edit Draft Warning ({editingAlert.alert_code})</h3>
              <button type="button" onClick={() => setEditingAlert(null)} aria-label="Close"><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Warning Title*</label>
              <input required value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select value={editForm.disaster_type} onChange={(e) => setEditForm({ ...editForm, disaster_type: e.target.value })} className="px-2 py-2 rounded-xl border border-slate-300 bg-white text-xs">
                <option value="Flood">Flood</option>
                <option value="Cyclone">Cyclone</option>
                <option value="Heatwave">Heatwave</option>
              </select>
              <select value={editForm.severity} onChange={(e) => setEditForm({ ...editForm, severity: e.target.value })} className="px-2 py-2 rounded-xl border border-slate-300 bg-white text-xs">
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
              <input type="number" min={1} max={168} value={editForm.validity_hours} onChange={(e) => setEditForm({ ...editForm, validity_hours: Number(e.target.value) })} className="px-2 py-2 rounded-xl border border-slate-300 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">What Is Happening?*</label>
              <textarea required rows={2} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">What Should Families Do?*</label>
              <textarea required rows={2} value={editForm.emergency_instructions} onChange={(e) => setEditForm({ ...editForm, emergency_instructions: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingAlert(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold">Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmCancel} className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-sm">
            <h3 className="text-base font-extrabold text-[#0F172A]">Send All Clear — End Warning ({cancelTarget.alert_code})</h3>
            <p className="text-xs text-slate-600">
              This will immediately move the warning off the active public banner, show an All Clear notice to citizens, and update the CAP 1.2 XML feed with <code>msgType=Cancel</code>.
            </p>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Short Reason / All Clear Message*</label>
              <textarea
                required
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="For example: River level has dropped below danger mark. Families may return home carefully."
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">Back</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Send All Clear Notice</button>
            </div>
          </form>
        </div>
      )}

      <div className="card-clean overflow-hidden">
        <button
          onClick={() => setShowLogs((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-sm font-bold text-slate-800 hover:bg-slate-50"
        >
          <span>History of Warnings and Messages Sent ({logs.length})</span>
          <ChevronDown className={`w-4 h-4 transition ${showLogs ? 'rotate-180' : ''}`} />
        </button>
        {showLogs && (
          <div className="border-t border-slate-100 divide-y divide-slate-100 text-xs">
            {logs.map((lg) => (
              <div key={lg.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-blue-700">{lg.channel}</span> •{' '}
                  <span className="font-semibold text-slate-800">{lg.recipient_summary}</span>
                  <div className="text-slate-600 mt-0.5">{lg.message}</div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold">
                  {lg.status === 'Simulated Sent' ? 'Recorded (Test Mode)' : lg.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
