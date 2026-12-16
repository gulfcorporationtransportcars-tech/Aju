/**
 * The office server's HTTP API, typed. Every call is same-origin with the session cookie; every mutating call carries
 * the CSRF header the server requires. Endpoints: docs/ARCHITECTURE.md, "Server mode".
 */
import type { Role } from '../auth/roles';
import type { ISODateTime, WorkspaceId } from '../types';

export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_VALUE = 'darwas';
export const CLIENT_HEADER = 'X-Darwas-Client';

/** A refusal of the server (`status` and its error `code`), or `network` when it could not be reached. */
export class ServerError extends Error {
  readonly status: number;
  readonly code: string;
  readonly data: Record<string, unknown>;
  constructor(status: number, code: string, data: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.data = data;
    this.name = status === 0 ? 'NetworkError' : status === 401 ? 'UnauthorizedError' : status === 403 ? 'NotAllowedError' : 'ServerError';
  }
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  /** Abort after this many milliseconds (default 15 s; 0 = never). */
  timeoutMs?: number;
  /** `fetch(…, { keepalive })`: lets a write go out while the page is being closed (bodies up to 64 KB). */
  keepalive?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Another `fetch` for this call (tests: a client with its own session cookie). */
  fetch?: typeof fetch;
}

/** The `fetch` the API uses (tests replace it to talk to an in-process server with a cookie). */
let fetcher: typeof fetch = (...args) => fetch(...args);
let baseUrl = '';

export function configureApi(options: { fetch?: typeof fetch; baseUrl?: string }): void {
  if (options.fetch) fetcher = options.fetch;
  if (options.baseUrl !== undefined) baseUrl = options.baseUrl;
}

export function apiUrl(path: string): string {
  return `${baseUrl}${path}`;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = options.method ?? (options.body === undefined ? 'GET' : 'POST');
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  if (method !== 'GET') {
    headers[CSRF_HEADER] = CSRF_VALUE;
    headers['Content-Type'] = 'application/json';
  }
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  const timeoutMs = options.timeoutMs ?? 15_000;
  const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const onAbort = () => controller?.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  let response: Response;
  try {
    response = await (options.fetch ?? fetcher)(apiUrl(path), {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.keepalive ? { keepalive: true } : {}),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (error) {
    if (options.signal?.aborted) throw Object.assign(new Error('The request was withdrawn'), { name: 'AbortError' });
    throw new ServerError(0, 'network', { message: error instanceof Error ? error.message : String(error) });
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    throw new ServerError(response.status, typeof record.error === 'string' ? record.error : `http_${response.status}`, record);
  }
  return data as T;
}

/* ---------------------------------- types ---------------------------------- */

/** A user as the server shares it: never a password or PIN hash. */
export interface ServerUser {
  id: string;
  employeeId: string;
  email: string;
  name_ar: string;
  name_en: string;
  role: Role;
  workspace: WorkspaceId;
  branchId: string;
  phone?: string;
  active: boolean;
  hasPin: boolean;
  createdAt: ISODateTime;
  lastLoginAt?: ISODateTime;
}

export interface ServerSession {
  workspace: WorkspaceId;
  method: 'password' | 'pin';
  startedAt: ISODateTime;
  expiresAt: ISODateTime;
}

export interface SignedIn {
  user: ServerUser;
  session: ServerSession;
}

export interface CompanyDetails {
  name_en: string;
  name_ar: string;
  cr: string;
  tin: string;
}

export interface ServerHealth {
  app: 'modern-mastiff-erp';
  server: number;
  ok: boolean;
  demo: boolean;
  setupRequired: boolean;
  generation: string;
  seq: number;
  time: ISODateTime;
}

export interface BackupInfo {
  name: string;
  kind: 'daily' | 'start' | 'stop' | 'manual';
  size: number;
  createdAt: ISODateTime;
}

export interface BackupStatus {
  enabled: boolean;
  dataDir: string;
  backupDir: string | null;
  latest: BackupInfo | null;
  lastError: string | null;
  backups: BackupInfo[];
}

/** Error codes of sign-in: `invalid_credentials` 401, `locked` 429 (with `retryAfter` seconds), `inactive` / `wrong_department` / `pin_not_enabled` 403. */
export type ServerLoginError = 'invalid_credentials' | 'locked' | 'inactive' | 'wrong_department' | 'pin_not_enabled' | 'invalid_request';

export interface NewServerUser {
  employeeId: string;
  email: string;
  name_ar: string;
  name_en: string;
  role: Role;
  password: string;
  pin?: string;
  branchId: string;
  phone?: string;
}

/* ------------------------------- endpoints --------------------------------- */

export const serverHealth = () => api<ServerHealth>('/api/health', { timeoutMs: 4000 });
export const serverCompany = () => api<{ company: CompanyDetails }>('/api/company');
export const serverSetupStatus = () => api<{ required: boolean; company: CompanyDetails }>('/api/setup');
/** First run only (409 `already_set_up` afterwards): company details + the owner account; signs the owner in. */
export const serverSetup = (input: { company: Partial<CompanyDetails>; owner: Omit<NewServerUser, 'role' | 'branchId'> & { branchId?: string } }) =>
  api<SignedIn>('/api/setup', { body: input });

/** `workspace` is the department being signed in to (`undefined`: the user's own); the owner may sign in to any. */
export const serverLogin = (workspace: WorkspaceId | undefined, identifier: string, password: string) =>
  api<SignedIn>('/api/auth/login', { body: { workspace, identifier, password } });
export const serverPinLogin = (workspace: WorkspaceId, pin: string) => api<SignedIn>('/api/auth/pin', { body: { workspace, pin } });
export const serverLogout = () => api<{ ok: true }>('/api/auth/logout', { body: {} });
/** The signed-in user, or a `ServerError` with status 401. */
export const serverMe = () => api<SignedIn>('/api/auth/me', { timeoutMs: 5000 });
export const serverSwitchWorkspace = (workspace: WorkspaceId) => api<SignedIn>('/api/auth/switch', { body: { workspace } });
/** The approving manager, or `ServerError` 403 `invalid_pin` / 429 `locked`. */
export const serverVerifyManagerPin = (workspace: WorkspaceId, pin: string) =>
  api<{ approver: ServerUser }>('/api/auth/verify-manager-pin', { body: { workspace, pin } });

export const serverUsers = () => api<{ users: ServerUser[] }>('/api/users');
export const serverCreateUser = (input: NewServerUser) => api<{ user: ServerUser }>('/api/users', { body: input });
export const serverUpdateUser = (id: string, patch: Partial<Pick<ServerUser, 'name_ar' | 'name_en' | 'email' | 'role' | 'branchId' | 'phone'>>) =>
  api<{ user: ServerUser }>(`/api/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
export const serverSetUserActive = (id: string, active: boolean) => api<{ user: ServerUser }>(`/api/users/${encodeURIComponent(id)}/active`, { body: { active } });
export const serverResetPassword = (id: string, password: string) =>
  api<{ user: ServerUser }>(`/api/users/${encodeURIComponent(id)}/password`, { body: { password } });
export const serverSetUserPin = (id: string, pin: string | null) => api<{ user: ServerUser }>(`/api/users/${encodeURIComponent(id)}/pin`, { body: { pin } });

export const serverBackups = () => api<BackupStatus>('/api/backups');
export const serverBackupNow = () => api<{ backup: BackupInfo }>('/api/backups', { body: {}, timeoutMs: 120_000 });
export const backupDownloadUrl = (name: string) => apiUrl(`/api/backups/${encodeURIComponent(name)}`);
