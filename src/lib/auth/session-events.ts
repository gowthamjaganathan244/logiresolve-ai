'use client';

/** Notify other tabs without storing identity or token data. */
export const SESSION_CHANGE_KEY = 'logiresolve-session-change';
export function announceSessionChange() {
  try {
    localStorage.setItem(SESSION_CHANGE_KEY, `${Date.now()}-${Math.random()}`);
  } catch {
    // Storage can be disabled; the next server request still verifies the session.
  }
}
