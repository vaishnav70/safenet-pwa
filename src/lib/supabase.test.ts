import { describe, it, expect } from 'vitest';
import {
  toE164India, sessionFromHash, authErrorMessage, incidentStatusForLevel,
  triggerTypeFor, googleAuthUrl,
} from './supabase';

describe('supabase helpers', () => {
  it('formats Indian phones as E.164', () => {
    expect(toE164India('98765 43210')).toBe('+919876543210');
    expect(toE164India('+91 9876543210')).toBe('+919876543210');
    expect(toE164India('919876543210')).toBe('+919876543210');
  });

  it('parses OAuth return hash', () => {
    const s = sessionFromHash('#access_token=abc&refresh_token=def&expires_in=3600');
    expect(s?.access_token).toBe('abc');
    expect(s?.refresh_token).toBe('def');
    expect(sessionFromHash('#error=access_denied')).toBeNull();
    expect(sessionFromHash('')).toBeNull();
  });

  it('explains phone provider not live honestly', () => {
    const msg = authErrorMessage(400, { msg: 'Phone provider is disabled' });
    expect(msg).toContain('not live yet');
    expect(msg).toContain('MSG91');
  });

  it('maps incident levels to backend statuses', () => {
    expect(incidentStatusForLevel(1)).toBe('check');
    expect(incidentStatusForLevel(2)).toBe('silent_sos');
    expect(incidentStatusForLevel(3)).toBe('emergency');
    expect(incidentStatusForLevel(4)).toBe('critical');
  });

  it('maps triggers to backend trigger types', () => {
    expect(triggerTypeFor('Safe Journey overdue')).toBe('journey_overdue');
    expect(triggerTypeFor('Duress PIN')).toBe('duress');
    expect(triggerTypeFor('No reply to Guardian Call (silence)')).toBe('voice');
    expect(triggerTypeFor('Emergency trigger')).toBe('manual');
  });

  it('builds Google OAuth URL with encoded redirect', () => {
    const url = googleAuthUrl('https://example.com/');
    expect(url).toContain('provider=google');
    expect(url).toContain('redirect_to=https%3A%2F%2Fexample.com%2F');
  });
});
