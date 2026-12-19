// SafeNet Supabase client (Auth + PostgREST) using fetch — no extra dependency.
// Only the publishable key is used; Row Level Security protects every table.
import { SUPABASE_URL as FALLBACK_URL, SUPABASE_PUBLISHABLE_KEY as FALLBACK_KEY } from './supabaseConfig';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || FALLBACK_URL;
export const SUPABASE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  FALLBACK_KEY;

export interface SessionUser { id: string; email?: string; phone?: string; user_metadata?: Record<string, unknown> }
export interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch seconds
  user: SessionUser;
}

const SESSION_KEY = 'safenet-session';

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s.access_token && s.user?.id ? s : null;
  } catch { return null; }
}
export function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* storage unavailable */ }
}

/** Parse an OAuth return fragment (#access_token=...&refresh_token=...). Returns null if absent. */
export function sessionFromHash(hash: string): Omit<Session, 'user'> | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const access = params.get('access_token');
  const refresh = params.get('refresh_token');
  if (!access || !refresh) return null;
  const expiresIn = Number(params.get('expires_in') || 3600);
  return { access_token: access, refresh_token: refresh, expires_at: Math.floor(Date.now() / 1000) + expiresIn };
}

export function authErrorMessage(status: number, body: unknown): string {
  const b = (body ?? {}) as Record<string, unknown>;
  const raw = String(b.error_description || b.msg || b.message || b.error || `Request failed (${status})`);
  if (/phone.*provider|provider.*disabled|sms.*not.*enabled|unsupported.*phone/i.test(raw)) {
    return 'Phone OTP is not live yet — the SMS provider (MSG91/DLT) still has to be enabled in Supabase. Use Google or email sign-in for now.';
  }
  if (/invalid.*login|invalid.*credentials/i.test(raw)) return 'Wrong email or password. Check and try again.';
  if (/email.*confirm|confirm.*email/i.test(raw)) return 'Please confirm your email first — check your inbox for the confirmation link.';
  if (/rate limit|too many/i.test(raw)) return 'Too many attempts. Wait a minute and try again.';
  if (/user already registered|already exists/i.test(raw)) return 'This email is already registered. Sign in instead.';
  return raw;
}

async function authFetch(path: string, init: RequestInit = {}, accessToken?: string): Promise<unknown> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { message: text }; }
  if (!res.ok) throw new Error(authErrorMessage(res.status, body));
  return body;
}

function toSession(body: unknown): Session | null {
  const b = body as Record<string, unknown> | null;
  if (!b || !b.access_token || !b.user) return null;
  const expiresIn = Number(b.expires_in || 3600);
  return {
    access_token: String(b.access_token),
    refresh_token: String(b.refresh_token || ''),
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    user: b.user as SessionUser,
  };
}

export async function signInWithEmail(email: string, password: string): Promise<Session> {
  const body = await authFetch('/token?grant_type=password', {
    method: 'POST', body: JSON.stringify({ email: email.trim(), password }),
  });
  const s = toSession(body);
  if (!s) throw new Error('Sign-in did not return a session. Confirm your email, then sign in.');
  return s;
}

/** Returns a session, or null when email confirmation is required first. */
export async function signUpWithEmail(email: string, password: string, fullName: string): Promise<Session | null> {
  const body = await authFetch('/signup', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password, data: { full_name: fullName } }),
  });
  return toSession(body);
}

export function toE164India(phone: string): string {
  const d = phone.replace(/\D/g, '');
  if (d.length === 10) return `+91${d}`;
  if (d.length === 12 && d.startsWith('91')) return `+${d}`;
  return phone.startsWith('+') ? phone : `+${d}`;
}

export async function sendPhoneOtp(phone: string): Promise<void> {
  await authFetch('/otp', {
    method: 'POST',
    body: JSON.stringify({ phone: toE164India(phone), create_user: true }),
  });
}

export async function verifyPhoneOtp(phone: string, token: string): Promise<Session> {
  const body = await authFetch('/verify', {
    method: 'POST',
    body: JSON.stringify({ phone: toE164India(phone), token: token.trim(), type: 'sms' }),
  });
  const s = toSession(body);
  if (!s) throw new Error('OTP verified but no session returned. Try signing in again.');
  return s;
}

export function googleAuthUrl(redirectTo: string): string {
  return `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`;
}

export async function fetchUser(accessToken: string): Promise<SessionUser> {
  return (await authFetch('/user', { method: 'GET' }, accessToken)) as SessionUser;
}

export async function refreshSession(session: Session): Promise<Session> {
  const body = await authFetch('/token?grant_type=refresh_token', {
    method: 'POST', body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  const s = toSession(body);
  if (!s) throw new Error('Session expired. Please sign in again.');
  return s;
}

export async function signOut(session: Session | null): Promise<void> {
  if (session) {
    try { await authFetch('/logout', { method: 'POST' }, session.access_token); } catch { /* local sign-out still applies */ }
  }
  saveSession(null);
}

// ---------- PostgREST ----------
export type RestMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export async function rest<T = unknown>(
  session: Session,
  table: string,
  method: RestMethod,
  opts: { query?: string; body?: unknown; prefer?: string } = {},
): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${opts.query ? `?${opts.query}` : ''}`, {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      Prefer: opts.prefer || (method === 'POST' || method === 'PATCH' ? 'return=representation' : 'return=minimal'),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { message: text }; }
  if (!res.ok) {
    const b = body as Record<string, unknown>;
    throw new Error(String(b.message || b.hint || `Sync failed (${res.status})`));
  }
  return body as T;
}

export const incidentStatusForLevel = (level: number): string =>
  level >= 4 ? 'critical' : level === 3 ? 'emergency' : level === 2 ? 'silent_sos' : 'check';

export const triggerTypeFor = (trigger: string): string => {
  const t = trigger.toLowerCase();
  if (t.includes('journey') || t.includes('overdue')) return 'journey_overdue';
  if (t.includes('duress')) return 'duress';
  if (t.includes('voice') || t.includes('madad') || t.includes('guardian call') || t.includes('silence')) return 'voice';
  if (t.includes('iris')) return 'iris_watch';
  return 'manual';
};
