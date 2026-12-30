export const apiUrl = import.meta.env.VITE_API_URL ?? '/api';
export const SESSION_EXPIRED_EVENT = 'jll:session-expired';

let refreshRequest: Promise<boolean> | null = null;
let accessTokenExpiresAt: number | null = null;

function rememberAccessTokenExpiry(body: unknown): void {
  if (!body || typeof body !== 'object' || !('data' in body)) return;
  const data = body.data;
  if (!data || typeof data !== 'object' || !('accessTokenExpiresAt' in data)) return;
  const expiresAt = data.accessTokenExpiresAt;
  if (typeof expiresAt === 'number' && Number.isFinite(expiresAt)) accessTokenExpiresAt = expiresAt;
}

export function expireSession(): void {
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

async function refreshSessionOnce(): Promise<boolean> {
  if (refreshRequest) return refreshRequest;

  refreshRequest = (async () => {
    try {
      const response = await fetch(`${apiUrl}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (!response.ok) return false;
      const body: unknown = await response.json().catch(() => null);
      rememberAccessTokenExpiry(body);
      return true;
    } catch {
      return false;
    } finally {
      refreshRequest = null;
    }
  })();

  return refreshRequest;
}

export async function ensureFreshAccessToken(): Promise<boolean> {
  if (accessTokenExpiresAt === null || accessTokenExpiresAt - Date.now() >= 120_000) return true;
  const refreshed = await refreshSessionOnce();
  if (!refreshed) expireSession();
  return refreshed;
}

export async function refreshAfterUnauthorized(): Promise<boolean> {
  const refreshed = await refreshSessionOnce();
  if (!refreshed) expireSession();
  return refreshed;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details: Array<{ code: string; path: Array<string | number>; message: string }> = [],
  ) {
    super(message);
  }
}

function mayRefresh(path: string, response: Response): boolean {
  return response.status === 401 &&
    path !== '/auth/refresh' &&
    path !== '/auth/logout' &&
    path !== '/auth/students/login' &&
    path !== '/auth/tutor/login' &&
    path !== '/auth/tutors/login' &&
    path !== '/auth/org-admin/login' &&
    path !== '/auth/company/login' &&
    path !== '/auth/super-admin/login';
}

async function responseError(response: Response): Promise<ApiError> {
  if (response.status === 429) return new ApiError('Too many requests. Please try again later.', response.status);
  const body = (await response.json().catch(() => null)) as {
    error?: {
      message?: string;
      details?: Array<{ code: string; path: Array<string | number>; message: string }>;
    };
  } | null;
  return new ApiError(body?.error?.message ?? 'Request failed', response.status, body?.error?.details ?? []);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const options: RequestInit = {
    ...init,
    credentials: 'include',
    headers,
  };
  let response = await fetch(`${apiUrl}${path}`, options);
  if (mayRefresh(path, response)) {
    const refreshed = await refreshAfterUnauthorized();
    if (refreshed) {
      response = await fetch(`${apiUrl}${path}`, options);
      if (response.status === 401 && path === '/auth/me') expireSession();
    }
  }
  if (response.status === 204) return undefined as T;
  if (!response.ok) throw await responseError(response);
  const body = (await response.json().catch(() => null)) as { data?: T } | T | null;
  rememberAccessTokenExpiry(body);
  if (body && typeof body === 'object' && 'data' in body) return body.data as T;
  return body as T;
}

export async function apiBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  const request = () => fetch(`${apiUrl}${path}`, { ...init, credentials: 'include' });
  let response = await request();
  if (mayRefresh(path, response)) {
    const refreshed = await refreshAfterUnauthorized();
    if (refreshed) {
      response = await request();
      if (response.status === 401) expireSession();
    }
  }
  if (!response.ok) {
    throw await responseError(response);
  }
  return response.blob();
}

export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
