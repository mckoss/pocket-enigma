/*
  store.ts - Small preferences remembered on this device (localStorage).
  Storage can be unavailable (some private modes): then nothing is remembered,
  and whatever was chosen still applies until the app is closed.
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
