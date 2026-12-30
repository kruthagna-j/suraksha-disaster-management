/**
 * SURAKSHA Offline SOS Queue & Store-and-Forward Relay Protocol (SRK1)
 *
 * Allows villagers with NO INTERNET (or passing volunteers carrying QR/codes
 * from zero-signal zones) to queue, encode, verify, scan, and auto-sync SOS
 * alerts the moment ANY device reaches signal.
 */

export interface OfflinePacket {
  packet_id: string;
  sender_name: string;
  household_code: string;
  phone: string;
  village: string;
  area: string;
  lat: number;
  lng: number;
  signal_status: 'Confirmed Safe' | 'Assistance Required' | 'Hazard Report';
  need_tag: string;
  message: string;
  channel: 'Offline Queue' | 'Offline Mesh Relay' | 'SMS Gateway' | 'LoRa Gateway';
  hop_path: string;
  relayed_by: string;
  checksum: string;
  origin_created_at: string;
  sync_state: 'pending' | 'synced';
}

const STORAGE_KEY = 'suraksha_offline_outbox_v2';
const SIM_OFFLINE_KEY = 'suraksha_simulate_offline';
const FEED_CACHE_KEY = 'suraksha_cached_public_feed_v2';
const DB_NAME = 'suraksha_offline_db';
const STORE_NAME = 'outbox';

export const VILLAGE_META: Record<string, { area: string; lat: number; lng: number }> = {
  Kaveripuram: { area: 'Coastal Delta Zone', lat: 16.512, lng: 81.521 },
  Narsapur: { area: 'Coastal Delta Zone', lat: 16.44, lng: 81.696 },
  Amalapuram: { area: 'Godavari Basin', lat: 16.58, lng: 82.008 },
  Rajahmundry: { area: 'Inland Plains', lat: 17.001, lng: 81.782 },
};

// Simple deterministic CRC-16-like checksum (4 hex chars) to catch typos in relayed codes
export function computeChecksum(raw: string): string {
  let crc = 0xffff;
  for (let i = 0; i < raw.length; i++) {
    crc ^= raw.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if (crc & 0x8000) crc = ((crc << 1) ^ 0x1021) & 0xffff;
      else crc = (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function generatePacketId(): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-4);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 6);
  return `SRK-${ts}${rand}`;
}

function sanitizeField(val: string, maxLen = 64): string {
  return (val || '').replace(/[|\r\n]/g, ' ').trim().slice(0, maxLen);
}

/**
 * Compact SRK1 wire format (fits inside a single 160-char SMS AND a small QR code!):
 * SRK1|<id>|<H|S|R>|<hhCode>|<village>|<name>|<phone>|<need>|<msg>|<ts>|<CRC4>
 */
export function encodeRelayPacket(pkt: OfflinePacket): string {
  const flag =
    pkt.signal_status === 'Assistance Required'
      ? 'H'
      : pkt.signal_status === 'Confirmed Safe'
      ? 'S'
      : 'R';
  const body = [
    'SRK1',
    sanitizeField(pkt.packet_id, 16),
    flag,
    sanitizeField(pkt.household_code, 12),
    sanitizeField(pkt.village, 18),
    sanitizeField(pkt.sender_name, 24),
    sanitizeField(pkt.phone, 15),
    sanitizeField(pkt.need_tag, 18),
    sanitizeField(pkt.message, 45),
    sanitizeField(pkt.origin_created_at, 19),
  ].join('|');
  const crc = computeChecksum(body);
  return `${body}|${crc}`;
}

export function decodeRelayPacket(
  rawInput: string,
  relayCarrierName = 'Community Volunteer'
): { packet: OfflinePacket | null; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith('SRK1|')) {
    return { packet: null, error: 'Invalid code. Must start with SRK1|' };
  }
  const parts = trimmed.split('|');
  if (parts.length !== 11) {
    return { packet: null, error: 'Incomplete packet. Expected 11 fields separated by |.' };
  }
  const body = parts.slice(0, 10).join('|');
  const providedCrc = parts[10].toUpperCase();
  const expectedCrc = computeChecksum(body);
  if (providedCrc !== expectedCrc) {
    return {
      packet: null,
      error: `Checksum mismatch (got ${providedCrc}, expected ${expectedCrc}). Please re-scan or check for typos.`,
    };
  }

  const [, packet_id, flag, household_code, villageRaw, sender_name, phone, need_tag, message, ts] = parts;
  const village = VILLAGE_META[villageRaw] ? villageRaw : villageRaw || 'Kaveripuram';
  const meta = VILLAGE_META[village] || VILLAGE_META.Kaveripuram;
  const signal_status: OfflinePacket['signal_status'] =
    flag === 'H' ? 'Assistance Required' : flag === 'S' ? 'Confirmed Safe' : 'Hazard Report';

  const carrier = sanitizeField(relayCarrierName, 32) || 'Relay Phone';

  return {
    packet: {
      packet_id,
      sender_name: sender_name || 'Village Resident',
      household_code: household_code.toUpperCase(),
      phone,
      village,
      area: meta.area,
      lat: meta.lat,
      lng: meta.lng,
      signal_status,
      need_tag,
      message,
      channel: 'Offline Mesh Relay',
      hop_path: `${sender_name || 'Resident'} (QR/Code) -> ${carrier} -> Control Room`,
      relayed_by: carrier,
      checksum: providedCrc,
      origin_created_at: ts || new Date().toISOString().slice(0, 19).replace('T', ' '),
      sync_state: 'pending',
    },
    error: '',
  };
}

