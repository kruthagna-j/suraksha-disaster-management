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
  const { online, simOffline, toggleSimOffline, outbox, syncNow, notify } = useApp();

  // Step 1: Create SOS Packet
  const [name, setName] = useState('Lakshmi Devi');
  const [hhCode, setHhCode] = useState('HH-104');
  const [village, setVillage] = useState('Kaveripuram');
  const [phone, setPhone] = useState('+91-98480-10104');
  const [kind, setKind] = useState<OfflinePacket['signal_status']>('Assistance Required');
  const [need, setNeed] = useState('Medical');
  const [msg, setMsg] = useState('Water near doorstep, need help');
  const [activePacket, setActivePacket] = useState<OfflinePacket | null>(() => outbox[0] || null);

  // Step 2: Relay Carrier Mode
  const [carrierName, setCarrierName] = useState('Arun Kumar (Volunteer)');
  const [pasteCode, setPasteCode] = useState('');
  const [relayErr, setRelayErr] = useState('');
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, []);

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    const pkt = createOfflinePacket({
      sender_name: name,
      household_code: hhCode,
      phone,
      village,
      signal_status: kind,
      need_tag: kind === 'Confirmed Safe' ? '' : need,
      message: msg,
      channel: online ? 'Offline Mesh Relay' : 'Offline Queue',
    });
    enqueuePacket(pkt);
    setActivePacket(pkt);
    notify('success', `SOS packet ${pkt.packet_id} created & saved on this phone.`);
  };

  const handleRelayImport = (raw: string) => {
    setRelayErr('');
    const { packet, error } = decodeRelayPacket(raw, carrierName);
    if (!packet || error) {
      setRelayErr(error || 'Could not decode packet.');
      return;
    }
    enqueuePacket(packet);
    setActivePacket(packet);
    setPasteCode('');
    notify('success', `Loaded SOS from ${packet.sender_name} (${packet.packet_id}). Sync when online!`);
  };

  const startCameraScan = async () => {
    const Detector = (window as any).BarcodeDetector;
    if (!Detector) {
      notify('info', 'Camera QR scanner is not supported on this browser — paste the SRK1 code instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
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
          // continue scanning
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    } catch {
      notify('error', 'Camera permission denied — paste the SRK1 code instead.');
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
      notify('warning', 'Still offline — packets stay safely queued on this device.');
    } else if (res.synced === 0) {
      notify('info', 'All queued packets are already synced.');
    }
  };

  const wireText = activePacket ? encodeRelayPacket(activePacket) : '';
  const pendingCount = outbox.filter((p) => p.sync_state === 'pending').length;

  return (
    <div className="min-h-screen bg-[#F6F8FB]">
      <PublicHeader />

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        {/* Hero & Honest Technical Answer */}
        <section className="card-clean p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold text-[#0F172A]">No-Signal Emergency &amp; SOS Relay</h1>
              <p className="text-sm text-slate-600 mt-1">
                What works when mobile internet or towers go down during cyclones and floods.
              </p>
            </div>
            <button
              onClick={toggleSimOffline}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition shrink-0 ${
                simOffline
                  ? 'bg-amber-500 text-white border-amber-600'
                  : 'bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200'
              }`}
            >
              {simOffline ? <WifiOff className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
              {simOffline ? 'Simulated No-Signal: ON' : 'Test No-Signal Mode'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
              <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4" /> 1. No Internet (1+ Signal Bar)
              </div>
              <p className="text-emerald-900/80 leading-relaxed">
                <strong>Yes — works right now.</strong> Buttons save offline in this phone and auto-send later. You can also send a <strong>1-tap SMS</strong> or call <strong>1077</strong>.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 space-y-1">
              <div className="font-bold text-blue-900 flex items-center gap-1.5">
                <PhoneCall className="w-4 h-4" /> 2. Zero Balance / Weak Tower
              </div>
              <p className="text-blue-900/80 leading-relaxed">
                <strong>Call 112</strong> directly. Emergency calls bypass balance checks and connect through <strong>any nearby carrier&apos;s tower</strong>.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
              <div className="font-bold text-amber-900 flex items-center gap-1.5">
                <Radio className="w-4 h-4" /> 3. Zero Cellular Towers
              </div>
              <p className="text-amber-900/80 leading-relaxed">
                A browser alone cannot create radio waves. Instead, create a <strong>Relay QR/Code</strong> below so a volunteer moving to signal (or LoRa/Satellite gateway) forwards it.
              </p>
            </div>
          </div>
        </section>

        {/* Two Columns: Generate SOS + Relay Carrier */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Step 1: Create Offline SOS Packet */}
          <form onSubmit={handleGenerate} className="card-clean p-5 space-y-3">
            <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
              <QrCode className="w-5 h-5 text-blue-700" /> Create Offline SOS Packet
            </h2>
            <p className="text-xs text-slate-500">
              Works 100% offline. Packs your alert into a checksummed QR code &amp; compact SMS.
            </p>

            <div className="grid grid-cols-2 gap-2.5 text-sm">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                required
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                value={hhCode}
                onChange={(e) => setHhCode(e.target.value)}
                placeholder="HH-104 (optional)"
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <select
                value={village}
                onChange={(e) => setVillage(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="Kaveripuram">Kaveripuram</option>
                <option value="Narsapur">Narsapur</option>
                <option value="Amalapuram">Amalapuram</option>
                <option value="Rajahmundry">Rajahmundry</option>
              </select>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone (optional)"
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as any)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="Assistance Required">Need Help (SOS)</option>
                <option value="Confirmed Safe">I Am Safe</option>
                <option value="Hazard Report">Hazard Report</option>
              </select>
              <select
                value={need}
                onChange={(e) => setNeed(e.target.value)}
                disabled={kind === 'Confirmed Safe'}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white disabled:bg-slate-50"
              >
                <option value="Medical">Medical</option>
                <option value="Food / Water">Food / Water</option>
                <option value="Trapped / Boat">Trapped / Boat</option>
                <option value="Elderly Help">Elderly Help</option>
              </select>
            </div>
            <input
              value={msg}
              onChange={(e) => setMsg(e.target.value)}
              placeholder="Short note (max 45 chars for QR/SMS)"
              maxLength={45}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#0F2942] text-white text-sm font-bold hover:bg-[#193d5f]"
            >
              Generate QR &amp; Save to Queue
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
                      notify('success', 'SOS packet copied!');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold hover:bg-slate-50"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Code
                  </button>
                  <a
                    href={buildSmsHref(activePacket, '1077')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Send SMS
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

          {/* Step 2: Volunteer / Neighbor Relay Carrier */}
          <div className="card-clean p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
                <Upload className="w-5 h-5 text-emerald-600" /> Relay Someone Else&apos;s SOS
              </h2>
              <p className="text-xs text-slate-500">
                If you are a volunteer or villager heading toward mobile signal, scan a neighbor&apos;s QR or paste their <code>SRK1|</code> code. It will upload automatically once you have signal.
              </p>

              <input
                value={carrierName}
                onChange={(e) => setCarrierName(e.target.value)}
                placeholder="Your name (relay carrier)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />

              <button
                type="button"
                onClick={startCameraScan}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700"
              >
                <Camera className="w-4 h-4" /> Scan SOS QR Code with Camera
              </button>

              {scanning && (
                <div className="relative rounded-xl overflow-hidden bg-black">
                  <video ref={videoRef} className="w-full h-48 object-cover" playsInline muted />
                  <button
                    type="button"
                    onClick={stopCameraScan}
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-600">
                  Or paste a received SOS code (<code>SRK1|...</code>)
                </label>
                <textarea
                  rows={3}
                  value={pasteCode}
                  onChange={(e) => setPasteCode(e.target.value)}
                  placeholder="SRK1|SRK-XXXX|H|HH-104|Kaveripuram|..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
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
                  Verify Checksum &amp; Queue for Relay
                </button>
              </div>
            </div>

            {/* Outbox Summary */}
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-sm font-extrabold text-[#0F172A]">
                  Device Outbox ({pendingCount} pending)
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleSyncClick}
                    disabled={syncing || pendingCount === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2942] text-white text-xs font-bold disabled:opacity-40"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    Sync Now
                  </button>
                  {outbox.some((p) => p.sync_state === 'synced') && (
                    <button
                      onClick={() => removeSyncedFromOutbox()}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                      title="Clear synced items"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {outbox.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-50 text-xs text-slate-500 text-center">
                  No offline packets queued on this phone.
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
                          {p.sender_name} ({p.village})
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
                          {p.sync_state === 'synced' ? 'Delivered' : 'Queued'}
                        </span>
                      </div>
                      <div className="text-slate-600 mt-0.5">
                        {p.signal_status} {p.need_tag ? `• ${p.need_tag}` : ''} • {p.channel}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* How Zero-Tower Hardware Integrates */}
        <section className="card-clean p-5 space-y-3">
          <h2 className="text-base font-extrabold text-[#0F172A]">
            Beyond Smartphones: Zero-Tower Village Connectivity
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-blue-700" /> Solar LoRaWAN Village Boxes
              </div>
              <p className="text-slate-600 leading-relaxed">
                A low-cost battery SOS button at each panchayat transmits 5–10 km without mobile towers to a district gateway, which posts the same <code>SRK1</code> packet to <code>/api/offline/relay-sync</code>.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <PhoneCall className="w-4 h-4 text-emerald-700" /> 112 / 1077 Roaming &amp; IVR
              </div>
              <p className="text-slate-600 leading-relaxed">
                Keypad phones without internet or SIM balance can dial 112 over any surviving carrier tower. Officers receive these calls directly in the <strong>Reports, Calls &amp; Relay</strong> tab.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <Satellite className="w-4 h-4 text-amber-700" /> Satellite / BLE Mesh Apps
              </div>
              <p className="text-slate-600 leading-relaxed">
                For total blackouts, Satellite SOS phones or BLE/Wi-Fi Direct mesh apps (e.g. Meshtastic / Bridgefy) carry the exact same <code>SRK1|</code> text code to an internet-connected rescue post.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
