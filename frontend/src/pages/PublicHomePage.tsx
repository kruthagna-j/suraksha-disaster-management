import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PhoneCall,
  Volume2,
  VolumeX,
  CheckCircle2,
  AlertOctagon,
  HeartPulse,
  Droplets,
  LifeBuoy,
  Accessibility,
  AlertTriangle,
  MapPin,
  WifiOff,
  Megaphone,
  Mic,
  Send,
  X,
  Copy,
  MessageSquare,
  ChevronRight,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { PublicHeader } from '../components/PublicHeader';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { AddressSelector, AdminAddressValue, EMPTY_ADDRESS } from '../components/AddressSelector';
import { UI_COPY, speakText, stopSpeaking, LANG_CODES } from '../lib/i18n';
import { severityLabel } from '../lib/statusLabels';
import {
  cachePublicFeed,
  loadCachedPublicFeed,
  createOfflinePacket,
  enqueuePacket,
  encodeRelayPacket,
  buildSmsHref,
  OfflinePacket,
} from '../lib/offlineQueue';

const NEED_OPTIONS = [
  { id: 'Medical Help', icon: HeartPulse, key: 'needMedical' },
  { id: 'Food & Water', icon: Droplets, key: 'needFood' },
  { id: 'Trapped / Boat Needed', icon: LifeBuoy, key: 'needTrapped' },
  { id: 'Help for Elderly', icon: Accessibility, key: 'needElderly' },
];

const HAZARD_OPTIONS = [
  { id: 'Flood', label: 'Flooding / Deep Water' },
  { id: 'Cyclone', label: 'Strong Wind / Storm' },
  { id: 'Road blockage', label: 'Blocked Road / Fallen Tree' },
  { id: 'Heatwave', label: 'Extreme Heat' },
  { id: 'Other', label: 'Power Line / Other Danger' },
];

const PROFILE_KEY = 'suraksha_family_profile_v3';

interface StoredProfile {
  household_code: string;
  sender_name: string;
  phone: string;
  address: AdminAddressValue;
}

const DEFAULT_PROFILE: StoredProfile = {
  household_code: '',
  sender_name: '',
  phone: '',
  address: { ...EMPTY_ADDRESS },
};

