import type { PrefabRequest, MaterialRow, SessionUser, Role, SpecProfile, SpecProfileLimits } from '../data/model';
import type { WirePullSheet, BoxRow, VoltageSystem } from '../data/wirepulls';
import type { WiremoldTicket, WiremoldBuild } from '../data/wiremold';
import type { BendTicket, BendItem } from '../data/bendtickets';

// Every kind of ticket moves through the queue the same way: a status step, or a build week.
export type TicketPatch = { status: string } | { week: string | null };

export interface AccountRow {
  username: string; name: string; role: Role; active: boolean; createdAt: string;
  email: string;           // '' when none
  notifyNew: boolean;      // gets an email for every new ticket
  notifyStatus: boolean;   // gets an email when a ticket they submitted is Scheduled or Ready
}

// Email notification settings (admin). The Postmark token lives in Netlify;
// this only ever learns whether it is there.
export interface NotifyLast { at: string; what: string; to: string[]; sent: number; failed: number; error?: string; }
export interface NotifyStatus { tokenSet: boolean; enabled: boolean; from: string; last: NotifyLast | null; }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    ...init
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as any).error || `Request failed (${res.status})`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  me: () => call<{ user: SessionUser }>('/api/me'),
  login: (username: string, password: string) =>
    call<{ user: SessionUser }>('/api/auth', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => call<{ ok: true }>('/api/auth', { method: 'DELETE' }),
  changePassword: (current: string, next: string) =>
    call<{ ok: true }>('/api/auth/password', { method: 'POST', body: JSON.stringify({ current, next }) }),

  listRequests: () => call<{ requests: PrefabRequest[] }>('/api/requests'),
  createRequest: (payload: {
    job: string; needBy: string; priority: string; notes: string; profileId?: string | null;
    lines: { assemblyId: string; opts: Record<string, string | string[]>; code: string; qty: number; mfgPref?: Record<string, string> }[];
  }) => call<{ request: PrefabRequest }>('/api/requests', { method: 'POST', body: JSON.stringify(payload) }),
  patchRequest: (id: string, body: object) =>
    call<{ request: PrefabRequest }>(`/api/requests/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteRequest: (id: string) => call<{ ok: true }>(`/api/requests/${id}`, { method: 'DELETE' }),

  getMaterials: () => call<{ materials: Record<string, MaterialRow[]> }>('/api/materials'),
  putMaterials: (id: string, rows: MaterialRow[]) =>
    call<{ id: string; rows: MaterialRow[] }>(`/api/materials/${id}`, { method: 'PUT', body: JSON.stringify({ rows }) }),

  listUsers: () => call<{ users: AccountRow[] }>('/api/users'),
  createUser: (u: { username: string; name: string; role: Role; password: string; email?: string }) =>
    call<{ user: AccountRow }>('/api/users', { method: 'POST', body: JSON.stringify(u) }),
  patchUser: (username: string, body: object) =>
    call<{ user: AccountRow }>(`/api/users/${username}`, { method: 'PATCH', body: JSON.stringify(body) }),

  getNotify: () => call<NotifyStatus>('/api/notify'),
  putNotify: (body: { enabled?: boolean; from?: string }) =>
    call<NotifyStatus>('/api/notify', { method: 'PUT', body: JSON.stringify(body) }),
  // Reports how it went either way, so read the body even when it says no.
  testNotify: async () => {
    const res = await fetch('/api/notify/test', { method: 'POST', credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!('ok' in data)) throw new Error((data as any).error || `Request failed (${res.status})`);
    return data as NotifyStatus & { ok: boolean; error?: string; to?: string };
  },

  listProfiles: () => call<{ profiles: SpecProfile[] }>('/api/profiles'),
  createProfile: (p: { name: string; notes?: string; limits: SpecProfileLimits; active?: boolean }) =>
    call<{ profile: SpecProfile }>('/api/profiles', { method: 'POST', body: JSON.stringify(p) }),
  putProfile: (id: string, body: { name?: string; notes?: string; limits?: SpecProfileLimits; active?: boolean }) =>
    call<{ profile: SpecProfile }>(`/api/profiles/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteProfile: (id: string) => call<{ ok: true }>(`/api/profiles/${id}`, { method: 'DELETE' }),

  listWirePulls: () => call<{ sheets: WirePullSheet[] }>('/api/wirepulls'),
  createWirePull: (payload: {
    job: string; floor: string; panel: string; system: VoltageSystem;
    needBy: string; priority: string; notes: string; boxes: BoxRow[];
  }) => call<{ sheet: WirePullSheet }>('/api/wirepulls', { method: 'POST', body: JSON.stringify(payload) }),
  patchWirePull: (id: string, body: TicketPatch) =>
    call<{ sheet: WirePullSheet }>(`/api/wirepulls/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteWirePull: (id: string) => call<{ ok: true }>(`/api/wirepulls/${id}`, { method: 'DELETE' }),

  // Panel schedules: the raw file is the request body (no JSON/base64 wrapper),
  // with its name in a header. Upload one at a time — the sheet record is
  // updated on each, so parallel uploads would overwrite each other.
  uploadWirePullFile: async (id: string, file: File) => {
    const res = await fetch(`/api/wirepulls/${id}/files`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': file.type || 'application/octet-stream', 'x-filename': encodeURIComponent(file.name) },
      body: file
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as any).error || `Upload failed (${res.status})`);
    return data as { sheet: WirePullSheet };
  },
  deleteWirePullFile: (id: string, fileId: string) =>
    call<{ sheet: WirePullSheet }>(`/api/wirepulls/${id}/files/${fileId}`, { method: 'DELETE' }),
  wirePullFileUrl: (id: string, fileId: string) => `/api/wirepulls/${id}/files/${fileId}`,

  listWiremold: () => call<{ tickets: WiremoldTicket[] }>('/api/wiremold'),
  createWiremold: (payload: { job: string; needBy: string; priority: string; notes: string; builds: WiremoldBuild[] }) =>
    call<{ ticket: WiremoldTicket }>('/api/wiremold', { method: 'POST', body: JSON.stringify(payload) }),
  patchWiremold: (id: string, body: TicketPatch) =>
    call<{ ticket: WiremoldTicket }>(`/api/wiremold/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteWiremold: (id: string) => call<{ ok: true }>(`/api/wiremold/${id}`, { method: 'DELETE' }),

  listBends: () => call<{ tickets: BendTicket[] }>('/api/bends'),
  createBends: (payload: { job: string; needBy: string; priority: string; notes: string; items: BendItem[] }) =>
    call<{ ticket: BendTicket }>('/api/bends', { method: 'POST', body: JSON.stringify(payload) }),
  patchBends: (id: string, body: TicketPatch) =>
    call<{ ticket: BendTicket }>(`/api/bends/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteBends: (id: string) => call<{ ok: true }>(`/api/bends/${id}`, { method: 'DELETE' })
};
