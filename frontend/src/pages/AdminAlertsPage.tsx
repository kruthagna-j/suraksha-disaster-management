import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Send, Languages, Clock, ChevronDown, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { AlertStatusBadge, SeverityBadge } from '../components/StatusBadge';

const NEXT: Record<string, { label: string; target: string }> = {
  Draft: { label: 'Submit for Review', target: 'Authority Review' },
  'Authority Review': { label: 'Approve', target: 'Approved' },
  Approved: { label: 'Publish to Citizens', target: 'Published' },
};

export const AdminAlertsPage: React.FC = () => {
  const { selectedArea } = useOutletContext<{ selectedArea: string }>();
  const { refreshTick, triggerRefresh, notify } = useApp();

  const [alerts, setAlerts] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewLang, setPreviewLang] = useState<'Telugu' | 'Hindi' | null>(null);
  const [previewText, setPreviewText] = useState('');
  const [reviewedTrans, setReviewedTrans] = useState(false);

  const [form, setForm] = useState({
    title: '',
    disaster_type: 'Cyclone',
    severity: 'High',
    area: 'Coastal Delta Zone',
    village: 'Kaveripuram',
    description: '',
    emergency_instructions: '',
    validity_hours: 24,
  });

  useEffect(() => {
    api
      .getAlerts({ area: selectedArea })
      .then((res) => {
        setAlerts(res.alerts || []);
        setLogs(res.notification_logs || []);
      })
      .catch((err) => notify('error', err.message));
  }, [selectedArea, refreshTick]);

  const fillSample = () => {
    setForm({
      title: 'Severe Cyclone Warning — Kaveripuram Coast',
      disaster_type: 'Cyclone',
      severity: 'High',
      area: 'Coastal Delta Zone',
      village: 'Kaveripuram',
      description: 'Severe cyclonic storm with 85-95 km/h winds approaching Kaveripuram coast.',
      emergency_instructions:
        'Move to the nearest elevated cyclone shelter immediately if water enters your home. Stay indoors away from windows and secure loose outdoor items.',
      validity_hours: 24,
    });
  };

  const handlePreviewTranslate = async (lang: 'Telugu' | 'Hindi') => {
    if (!form.emergency_instructions.trim()) {
      notify('info', 'Type emergency instructions first.');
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
      await api.createAlert(form);
      notify('success', 'Alert drafted. Review and approve before publishing to citizens.');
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
          ? `${a.alert_code} published to ${a.village} (SMS, Push & 1077 Voice logs created).`
          : `${a.alert_code} moved to ${next.target}.`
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Disaster Alerts</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Required flow: Draft → Authority Review → Approved → Published
        </p>
      </div>

      {/* Create Alert Form */}
      <form onSubmit={handleCreate} className="card-clean p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[#0F172A]">Issue New Official Alert</h2>
          <button
            type="button"
            onClick={fillSample}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-600" /> Load Sample Cyclone Alert
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
          <input
            required
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Alert headline (e.g., Heavy Flood Warning — Amalapuram)"
            className="md:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-200"
          />
          <select
            value={form.disaster_type}
            onChange={(e) => setForm({ ...form, disaster_type: e.target.value })}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white"
          >
            <option value="Cyclone">Cyclone</option>
            <option value="Flood">Flood</option>
            <option value="Heatwave">Heatwave</option>
          </select>

          <select
            value={form.severity}
            onChange={(e) => setForm({ ...form, severity: e.target.value })}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white"
          >
            <option value="High">High Severity</option>
            <option value="Medium">Medium Severity</option>
            <option value="Low">Low Severity</option>
          </select>
          <select
            value={form.area}
            onChange={(e) => setForm({ ...form, area: e.target.value })}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white"
          >
            <option value="Coastal Delta Zone">Coastal Delta Zone</option>
            <option value="Godavari Basin">Godavari Basin</option>
            <option value="Inland Plains">Inland Plains</option>
          </select>
          <select
            value={form.village}
            onChange={(e) => setForm({ ...form, village: e.target.value })}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white"
          >
            <option value="Kaveripuram">Kaveripuram</option>
            <option value="Narsapur">Narsapur</option>
            <option value="Amalapuram">Amalapuram</option>
            <option value="Rajahmundry">Rajahmundry</option>
            <option value="All Villages">All Villages</option>
          </select>

          <textarea
            required
            rows={2}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Weather / situation summary..."
            className="md:col-span-3 px-3.5 py-2.5 rounded-xl border border-slate-200"
          />
          <textarea
            required
            rows={2}
            value={form.emergency_instructions}
            onChange={(e) => setForm({ ...form, emergency_instructions: e.target.value })}
            placeholder="Clear action instructions for villagers (what to do & where to go)..."
            className="md:col-span-3 px-3.5 py-2.5 rounded-xl border border-slate-200"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Languages className="w-4 h-4 text-slate-400" />
            <button
              type="button"
              onClick={() => handlePreviewTranslate('Telugu')}
              className="text-xs font-bold text-blue-700 hover:underline"
            >
              Preview Telugu
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              onClick={() => handlePreviewTranslate('Hindi')}
              className="text-xs font-bold text-blue-700 hover:underline"
            >
              Preview Hindi
            </button>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0F2942] text-white text-sm font-bold hover:bg-[#193d5f] disabled:opacity-60"
          >
            <AlertTriangle className="w-4 h-4" />
            {submitting ? 'Saving...' : 'Save as Draft'}
          </button>
        </div>

        {previewLang && previewText && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
            <div className="font-bold text-slate-700">{previewLang} Draft Translation</div>
            <div className="text-sm text-slate-900">{previewText}</div>
            <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={reviewedTrans}
                onChange={(e) => setReviewedTrans(e.target.checked)}
              />
              I verified this wording for public broadcast
            </label>
          </div>
        )}
      </form>

      {/* Alert Cards */}
      <div className="space-y-3">
        {alerts.map((a) => {
          const next = NEXT[a.status];
          return (
            <div key={a.id} className="card-clean p-5 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-500">{a.alert_code}</span>
                    <SeverityBadge severity={a.severity} />
                    <AlertStatusBadge status={a.status} />
                    <span className="text-xs text-slate-500">
                      {a.disaster_type} • {a.village}
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-[#0F172A]">{a.title}</h3>
                  <p className="text-sm text-slate-600">{a.emergency_instructions}</p>
                  <div className="text-[11px] text-slate-400 flex flex-wrap gap-3">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Valid until {a.valid_until}
                    </span>
                    <span>By {a.created_by}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-2 shrink-0">
                  {next && (
                    <button
                      onClick={() => handleTransition(a)}
                      className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white ${
                        next.target === 'Published'
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : 'bg-blue-700 hover:bg-blue-800'
                      }`}
                    >
                      {next.target === 'Published' ? (
                        <Send className="w-3.5 h-3.5" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      {next.label}
                    </button>
                  )}
                  {a.status === 'Published' && (
                    <button
                      onClick={() => handleCheckNoResp(a)}
                      className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100"
                    >
                      Check Non-Responsive
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Collapsible Broadcast Log */}
      <div className="card-clean overflow-hidden">
        <button
          onClick={() => setShowLogs((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-sm font-bold text-slate-700 hover:bg-slate-50"
        >
          <span>Broadcast Dispatch Log ({logs.length})</span>
          <ChevronDown className={`w-4 h-4 transition ${showLogs ? 'rotate-180' : ''}`} />
        </button>
        {showLogs && (
          <div className="border-t border-slate-100 divide-y divide-slate-100 text-xs">
            {logs.map((lg) => (
              <div key={lg.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-blue-700">{lg.channel}</span> •{' '}
                  <span className="font-semibold text-slate-800">{lg.recipient_summary}</span>
                  <div className="text-slate-500 mt-0.5">{lg.message}</div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">
                  {lg.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