export const PublicHomePage: React.FC = () => {
  const { lang, online, notify, pendingCount } = useApp();
  const t = UI_COPY[lang];

  const [feed, setFeed] = useState<any>(() => loadCachedPublicFeed());
  const [translatedAlerts, setTranslatedAlerts] = useState<Record<number, string>>({});
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const [profile, setProfile] = useState<StoredProfile>(() => {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.address) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_PROFILE;
  });
  const [draftProfile, setDraftProfile] = useState<StoredProfile>(profile);
  const [showAddressForm, setShowAddressForm] = useState<boolean>(!profile.address.district_code);
  const [addrErrors, setAddrErrors] = useState<
    Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>>
  >({});
  const [savingAddr, setSavingAddr] = useState(false);

  const [selectedNeed, setSelectedNeed] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    mode: 'online' | 'offline';
    status: 'Confirmed Safe' | 'Assistance Required';
    packet?: OfflinePacket;
    message: string;
  } | null>(null);

  const [showReport, setShowReport] = useState(false);
  const [showShelters, setShowShelters] = useState(false);
  const [showIvr, setShowIvr] = useState(false);

  const [repCat, setRepCat] = useState('Flood');
  const [repText, setRepText] = useState('');
  const [repSending, setRepSending] = useState(false);
  const [listening, setListening] = useState(false);

  const [ivrPhone, setIvrPhone] = useState('');
  const [ivrReply, setIvrReply] = useState<string | null>(null);
  const [ivrBusy, setIvrBusy] = useState(false);

  const persistProfile = (next: StoredProfile) => {
    setProfile(next);
    setDraftProfile(next);
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!online) return;
    api
      .getPublicFeed()
      .then((data) => {
        setFeed(data);
        cachePublicFeed(data);
      })
      .catch(() => {
        const cached = loadCachedPublicFeed();
        if (cached) setFeed(cached);
      });
  }, [online]);

  useEffect(() => {
    const alerts = feed?.alerts || [];
    if (lang === 'English' || alerts.length === 0) {
      setTranslatedAlerts({});
      return;
    }
    if (!online) return;
    let active = true;
    Promise.all(
      alerts.map((a: any) =>
        api
          .publicTranslate({ text: a.emergency_instructions, target_language: lang })
          .then((res) => [a.id, res.translated_text] as const)
          .catch(() => [a.id, a.emergency_instructions] as const)
      )
    ).then((pairs) => {
      if (active) setTranslatedAlerts(Object.fromEntries(pairs));
    });
    return () => {
      active = false;
    };
  }, [lang, feed?.alerts, online]);

  useEffect(() => () => stopSpeaking(), []);

  const toggleSpeak = (id: string, text: string) => {
    if (speakingId === id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    const ok = speakText(text, lang, () => setSpeakingId(null));
    if (ok) setSpeakingId(id);
    else notify('info', 'Voice reading is not available in this browser.');
  };

  const validateAddress = (addr: AdminAddressValue) => {
    const errs: Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>> = {};
    if (!addr.state_code) errs.state = 'Please choose your State.';
    if (!addr.district_code) errs.district = 'Please choose your District.';
    if (!addr.mandal_code) errs.mandal = 'Please choose your Mandal.';
    if (addr.state_code === '36' && !addr.village_code) errs.village = 'Please choose your Village.';
    if (!addr.house_address.trim()) errs.house_address = 'Please enter your house number, street, or nearby landmark.';
    return errs;
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateAddress(draftProfile.address);
    setAddrErrors(errs);
    if (Object.keys(errs).length > 0) {
      notify('warning', t.addressRequiredHint);
      return;
    }
    setSavingAddr(true);
    try {
      // If user supplied a registered family code while online, also update backend record
      if (draftProfile.household_code.trim() && online) {
        try {
          await api.publicUpdateFamilyAddress({
            household_code: draftProfile.household_code.trim(),
            phone: draftProfile.phone.trim(),
            head_name: draftProfile.sender_name.trim() || undefined,
            ...draftProfile.address,
          });
        } catch {
          // Still keep locally saved on phone if family code wasn't matched
        }
      }
      persistProfile(draftProfile);
      setShowAddressForm(false);
      notify('success', 'Family address saved on this phone.');
    } finally {
      setSavingAddr(false);
    }
  };

  const handleCheckin = async (status: 'Confirmed Safe' | 'Assistance Required') => {
    const errs = validateAddress(profile.address);
    if (Object.keys(errs).length > 0) {
      setAddrErrors(errs);
      setShowAddressForm(true);
      notify('warning', t.addressRequiredHint);
      return;
    }

    setSubmitting(true);
    const activeAlert = matchingAlerts[0];

    const queueOffline = () => {
      const pkt = createOfflinePacket({
        sender_name: profile.sender_name || 'Family Member',
        household_code: profile.household_code || '',
        phone: profile.phone || '',
        ...profile.address,
        signal_status: status,
        need_tag: status === 'Assistance Required' ? selectedNeed : '',
        message: note.trim(),
        channel: 'Offline Queue',
      });
      enqueuePacket(pkt);
      setLastResult({ mode: 'offline', status, packet: pkt, message: t.savedOfflineMsg });
      notify('warning', t.savedOfflineMsg);
      setNote('');
    };

    try {
      if (!online) {
        queueOffline();
        return;
      }
      await api.publicCheckin({
        status,
        household_code: profile.household_code || '',
        sender_name: profile.sender_name || 'Family Member',
        phone: profile.phone || '',
        ...profile.address,
        need_tag: status === 'Assistance Required' ? selectedNeed : '',
        message: note.trim(),
        channel: 'Citizen Website',
        alert_id: activeAlert?.id || null,
      });
      const msg = status === 'Confirmed Safe' ? t.sentOnlineSafe : t.sentOnlineHelp;
      setLastResult({ mode: 'online', status, message: msg });
      notify(status === 'Confirmed Safe' ? 'success' : 'warning', msg);
      setNote('');
      if (status === 'Confirmed Safe') setSelectedNeed('');
    } catch {
      queueOffline();
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoiceInput = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      notify('info', 'Voice typing is not supported on this browser. Please type a short description.');
      return;
    }
    const rec = new SR();
    rec.lang = LANG_CODES[lang];
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (ev: any) => {
      const text = ev.results?.[0]?.[0]?.transcript || '';
      setRepText((prev) => (prev ? `${prev} ${text}` : text));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleSendReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repText.trim()) return;
    if (!profile.address.district_code) {
      setShowReport(false);
      setShowAddressForm(true);
      notify('warning', 'Please choose your District, Mandal, and Village first so officers know where this danger is.');
      return;
    }
    setRepSending(true);
    try {
      if (!online) {
        const pkt = createOfflinePacket({
          sender_name: profile.sender_name || 'Village Resident',
          household_code: profile.household_code || '',
          phone: profile.phone || '',
          ...profile.address,
          signal_status: 'Hazard Report',
          need_tag: repCat,
          message: repText.trim(),
          channel: 'Offline Queue',
        });
        enqueuePacket(pkt);
        notify('warning', 'No internet — your report is saved on this phone and will send when internet returns.');
        setRepText('');
        setShowReport(false);
        return;
      }
      const res = await api.publicReport({
        reporter_name: profile.sender_name || 'Village Resident',
        phone: profile.phone || '',
        ...profile.address,
        description: repText.trim(),
        reported_category: repCat,
      });
      notify('success', `Thank you. Your report (${res.report_code}) has been sent to officers.`);
      setRepText('');
      setShowReport(false);
    } catch {
      const pkt = createOfflinePacket({
        sender_name: profile.sender_name || 'Village Resident',
        household_code: profile.household_code || '',
        phone: profile.phone || '',
        ...profile.address,
        signal_status: 'Hazard Report',
        need_tag: repCat,
        message: repText.trim(),
        channel: 'Offline Queue',
      });
      enqueuePacket(pkt);
      notify('warning', 'Internet dropped — your report is saved on this phone.');
      setShowReport(false);
    } finally {
      setRepSending(false);
    }
  };

  const handleIvrKey = async (key: '1' | '2' | '3' | '0') => {
    setIvrBusy(true);
    setIvrReply(null);
    try {
      const res = await api.publicIvrCall({
        caller_phone: ivrPhone || profile.phone || '0000000000',
        caller_name: profile.sender_name || 'Village Caller',
        household_code: profile.household_code || '',
        ...profile.address,
        helpline_number: '1077',
        language: lang,
        keypress_choice: key,
      });
      setIvrReply(res.spoken_reply);
      speakText(res.spoken_reply, lang);
      notify('success', `Helpline call recorded (${res.call_code}).`);
    } catch (err: any) {
      notify('error', err.message || 'Could not reach the helpline menu without internet.');
    } finally {
      setIvrBusy(false);
    }
  };

  const shelters: any[] = feed?.shelters || [];
  const matchingAlerts: any[] = (feed?.alerts || []).filter((a: any) => {
    if (!profile.address.district_code) return true;
    if (a.village === 'All Villages' && (!a.district_code || a.district_code === profile.address.district_code)) {
      return true;
    }
    return (
      a.village_code === profile.address.village_code ||
      a.mandal_code === profile.address.mandal_code ||
      a.district_code === profile.address.district_code
    );
  });

  const districtShelters = profile.address.district_code
    ? shelters.filter((s) => s.district_code === profile.address.district_code)
    : [];
  const displayShelters = districtShelters.length > 0 ? districtShelters : shelters;

  const savedSummary = profile.address.district_name
    ? [
        profile.address.house_address,
        profile.address.village_name,
        profile.address.mandal_name,
        profile.address.district_name,
        profile.address.state_name,
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col">
      <PublicHeader />

      {!online && (
        <div className="bg-amber-600 text-white px-4 py-2.5 text-center text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>{t.offlineBanner}</span>
          <Link to="/offline-help" className="underline whitespace-nowrap">
            {t.noSignalTitle}
          </Link>
        </div>
      )}

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 space-y-5">
        {/* 1. Free Emergency Calling Banner */}
        <section className="rounded-2xl p-5 bg-[#0F2942] text-white border border-[#0F2942] shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight">{t.callTitle}</h1>
              <p className="text-xs sm:text-sm text-slate-200 mt-1">{t.callSub}</p>
            </div>
            <button
              onClick={() => toggleSpeak('greeting', t.voiceGreeting)}
              className="self-start sm:self-center inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold transition shrink-0"
            >
              {speakingId === 'greeting' ? (
                <>
                  <VolumeX className="w-4 h-4" /> {t.stopVoice}
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4" /> {t.listenBtn}
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
            <a
              href="tel:112"
              className="flex items-center gap-3 p-4 rounded-2xl bg-red-600 hover:bg-red-700 transition text-white shadow-sm"
            >
              <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <PhoneCall className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xl font-extrabold leading-tight">{t.call112}</div>
                <div className="text-xs text-red-100">{t.call112Sub}</div>
              </div>
            </a>

            <a
              href="tel:1077"
              className="flex items-center gap-3 p-4 rounded-2xl bg-white text-[#0F2942] hover:bg-slate-100 transition shadow-sm"
            >
              <div className="w-12 h-12 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                <Phone className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xl font-extrabold leading-tight">{t.call1077}</div>
                <div className="text-xs text-slate-600">{t.call1077Sub}</div>
              </div>
            </a>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
            <button
              onClick={() => {
                setIvrReply(null);
                setShowIvr(true);
              }}
              className="underline hover:text-white inline-flex items-center gap-1"
            >
              {t.testVoiceBtn} <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <span className="text-slate-200">
              {t.ambulanceLabel}: <a href="tel:108" className="font-bold text-white underline">108</a>
            </span>
          </div>
        </section>

        {/* 2. Real Family Address Card (State -> District -> Mandal -> Village -> House Address) */}
        <section className="card-clean p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
                <MapPin className="w-4 h-4 text-blue-700" /> {t.whoTitle}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">{t.whoHint}</p>
            </div>
            {!showAddressForm && (
              <button
                onClick={() => {
                  setDraftProfile(profile);
                  setAddrErrors({});
                  setShowAddressForm(true);
                }}
                className="self-start px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800"
              >
                {t.editAddressBtn}
              </button>
            )}
          </div>

          {!showAddressForm && savedSummary && (
            <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 text-sm text-slate-900">
              <div className="font-bold">
                {profile.sender_name || 'Family'}
                {profile.household_code ? ` (${profile.household_code})` : ''}
              </div>
              <div className="text-xs text-slate-700 mt-0.5">{savedSummary}</div>
              {profile.phone && <div className="text-xs text-slate-600 mt-0.5">Phone: {profile.phone}</div>}
            </div>
          )}

          {showAddressForm && (
            <form onSubmit={handleSaveAddress} className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t.nameLabel}</label>
                  <input
                    type="text"
                    value={draftProfile.sender_name}
                    onChange={(e) => setDraftProfile({ ...draftProfile, sender_name: e.target.value })}
                    placeholder={t.customNamePlaceholder}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t.phoneLabel}</label>
                  <input
                    type="tel"
                    value={draftProfile.phone}
                    onChange={(e) => setDraftProfile({ ...draftProfile, phone: e.target.value })}
                    placeholder={t.phonePlaceholder}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Family ID (optional)</label>
                  <input
                    type="text"
                    value={draftProfile.household_code}
                    onChange={(e) =>
                      setDraftProfile({ ...draftProfile, household_code: e.target.value.toUpperCase() })
                    }
                    placeholder="For example: HH-101"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  />
                </div>
              </div>

              <AddressSelector
                value={draftProfile.address}
                onChange={(nextAddr) => {
                  setDraftProfile({ ...draftProfile, address: nextAddr });
                  setAddrErrors({});
                }}
                lang={lang}
                mode="form"
                showHouseAddress
                errors={addrErrors}
              />

              <div className="flex flex-wrap justify-end gap-2">
                {savedSummary && (
                  <button
                    type="button"
                    onClick={() => setShowAddressForm(false)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingAddr}
                  className="px-5 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold hover:bg-[#193d5f]"
                >
                  {savingAddr ? 'Saving...' : t.saveAddressBtn}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* 3. Two Big Safety Buttons */}
        <section className="card-clean p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A]">{t.safeQuestion}</h2>
            <p className="text-sm text-slate-600 mt-0.5">{t.safeHint}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              disabled={submitting}
              onClick={() => handleCheckin('Confirmed Safe')}
              className="p-6 sm:p-7 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white transition flex flex-col items-center justify-center gap-2 text-center shadow-sm disabled:opacity-60"
            >
              <CheckCircle2 className="w-12 h-12" />
              <span className="text-xl sm:text-2xl font-extrabold tracking-tight">{t.imSafe}</span>
              <span className="text-xs text-emerald-50">{t.imSafeSub}</span>
            </button>

            <button
              disabled={submitting}
              onClick={() => handleCheckin('Assistance Required')}
              className="p-6 sm:p-7 rounded-2xl bg-red-600 hover:bg-red-700 active:scale-[0.99] text-white transition flex flex-col items-center justify-center gap-2 text-center shadow-sm disabled:opacity-60"
            >
              <AlertOctagon className="w-12 h-12" />
              <span className="text-xl sm:text-2xl font-extrabold tracking-tight">{t.iNeedHelp}</span>
              <span className="text-xs text-red-50">{t.iNeedHelpSub}</span>
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600">{t.needPrompt}</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {NEED_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = selectedNeed === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedNeed(active ? '' : opt.id)}
                    className={`flex flex-col sm:flex-row items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-xl border text-xs font-bold leading-snug text-center transition ${
                      active
                        ? 'bg-red-50 border-red-400 text-red-800'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{t[opt.key]}</span>
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.notePlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          {lastResult && (
            <div
              className={`rounded-2xl p-4 border-2 ${
                lastResult.mode === 'offline'
                  ? 'bg-amber-50 border-amber-300'
                  : lastResult.status === 'Confirmed Safe'
                  ? 'bg-emerald-50 border-emerald-300'
                  : 'bg-red-50 border-red-300'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {lastResult.mode === 'offline' ? (
                  <WifiOff className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                ) : (
                  <ShieldCheck
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      lastResult.status === 'Confirmed Safe' ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  />
                )}
                <div className="flex-1 text-sm font-semibold text-slate-900">{lastResult.message}</div>
                <button onClick={() => setLastResult(null)} className="text-slate-400 hover:text-slate-700">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {lastResult.mode === 'offline' && lastResult.packet && (
                <div className="mt-4 pt-4 border-t border-amber-200 flex flex-col sm:flex-row items-center gap-4">
                  <QrCodeSvg value={encodeRelayPacket(lastResult.packet)} size={144} />
                  <div className="space-y-2.5 flex-1 w-full">
                    <div className="text-xs font-bold text-amber-900">
                      Saved on this phone (ID: {lastResult.packet.packet_id})
                    </div>
                    <p className="text-xs text-slate-700">{t.showVolunteerQr}</p>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={buildSmsHref(lastResult.packet, '1077')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
                      >
                        <MessageSquare className="w-3.5 h-3.5" /> {t.sendViaSms}
                      </a>
                      <a
                        href="tel:112"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700"
                      >
                        <PhoneCall className="w-3.5 h-3.5" /> {t.call112}
                      </a>
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(encodeRelayPacket(lastResult.packet!));
                          notify('success', 'Emergency code copied.');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-amber-300 text-xs font-bold text-slate-800"
                      >
                        <Copy className="w-3.5 h-3.5" /> {t.copyMessageCode}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 4. Official Warnings */}
        <section className="card-clean p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-[#0F172A] flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              {t.activeWarnings}
            </h2>
            <span className="text-xs font-semibold text-slate-500">
              {profile.address.district_name || 'Telangana'}
            </span>
          </div>

          {matchingAlerts.length === 0 ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-medium text-emerald-800 text-center">
              {t.noWarnings}
            </div>
          ) : (
            <div className="space-y-3">
              {matchingAlerts.map((a: any) => {
                const instructions =
                  lang !== 'English' && translatedAlerts[a.id]
                    ? translatedAlerts[a.id]
                    : a.emergency_instructions;
                const high = a.severity === 'High';
                return (
                  <div
                    key={a.id}
                    className={`p-4 rounded-2xl border border-l-4 ${
                      high ? 'bg-red-50/70 border-red-500' : 'bg-amber-50/70 border-amber-500'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            high ? 'bg-red-600 text-white' : 'bg-amber-500 text-white'
                          }`}
                        >
                          {severityLabel(a.severity, lang)} • {a.disaster_type}
                        </span>
                        <span className="text-xs font-medium text-slate-600">
                          {a.district_name || a.area}
                        </span>
                      </div>
                      <button
                        onClick={() => toggleSpeak(`alert-${a.id}`, `${a.title}. ${instructions}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {speakingId === `alert-${a.id}` ? (
                          <VolumeX className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-blue-600" />
                        )}
                        {t.readInstructions}
                      </button>
                    </div>
                    <h3 className="text-base font-bold text-[#0F172A] mt-2">{a.title}</h3>
                    <p className="text-sm text-slate-800 mt-1.5 leading-relaxed">{instructions}</p>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 5. Three Simple Action Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            onClick={() => setShowReport(true)}
            className="card-clean p-4 text-left hover:border-blue-400 transition flex items-start gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#0F172A]">{t.reportHazard}</div>
              <div className="text-xs text-slate-500 mt-0.5">{t.reportSub}</div>
            </div>
          </button>

          <button
            onClick={() => setShowShelters(true)}
            className="card-clean p-4 text-left hover:border-emerald-400 transition flex items-start gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#0F172A]">{t.nearbyShelters}</div>
              <div className="text-xs text-slate-500 mt-0.5">{t.nearbySub}</div>
            </div>
          </button>

          <Link
            to="/offline-help"
            className="card-clean p-4 text-left hover:border-amber-400 transition flex items-start gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <WifiOff className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#0F172A] leading-snug">
                {t.noSignalTitle}
                {pendingCount > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px]">
                    {pendingCount}
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">{t.noSignalSub}</div>
            </div>
          </Link>
        </section>
      </main>

      <footer className="max-w-4xl w-full mx-auto px-4 py-6 text-center text-xs text-slate-500 space-y-1">
        <div>
          {t.footerTitle} • {t.footerEmergency}: <strong>112</strong> • {t.footerHelpline}:{' '}
          <strong>1077</strong>
        </div>
        <div>
          {t.footerOfficials}:{' '}
          <Link to="/login" className="text-[#0F2942] font-semibold underline">
            {t.footerSignIn}
          </Link>
        </div>
        <div className="text-[11px] text-slate-400">
          {t.lgdAttribution}
        </div>
      </footer>

      {/* Report a Dangerous Situation Modal */}
      {showReport && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSendReport} className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#0F172A]">{t.reportHazard}</h3>
              <button type="button" onClick={() => setShowReport(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {HAZARD_OPTIONS.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setRepCat(h.id)}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold transition ${
                    repCat === h.id
                      ? 'bg-blue-50 border-blue-500 text-blue-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-600 truncate">
                  Area: {profile.address.village_name || profile.address.district_name || 'Not chosen'}
                </label>
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border shrink-0 ${
                    listening
                      ? 'bg-red-50 border-red-400 text-red-700 animate-pulse'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" /> {listening ? 'Listening...' : t.speakReport}
                </button>
              </div>
              <textarea
                required
                rows={3}
                value={repText}
                onChange={(e) => setRepText(e.target.value)}
                placeholder="Explain what danger you see and the nearby street or landmark..."
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={repSending}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-blue-700 text-white text-sm font-bold hover:bg-blue-800 disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              {repSending ? 'Sending...' : t.submitReport}
            </button>
          </form>
        </div>
      )}

      {/* Safe Shelters Modal */}
      {showShelters && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#0F172A]">{t.nearbyShelters}</h3>
              <button onClick={() => setShowShelters(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              {displayShelters.map((s: any) => (
                <div key={s.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-700">
                      {s.kind} • {s.district_name || s.area}
                    </span>
                    <span className="text-xs font-semibold text-slate-600">
                      {s.occupied} of {s.capacity} spaces used
                    </span>
                  </div>
                  <div className="text-sm font-bold text-[#0F172A] mt-1">{s.name}</div>
                  <p className="text-xs text-slate-600 mt-1">{s.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 1077 Phone Menu Modal */}
      {showIvr && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">1077 District Phone Menu</h3>
                <p className="text-xs text-slate-500">Same keypad choices as calling 1077 ({lang})</p>
              </div>
              <button onClick={() => setShowIvr(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Your Phone Number</label>
              <input
                type="tel"
                value={ivrPhone}
                onChange={(e) => setIvrPhone(e.target.value)}
                placeholder="10-digit phone number"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button disabled={ivrBusy} onClick={() => handleIvrKey('1')} className="flex items-center gap-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-left hover:bg-emerald-100">
                <span className="w-9 h-9 rounded-lg bg-emerald-600 text-white font-extrabold flex items-center justify-center">1</span>
                <span className="text-sm font-bold text-emerald-950">Our Family Is Safe</span>
              </button>
              <button disabled={ivrBusy} onClick={() => handleIvrKey('2')} className="flex items-center gap-3 p-3 rounded-xl bg-red-50 border border-red-200 text-left hover:bg-red-100">
                <span className="w-9 h-9 rounded-lg bg-red-600 text-white font-extrabold flex items-center justify-center">2</span>
                <span className="text-sm font-bold text-red-950">We Need Emergency Help</span>
              </button>
              <button disabled={ivrBusy} onClick={() => handleIvrKey('3')} className="flex items-center gap-3 p-3 rounded-xl bg-blue-50 border border-blue-200 text-left hover:bg-blue-100">
                <span className="w-9 h-9 rounded-lg bg-blue-600 text-white font-extrabold flex items-center justify-center">3</span>
                <span className="text-sm font-bold text-blue-950">Hear Nearest Safe Shelter</span>
              </button>
              <button disabled={ivrBusy} onClick={() => handleIvrKey('0')} className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-left hover:bg-slate-100">
                <span className="w-9 h-9 rounded-lg bg-slate-700 text-white font-extrabold flex items-center justify-center">0</span>
                <span className="text-sm font-bold text-slate-900">Ask an Officer to Call Me Back</span>
              </button>
            </div>

            {ivrReply && (
              <div className="p-3 rounded-xl bg-[#0F2942] text-white text-xs leading-relaxed flex items-start gap-2">
                <Volume2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{ivrReply}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
