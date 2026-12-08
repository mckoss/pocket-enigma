/*
  passkey.ts - Derive a machine setup from a passkey (a date, word or phrase).

  This must stay exactly in step with settingsFromPasskey in the Enigma
  Simulator (github.com/mckoss/enigma-simulator-js), so that the same passkey
  sets up both apps identically: the passkey seeds a Mersenne Twister, which
  then picks three rotors, their start positions and ring settings, and ten
  plugboard pairs, in that order. mersenne-twister.ts and random.ts are that
  project's files, unchanged.
*/

import { ROTOR_NAMES, type Settings, chFromI } from './enigma';
import { Random } from './random';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export type PasskeySettings = Pick<Settings, 'rotors' | 'position' | 'rings' | 'plugs'>;

export function settingsFromPasskey(passkey: string): PasskeySettings {
  const random = new Random(passkey);
  const letter = () => chFromI(random.randint(0, 25));
  return {
    rotors: random.sample(ROTOR_NAMES, 3),
    position: [letter(), letter(), letter()],
    rings: [letter(), letter(), letter()],
    plugs: random.sample(ALPHABET.split(''), 20).join('').replace(/..(?=.)/g, '$& '),
  };
}

/** Today's date as a passkey, as the other app writes it. */
export function datePasskey(date = new Date()): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/**
 * The passkey of the day. With no prefix it is the date alone, which is what
 * the other app offers; a group who share a secret prefix get a passkey of
 * their own that still changes every day, such as "kitten-2026-12-8".
 */
export function dailyPasskey(prefix: string, date = new Date()): string {
  prefix = prefix.trim();
  return prefix ? `${prefix}-${datePasskey(date)}` : datePasskey(date);
}

// --- What is remembered on this device ---

const PASSKEY_KEY = 'pocket-enigma.passkey';
const PREFIX_KEY = 'pocket-enigma.prefix';

function load(key: string): string | null {
  try {
    return localStorage.getItem(key) || null;
  } catch {
    return null; // Storage is not available (some private modes)
  }
}

function save(key: string, value: string | null): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Not remembered: the value still applies until the app is closed.
  }
}

/** A fixed passkey of the user's own, or null if the app is following the date. */
export function loadPasskey(): string | null {
  return load(PASSKEY_KEY);
}

/** Remember a fixed passkey; null goes back to following the date. */
export function savePasskey(passkey: string | null): void {
  save(PASSKEY_KEY, passkey);
}

/** The prefix put before the date in the passkey of the day ('' for none). */
export function loadPrefix(): string {
  return load(PREFIX_KEY) ?? '';
}

export function savePrefix(prefix: string): void {
  save(PREFIX_KEY, prefix);
}
