/**
 * SURAKSHA Offline Message Queue & Store-and-Forward Volunteer Relay (SRK1)
 *
 * When a phone has no internet, safety updates and emergency help requests
 * are saved on the phone and packed into a short checksummed code (SRK1|)
 * that fits in one text message (SMS) and a small QR code.
 */

export interface OfflinePacket {
  packet_id: string;
  sender_name: string;
  household_code: string;
  phone: string;
  state_code: string;
  state_name: string;
  district_code: string;
  district_name: string;
  mandal_code: string;
  mandal_name: string;
  village_code: string;
  village_name: string;
  village: string;
  area: string;
  house_address: string;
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

const STORAGE_KEY = 'suraksha_offline_outbox_v3';
const SIM_OFFLINE_KEY = 'suraksha_simulate_offline';
const FEED_CACHE_KEY = 'suraksha_cached_public_feed_v3';
const DB_NAME = 'suraksha_offline_db';
const STORE_NAME = 'outbox';

// CRC-16-CCITT checksum (4 hex characters) to catch typing errors in relayed codes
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
 * Compact SRK1 wire format (fits inside a single 160-character SMS and a small QR code):
 * SRK1|<id>|<H|S|R>|<familyCode>|<villageName>|<name>|<phone>|<need>|<msg>|<ts>|<CRC4>
 */
export function encodeRelayPacket(pkt: OfflinePacket): string {
  const flag =
    pkt.signal_status === 'Assistance Required'
      ? 'H'
      : pkt.signal_status === 'Confirmed Safe'
      ? 'S'
      : 'R';
  const loc = sanitizeField(pkt.village_name || pkt.village || pkt.district_name, 20);
  const noteOrAddr = sanitizeField(pkt.message || pkt.house_address, 42);
  const body = [
    'SRK1',
    sanitizeField(pkt.packet_id, 14),
    flag,
    sanitizeField(pkt.household_code, 12),
    loc,
    sanitizeField(pkt.sender_name, 22),
    sanitizeField(pkt.phone, 14),
    sanitizeField(pkt.need_tag, 16),
    noteOrAddr,
    sanitizeField(pkt.origin_created_at, 19),
  ].join('|');
  const crc = computeChecksum(body);
  return `${body}|${crc}`;
}

export function decodeRelayPacket(
  rawInput: string,
  relayCarrierName = 'Volunteer'
): { packet: OfflinePacket | null; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith('SRK1|')) {
    return { packet: null, error: 'This code is not valid. It must start with SRK1|' };
  }
  const parts = trimmed.split('|');
  if (parts.length !== 11) {
    return { packet: null, error: 'This code is incomplete. Please copy or scan the full emergency code.' };
  }
  const body = parts.slice(0, 10).join('|');
  const providedCrc = parts[10].toUpperCase();
  const expectedCrc = computeChecksum(body);
  if (providedCrc !== expectedCrc) {
    return {
      packet: null,
      error: `This code has a typing or scanning mistake (check code ${providedCrc} did not match ${expectedCrc}). Please scan or copy it again.`,
    };
  }

  const [, packet_id, flag, household_code, villageRaw, sender_name, phone, need_tag, message, ts] = parts;
  const signal_status: OfflinePacket['signal_status'] =
    flag === 'H' ? 'Assistance Required' : flag === 'S' ? 'Confirmed Safe' : 'Hazard Report';

  const carrier = sanitizeField(relayCarrierName, 32) || 'Volunteer';

  return {
    packet: {
      packet_id,
      sender_name: sender_name || 'Family Member',
      household_code: household_code.toUpperCase(),
      phone,
      state_code: '36',
      state_name: 'Telangana',
      district_code: '',
      district_name: '',
      mandal_code: '',
      mandal_name: '',
      village_code: '',
      village_name: villageRaw || '',
      village: villageRaw || '',
      area: '',
      house_address: '',
      lat: 0,
      lng: 0,
      signal_status,
      need_tag,
      message,
      channel: 'Offline Mesh Relay',
      hop_path: `${sender_name || 'Family'} (QR/Code) -> ${carrier} -> Emergency Desk`,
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
  state_code?: string;
  state_name?: string;
  district_code?: string;
  district_name?: string;
  mandal_code?: string;
  mandal_name?: string;
  village_code?: string;
  village_name?: string;
  house_address?: string;
  signal_status: OfflinePacket['signal_status'];
  need_tag?: string;
  message?: string;
  channel?: OfflinePacket['channel'];
}): OfflinePacket {
  const now = new Date();
  const ts = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

  const villageName = sanitizeField(input.village_name || '', 80);
  const districtName = sanitizeField(input.district_name || '', 80);

  const draft: OfflinePacket = {
    packet_id: generatePacketId(),
    sender_name: sanitizeField(input.sender_name || 'Family Member', 40),
    household_code: (input.household_code || '').trim().toUpperCase(),
    phone: sanitizeField(input.phone || '', 20),
    state_code: input.state_code || '36',
    state_name: input.state_name || 'Telangana',
    district_code: input.district_code || '',
    district_name: districtName,
    mandal_code: input.mandal_code || '',
    mandal_name: sanitizeField(input.mandal_name || '', 80),
    village_code: input.village_code || '',
    village_name: villageName,
    village: villageName || districtName,
    area: districtName,
    house_address: sanitizeField(input.house_address || '', 200),
    lat: 0,
    lng: 0,
    signal_status: input.signal_status,
    need_tag: sanitizeField(input.need_tag || '', 40),
    message: sanitizeField(input.message || '', 120),
    channel: input.channel || 'Offline Queue',
    hop_path: `${input.sender_name || 'Family Phone'} (Saved Offline) -> Emergency Desk`,
    relayed_by: '',
    checksum: '',
    origin_created_at: ts,
    sync_state: 'pending',
  };
  const wire = encodeRelayPacket(draft);
  draft.checksum = wire.split('|')[10];
  return draft;
}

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
    // ignore storage limits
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
          state_code: p.state_code,
          state_name: p.state_name,
          district_code: p.district_code,
          district_name: p.district_name,
          mandal_code: p.mandal_code,
          mandal_name: p.mandal_name,
          village_code: p.village_code,
          village_name: p.village_name,
          village: p.village_name || p.village,
          area: p.district_name || p.area,
          house_address: p.house_address,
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
