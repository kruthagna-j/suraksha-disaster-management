const TOKEN_KEY = 'suraksha_official_token';

export interface OfficialUser {
  id: number;
  email: string;
  full_name: string;
  department: 'District Authority' | 'IMD / Weather' | 'Rescue / NDRF-SDRF';
  designation: string;
  operating_area: string;
  badge_id: string;
  phone: string;
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function request<T>(path: string, options: RequestInit = {}, auth = false): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (auth) {
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`/api${path}`, { ...options, headers });

  if (!res.ok) {
    if (res.status === 401 && auth) {
      window.dispatchEvent(new CustomEvent('suraksha-auth-expired'));
    }
    let message = `Could not complete the request (${res.status}). Please try again.`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

function buildQuery(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v && v !== 'All' && v !== 'All Districts' && v !== 'All Areas') q.set(k, v);
  });
  const qs = q.toString();
  return qs ? `?${qs}` : '';
}

export const api = {
  // Authoritative LGD Administrative Locations (public read-only)
  getLocationsMeta: () => request<any>('/locations/meta'),
  getStates: (q?: string) => request<{ states: any[] }>(`/locations/states${buildQuery({ q })}`),
  getDistricts: (state_code: string, q?: string) =>
    request<{ districts: any[] }>(`/locations/districts${buildQuery({ state_code, q })}`),
  getMandals: (district_code: string, q?: string) =>
    request<{ mandals: any[] }>(`/locations/mandals${buildQuery({ district_code, q })}`),
  getVillages: (subdistrict_code: string, q?: string) =>
    request<{ villages: any[]; data_available: boolean; message: string }>(
      `/locations/villages${buildQuery({ subdistrict_code, q })}`
    ),

  // Public Citizen Endpoints (no login needed)
  getPublicFeed: () => request<any>('/public/feed'),
  publicCheckin: (body: {
    status: 'Confirmed Safe' | 'Assistance Required';
    household_code?: string;
    sender_name?: string;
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
    need_tag?: string;
    message?: string;
    channel?: string;
    alert_id?: number | null;
  }) => request<any>('/public/checkin', { method: 'POST', body: JSON.stringify(body) }),
  publicUpdateFamilyAddress: (body: {
    household_code: string;
    phone?: string;
    head_name?: string;
    state_code: string;
    state_name?: string;
    district_code: string;
    district_name?: string;
    mandal_code: string;
    mandal_name?: string;
    village_code?: string;
    village_name?: string;
    house_address: string;
  }) => request<any>('/public/family/address', { method: 'PUT', body: JSON.stringify(body) }),
  publicReport: (body: {
    reporter_name: string;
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
    description: string;
    reported_category?: string;
  }) => request<any>('/public/report', { method: 'POST', body: JSON.stringify(body) }),
  publicTranslate: (body: { text: string; target_language: 'English' | 'Telugu' | 'Hindi' }) =>
    request<any>('/public/translate', { method: 'POST', body: JSON.stringify(body) }),
  publicIvrCall: (body: {
    caller_phone: string;
    caller_name?: string;
    household_code?: string;
    state_code?: string;
    state_name?: string;
    district_code?: string;
    district_name?: string;
    mandal_code?: string;
    mandal_name?: string;
    village_code?: string;
    village_name?: string;
    house_address?: string;
    helpline_number?: '1077' | '112';
    language: 'English' | 'Telugu' | 'Hindi';
    keypress_choice: '1' | '2' | '3' | '0';
    notes?: string;
  }) => request<any>('/public/ivr-call', { method: 'POST', body: JSON.stringify(body) }),

  // Government Officer Login
  login: (email: string, password: string) =>
    request<{ token: string; expires_at: string; official: OfficialUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<any>('/auth/logout', { method: 'POST' }, true),
  me: () => request<{ official: OfficialUser }>('/auth/me', {}, true),

  // Protected Officer Endpoints
  resetSampleData: () => request<any>('/demo/reset', { method: 'POST' }, true),
  clearAllCases: () => request<any>('/admin/clear-all-cases', { method: 'POST' }, true),
  getOverview: (params?: { district_code?: string; mandal_code?: string; village_code?: string }) =>
    request<any>(`/dashboard/overview${buildQuery(params || {})}`, {}, true),

  getAlerts: (params?: { district_code?: string; status?: string }) =>
    request<any>(`/alerts${buildQuery(params || {})}`, {}, true),
  createAlert: (body: any) => request<any>('/alerts', { method: 'POST', body: JSON.stringify(body) }, true),
  transitionAlert: (id: number, target_status: string) =>
    request<any>(`/alerts/${id}/transition`, { method: 'POST', body: JSON.stringify({ target_status }) }, true),
  checkNoResponse: (id: number) =>
    request<any>(`/alerts/${id}/simulate-no-response`, { method: 'POST' }, true),
  translateText: (text: string, target_language: 'English' | 'Telugu' | 'Hindi') =>
    request<any>('/ai/translate', { method: 'POST', body: JSON.stringify({ text, target_language }) }, true),

  getAIOverview: (params?: {
    state_code?: string;
    district_code?: string;
    mandal_code?: string;
    village_code?: string;
  }) => request<any>(`/ai/overview${buildQuery(params || {})}`, {}, true),

  getHouseholds: (params?: {
    state_code?: string;
    district_code?: string;
    mandal_code?: string;
    village_code?: string;
    status?: string;
    search?: string;
  }) => request<any>(`/households${buildQuery(params || {})}`, {}, true),
  createHousehold: (body: any) =>
    request<any>('/households', { method: 'POST', body: JSON.stringify(body) }, true),
  updateHousehold: (id: number, body: any) =>
    request<any>(`/households/${id}`, { method: 'PUT', body: JSON.stringify(body) }, true),
  getHouseholdHistory: (id: number) => request<any>(`/households/${id}/history`, {}, true),

  getReports: (district_code?: string) =>
    request<any>(`/reports${buildQuery({ district_code })}`, {}, true),
  verifyReport: (id: number, verification_status: string) =>
    request<any>(`/reports/${id}/verify`, { method: 'PATCH', body: JSON.stringify({ verification_status }) }, true),

  getOfflinePackets: () => request<any>('/offline/packets', {}, true),
  updateOfflinePacket: (id: number, status: 'Received' | 'Acknowledged' | 'Dispatched') =>
    request<any>(`/offline/packets/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }, true),

  getHelplineCalls: () => request<any>('/helpline/calls', {}, true),
  updateHelplineCall: (id: number, status: 'Logged' | 'Callback Completed' | 'Dispatched') =>
    request<any>(`/helpline/calls/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }, true),

  getVolunteers: (district_code?: string) =>
    request<any>(`/volunteers${buildQuery({ district_code })}`, {}, true),
  getTasks: (params?: { district_code?: string; status?: string }) =>
    request<any>(`/tasks${buildQuery(params || {})}`, {}, true),
  createTask: (body: any) => request<any>('/tasks', { method: 'POST', body: JSON.stringify(body) }, true),
  updateTask: (id: number, body: any) =>
    request<any>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, true),

  getMapData: (params?: { district_code?: string; mandal_code?: string; village_code?: string }) =>
    request<any>(`/map${buildQuery(params || {})}`, {}, true),
};
