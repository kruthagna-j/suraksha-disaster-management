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
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore json error
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export const api = {
  // Public citizen endpoints (no login required)
  getPublicFeed: () => request<any>('/public/feed'),
  publicCheckin: (body: {
    status: 'Confirmed Safe' | 'Assistance Required';
    household_code?: string;
    sender_name?: string;
    phone?: string;
    village: string;
    need_tag?: string;
    message?: string;
    channel?: string;
    alert_id?: number | null;
  }) => request<any>('/public/checkin', { method: 'POST', body: JSON.stringify(body) }),
  publicReport: (body: {
    reporter_name: string;
    phone?: string;
    village: string;
    area?: string;
    description: string;
    reported_category?: string;
  }) => request<any>('/public/report', { method: 'POST', body: JSON.stringify(body) }),
  publicTranslate: (body: { text: string; target_language: 'English' | 'Telugu' | 'Hindi' }) =>
    request<any>('/public/translate', { method: 'POST', body: JSON.stringify(body) }),
  publicIvrCall: (body: {
    caller_phone: string;
    caller_name?: string;
    household_code?: string;
    village: string;
    helpline_number?: '1077' | '112';
    language: 'English' | 'Telugu' | 'Hindi';
    keypress_choice: '1' | '2' | '3' | '0';
    notes?: string;
  }) => request<any>('/public/ivr-call', { method: 'POST', body: JSON.stringify(body) }),

  // Official authentication
  login: (email: string, password: string) =>
    request<{ token: string; expires_at: string; official: OfficialUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<any>('/auth/logout', { method: 'POST' }, true),
  me: () => request<{ official: OfficialUser }>('/auth/me', {}, true),

  // Official protected endpoints
  resetDemo: () => request<any>('/demo/reset', { method: 'POST' }, true),
  getOverview: (area?: string) =>
    request<any>(
      `/dashboard/overview${area && area !== 'All Areas' ? `?area=${encodeURIComponent(area)}` : ''}`,
      {},
      true
    ),

  getAlerts: (params?: { area?: string; status?: string }) => {
    const q = new URLSearchParams();
    if (params?.area && params.area !== 'All Areas') q.set('area', params.area);
    if (params?.status && params.status !== 'All') q.set('status', params.status);
    const qs = q.toString();
    return request<any>(`/alerts${qs ? `?${qs}` : ''}`, {}, true);
  },
  createAlert: (body: any) => request<any>('/alerts', { method: 'POST', body: JSON.stringify(body) }, true),
  transitionAlert: (id: number, target_status: string) =>
    request<any>(`/alerts/${id}/transition`, { method: 'POST', body: JSON.stringify({ target_status }) }, true),
  checkNoResponse: (id: number) =>
    request<any>(`/alerts/${id}/simulate-no-response`, { method: 'POST' }, true),
  translateText: (text: string, target_language: 'English' | 'Telugu' | 'Hindi') =>
    request<any>('/ai/translate', { method: 'POST', body: JSON.stringify({ text, target_language }) }, true),

  getAIOverview: (area?: string) =>
    request<any>(
      `/ai/overview${area && area !== 'All Areas' ? `?area=${encodeURIComponent(area)}` : ''}`,
      {},
      true
    ),
  getHouseholds: (params?: { area?: string; status?: string; search?: string }) => {
    const q = new URLSearchParams();
    if (params?.area && params.area !== 'All Areas') q.set('area', params.area);
    if (params?.status && params.status !== 'All') q.set('status', params.status);
    if (params?.search) q.set('search', params.search);
    const qs = q.toString();
    return request<any>(`/households${qs ? `?${qs}` : ''}`, {}, true);
  },
  createHousehold: (body: any) =>
    request<any>('/households', { method: 'POST', body: JSON.stringify(body) }, true),
  updateHousehold: (id: number, body: any) =>
    request<any>(`/households/${id}`, { method: 'PUT', body: JSON.stringify(body) }, true),
  getHouseholdHistory: (id: number) => request<any>(`/households/${id}/history`, {}, true),

  getReports: (area?: string) =>
    request<any>(
      `/reports${area && area !== 'All Areas' ? `?area=${encodeURIComponent(area)}` : ''}`,
      {},
      true
    ),
  verifyReport: (id: number, verification_status: string) =>
    request<any>(`/reports/${id}/verify`, { method: 'PATCH', body: JSON.stringify({ verification_status }) }, true),

  getOfflinePackets: () => request<any>('/offline/packets', {}, true),
  updateOfflinePacket: (id: number, status: 'Received' | 'Acknowledged' | 'Dispatched') =>
    request<any>(`/offline/packets/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }, true),

  getHelplineCalls: () => request<any>('/helpline/calls', {}, true),
  updateHelplineCall: (id: number, status: 'Logged' | 'Callback Completed' | 'Dispatched') =>
    request<any>(`/helpline/calls/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }, true),

  getVolunteers: (area?: string) =>
    request<any>(
      `/volunteers${area && area !== 'All Areas' ? `?area=${encodeURIComponent(area)}` : ''}`,
      {},
      true
    ),
  getTasks: (params?: { area?: string; status?: string }) => {
    const q = new URLSearchParams();
    if (params?.area && params.area !== 'All Areas') q.set('area', params.area);
    if (params?.status && params.status !== 'All') q.set('status', params.status);
    const qs = q.toString();
    return request<any>(`/tasks${qs ? `?${qs}` : ''}`, {}, true);
  },
  createTask: (body: any) => request<any>('/tasks', { method: 'POST', body: JSON.stringify(body) }, true),
  updateTask: (id: number, body: any) =>
    request<any>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, true),

  getMapData: (area?: string) =>
    request<any>(
      `/map${area && area !== 'All Areas' ? `?area=${encodeURIComponent(area)}` : ''}`,
      {},
      true
    ),
};
