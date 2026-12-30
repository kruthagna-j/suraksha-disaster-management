import React, { useState, useRef, useEffect } from 'react';
import {
  WifiOff,
  Wifi,
  PhoneCall,
  MessageSquare,
  QrCode,
  Copy,
  RefreshCw,
  CheckCircle2,
  Clock,
  Radio,
  Satellite,
  Camera,
  X,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PublicHeader } from '../components/PublicHeader';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { AddressSelector, AdminAddressValue, EMPTY_ADDRESS } from '../components/AddressSelector';
import { householdStatusLabel, relayChannelLabel } from '../lib/statusLabels';
import {
  createOfflinePacket,
  enqueuePacket,
  encodeRelayPacket,
  decodeRelayPacket,
  buildSmsHref,
  removeSyncedFromOutbox,
  OfflinePacket,
} from '../lib/offlineQueue';

export const OfflineHelpPage: React.FC = () => {
  const { online, simOffline, toggleSimOffline, outbox, syncNow, notify, lang } = useApp();

  const [name, setName] = useState('');
  const [hhCode, setHhCode] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState<AdminAddressValue>({ ...EMPTY_ADDRESS });
  const [kind, setKind] = useState<OfflinePacket['signal_status']>('Assistance Required');
  const [need, setNeed] = useState('Medical Help');
  const [msg, setMsg] = useState('');
  const [addrErrors, setAddrErrors] = useState<
    Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>>
  >({});
  const [activePacket, setActivePacket] = useState<OfflinePacket | null>(() => outbox[0] || null);

  const [carrierName, setCarrierName] = useState('');
  const [pasteCode, setPasteCode] = useState('');
  const [relayErr, setRelayErr] = useState('');
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    return () => {
      if (streamRef.current) streamRef.current.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>> = {};
    if (!address.district_code) errs.district = 'Please choose your District.';
    if (!address.mandal_code) errs.mandal = 'Please choose your Mandal.';
    if (address.state_code === '36' && !address.village_code) errs.village = 'Please choose your Village.';
    if (!address.house_address.trim()) errs.house_address = 'Please type your house number or nearby landmark.';
    setAddrErrors(errs);
    if (Object.keys(errs).length > 0) {
      notify('warning', 'Please complete your address before creating the emergency code.');
      return;
    }

    const pkt = createOfflinePacket({
      sender_name: name || 'Family Member',
      household_code: hhCode,
      phone,
      ...address,
      signal_status: kind,
      need_tag: kind === 'Confirmed Safe' ? '' : need,
      message: msg.trim() || address.house_address.trim(),
      channel: online ? 'Offline Mesh Relay' : 'Offline Queue',
    });
    enqueuePacket(pkt);
    setActivePacket(pkt);
    notify('success', `Emergency message saved on this phone (ID: ${pkt.packet_id}).`);
  };

  const handleRelayImport = (raw: string) => {
    setRelayErr('');
    const { packet, error } = decodeRelayPacket(raw, carrierName || 'Volunteer');
    if (!packet || error) {
      setRelayErr(error || 'Could not read that emergency code.');
      return;
    }
    enqueuePacket(packet);
    setActivePacket(packet);
    setPasteCode('');
    notify('success', `Loaded message from ${packet.sender_name}. It will send when internet returns.`);
  };

  const startCameraScan = async () => {
    const Detector = (window as any).BarcodeDetector;
    if (!Detector) {
      notify('info', 'This browser cannot open a QR scanner camera. Please paste the SRK1 code below instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setScanning(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
        }
      }, 100);
      const detector = new Detector({ formats: ['qr_code'] });
      const loop = async () => {
        if (!streamRef.current) return;
        try {
          if (videoRef.current && videoRef.current.readyState >= 2) {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              stopCameraScan();
              handleRelayImport(codes[0].rawValue);
              return;
            }
          }
        } catch {
          // keep scanning
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    } catch {
      notify('error', 'Camera permission was denied. You can paste the emergency code below instead.');
    }
  };

  const stopCameraScan = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  const handleSyncClick = async () => {
    setSyncing(true);
    const res = await syncNow();
    setSyncing(false);
    if (res.failed) {
      notify('warning', 'There is still no internet. Your messages stay safely saved on this phone.');
    } else if (res.synced === 0) {
      notify('info', 'All saved messages have already been sent.');
    }
  };

  const wireText = activePacket ? encodeRelayPacket(activePacket) : '';
  const pendingCount = outbox.filter((p) => p.sync_state === 'pending').length;

  return (
    <div className="min-h-screen bg-[#F6F8FB]">
      <PublicHeader />

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <section className="card-clean p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold text-[#0F172A]">
                Send an Emergency Message Through a Volunteer
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                What you can do when there is no mobile internet or very weak phone signal.
              </p>
            </div>
            <button
              onClick={toggleSimOffline}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition shrink-0 ${
                simOffline
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200'
              }`}
            >
              {simOffline ? <WifiOff className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
              {simOffline ? 'Testing Without Internet: ON' : 'Test Without Internet'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
              <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4" /> 1. No Internet (At Least 1 Signal Bar)
              </div>
              <p className="text-emerald-900/90 leading-relaxed">
                Your message is saved safely on this phone and sent automatically later. You can also send it right away as a <strong>text message (SMS)</strong> or call <strong>1077</strong>.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 space-y-1">
              <div className="font-bold text-blue-900 flex items-center gap-1.5">
                <PhoneCall className="w-4 h-4" /> 2. Zero Balance or Weak Signal
              </div>
              <p className="text-blue-900/90 leading-relaxed">
                Call <strong>112</strong> directly. Emergency calls do not need recharge balance and connect through <strong>any nearby working tower</strong>.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
              <div className="font-bold text-amber-900 flex items-center gap-1.5">
                <Radio className="w-4 h-4" /> 3. Zero Mobile Towers Working
              </div>
              <p className="text-amber-900/90 leading-relaxed">
                Create a <strong>QR code or short emergency code</strong> below. Let a volunteer, neighbor, or village radio box carry it to an area with signal.
              </p>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Create Emergency Message */}
          <form onSubmit={handleGenerate} className="card-clean p-5 space-y-3">
            <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
              <QrCode className="w-5 h-5 text-blue-700" /> Create an Emergency Message Code
            </h2>
            <p className="text-xs text-slate-600">
              Fill in who needs help and your real address. Works even when there is no internet.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Name*</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter full name"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number (optional)</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">What Do You Need to Tell Us?</label>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  <option value="Assistance Required">Family Has Requested Emergency Help</option>
                  <option value="Confirmed Safe">Family Has Confirmed They Are Safe</option>
                  <option value="Hazard Report">Report a Dangerous Situation</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Type of Help (if needed)</label>
                <select
                  value={need}
                  onChange={(e) => setNeed(e.target.value)}
                  disabled={kind === 'Confirmed Safe'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100"
                >
                  <option value="Medical Help">Medical Help</option>
                  <option value="Food & Water">Food &amp; Water</option>
                  <option value="Trapped / Boat">Trapped / Boat Needed</option>
                  <option value="Help for Elderly">Help for Elderly</option>
                </select>
              </div>
            </div>

            <AddressSelector
              value={address}
              onChange={(next) => {
                setAddress(next);
                setAddrErrors({});
              }}
              lang={lang}
              mode="form"
              showHouseAddress
              errors={addrErrors}
            />

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Short Extra Note (optional)</label>
              <input
                value={msg}
                onChange={(e) => setMsg(e.target.value)}
                placeholder="Keep brief (max 42 characters)"
                maxLength={42}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Family ID (optional)</label>
              <input
                value={hhCode}
                onChange={(e) => setHhCode(e.target.value.toUpperCase())}
                placeholder="For example: HH-101"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#0F2942] text-white text-sm font-bold hover:bg-[#193d5f]"
            >
              Create QR Code and Save on This Phone
            </button>

            {activePacket && (
              <div className="pt-3 border-t border-slate-100 flex flex-col items-center gap-3">
                <QrCodeSvg value={wireText} size={184} />
                <code className="w-full p-2.5 rounded-xl bg-slate-100 text-[11px] font-mono break-all text-slate-800 border border-slate-200">
                  {wireText}
                </code>
                <div className="flex flex-wrap justify-center gap-2 w-full">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(wireText);
                      notify('success', 'Emergency code copied.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold hover:bg-slate-50"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Emergency Code
                  </button>
                  <a
                    href={buildSmsHref(activePacket, '1077')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Send as Text Message (SMS)
                  </a>
                  <a
                    href="tel:112"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700"
                  >
                    <PhoneCall className="w-3.5 h-3.5" /> Call 112
                  </a>
                </div>
              </div>
            )}
          </form>

          {/* Volunteer Carry & Send */}
          <div className="card-clean p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
                <Upload className="w-5 h-5 text-emerald-600" /> Help Send a Neighbor&apos;s Emergency Message
              </h2>
              <p className="text-xs text-slate-600">
                If you are a volunteer traveling toward mobile signal, scan a family&apos;s QR code or paste their <code>SRK1|</code> emergency code below. It sends automatically once your phone gets internet.
              </p>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Your Name (Volunteer Carrying the Message)</label>
                <input
                  value={carrierName}
                  onChange={(e) => setCarrierName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <button
                type="button"
                onClick={startCameraScan}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700"
              >
                <Camera className="w-4 h-4" /> Scan Emergency QR Code with Camera
              </button>

              {scanning && (
                <div className="relative rounded-xl overflow-hidden bg-black">
                  <video ref={videoRef} className="w-full h-48 object-cover" playsInline muted />
                  <button
                    type="button"
                    onClick={stopCameraScan}
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 text-white"
                    aria-label="Close camera"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700">
                  Or paste an emergency code (starts with <code>SRK1|</code>)
                </label>
                <textarea
                  rows={3}
                  value={pasteCode}
                  onChange={(e) => setPasteCode(e.target.value)}
                  placeholder="Paste the full SRK1|... code here"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
                {relayErr && (
                  <div className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {relayErr}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleRelayImport(pasteCode)}
                  disabled={!pasteCode.trim()}
                  className="w-full py-2.5 rounded-xl bg-blue-700 text-white text-sm font-bold hover:bg-blue-800 disabled:opacity-50"
                >
                  Check Code and Add to Sending Queue
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-sm font-extrabold text-[#0F172A]">
                  Messages Waiting on This Phone ({pendingCount})
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleSyncClick}
                    disabled={syncing || pendingCount === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2942] text-white text-xs font-bold disabled:opacity-40"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    Send Now
                  </button>
                  {outbox.some((p) => p.sync_state === 'synced') && (
                    <button
                      onClick={() => removeSyncedFromOutbox()}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                      title="Remove already-sent messages"
                      aria-label="Remove already-sent messages"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {outbox.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-50 text-xs text-slate-500 text-center">
                  No messages are waiting on this phone right now.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto space-y-2">
                  {outbox.map((p) => (
                    <div
                      key={p.packet_id}
                      onClick={() => setActivePacket(p)}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:border-blue-300 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F172A]">
                          {p.sender_name} ({p.village_name || p.district_name || 'Location pending'})
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold ${
                            p.sync_state === 'synced'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {p.sync_state === 'synced' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {p.sync_state === 'synced' ? 'Sent' : 'Waiting to Send'}
                        </span>
                      </div>
                      <div className="text-slate-600 mt-0.5">
                        {p.signal_status === 'Hazard Report'
                          ? 'Report a Dangerous Situation'
                          : householdStatusLabel(p.signal_status, lang)}{' '}
                        • {relayChannelLabel(p.channel)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <section className="card-clean p-5 space-y-3">
          <h2 className="text-base font-extrabold text-[#0F172A]">
            Other Ways Villages Can Send Alerts Without Towers
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-blue-700" /> Solar Village Radio Buttons
              </div>
              <p className="text-slate-600 leading-relaxed">
                A battery-powered emergency button at the village panchayat can send alerts 5–10 km without mobile towers to a district receiver, which forwards the same emergency code here.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <PhoneCall className="w-4 h-4 text-emerald-700" /> 112 / 1077 Phone Calls
              </div>
              <p className="text-slate-600 leading-relaxed">
                Simple keypad phones without internet or recharge balance can still dial 112 through any nearby working tower. Officers see logged calls inside <strong>Families &amp; Public Reports</strong>.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <Satellite className="w-4 h-4 text-amber-700" /> Satellite &amp; Short-Range Apps
              </div>
              <p className="text-slate-600 leading-relaxed">
                During complete blackouts, satellite phones or nearby phone-to-phone apps can pass along the exact same short <code>SRK1|</code> emergency code until it reaches a working rescue post.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
