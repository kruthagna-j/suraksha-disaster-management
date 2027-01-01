const TOKEN_KEY = 'suraksha_official_token';
const VOL_TOKEN_KEY = 'suraksha_volunteer_token';

export interface VolunteerUser {
  id: number;
  volunteer_code: string;
  name: string;
  phone: string;
  assigned_area: string;
  village: string;
  state_code: string;
  state_name: string;
  district_code: string;
  district_name: string;
  mandal_code: string;
  mandal_name: string;
  availability: 'Available' | 'On Task' | 'Offline';
  verification_status: 'Verified' | 'Pending';
  skills: string;
  is_active?: boolean;
}

export function getVolunteerToken(): string | null {
  try {
    return localStorage.getItem(VOL_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setVolunteerToken(token: string | null) {
  try {
    if (token) localStorage.setItem(VOL_TOKEN_KEY, token);
    else localStorage.removeItem(VOL_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function volunteerRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  const token = getVolunteerToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api${path}`, { ...options, headers });
  if (!res.ok) {
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('suraksha-vol-auth-expired'));
    }
    let message = `Could not complete the request (${res.status}).`;
    try {
      const data = await res.json();
      if (data?.detail) message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export interface OfficialPermissions {
  can_draft_warnings: boolean;
  can_review_approve_publish: boolean;
  can_cancel_warnings: boolean;
  can_check_unconfirmed: boolean;
  can_manage_families: boolean;
  can_delete_families: boolean;
  can_verify_reports: boolean;
  can_manage_rescue_visits: boolean;
  can_manage_workers: boolean;
  can_verify_workers: boolean;
  can_manage_shelters: boolean;
  can_manage_officers: boolean;
  can_view_audit_log: boolean;
  can_export_reports: boolean;
  can_clear_or_reset_cases: boolean;
}

export interface OfficialUser {
  id: number;
  email: string;
  full_name: string;
  department: 'District Authority' | 'IMD / Weather' | 'Rescue / NDRF-SDRF';
  designation: string;
  operating_area: string;
  badge_id: string;
  phone: string;
  is_active?: boolean;
  permissions?: OfficialPermissions;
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

async function downloadAuthenticatedFile(path: string, fallbackName: string): Promise<void> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, { headers });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const d = await res.json();
      if (d?.detail) msg = d.detail;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const cd = res.headers.get('Content-Disposition') || '';
  const match = cd.match(/filename="([^"]+)"/);
  a.download = match ? match[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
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
  // Authoritative LGD Administrative Locations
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

  // Public Citizen Endpoints
  getPublicFeed: () => request<any>('/public/feed'),
  checkPublicStatus: (code: string) =>
    request<any>(`/public/status/${encodeURIComponent(code.trim())}`),
  publicRegisterFamily: (body: {
    head_name: string;
    age: number;
    phone: string;
    members_count: number;
    state_code: string;
    state_name?: string;
    district_code: string;
    district_name?: string;
    mandal_code: string;
    mandal_name?: string;
    village_code?: string;
    village_name?: string;
    house_address: string;
    vulnerability_indicators: string[];
  }) => request<any>('/public/family/register', { method: 'POST', body: JSON.stringify(body) }),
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

  // Officer Auth & Account Management
  login: (email: string, password: string) =>
    request<{ token: string; expires_at: string; official: OfficialUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<any>('/auth/logout', { method: 'POST' }, true),
  me: () => request<{ official: OfficialUser }>('/auth/me', {}, true),
  changePassword: (current_password: string, new_password: string) =>
    request<any>(
      '/auth/change-password',
      { method: 'POST', body: JSON.stringify({ current_password, new_password }) },
      true
    ),
  getOfficers: () => request<{ officers: OfficialUser[] }>('/officers', {}, true),
  createOfficer: (body: any) =>
    request<{ officer: OfficialUser }>('/officers', { method: 'POST', body: JSON.stringify(body) }, true),
  updateOfficerStatus: (id: number, is_active: boolean) =>
    request<{ officer: OfficialUser }>(
      `/officers/${id}`,
      { method: 'PATCH', body: JSON.stringify({ is_active }) },
      true
    ),

  // Audit Log & Integrations
  getAuditLogs: (limit = 120) =>
    request<{ logs: any[] }>(`/audit-logs?limit=${limit}`, {}, true),
  getIntegrationsStatus: () => request<{ gateways: any[] }>('/integrations/status', {}, true),

  // CSV & CAP 1.2 XML Exports
  downloadCsv: (dataset: string, district_code?: string) =>
    downloadAuthenticatedFile(
      `/export/${dataset}${buildQuery({ district_code })}`,
      `suraksha-${dataset}.csv`
    ),
  downloadCapXml: (alertId: number, alertCode: string) =>
    downloadAuthenticatedFile(`/alerts/${alertId}/cap.xml`, `${alertCode}-cap12.xml`),

  // Protected Officer Endpoints
  resetSampleData: () => request<any>('/demo/reset', { method: 'POST' }, true),
  clearAllCases: () => request<any>('/admin/clear-all-cases', { method: 'POST' }, true),
  getOverview: (params?: { district_code?: string; mandal_code?: string; village_code?: string }) =>
    request<any>(`/dashboard/overview${buildQuery(params || {})}`, {}, true),

  getAlerts: (params?: { district_code?: string; status?: string }) =>
    request<any>(`/alerts${buildQuery(params || {})}`, {}, true),
  createAlert: (body: any) => request<any>('/alerts', { method: 'POST', body: JSON.stringify(body) }, true),
  updateAlert: (id: number, body: any) =>
    request<any>(`/alerts/${id}`, { method: 'PUT', body: JSON.stringify(body) }, true),
  transitionAlert: (id: number, target_status: string, cancel_reason?: string) =>
    request<any>(
      `/alerts/${id}/transition`,
      { method: 'POST', body: JSON.stringify({ target_status, cancel_reason: cancel_reason || '' }) },
      true
    ),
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
  deleteHousehold: (id: number) =>
    request<any>(`/households/${id}`, { method: 'DELETE' }, true),
  getHouseholdHistory: (id: number) => request<any>(`/households/${id}/history`, {}, true),

  getReports: (params?: { district_code?: string; reporter_role?: string } | string) => {
    if (typeof params === 'string') return request<any>(`/reports${buildQuery({ district_code: params })}`, {}, true);
    return request<any>(`/reports${buildQuery(params || {})}`, {}, true);
  },
  verifyReport: (id: number, verification_status: string, officer_analysis_note?: string) =>
    request<any>(
      `/reports/${id}/verify`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          verification_status,
          ...(officer_analysis_note !== undefined ? { officer_analysis_note } : {}),
        }),
      },
      true
    ),

  getOfflinePackets: (district_code?: string) =>
    request<any>(`/offline/packets${buildQuery({ district_code })}`, {}, true),
  updateOfflinePacket: (id: number, status: 'Received' | 'Acknowledged' | 'Dispatched') =>
    request<any>(`/offline/packets/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }, true),

  getHelplineCalls: (district_code?: string) =>
    request<any>(`/helpline/calls${buildQuery({ district_code })}`, {}, true),
  updateHelplineCall: (id: number, status: 'Logged' | 'Callback Completed' | 'Dispatched') =>
    request<any>(`/helpline/calls/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }, true),

  getVolunteers: (district_code?: string) =>
    request<any>(`/volunteers${buildQuery({ district_code })}`, {}, true),
  createVolunteer: (body: any) =>
    request<any>('/volunteers', { method: 'POST', body: JSON.stringify(body) }, true),
  updateVolunteer: (id: number, body: any) =>
    request<any>(`/volunteers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, true),
  deleteVolunteer: (id: number) =>
    request<any>(`/volunteers/${id}`, { method: 'DELETE' }, true),
  resetVolunteerPin: (id: number, new_pin: string) =>
    request<any>(`/volunteers/${id}/reset-pin`, { method: 'POST', body: JSON.stringify({ new_pin }) }, true),
  getVolunteerAnalysis: (id: number) =>
    request<any>(`/volunteers/${id}/analysis`, {}, true),

  // Dedicated Local Volunteer Portal
  volunteerLogin: (identifier: string, pin: string) =>
    request<{ token: string; expires_at: string; volunteer: VolunteerUser }>('/volunteer-auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, pin }),
    }),
  volunteerLogout: () => volunteerRequest<any>('/volunteer-auth/logout', { method: 'POST' }),
  volunteerMe: () => volunteerRequest<any>('/volunteer-portal/me'),
  volunteerUpdateAvailability: (availability: 'Available' | 'On Task' | 'Offline') =>
    volunteerRequest<any>('/volunteer-portal/availability', {
      method: 'PATCH',
      body: JSON.stringify({ availability }),
    }),
  volunteerUpdateTask: (
    taskId: number,
    body: {
      status?: string;
      follow_up_notes?: string;
      issue_outcome?: string;
      household_status_update?: 'Confirmed Safe' | 'Assistance Required';
    }
  ) =>
    volunteerRequest<any>(`/volunteer-portal/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  volunteerSubmitReport: (body: {
    state_code?: string;
    state_name?: string;
    district_code?: string;
    district_name?: string;
    mandal_code?: string;
    mandal_name?: string;
    village_code?: string;
    village_name?: string;
    house_address?: string;
    reported_category: string;
    description: string;
  }) =>
    volunteerRequest<any>('/volunteer-portal/reports', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getTasks: (params?: { district_code?: string; status?: string }) =>
    request<any>(`/tasks${buildQuery(params || {})}`, {}, true),
  createTask: (body: any) => request<any>('/tasks', { method: 'POST', body: JSON.stringify(body) }, true),
  updateTask: (id: number, body: any) =>
    request<any>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, true),

  getShelters: (district_code?: string) =>
    request<any>(`/shelters${buildQuery({ district_code })}`, {}, true),
  createShelter: (body: any) =>
    request<any>('/shelters', { method: 'POST', body: JSON.stringify(body) }, true),
  updateShelter: (id: number, body: any) =>
    request<any>(`/shelters/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, true),
  deleteShelter: (id: number) =>
    request<any>(`/shelters/${id}`, { method: 'DELETE' }, true),

  getMapData: (params?: { district_code?: string; mandal_code?: string; village_code?: string }) =>
    request<any>(`/map${buildQuery(params || {})}`, {}, true),
};
