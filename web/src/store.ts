/*
  store.ts - Small preferences remembered on this device (localStorage).
  Storage can be unavailable (some private modes): then nothing is remembered,
  and whatever was chosen still applies until the app is closed.

  A session value (sessionStorage) lasts only as long as the app's window,
  but through a reload of it.
*/

export function load(key: string): string | null {
  try {
    return localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

/** Remember a value; null or '' forgets it. */
export function save(key: string, value: string | null): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Not remembered
  }
}

export function loadSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

/** Keep a value for as long as this window lasts; null or '' drops it. */
export function saveSession(key: string, value: string | null): void {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // Not kept
  }
}