export function buildSmsHref(pkt: OfflinePacket, targetNumber = '1077'): string {
  const code = encodeRelayPacket(pkt);
  return `sms:${targetNumber}?body=${encodeURIComponent(code)}`;
}

export function createOfflinePacket(input: {
  sender_name: string;
  household_code?: string;
  phone?: string;
  village: string;
  signal_status: OfflinePacket['signal_status'];
  need_tag?: string;
  message?: string;
  channel?: OfflinePacket['channel'];
}): OfflinePacket {
  const meta = VILLAGE_META[input.village] || VILLAGE_META.Kaveripuram;
  const now = new Date();
  const ts = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

  const draft: OfflinePacket = {
    packet_id: generatePacketId(),
    sender_name: sanitizeField(input.sender_name || 'Village Resident', 40),
    household_code: (input.household_code || '').trim().toUpperCase(),
    phone: sanitizeField(input.phone || '', 20),
    village: input.village || 'Kaveripuram',
    area: meta.area,
    lat: meta.lat,
    lng: meta.lng,
    signal_status: input.signal_status,
    need_tag: sanitizeField(input.need_tag || '', 40),
    message: sanitizeField(input.message || '', 120),
    channel: input.channel || 'Offline Queue',
    hop_path: `${input.sender_name || 'Device'} (Offline Outbox) -> Authority Server`,
    relayed_by: '',
    checksum: '',
    origin_created_at: ts,
    sync_state: 'pending',
  };
  const wire = encodeRelayPacket(draft);
  draft.checksum = wire.split('|')[10];
  return draft;
}

// IndexedDB helper (mirrored cleanly to localStorage so reads are instant and resilient)
function openIDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'packet_id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function mirrorToIDB(packets: OfflinePacket[]) {
  const db = await openIDB();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    packets.forEach((p) => store.put(p));
  } catch {
    // fallback already saved in localStorage
  }
}

export function loadOutbox(): OfflinePacket[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOutbox(packets: OfflinePacket[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(packets));
  } catch {
    // ignore quota issues
  }
  mirrorToIDB(packets);
  window.dispatchEvent(new CustomEvent('suraksha-outbox-updated'));
}

export function enqueuePacket(pkt: OfflinePacket): OfflinePacket[] {
  const existing = loadOutbox();
  if (existing.some((p) => p.packet_id === pkt.packet_id)) {
    return existing;
  }
  const next = [pkt, ...existing].slice(0, 60);
  saveOutbox(next);
  return next;
}

export function removeSyncedFromOutbox() {
  const next = loadOutbox().filter((p) => p.sync_state === 'pending');
  saveOutbox(next);
  return next;
}

export function isSimulatedOffline(): boolean {
  try {
    return localStorage.getItem(SIM_OFFLINE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSimulatedOffline(val: boolean) {
  try {
    localStorage.setItem(SIM_OFFLINE_KEY, val ? '1' : '0');
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent('suraksha-connectivity-changed'));
}

export function isEffectivelyOnline(): boolean {
  return navigator.onLine && !isSimulatedOffline();
}

export function cachePublicFeed(data: any) {
  try {
    localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export function loadCachedPublicFeed(): any | null {
  try {
    const raw = localStorage.getItem(FEED_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function syncPendingPackets(): Promise<{ synced: number; failed: boolean; remaining: number }> {
  const outbox = loadOutbox();
  const pending = outbox.filter((p) => p.sync_state === 'pending');
  if (pending.length === 0) return { synced: 0, failed: false, remaining: 0 };
  if (!isEffectivelyOnline()) return { synced: 0, failed: true, remaining: pending.length };

  try {
    const res = await fetch('/api/offline/relay-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packets: pending.map((p) => ({
          packet_id: p.packet_id,
          sender_name: p.sender_name,
          household_code: p.household_code,
          phone: p.phone,
          village: p.village,
          area: p.area,
          lat: p.lat,
          lng: p.lng,
          signal_status: p.signal_status,
          need_tag: p.need_tag,
          message: p.message,
          channel: p.channel,
          hop_path: p.hop_path,
          relayed_by: p.relayed_by,
          checksum: p.checksum,
          origin_created_at: p.origin_created_at,
        })),
      }),
    });
    if (!res.ok) throw new Error('Sync failed');
    const data = await res.json();
    const syncedSet = new Set<string>(
      (data.results || [])
        .filter((r: any) => r.result === 'synced' || r.result === 'duplicate')
        .map((r: any) => r.packet_id)
    );
    const updated = outbox.map((p) =>
      syncedSet.has(p.packet_id) ? { ...p, sync_state: 'synced' as const } : p
    );
    saveOutbox(updated);
    return {
      synced: syncedSet.size,
      failed: false,
      remaining: updated.filter((p) => p.sync_state === 'pending').length,
    };
  } catch {
    return { synced: 0, failed: true, remaining: pending.length };
  }
}
